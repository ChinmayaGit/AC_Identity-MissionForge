"""Extract AC Identity scenes (geometry, UVs, normals, materials, textures) into .glb files for the MissionForge viewport.

Reads the game's own downloaded scene bundles (the Unity cache from a device or backup) and writes one
<Scene>.glb per scene into an output folder on this machine. The output is Ubisoft's geometry: keep it local,
never commit or share it (see DECISIONS.md ADR-009).

Coordinates: glb space = Unity world space with z negated (Unity is left-handed, glTF right-handed).
The desktop app maps mission (Unity) positions the same way, so missions and world line up.

usage: python extract.py <unity cache dir> <output dir> [--only Scene1,Scene2] [--self-test]
"""
import io, json, os, re, struct, sys
import numpy as np
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler

MIN_BUNDLE_BYTES = 5_000_000  # scene bundles are tens of MB; skips small asset bundles quickly
BACKGROUND_LAYER = 22  # AC Identity draws its distant skyline on this layer with its own camera, behind the world
MAX_TEXTURE = 1024  # px; keeps a scene's .glb around 10-20 MB
ATLAS_SHADER = "tex2dbias"  # the game's atlas shaders: vertex colour = tile rect, uv repeats inside it, unlit
SKIP_SHADERS = ("skybox", "particle", "additive", "beam", "effect")  # sky dome and light effects, not world


def obj_to_arrays(obj_text, keep_submeshes=None):
    """UnityPy's OBJ export: x mirrored, one "g <name>_<i>" group per sub-mesh, v/vt/vn indices identical.
    Returns Unity-space vertices, uvs (or None) and {sub-mesh index: triangles}. Normals are not read: the
    exported ones do not match the faces (the game lights from lightmaps); the viewer derives flat normals."""
    vs, uvs, groups = [], [], {}
    current = None
    for line in obj_text.splitlines():
        if line.startswith("v "):
            _, x, y, z = line.split()[:4]
            vs.append((-float(x), float(y), float(z)))
        elif line.startswith("vt "):
            uvs.append(tuple(float(c) for c in line.split()[1:3]))
        elif line.startswith("g "):
            tail = line.rsplit("_", 1)[-1]
            current = int(tail) if tail.isdigit() else None
        elif line.startswith("f "):
            if keep_submeshes is not None and current not in keep_submeshes:
                continue
            idx = [int(p.split("/")[0]) - 1 for p in line.split()[1:]]
            fs = groups.setdefault(current, [])
            for i in range(1, len(idx) - 1):
                fs.append((idx[0], idx[i], idx[i + 1]))
    v = np.asarray(vs, np.float32).reshape(-1, 3)
    uv = np.asarray(uvs, np.float32).reshape(-1, 2) if len(uvs) == len(vs) else None
    return v, uv, {k: np.asarray(f, np.uint32).reshape(-1, 3) for k, f in groups.items()}


def atlas_rects(mesh, count):
    """Per-vertex atlas tile [u0, v0, u1, v1] in Unity uv space, as the game's Tex2DBias vertex shader builds it
    from the vertex colour (xy = tile corner, zw = tile size, with a half-texel inset). None without colours."""
    try:
        h = MeshHandler(mesh)
        h.process()
        c = np.asarray(h.m_Colors, np.float32).reshape(-1, 4)
    except Exception:
        return None
    return colors_to_rects(c) if len(c) == count else None


def colors_to_rects(c):
    if c.max() > 1.0:
        c = c / 255.0  # UnityPy gives bytes; the shader sees 0..1
    lo = c[:, :2] * 0.9960938
    hi = (c[:, :2] + c[:, 2:]) * 0.9960938 + 0.00390625
    return np.c_[lo, hi].astype(np.float32)


def _key(obj):
    """Unique id of a Unity object: path ids repeat across the files inside one bundle."""
    r = obj.object_reader
    return r.assets_file.name, r.path_id


def quat_matrix(q):
    x, y, z, w = q.x, q.y, q.z, q.w
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], np.float64)


def local_matrix(t):
    m = np.eye(4)
    s = t.m_LocalScale
    m[:3, :3] = quat_matrix(t.m_LocalRotation) @ np.diag([s.x, s.y, s.z])
    p = t.m_LocalPosition
    m[:3, 3] = [p.x, p.y, p.z]
    return m


def world_matrix(transform, cache):
    key = _key(transform)
    if key not in cache:
        m = local_matrix(transform)
        try:
            parent = transform.m_Father.read() if transform.m_Father.m_PathID else None
        except Exception:
            parent = None
        cache[key] = world_matrix(parent, cache) @ m if parent else m
    return cache[key]


def scene_geometry(env):
    """Yield (name, vertices, uvs, atlas rects or None, [(material, triangles)], background) in Unity world space, for what the game
    draws in the playable world. material is a Unity Material object or None."""
    wcache = {}
    best = best_lods(_renderer_names(env))
    combined = {}  # (static-batched mesh, background) -> (mesh, {sub-mesh index: material})
    for o in env.objects:
        if o.type.name != "MeshFilter":
            continue
        try:
            mf = o.read()
            go = mf.m_GameObject.read()
            comps = _components(go)
            renderer = comps.get("MeshRenderer")
            if not _visible(go, renderer, best) or not mf.m_Mesh.m_PathID:
                continue
            mesh = mf.m_Mesh.read()
        except Exception:
            continue  # e.g. Unity built-in primitives, not in the bundle
        subsets = list(getattr(renderer, "m_SubsetIndices", None) or [])
        if subsets or mesh.m_Name.startswith("Combined Mesh"):
            # Static batching: the combined mesh is in world space; this renderer owns `subsets` of its sub-meshes,
            # drawn with its materials in the same order.
            entry = combined.setdefault((_key(mesh), _background(go)), (mesh, {}))
            for k, i in enumerate(subsets):
                keep, mat = _material(renderer, k)
                if keep:
                    entry[1][i] = mat
            continue
        mats = {}
        for k in range(len(mesh.m_SubMeshes)):
            keep, mat = _material(renderer, k)
            if keep:
                mats[k] = mat
        if not mats:
            continue
        v, uv, groups = obj_to_arrays(mesh.export(), set(mats))
        m = world_matrix(comps["Transform"], wcache)
        v = (np.c_[v, np.ones(len(v))] @ m.T)[:, :3].astype(np.float32)
        if groups:
            yield mesh.m_Name, v, uv, atlas_rects(mesh, len(v)), [(mats[k], f) for k, f in groups.items() if len(f)], _background(go)
    for (_, bg), (mesh, mats) in combined.items():
        if mats:
            v, uv, groups = obj_to_arrays(mesh.export(), set(mats))
            parts = [(mats[k], f) for k, f in groups.items() if len(f)]
            if parts:
                yield mesh.m_Name, v, uv, atlas_rects(mesh, len(v)), parts, bg


def _background(go):
    """The distant skyline: the game renders it first with its own camera, then draws the world over it."""
    return getattr(go, "m_Layer", 0) == BACKGROUND_LAYER or "background" in go.m_Name.lower()


LOD_NAME = re.compile(r"^(.*?)(?:\.0x[0-9a-fA-F]+)?(?:_LOD(\d*))?$")


def lod_key(name):
    """(base name, detail level): "Tree.0x1f" -> ("Tree", -1); "Tree.0x20_LOD" -> ("Tree", 99); "Wall_LOD2" -> ("Wall", 2).
    The hex id differs per object, so it is not part of the base."""
    base, level = LOD_NAME.match(name).groups()
    return base, -1 if level is None and not name.endswith("_LOD") else int(level) if level else 99


def best_lods(names):
    """Most detailed level present per base name: far-away stand-ins are dropped, but areas that exist only as
    _LOD meshes (Santa Croce's buildings, Rome's aqueduct) are kept."""
    best = {}
    for n in names:
        base, level = lod_key(n)
        best[base] = min(best.get(base, level), level)
    return best


def _renderer_names(env):
    """Names of objects that draw: a LOD group's parent (named like its LOD0 child minus the suffix) does not."""
    for o in env.objects:
        if o.type.name == "MeshRenderer":
            try:
                yield o.read().m_GameObject.read().m_Name
            except Exception:
                continue


def _visible(go, renderer, best=None):
    """Renderers the game draws in the playable world: not collider-only, disabled or material-less (navmesh_plane),
    and not a lower-detail level than `best` (best_lods) holds for its name."""
    if renderer is None or not getattr(go, "m_IsActive", True) or not getattr(renderer, "m_Enabled", True):
        return False
    base, level = lod_key(go.m_Name)
    if (best and level > best.get(base, level)) or "skybox" in go.m_Name.lower():
        return False
    return any(m.m_PathID for m in renderer.m_Materials)


def _material(renderer, k):
    """(keep, material) for sub-mesh k. Unity reuses the last material when there are fewer than sub-meshes.
    Sky dome and additive light effects are dropped; a material in another bundle keeps untextured geometry."""
    mats = renderer.m_Materials
    if not mats:
        return False, None
    try:
        mat = mats[min(k, len(mats) - 1)].read()
        shader = mat.m_Shader.read().m_Name.lower()
    except Exception:
        return True, None
    return not any(w in shader for w in SKIP_SHADERS), mat


def _props(entries):
    """Unity 5 material property lists are (name, value) pairs; older UnityPy wraps the name."""
    out = {}
    for e in entries:
        k, val = e if isinstance(e, tuple) else (e.first, e.second)
        out[k if isinstance(k, str) else getattr(k, "name", str(k))] = val
    return out


def _components(go):
    """Component objects by type name. Unity 5 stores m_Component as (classID, PPtr) pairs."""
    out = {}
    for entry in go.m_Component:
        ptr = entry[1] if isinstance(entry, tuple) else getattr(entry, "component", entry)
        try:
            obj = ptr.read()
        except Exception:
            continue
        out.setdefault(obj.object_reader.type.name, obj)
    return out


class Materials:
    """Unity materials -> glTF materials, textures and embedded images, each converted once."""

    def __init__(self, add_view):
        self.add_view = add_view
        self.materials, self.textures, self.images = [], [], []
        self.by_mat, self.by_tex = {}, {}

    def index(self, mat):
        key = _key(mat) if mat is not None else None
        if key not in self.by_mat:
            self.by_mat[key] = len(self.materials)
            self.materials.append(self._convert(mat))
        return self.by_mat[key]

    def _convert(self, mat):
        gl = {"pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 1.0}, "doubleSided": True}
        if mat is None:
            gl["pbrMetallicRoughness"]["baseColorFactor"] = [0.74, 0.71, 0.65, 1.0]
            return gl
        gl["name"] = mat.m_Name
        shader = mat.m_Shader.read().m_Name.lower() if mat.m_Shader.m_PathID else ""
        saved = mat.m_SavedProperties
        envs, colors, floats = _props(saved.m_TexEnvs), _props(saved.m_Colors), _props(saved.m_Floats)
        c = colors.get("_Color")
        if c is not None:
            gl["pbrMetallicRoughness"]["baseColorFactor"] = [c.r, c.g, c.b, 1.0]
        cutout = "cutout" in shader
        if ATLAS_SHADER in shader:
            gl["extras"] = {"acAtlas": True}  # the viewer patches its shader to sample the tile (Viewport.tsx)
            gl["extensions"] = {"KHR_materials_unlit": {}}
        if cutout:
            gl["alphaMode"], gl["alphaCutoff"] = "MASK", float(floats.get("_Cutoff", 0.5))
        name = "_MainTex" if "_MainTex" in envs else _main_splat(envs) if "_Control" in envs else None
        env = envs.get(name) if name else None
        if env is not None and env.m_Texture.m_PathID:
            try:
                tex = self._texture(env.m_Texture.read(), cutout)
            except Exception as e:
                print(f"  texture of {mat.m_Name} skipped: {e}", file=sys.stderr)
            else:
                sx, sy, ox, oy = env.m_Scale.x, env.m_Scale.y, env.m_Offset.x, env.m_Offset.y
                info = {"index": tex}
                if (sx, sy, ox, oy) != (1, 1, 0, 0):
                    # glTF v runs top-down: Unity's uv*scale+offset becomes this on the flipped v
                    info["extensions"] = {"KHR_texture_transform": {"scale": [sx, sy], "offset": [ox, 1 - sy - oy]}}
                gl["pbrMetallicRoughness"]["baseColorTexture"] = info
        tint = self._tint(shader, envs, colors)
        if tint:
            gl.setdefault("extras", {})["acTint"] = tint  # the viewer applies it (Viewport.tsx useCharacterTint)
        return gl

    def _tint(self, shader, envs, colors):
        """Character shaders (*2Col) tint the texture: rgb *= mix(1, _Color0, mask.r) * mix(1, _Color1, mask.g)."""
        mask = envs.get("_MaskTex")
        if "2col" not in shader or mask is None or not mask.m_Texture.m_PathID:
            return None
        try:
            index = self._texture(mask.m_Texture.read(), True)  # PNG: mask values must stay exact
        except Exception:
            return None
        rgb = lambda c: [c.r, c.g, c.b] if c is not None else [1.0, 1.0, 1.0]
        return {"mask": index, "color0": rgb(colors.get("_Color0")), "color1": rgb(colors.get("_Color1"))}

    def _texture(self, tex, alpha):
        key = (_key(tex), alpha)
        if key not in self.by_tex:
            img = tex.image
            img.thumbnail((MAX_TEXTURE, MAX_TEXTURE))
            buf = io.BytesIO()
            if alpha:
                img.convert("RGBA").save(buf, "PNG", optimize=True)
                mime = "image/png"
            else:
                img.convert("RGB").save(buf, "JPEG", quality=85)
                mime = "image/jpeg"
            self.images.append({"bufferView": self.add_view(np.frombuffer(buf.getvalue(), np.uint8), None), "mimeType": mime})
            self.textures.append({"source": len(self.images) - 1, "sampler": 0})
            self.by_tex[key] = len(self.textures) - 1
        return self.by_tex[key]


def _main_splat(envs):
    """Terrain (4Splat) blends four tiled textures by a control map; show the one covering most of it."""
    try:
        weights = np.asarray(envs["_Control"].m_Texture.read().image.convert("RGBA"), np.float32).mean((0, 1))
        return f"_Splat{int(weights.argmax())}"
    except Exception:
        return "_Splat0"


def write_glb(path, meshes):
    """glTF 2.0 binary: one node per mesh, one primitive per material, positions/uvs + uint32 indices,
    textures embedded."""
    bin_chunks, views, accessors, gl_meshes, nodes = [], [], [], [], []
    offset = 0

    def add(data, target):
        nonlocal offset
        raw = data.tobytes()
        pad = (-len(raw)) % 4
        bin_chunks.append(raw + b"\0" * pad)
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target:
            view["target"] = target
        views.append(view)
        offset += len(raw) + pad
        return len(views) - 1

    def accessor(data, kind, **extra):
        accessors.append({"bufferView": add(np.ascontiguousarray(data), 34962), "componentType": 5126,
                          "count": len(data), "type": kind, **extra})
        return len(accessors) - 1

    mats = Materials(add)
    flip = np.array([1, 1, -1], np.float32)  # Unity -> glTF handedness
    for name, v, uv, atlas, parts, *bg in meshes:
        g = (v * flip).astype(np.float32)
        attrs = {"POSITION": accessor(g, "VEC3", min=g.min(0).tolist(), max=g.max(0).tolist())}
        if uv is not None:
            attrs["TEXCOORD_0"] = accessor(np.c_[uv[:, 0], 1 - uv[:, 1]].astype(np.float32), "VEC2")
        if atlas is not None:
            attrs["_ATLAS"] = accessor(atlas, "VEC4")
        prims = []
        for mat, f in parts:
            tri = f[:, [0, 2, 1]]  # mirroring flips winding back
            iv = add(np.ascontiguousarray(tri, np.uint32).ravel(), 34963)
            accessors.append({"bufferView": iv, "componentType": 5125, "count": tri.size, "type": "SCALAR"})
            prims.append({"attributes": attrs, "indices": len(accessors) - 1, "material": mats.index(mat)})
        gl_meshes.append({"name": name, "primitives": prims})
        nodes.append({"mesh": len(gl_meshes) - 1, **({"extras": {"acBackground": True}} if bg and bg[0] else {})})

    doc = {"asset": {"version": "2.0", "generator": "MissionForge ac-world extract.py"},
           "extensionsUsed": ["KHR_texture_transform", "KHR_materials_unlit"],
           "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": gl_meshes,
           "materials": mats.materials, "textures": mats.textures, "images": mats.images,
           "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
           "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": offset}]}
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    body = b"".join(bin_chunks)
    with open(path + ".tmp", "wb") as out:
        out.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(body)))
        out.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        out.write(struct.pack("<II", len(body), 0x004E4942) + body)
    os.replace(path + ".tmp", path)


# Mission character (adapters/ac-identity CHARACTERS) -> the game's body model plus the "universal" head the game puts
# on bodies at runtime. The game's own mapping is server-side; these follow the names.
MALE_HEAD, FEMALE_HEAD = "crowd/crowd_universal_male_head/", "crowd/crowd_universal_female_head/"
CHARACTER_MODELS = {
    "captain": ("enemy/enemy_guard_captain/", MALE_HEAD),
    "guard": ("enemy/enemy_militia/", MALE_HEAD),
    "crossbow": ("enemy/enemy_crossbowman/", MALE_HEAD),
    "brute": ("enemy/enemy_brute/", MALE_HEAD),
    "civilian_male": ("crowd/crowd_civilian_male_01/", MALE_HEAD),
    "civilian_female": ("crowd/crowd_civilian_female_01/", FEMALE_HEAD),
    "doctor": ("special_npc/special_npc_doctor/", MALE_HEAD),
    "courtesan": ("special_npc/special_npc_prostitute/", FEMALE_HEAD),
    "player": ("special_npc/special_npc_assassin_beginner/", MALE_HEAD),
}


def find_models(cache_dir):
    """Character model prefab per folder in CHARACTER_MODELS: {folder: GameObject}. Skips the big scene bundles."""
    wanted = {f for pair in CHARACTER_MODELS.values() for f in pair if f}
    found = {}
    for f in sorted(os.listdir(cache_dir)):
        p = os.path.join(cache_dir, f)
        if not os.path.isfile(p) or os.path.getsize(p) >= MIN_BUNDLE_BYTES * 8:
            continue
        try:
            env = UnityPy.load(p)
        except Exception:
            continue
        for k, ptr in env.container.items():
            for folder in wanted - set(found):
                if f"/character/{folder}" in k and k.endswith(".fbx"):
                    try:
                        found[folder] = ptr.read()
                    except Exception:
                        pass
    return found


def model_meshes(root):
    """LOD0 meshes of a character prefab in its own space, standing upright (y up, feet at 0), as write_glb input.
    Bind pose: the game animates them; the export is the T-pose the model was skinned in."""
    out, wcache = [], {}

    def walk(go):
        comps = _components(go)
        smr = comps.get("SkinnedMeshRenderer")
        if smr is not None and smr.m_Mesh.m_PathID:
            mesh = smr.m_Mesh.read()
            if not LOD_NAME.match(mesh.m_Name).group(2) or mesh.m_Name.endswith("_LOD0"):
                v, uv, groups = obj_to_arrays(mesh.export())
                mats = list(smr.m_Materials)
                parts = []
                for k, f in groups.items():
                    if not len(f):
                        continue
                    try:
                        mat = mats[min(k or 0, len(mats) - 1)].read()
                    except Exception:
                        mat = None
                    parts.append((mat, f))
                if parts:
                    out.append((mesh.m_Name, v, uv, None, parts))
        for child in comps["Transform"].m_Children:
            walk(child.read().m_GameObject.read())

    walk(root)
    return [(n, upright(v), uv, a, parts) for n, v, uv, a, parts in out]


def on_feet(meshes):
    """Body and head share the character's space: lift both by the body's lowest point."""
    floor = min(v[:, 1].min() for _, v, *_ in meshes)
    return [(n, v - np.float32([0, floor, 0]), *rest) for n, v, *rest in meshes]


def upright(v):
    """Some character meshes are stored z-up (3ds Max export, rotated by their prefab); stand them on y.
    Decided on the extent: a body is taller than deep, a head sits high above 0 on its long axis."""
    lo, hi = v.min(0), v.max(0)
    if max(abs(lo[2]), abs(hi[2])) > max(abs(lo[1]), abs(hi[1])) * 1.5:
        v = np.c_[v[:, 0], v[:, 2], -v[:, 1]]
    return v.astype(np.float32)


def find_scenes(cache_dir):
    found = {}
    for f in sorted(os.listdir(cache_dir)):
        p = os.path.join(cache_dir, f)
        if not os.path.isfile(p) or os.path.getsize(p) < MIN_BUNDLE_BYTES:
            continue
        try:
            env = UnityPy.load(p)
        except Exception:
            continue
        for k in env.container.keys():
            if k.endswith(".unity"):
                found[os.path.basename(k)[:-6]] = env
    return found


def self_test():
    # Quaternion: 90° about Y maps +Z to +X (Unity yaw convention used by missions).
    class Q: x, y, z, w = 0.0, np.sqrt(0.5), 0.0, np.sqrt(0.5)
    assert np.allclose(quat_matrix(Q) @ [0, 0, 1], [1, 0, 0], atol=1e-9)
    # OBJ parse undoes UnityPy's x mirror and fans quads.
    v, uv, g = obj_to_arrays("v -1 2 3\nv 0 0 0\nv 1 0 0\nv 1 1 0\nf 1/1/1 2/2/2 3/3/3 4/4/4\n")
    assert v[0].tolist() == [1, 2, 3] and g[None].tolist() == [[0, 1, 2], [0, 2, 3]] and uv is None
    v, uv, g = obj_to_arrays("v -1 0 0\nvt 0.25 0.5\n")
    assert uv.tolist() == [[0.25, 0.5]]
    # Sub-mesh filter keeps only faces in the listed "g name_<i>" groups.
    obj = "v 0 0 0\nv 1 0 0\nv 0 1 0\ng M\ng M_0\nf 1 2 3\ng M_1\nf 3 2 1\n"
    assert {k: f.tolist() for k, f in obj_to_arrays(obj, {1})[2].items()} == {1: [[2, 1, 0]]}
    # A written glb parses back: header, JSON chunk, one textured-less primitive.
    import tempfile
    tri = np.array([[0, 1, 2]], np.uint32)
    with tempfile.TemporaryDirectory() as d:
        write_glb(os.path.join(d, "t.glb"), [("m", v, None, None, [(None, tri)])])
        raw = open(os.path.join(d, "t.glb"), "rb").read()
    magic, ver, length = struct.unpack("<III", raw[:12])
    doc = json.loads(raw[20:20 + struct.unpack("<I", raw[12:16])[0]])
    assert (magic, ver, length) == (0x46546C67, 2, len(raw)) and doc["meshes"][0]["primitives"][0]["material"] == 0
    # Atlas tile from vertex colour, as the game's vertex shader does.
    r = colors_to_rects(np.array([[128, 64, 64, 128]], np.float32))[0]
    assert np.allclose(r, [128 / 255 * 0.9960938, 64 / 255 * 0.9960938,
                           192 / 255 * 0.9960938 + 0.00390625, 192 / 255 * 0.9960938 + 0.00390625])
    assert lod_key("Tree.0x1f") == ("Tree", -1) and lod_key("Tree.0x20_LOD") == ("Tree", 99)
    assert lod_key("Wall_LOD2") == ("Wall", 2) and lod_key("Basilica_LOD1_Floor") == ("Basilica_LOD1_Floor", -1)
    assert best_lods(["Wall_LOD1", "Wall_LOD2", "Tree.0x1", "Tree.0x2_LOD"]) == {"Wall": 1, "Tree": -1}
    # Character meshes stored z-up stand on y with feet at 0.
    up = on_feet([("b", upright(np.array([[0, 0, 0.1], [0.5, 0.2, 1.8], [-0.5, -0.2, 0.9]], np.float32)))])[0][1]
    assert np.allclose(np.ptp(up, 0), [1.0, 1.7, 0.4]) and up[:, 1].min() == 0
    head = upright(np.array([[0, -0.1, 1.4], [0.1, 0.1, 1.8]], np.float32))  # z-up head stays at head height
    assert np.allclose(head[:, 1], [1.4, 1.8])
    print("self-test ok")


def main():
    if "--self-test" in sys.argv:
        return self_test()
    cache_dir, out_dir = sys.argv[1], sys.argv[2]
    only = None
    if "--only" in sys.argv:
        only = set(sys.argv[sys.argv.index("--only") + 1].split(","))
    os.makedirs(out_dir, exist_ok=True)
    scenes = find_scenes(cache_dir)
    if not scenes:
        sys.exit(f"No scene bundles found in {cache_dir}")
    index = {}
    for name, env in sorted(scenes.items()):
        if only and name not in only:
            continue
        meshes = list(scene_geometry(env))
        write_glb(os.path.join(out_dir, f"{name}.glb"), meshes)
        tris = sum(len(f) for m in meshes for _, f in m[4])
        index[name] = {"meshes": len(meshes), "triangles": tris}
        size = os.path.getsize(os.path.join(out_dir, f"{name}.glb")) / 1e6
        print(f"{name}: {len(meshes)} meshes, {tris} triangles, {size:.1f} MB")
    models = find_models(cache_dir)
    for character, (body, head) in CHARACTER_MODELS.items():
        if body not in models:
            print(f"Character {character}: model not found", file=sys.stderr)
            continue
        meshes = on_feet(model_meshes(models[body]) + (model_meshes(models[head])[:1] if head in models else []))
        write_glb(os.path.join(out_dir, f"Character_{character}.glb"), meshes)
        print(f"Character {character}: {sum(len(f) for *_, parts in meshes for _, f in parts)} triangles")
    with open(os.path.join(out_dir, "index.json"), "w") as fh:
        json.dump(index, fh, indent=1, sort_keys=True)


if __name__ == "__main__":
    main()
