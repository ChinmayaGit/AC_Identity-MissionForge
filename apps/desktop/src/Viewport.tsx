import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, Line, OrbitControls, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Entity, Mission, Vec3 } from "@missionforge/mission-format";
import {
  ADAPTER_ID, acRoles, ASSET_LABELS, findStart, propOf, UNITY_SCENE, yawDegrees, type AcOptions, type AcRole, type Spawnable,
  type PathStick, type RestrictedZone, type StartPoint,
} from "@missionforge/ac-identity-adapter";
import { api } from "./api";
import { groundIndex, settle, type Ground } from "./ground";

/** Mission positions are Unity world space (left-handed); the view and the extracted .glb negate z (ADR-009). */
const toView = ([x, y, z]: Vec3): Vec3 => [x, y, -z];
const fromView = (v: THREE.Vector3): Vec3 => [round(v.x), round(v.y), round(-v.z)];
const round = (n: number) => Math.round(n * 100) / 100;
/** Unity yaw (0 = +Z, 90 = +X) as a three.js rotation about Y, for an object whose forward is local +Z. */
const viewYaw = (deg: number) => Math.PI - (deg * Math.PI) / 180;

/** What the next click in the world puts down (Assets → Place, Inspector → Place by clicking). */
export type Placing = { what: "start" } | { what: "area" } | { what: "entity"; id: string } | { what: "spawn"; character: Spawnable }
  | { what: "zone"; id: string } | { what: "path"; id: string };
export type RouteKey = "restrictedAreas" | "paths";
/** Selection key of a restricted zone or path stick ("zone:<id>"), or of one of its points ("zone:<id>:<index>"). */
export function routeSelection(sel: string | null): { key: RouteKey; id: string; point?: number } | null {
  const m = sel?.match(/^(zone|path):(.+?)(?::(\d+))?$/);
  return m ? { key: m[1] === "zone" ? "restrictedAreas" : "paths", id: m[2]!, ...(m[3] ? { point: Number(m[3]) } : {}) } : null;
}
type GizmoMode = "translate" | "rotate";
/** Gizmo rotation about y back to Unity facing degrees (inverse of viewYaw), in -179..180. */
const unityYaw = (rotY: number) => { const d = Math.round(((Math.PI - rotY) * 180) / Math.PI) % 360; return d > 180 ? d - 360 : d <= -180 ? d + 360 : d; };
type StartPatch = Partial<Omit<StartPoint, "name">>;
const START_ID = "@start", AREA_ID = "@area"; // selection keys of the start ring and target area handle

const ROLE_COLOR: Record<AcRole | "player" | "other", string> = {
  target: "#e5534b", suspect: "#e5534b", guard: "#e3a33b", prisoner: "#3fae6a", informant: "#3fae6a",
  civilian: "#5b9bd5", player: "#f4f4f4", other: "#a0a0a0",
};

// One load per scene per session; a failed load is forgotten so a later extraction can be retried.
const worlds = new Map<string, Promise<THREE.Group>>();
/** The game's Tex2DBias shaders pack many textures in one atlas: each vertex carries its tile rect
 * (extract.py atlas_rects, Unity uv space) and the uv repeats inside that tile. */
function useAtlasTile(m: THREE.Material) {
  if (m.userData.atlasPatched) return;
  m.userData.atlasPatched = true;
  m.customProgramCacheKey = () => "acAtlas";
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("void main() {", "attribute vec4 _atlas;\nvarying vec4 vAtlas;\nvoid main() {\n\tvAtlas = _atlas;");
    sh.fragmentShader = sh.fragmentShader
      .replace("void main() {", "varying vec4 vAtlas;\nvoid main() {")
      .replace("#include <map_fragment>", `#ifdef USE_MAP
        vec2 acTile = mix(vAtlas.xy, vAtlas.zw, fract(vec2(vMapUv.x, 1.0 - vMapUv.y)));
        vec2 acSize = vAtlas.zw - vAtlas.xy; // gradients of the unwrapped uv: no mip seam at tile edges
        diffuseColor *= textureGrad(map, vec2(acTile.x, 1.0 - acTile.y), dFdx(vMapUv) * acSize, dFdy(vMapUv) * acSize);
      #endif`);
  };
  m.needsUpdate = true;
}

/** The game's character shaders (CharacterBody2Col) tint the texture by a mask (extract.py Materials._tint). */
type AcTint = { mask: number; color0: [number, number, number]; color1: [number, number, number] };
function useCharacterTint(m: THREE.Material, mask: THREE.Texture, tint: AcTint) {
  // the game works in gamma space; three multiplies in linear, so convert the colours the same way the textures are
  const color0 = new THREE.Color().setRGB(...tint.color0, THREE.SRGBColorSpace);
  const color1 = new THREE.Color().setRGB(...tint.color1, THREE.SRGBColorSpace);
  m.customProgramCacheKey = () => "acTint";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { acMask: { value: mask }, acColor0: { value: color0 }, acColor1: { value: color1 } });
    sh.fragmentShader = sh.fragmentShader
      .replace("void main() {", "uniform sampler2D acMask;\nuniform vec3 acColor0;\nuniform vec3 acColor1;\nvoid main() {")
      .replace("#include <map_fragment>", `#include <map_fragment>
      #ifdef USE_MAP
        vec4 acM = texture2D(acMask, vMapUv);
        diffuseColor.rgb *= mix(vec3(1.0), acColor0, acM.r) * mix(vec3(1.0), acColor1, acM.g);
      #endif`);
  };
  m.needsUpdate = true;
}

/** Clears the depth buffer between the skyline (renderOrder -2) and everything else, as the game's two cameras do. */
function depthClear() {
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.onBeforeRender = (renderer) => renderer.clearDepth();
  mesh.raycast = () => {};
  return mesh;
}

/** The first solid surface of the world under a screen point (skyline and see-through leaves are skipped). Brute force
 * over every triangle: fine for one click, too slow for hover. */
function pickWorld(world: THREE.Object3D, raycaster: THREE.Raycaster): THREE.Vector3 | null {
  const hits: THREE.Intersection[] = [];
  world.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.background) return;
    if ((o.material as THREE.Material).alphaTest > 0) return;
    THREE.Mesh.prototype.raycast.call(o, raycaster, hits);
  });
  hits.sort((a, b) => a.distance - b.distance);
  return hits[0]?.point ?? null;
}

function loadWorld(scene: string): Promise<THREE.Group> {
  let p = worlds.get(scene);
  if (!p) {
    p = api.worldFile(scene).then((buf) => new Promise<THREE.Group>((resolve, reject) => {
      new GLTFLoader().parse(buf, "", (gltf) => {
        const pending: Promise<void>[] = [];
        let background = false;
        gltf.scene.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            const m = o.material as THREE.Material;
            // the skyline (extract.py _background) is drawn first; the depth is then cleared and the world drawn over it
            if (o.parent?.userData.acBackground || o.userData.acBackground) { o.renderOrder = -2; o.userData.background = background = true; }
            if (m.userData.acAtlas && o.geometry.getAttribute("_atlas")) useAtlasTile(m);
            const tint = m.userData.acTint as AcTint | undefined;
            if (tint && !m.userData.tintPatched) {
              m.userData.tintPatched = true;
              pending.push(gltf.parser.getDependency("texture", tint.mask).then((mask: THREE.Texture) => useCharacterTint(m, mask, tint)));
            }
            o.raycast = () => {}; // ~350k triangles: never pick the world, only mission objects
          }
        });
        if (background) gltf.scene.add(depthClear());
        Promise.all(pending).then(() => resolve(gltf.scene), reject);
      }, reject);
    }));
    p.catch(() => worlds.delete(scene));
    worlds.set(scene, p);
  }
  return p;
}

// Built once per world: the same solid surfaces pickWorld uses, as world-space triangles.
const grounds = new WeakMap<THREE.Object3D, Ground>();
function groundOf(world: THREE.Object3D): Ground {
  let g = grounds.get(world);
  if (g) return g;
  world.updateMatrixWorld(true);
  const tris: Float32Array[] = [];
  const v = new THREE.Vector3();
  world.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.background || (o.material as THREE.Material).alphaTest > 0) return;
    const pos = o.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!pos) return;
    const index = o.geometry.getIndex();
    const n = index ? index.count : pos.count;
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    tris.push(out);
  });
  grounds.set(world, (g = groundIndex(tris)));
  return g;
}

type WorldState = { status: "none" } | { status: "loading" } | { status: "ready"; group: THREE.Group } | { status: "error"; message: string };

export function Viewport({ mission, selected, onSelect, onMove, onRotate, onLoadWorld, placing, onPick, onStartChange, onRoutePoint }: {
  mission?: Mission; selected: string | null; onSelect: (id: string | null) => void; onMove: (id: string, p: Vec3) => void;
  onRotate: (id: string, deg: number) => void;
  onLoadWorld: () => void; placing: Placing | null; onPick: (p: Vec3) => void; onStartChange: (patch: StartPatch) => void;
  onRoutePoint: (key: RouteKey, id: string, index: number, p: Vec3) => void;
}) {
  const [mode, setMode] = useState<GizmoMode>("translate");
  useEffect(() => { // G = move, R = rotate (not while typing)
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof HTMLElement && e.target.closest("input, select, textarea"))) return;
      if (e.key === "r" || e.key === "R") setMode("rotate");
      if (e.key === "g" || e.key === "G") setMode("translate");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const isAc = mission?.game.adapterId === ADAPTER_ID;
  const opts = (mission?.game.options ?? {}) as Partial<AcOptions>;
  const { scene, start } = isAc ? findStart(opts) : { scene: undefined, start: undefined };
  const unityScene = scene ? UNITY_SCENE[`${scene.region}|${scene.mood}`] : undefined;
  const [world, setWorld] = useState<WorldState>({ status: "none" });

  useEffect(() => {
    if (!unityScene) { setWorld({ status: "none" }); return; }
    let live = true;
    setWorld({ status: "loading" });
    loadWorld(unityScene).then(
      (group) => live && setWorld({ status: "ready", group }),
      (e) => live && setWorld({ status: "error", message: typeof e === "string" ? e : String(e) }),
    );
    return () => { live = false; };
  }, [unityScene]);

  const roles = useMemo(() => (mission && isAc ? acRoles(mission) : {}), [mission, isAc]);
  const focus: Vec3 = start ? [start.spawn[0], start.spawn[1], start.spawn[2]] : mission?.entities[0]?.transform.position ?? [0, 0, 0];
  const focusKey = `${mission?.id}|${unityScene}|${start?.name === "Custom" ? "" : start?.name}`; // a dragged custom start doesn't jump the camera
  const lastDragEnd = useRef(0);

  // People a little above or below a floor (stairs, kerbs, a hand-typed y) land on it; the rest get a warning.
  const ground = world.status === "ready" ? groundOf(world.group) : null;
  const onGround = (p: Vec3): Vec3 => (ground ? [p[0], settle(ground, p).y, p[2]] : p);
  const heights = useMemo(() => {
    if (!ground || !mission) return [];
    const list = mission.entities.filter((e) => !(start && e.kind === "player")) // the player stands on the start
      .map((e) => ({ id: e.id, label: e.name ? `${e.name} (${e.id})` : e.id, p: e.transform.position, s: settle(ground, e.transform.position) }));
    if (start) {
      const p: Vec3 = [start.spawn[0], start.spawn[1], start.spawn[2]];
      list.unshift({ id: START_ID, label: "Start", p, s: settle(ground, p) });
    }
    return list;
  }, [ground, mission, start]);
  const problems = heights.filter((h) => h.s.problem);
  const fixable = heights.filter((h) => Math.abs(h.s.y - h.p[1]) > 0.05); // a few cm is not worth a warning
  const fixHeights = () => {
    for (const h of fixable) {
      if (h.id === START_ID) onStartChange({ spawn: [h.p[0], h.s.y, h.p[2], start!.spawn[3]] });
      else onMove(h.id, [h.p[0], h.s.y, h.p[2]]);
    }
  };

  return (
    <div className="viewport-3d">
      <ViewErrorBoundary>
        <Canvas
          className={placing ? "placing" : undefined}
          frameloop="demand"
          camera={{ fov: 50, near: 0.1, far: 3000, position: [0, 20, 20] }}
          onPointerMissed={() => { if (Date.now() - lastDragEnd.current > 250) onSelect(null); }}
        >
          <color attach="background" args={["#1b1f27"]} />
          <hemisphereLight args={["#dfe8ff", "#3a3226", 1.1]} />
          <directionalLight position={[60, 120, 40]} intensity={1.6} />
          <CameraRig focus={toView(focus)} focusKey={focusKey} />
          <KeyFly />
          {world.status === "ready" && placing && (
            <WorldPicker world={world.group} onPick={(p) => { lastDragEnd.current = Date.now(); onPick(onGround(p)); }} />
          )}
          <Grid infiniteGrid cellSize={1} sectionSize={10} fadeDistance={160} position={[0, (start?.y ?? 0) - 0.01, 0]}
            cellColor="#3a4150" sectionColor="#58627a" />
          {world.status === "ready" && <primitive object={world.group} />}
          {start && (
            <StartArea start={start} selected={selected} onSelect={onSelect} mode={mode}
              onRotated={(deg) => { lastDragEnd.current = Date.now(); onRotate(START_ID, deg); }}
              onChange={(patch) => {
                lastDragEnd.current = Date.now();
                if (patch.spawn) { const [x, y, z] = onGround([patch.spawn[0], patch.spawn[1], patch.spawn[2]]); patch = { ...patch, spawn: [x, y, z, patch.spawn[3]] }; }
                if (patch.area && patch.y !== undefined) patch = { ...patch, y: onGround([(patch.area.x[0] + patch.area.x[1]) / 2, patch.y, (patch.area.z[0] + patch.area.z[1]) / 2])[1] };
                onStartChange(patch);
              }} />
          )}
          {(opts.restrictedAreas ?? []).map((z) => (
            <Route key={`zone:${z.id}`} kind="zone" route={z} selected={selected}
              label={`Restricted: ${z.name}`} onSelect={onSelect}
              onMoved={(i, p) => { lastDragEnd.current = Date.now(); onRoutePoint("restrictedAreas", z.id, i, p); }} />
          ))}
          {(opts.paths ?? []).map((r) => (
            <Route key={`path:${r.id}`} kind="path" route={r} selected={selected}
              label={`Path: ${r.name}${r.attachedTo ? ` → ${mission?.entities.find((e) => e.id === r.attachedTo)?.name ?? r.attachedTo}` : ""}`}
              onSelect={onSelect}
              onMoved={(i, p) => { lastDragEnd.current = Date.now(); onRoutePoint("paths", r.id, i, onGround(p)); }} />
          ))}
          {mission?.entities.map((e, i) => (
            // keyed by index: renaming an entity must not remount its marker
            <EntityMarker key={i} entity={e} selected={e.id === selected} mode={mode}
              onRotated={(deg) => { lastDragEnd.current = Date.now(); onRotate(e.id, deg); }}
              color={ROLE_COLOR[e.kind === "player" ? "player" : roles[e.id] ?? "other"]}
              label={`${e.name ?? e.id}${roles[e.id] ? ` · ${roles[e.id]}` : ""}`}
              onSelect={() => onSelect(e.id)}
              onMoved={(p) => { lastDragEnd.current = Date.now(); onMove(e.id, onGround(p)); }} />
          ))}
        </Canvas>
      </ViewErrorBoundary>
      <div className="viewport-overlay" aria-live="polite">
        <strong>{scene ? `${scene.label}${start ? ` · ${start.name}` : ""}` : mission ? "No AC Identity scene" : "No mission selected"}</strong>
        <span>
          {world.status === "loading" && "Loading world…"}
          {world.status === "error" && world.message}
          {world.status === "none" && (mission && !isAc ? "Only AC Identity missions have a world to show." : "")}
        </span>
        {!isAc && <button className="primary viewport-cta" onClick={onLoadWorld}>Load an AC Identity world (adds a mission)</button>}
        {placing && (
          <span className="placing-hint" role="status">
            {placing.what === "spawn"
              ? `Click anywhere to spawn a ${ASSET_LABELS[placing.character]} (roofs too, benches, the ground) · each click adds one · Esc stops`
              : placing.what === "zone" ? "Click the corners of the restricted zone in order (ground or roofs: it covers ground to sky) · Enter or Esc when done"
              : placing.what === "path" ? "Click the points of the path stick in walking order · Enter or Esc when done"
              : `Click in the world to place ${placing.what === "start" ? "the start" : placing.what === "area" ? "the target area" : placing.id} (roofs too) · Esc cancels`}
          </span>
        )}
        {(problems.length > 0 || fixable.length > 0) && (
          <div className="height-warnings" role="alert">
            {problems.map((h) => (
              <button key={h.id} className="link" onClick={() => onSelect(h.id)}>⚠ {h.label}: {h.s.problem}</button>
            ))}
            {fixable.length > 0 && (
              <button onClick={fixHeights}>Fix heights ({fixable.length} within {"\u00b1"}1.5 m of a floor)</button>
            )}
          </div>
        )}
        <span className="muted small">W A S D: move · Q / E: down / up · Shift: faster · drag: orbit · right-drag: pan · scroll: zoom</span>
        <span className="muted small">Click a person, the Start ring or the area's ◆ to select; drag the arrows (green = up) to move</span>
        <div className="gizmo-modes" role="group" aria-label="Gizmo">
          <button aria-pressed={mode === "translate"} onClick={() => setMode("translate")}>Move (G)</button>
          <button aria-pressed={mode === "rotate"} onClick={() => setMode("rotate")}>Rotate (R)</button>
        </div>
      </div>
    </div>
  );
}

function CameraRig({ focus, focusKey }: { focus: Vec3; focusKey: string }) {
  const { camera, controls, invalidate } = useThree();
  useEffect(() => {
    const [x, y, z] = focus;
    camera.position.set(x, y + 26, z + 16); // steep and high: most roofs are below ~27 m
    const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
    c?.target?.set(x, y, z);
    c?.update?.();
    camera.lookAt(x, y, z);
    invalidate();
  }, [focusKey, controls]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stay above the horizon: below the ground the world is all back faces.
  return <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI / 2 - 0.05} />;
}

/** W A S D fly over the map (camera and orbit centre together), Q / E down / up, Shift faster. Ignored while typing. */
function KeyFly() {
  const { camera, controls, invalidate } = useThree();
  const keys = useRef(new Set<string>());
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && !!e.target.closest("input, select, textarea, [contenteditable]");
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") keys.current.add("shift");
      const k = e.key.toLowerCase();
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !"wasdqe".includes(k) || k.length !== 1) return;
      keys.current.add(k);
      e.preventDefault();
      invalidate();
    };
    const up = (e: KeyboardEvent) => { keys.current.delete(e.key === "Shift" ? "shift" : e.key.toLowerCase()); };
    const clear = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", clear); };
  }, [invalidate]);
  useFrame((_, dt) => {
    const k = keys.current;
    const move = new THREE.Vector3();
    const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));
    if (k.has("w")) move.add(forward);
    if (k.has("s")) move.sub(forward);
    if (k.has("d")) move.add(right);
    if (k.has("a")) move.sub(right);
    if (k.has("e")) move.y += 1;
    if (k.has("q")) move.y -= 1;
    if (move.lengthSq() === 0) return;
    move.normalize().multiplyScalar((k.has("shift") ? 60 : 18) * Math.min(dt, 0.1)); // metres per second
    camera.position.add(move);
    const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
    c?.target?.add(move);
    c?.update?.();
    invalidate(); // keep frames coming while a key is held (frameloop="demand")
  });
  return null;
}

/** While placing: a click (not a drag) on the world reports the surface point, in mission (Unity) coordinates. */
function WorldPicker({ world, onPick }: { world: THREE.Object3D; onPick: (p: Vec3) => void }) {
  const { gl, camera } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = el.getBoundingClientRect();
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = pickWorld(world, raycaster);
      if (hit) onPick(fromView(hit));
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    return () => { el.removeEventListener("pointerdown", onDown); el.removeEventListener("pointerup", onUp); };
  }, [gl, camera, world, onPick]);
  return null;
}

/** The start ring and the target area; click the ring or the area's ◆ handle, then drag the arrows to move them. */
function StartArea({ start, selected, onSelect, onChange, mode, onRotated }: {
  start: StartPoint; selected: string | null; onSelect: (id: string | null) => void; onChange: (patch: StartPatch) => void;
  mode: GizmoMode; onRotated: (deg: number) => void;
}) {
  const [x0, x1] = start.area.x;
  const [z0, z1] = start.area.z;
  const y = start.y + 0.03;
  const corners: Vec3[] = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, y, z0]].map((p) => toView(p as Vec3));
  const spawn = toView([start.spawn[0], start.spawn[1], start.spawn[2]]);
  const centre = toView([(x0 + x1) / 2, start.y, (z0 + z1) / 2]);
  const [ring, setRing] = useState<THREE.Group | null>(null);
  const [handle, setHandle] = useState<THREE.Group | null>(null);
  const pointer = {
    onPointerOver: () => { document.body.style.cursor = "pointer"; },
    onPointerOut: () => { document.body.style.cursor = ""; },
  };
  return (
    <group>
      <mesh position={[centre[0], y, centre[2]]} rotation-x={-Math.PI / 2} raycast={() => {}}>
        <planeGeometry args={[x1 - x0, z1 - z0]} />
        <meshBasicMaterial color="#3fae6a" transparent opacity={0.16} depthWrite={false} depthTest={false} side={THREE.DoubleSide} />
      </mesh>
      <Line points={corners} color="#3fae6a" lineWidth={2} depthTest={false} renderOrder={5} />
      <group ref={setHandle} position={centre} {...pointer} onClick={(e) => { e.stopPropagation(); onSelect(AREA_ID); }}>
        <mesh position={[0, 0.5, 0]} renderOrder={6}>
          <octahedronGeometry args={[selected === AREA_ID ? 0.55 : 0.4]} />
          <meshBasicMaterial color="#3fae6a" depthTest={false} transparent />
        </mesh>
        <Label text="Target area" y={1.4} background="rgba(63,174,106,0.85)" />
      </group>
      <group ref={setRing} position={spawn} rotation-y={viewYaw(start.spawn[3])} {...pointer}
        onClick={(e) => { e.stopPropagation(); onSelect(START_ID); }}>
        <mesh position={[0, 0.05, 0]} rotation-x={-Math.PI / 2} renderOrder={6}>
          <ringGeometry args={[0.6, selected === START_ID ? 1.1 : 0.9, 32]} />
          <meshBasicMaterial color="#f4f4f4" side={THREE.DoubleSide} depthTest={false} transparent />
        </mesh>
        <Label text="Start" y={0.6} background="rgba(63,174,106,0.85)" />
      </group>
      {selected === START_ID && ring && (
        <TransformControls object={ring} mode={mode} showX={mode === "translate"} showZ={mode === "translate"} size={0.8}
          onMouseUp={() => {
            if (mode === "rotate") return onRotated(unityYaw(ring.rotation.y));
            const [sx, sy, sz] = fromView(ring.position);
            onChange({ spawn: [sx, sy, sz, start.spawn[3]] });
          }} />
      )}
      {selected === AREA_ID && handle && (
        <TransformControls object={handle} mode="translate" size={0.8}
          onMouseUp={() => {
            const [cx, cy, cz] = fromView(handle.position);
            const hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
            onChange({ area: { x: [round(cx - hx), round(cx + hx)], z: [round(cz - hz), round(cz + hz)] }, y: cy });
          }} />
      )}
    </group>
  );
}

/** The game's own model for a person: `Character_<id>.glb` from tools/ac-world (ADR-009); null until loaded or
 * when not extracted, so the capsule stays as the fallback. */
function useCharacterModel(entity: Entity): THREE.Object3D | null {
  const id = entity.kind === "player" ? "player" : entity.kind === "npc" && entity.assetId.startsWith("acid:") ? entity.assetId.slice(5) : undefined;
  const [model, setModel] = useState<{ id: string; obj: THREE.Object3D } | null>(null);
  useEffect(() => {
    if (!id || !/^[a-z_]+$/.test(id)) return;
    let live = true;
    // a clone per person; clones keep normal raycasting, so clicking the model selects the person
    loadWorld(`Character_${id}`).then((g) => live && setModel({ id, obj: g.clone() }), () => {});
    return () => { live = false; };
  }, [id]);
  return model && model.id === id ? model.obj : null;
}

function EntityMarker({ entity, color, label, selected, onSelect, onMoved, mode, onRotated }: {
  entity: Entity; color: string; label: string; selected: boolean; onSelect: () => void; onMoved: (p: Vec3) => void;
  mode: GizmoMode; onRotated: (deg: number) => void;
}) {
  const [group, setGroup] = useState<THREE.Group | null>(null);
  const person = entity.kind === "player" || entity.kind === "npc";
  const model = useCharacterModel(entity);
  const yaw = viewYaw(yawDegrees(entity.transform.rotation));
  return (
    <>
      <group ref={setGroup} position={toView(entity.transform.position)} rotation-y={yaw}
        onClick={(e) => { e.stopPropagation(); onSelect(); }}
        onPointerOver={() => { document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { document.body.style.cursor = ""; }}>
        {person && model ? (
          <>
            {/* the model faces glTF -z (Unity +z after the handedness flip); the group's forward is +z */}
            <primitive object={model} rotation-y={Math.PI} />
            {/* role ring at the feet, drawn over everything so people stay findable behind roofs */}
            <mesh rotation-x={-Math.PI / 2} position={[0, 0.05, 0]} renderOrder={5}>
              <ringGeometry args={[0.45, selected ? 0.75 : 0.6, 32]} />
              <meshBasicMaterial color={color} transparent opacity={0.85} depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
          </>
        ) : person ? (
          <>
            <mesh position={[0, 0.9, 0]}>
              <capsuleGeometry args={[0.35, 1.1, 4, 12]} />
              <meshStandardMaterial color={color} emissive={selected ? color : "#000"} emissiveIntensity={selected ? 0.5 : 0} />
            </mesh>
            {/* x-ray copy: people stay visible through roofs and arches (depth still shows where nothing is in the way) */}
            <mesh position={[0, 0.9, 0]} renderOrder={5}>
              <capsuleGeometry args={[0.35, 1.1, 4, 12]} />
              <meshBasicMaterial color={color} transparent opacity={0.35} depthTest={false} depthWrite={false} />
            </mesh>
            <mesh position={[0, 1.45, 0.42]} rotation-x={Math.PI / 2}>
              <coneGeometry args={[0.14, 0.35, 12]} />
              <meshStandardMaterial color="#111" />
            </mesh>
          </>
        ) : propOf(entity) ? (
          <PropModel selected={selected} />
        ) : (
          <mesh position={[0, 0.4, 0]}>
            {entity.kind === "marker" ? <octahedronGeometry args={[0.45]} /> : <boxGeometry args={[0.8, 0.8, 0.8]} />}
            <meshStandardMaterial color={entity.kind === "marker" ? "#f2cc60" : color} transparent={entity.kind === "zone"} opacity={entity.kind === "zone" ? 0.4 : 1} />
          </mesh>
        )}
        <Label text={label} y={2.3} background={selected ? "rgba(209,69,59,0.9)" : "rgba(0,0,0,0.6)"} />
      </group>
      {selected && group && (
        <TransformControls object={group} mode={mode} showX={mode === "translate"} showZ={mode === "translate"} size={0.8}
          onMouseUp={() => (mode === "rotate" ? onRotated(unityYaw(group.rotation.y)) : onMoved(fromView(group.position)))} />
      )}
    </>
  );
}

/** A chest (brown box), with an x-ray copy so it stays findable inside buildings. */
function PropModel({ selected }: { selected: boolean }) {
  const [size, y, color]: [[number, number, number], number, string] = [[0.9, 0.6, 0.6], 0.3, "#8a5a2b"];
  return (
    <>
      <mesh position={[0, y, 0]}>
        <boxGeometry args={size} />
        <meshStandardMaterial color={color} emissive={selected ? "#f2cc60" : "#000"} emissiveIntensity={selected ? 0.5 : 0} />
      </mesh>
      <mesh position={[0, y, 0]} renderOrder={5}>
        <boxGeometry args={size} />
        <meshBasicMaterial color="#f2cc60" transparent opacity={0.35} depthTest={false} depthWrite={false} />
      </mesh>
    </>
  );
}

/** A restricted zone (red, filled) or path stick (blue line, closed when it loops) with a handle per point. */
function Route({ kind, route, selected, label, onSelect, onMoved }: {
  kind: "zone" | "path"; route: RestrictedZone | PathStick; selected: string | null; label: string;
  onSelect: (id: string | null) => void; onMoved: (index: number, p: Vec3) => void;
}) {
  const key = `${kind}:${route.id}`;
  const color = kind === "zone" ? "#e5534b" : "#3bb3e3";
  const raw = route.points.map(toView);
  // A restricted zone is a column: the game tests only x / z (MissionArea corners are Vector2), so it covers every
  // floor and roof inside the outline. Drawn as a footprint on the lowest corner plus see-through walls.
  const base = raw.length ? Math.min(...raw.map((p) => p[1])) : 0;
  const top = raw.length ? Math.max(Math.max(...raw.map((p) => p[1])) + 4, base + 12) : 0;
  const pts = kind === "zone" ? raw.map(([x, , z]) => [x, base, z] as Vec3) : raw;
  const closed = kind === "zone" || (route as PathStick).loop;
  const active = selected === key || !!selected?.startsWith(`${key}:`);
  const fill = useMemo(() => {
    if (kind !== "zone" || pts.length < 3) return null;
    const n = pts.length;
    const faces = THREE.ShapeUtils.triangulateShape(pts.map(([x, , z]) => new THREE.Vector2(x, z)), []);
    const floor = new THREE.BufferGeometry();
    floor.setAttribute("position", new THREE.Float32BufferAttribute(pts.flatMap(([x, , z]) => [x, base + 0.05, z]), 3));
    floor.setIndex(faces.flat());
    // walls: corner i at the base (i) and at the top (n + i), one quad per edge
    const walls = new THREE.BufferGeometry();
    walls.setAttribute("position", new THREE.Float32BufferAttribute(
      [...pts.flatMap(([x, , z]) => [x, base, z]), ...pts.flatMap(([x, , z]) => [x, top, z])], 3));
    walls.setIndex(pts.flatMap((_, i) => { const j = (i + 1) % n; return [i, j, n + j, i, n + j, n + i]; }));
    return { floor, walls };
  }, [kind, JSON.stringify(pts), top]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { fill?.floor.dispose(); fill?.walls.dispose(); }, [fill]);
  if (!pts.length) return null;
  const y = pts.reduce((s, p) => s + p[1], 0) / pts.length + 0.05;
  const linePts = pts.map(([x, py, z]) => [x, py + 0.05, z] as Vec3);
  const anchor = kind === "zone" ? [pts.reduce((s, p) => s + p[0], 0) / pts.length, y, pts.reduce((s, p) => s + p[2], 0) / pts.length] as Vec3 : pts[0]!;
  const pointer = {
    onPointerOver: () => { document.body.style.cursor = "pointer"; },
    onPointerOut: () => { document.body.style.cursor = ""; },
  };
  return (
    <group>
      {fill && (
        <>
          <mesh geometry={fill.floor} raycast={() => {}} renderOrder={4}>
            <meshBasicMaterial color={color} transparent opacity={active ? 0.3 : 0.18} depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={fill.walls} raycast={() => {}} renderOrder={4}>
            <meshBasicMaterial color={color} transparent opacity={active ? 0.14 : 0.07} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <Line points={[...pts.map(([x, , z]) => [x, top, z] as Vec3), [pts[0]![0], top, pts[0]![2]]]} color={color}
            lineWidth={1} transparent opacity={0.6} renderOrder={5} />
        </>
      )}
      {pts.length > 1 && (
        <Line points={closed && pts.length > 2 ? [...linePts, linePts[0]!] : linePts} color={color} lineWidth={active ? 3 : 2}
          dashed={kind === "path"} dashSize={0.6} gapSize={0.3} depthTest={false} renderOrder={5} />
      )}
      <group position={anchor} {...pointer} onClick={(e) => { e.stopPropagation(); onSelect(key); }}>
        <mesh position={[0, 0.6, 0]} renderOrder={6}>
          <octahedronGeometry args={[selected === key ? 0.5 : 0.35]} />
          <meshBasicMaterial color={color} depthTest={false} transparent />
        </mesh>
        <Label text={label} y={1.5} background={kind === "zone" ? "rgba(229,83,75,0.85)" : "rgba(59,179,227,0.85)"} />
      </group>
      {pts.map((p, i) => (
        <RoutePoint key={i} position={p} color={color} index={i} pointKey={`${key}:${i}`} selected={selected}
          showIndex={kind === "path" && active} flat={kind === "zone"} onSelect={onSelect} onMoved={(v) => onMoved(i, v)} />
      ))}
    </group>
  );
}

function RoutePoint({ position, color, index, pointKey, selected, showIndex, flat, onSelect, onMoved }: {
  position: Vec3; color: string; index: number; pointKey: string; selected: string | null; showIndex: boolean; flat: boolean;
  onSelect: (id: string | null) => void; onMoved: (p: Vec3) => void;
}) {
  const [group, setGroup] = useState<THREE.Group | null>(null);
  const on = selected === pointKey;
  return (
    <>
      <group ref={setGroup} position={position} onClick={(e) => { e.stopPropagation(); onSelect(pointKey); }}
        onPointerOver={() => { document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
        <mesh position={[0, 0.15, 0]} renderOrder={6}>
          <sphereGeometry args={[on ? 0.35 : 0.22, 12, 8]} />
          <meshBasicMaterial color={on ? "#fff" : color} depthTest={false} transparent />
        </mesh>
        {showIndex && <Label text={String(index + 1)} y={0.7} background="rgba(0,0,0,0.6)" />}
      </group>
      {on && group && <TransformControls object={group} mode="translate" size={0.7} showY={!flat} onMouseUp={() => onMoved(fromView(group.position))} />}
    </>
  );
}

/** Text label drawn to a canvas texture: constant on-screen size, no DOM overlay, no font download. */
function Label({ text, y, background }: { text: string; y: number; background: string }) {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const font = "600 36px system-ui, -apple-system, sans-serif";
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(text).width) + 28;
    canvas.height = 52;
    ctx.font = font;
    ctx.fillStyle = background;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 10);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 14, canvas.height / 2 + 1);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return { texture: t, aspect: canvas.width / canvas.height };
  }, [text, background]);
  useEffect(() => () => texture.dispose(), [texture]);
  const h = 0.032; // fraction of the view height
  return (
    <sprite position={[0, y, 0]} scale={[h * aspect, h, 1]} renderOrder={10} raycast={() => {}}>
      <spriteMaterial map={texture} sizeAttenuation={false} depthTest={false} transparent />
    </sprite>
  );
}

/** WebGL can be unavailable (old GPU, remote desktop): show why instead of a blank panel. */
class ViewErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  render() {
    return this.state.error ? <p className="placeholder muted">3D view unavailable: {this.state.error}</p> : this.props.children;
  }
}
