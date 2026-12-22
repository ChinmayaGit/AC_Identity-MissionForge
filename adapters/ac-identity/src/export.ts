import type { Entity, Mission, Objective, ObjectiveType, Quat } from "@missionforge/mission-format";
import { ADAPTER_ID, CHARACTERS, findStart, followedPath, isFighter, propOf, TARGET_SLOTS, type AcOptions, type Character, type Prop } from "./catalog";

type AcType = "assassinate" | "rescue" | "investigate" | "talk" | "follow" | "steal";
/** One entry of the objective list: kill people, loot a chest, talk to or pickpocket someone. */
export type AcGoal = "kill" | "loot" | "talk" | "pickpocket";
export type AcRole = "target" | "suspect" | "guard" | "prisoner" | "informant" | "civilian";

/** The custom mission file the AC Identity Companion Server compiles (CUSTOM_MISSION_SPEC.md). */
export interface AcMission {
  missionId: string;
  title: string;
  briefing?: string;
  objective: string;
  missionType: AcType;
  targetSlot: string;
  region: string;
  mood: string;
  playerSpawn: { x: number; y: number; z: number; rot: number };
  npcs: {
    name: string; character: Character; role: AcRole; x: number; y: number; z: number; rot: number;
    /** Walks this path (AcMission.paths id) with everyone else on it; pathLeader: the one it is attached to. */
    path?: string; pathLeader?: boolean;
  }[];
  follow?: { range: number; seconds: number; lostSeconds: number };
  /** Corners x / z only: the game's zone is a column (MissionArea tests 2D); y just places the node. */
  restrictedAreas?: { name: string; y: number; points: { x: number; z: number }[] }[];
  paths?: { id: string; name: string; loop: boolean; speed: string; points: XYZ[] }[];
  /** Chests to steal. */
  objects?: { name: string; kind: Prop; x: number; y: number; z: number; rot: number }[];
  /** The objective list: targets are indexes into npcs (kill, talk, pickpocket) or objects (loot). Stage 2 starts
   * when every stage 1 objective is done, and so on. */
  objectives?: { type: AcGoal; title: string; targets: number[]; stage: number }[];
  /** Becomes the active mission on the server once this one is won. */
  nextMission?: string;
}
type XYZ = { x: number; y: number; z: number };
const xyz = ([x, y, z]: [number, number, number]): XYZ => ({ x, y, z });

export type ExportResult = { mission?: AcMission; errors: string[]; warnings: string[] };

const TYPE_MAP: Partial<Record<ObjectiveType, { type: AcType; role: AcRole }>> = {
  "eliminate-target": { type: "assassinate", role: "target" },
  "follow-npc": { type: "follow", role: "target" },
  "interact": { type: "talk", role: "informant" },
  "find-object": { type: "investigate", role: "suspect" },
  "escort-npc": { type: "rescue", role: "prisoner" },
};

/** Facing in degrees (0 = +Z, 90 = +X) from a quaternion [x, y, z, w]. */
export function yawDegrees(q: Quat | undefined): number {
  if (!q) return 0;
  const [x, y, z, w] = q;
  const deg = Math.round((Math.atan2(2 * (w * y + x * z), 1 - 2 * (x * x + y * y)) * 180) / Math.PI);
  return deg === -180 ? 180 : deg + 0; // +0 turns -0 into 0
}

const characterOf = (e: Entity): Character | undefined => {
  const c = e.assetId.startsWith("acid:") ? e.assetId.slice(5) : "";
  return (CHARACTERS as string[]).includes(c) ? (c as Character) : undefined;
};

/** What an objective is in an objective list, from its type and its target (a person or a prop). */
export function goalOf(o: Objective, m: Mission): AcGoal | undefined {
  const t = m.entities.find((e) => e.id === o.params?.target);
  if (!t) return undefined;
  if (propOf(t)) return o.type === "collect-item" || o.type === "find-object" ? "loot" : undefined;
  if (t.kind !== "npc") return undefined;
  return ({ "eliminate-target": "kill", interact: "talk", "collect-item": "pickpocket" } as const)[o.type as string] as AcGoal | undefined;
}

function mainObjectiveType(m: Mission) {
  const main = m.objectives.filter((o) => !o.optional);
  const kinds = [...new Set(main.map((o) => o.type))];
  // An objective list when objectives differ, have an order or steal something; else the classic one-type mission.
  const list = kinds.length > 1 || main.some((o) => o.dependsOn?.length) || main.some((o) => ["loot", "pickpocket"].includes(goalOf(o, m) ?? ""));
  const mapped = kinds.length === 1 && !list ? TYPE_MAP[kinds[0]!] : undefined;
  const keyIds = new Set(main.map((o) => o.params?.target).filter((t): t is string => typeof t === "string"));
  return { main, kinds, mapped, keyIds, list };
}

/** The game role each NPC gets on export (objective targets get the mission type's or the objective's key role). */
export function acRoles(m: Mission): Record<string, AcRole> {
  const { main, mapped, keyIds, list } = mainObjectiveType(m);
  const listRole: Record<string, AcRole> = {};
  if (list) for (const o of main) {
    const g = goalOf(o, m);
    if (g === "kill") listRole[o.params!.target as string] = "target";
    else if ((g === "talk" || g === "pickpocket") && !listRole[o.params!.target as string]) listRole[o.params!.target as string] = "informant";
  }
  const out: Record<string, AcRole> = {};
  for (const e of m.entities) {
    const c = e.kind === "npc" ? characterOf(e) : undefined;
    if (c) out[e.id] = listRole[e.id] ?? (keyIds.has(e.id) && mapped ? mapped.role : isFighter(c) ? "guard" : "civilian");
  }
  return out;
}

/** Stage of each objective: 1, or one after the latest objective it depends on. */
function stages(main: Objective[]): Map<string, number> {
  const out = new Map<string, number>();
  const of = (o: Objective, seen: Set<string>): number => {
    if (out.has(o.id)) return out.get(o.id)!;
    if (seen.has(o.id)) return 1; // a cycle: the mission validator reports it
    const deps = (o.dependsOn ?? []).map((d) => main.find((x) => x.id === d)).filter((x): x is Objective => !!x);
    const s = 1 + Math.max(0, ...deps.map((d) => of(d, new Set([...seen, o.id]))));
    out.set(o.id, s);
    return s;
  };
  for (const o of main) of(o, new Set());
  return out;
}

export function exportAcMission(m: Mission): ExportResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (m.game.adapterId !== ADAPTER_ID) errors.push(`Set the game adapter to "${ADAPTER_ID}"`);

  const opts = (m.game.options ?? {}) as Partial<AcOptions>;
  const { scene, start, custom } = findStart(opts);
  if (custom) warnings.push("Custom start point: not tested in AC Identity. Put the player and people on a floor or roof the game can stand on");
  if (!scene) errors.push("Choose an AC Identity scene (region and time of day)");
  else if (!start) errors.push("Choose a start point for the scene");
  const targetSlot = opts.targetSlot ?? "both";
  if (!TARGET_SLOTS.includes(targetSlot)) errors.push(`Unknown target slot "${targetSlot}"`);

  const missionId = m.id.replace(/[-.:]/g, "_");
  if (!/^[a-z0-9_]{3,40}$/.test(missionId) || missionId.startsWith("story_")) {
    errors.push(`Mission id "${missionId}" must be 3–40 of a-z 0-9 _ and not start with "story_"`);
  }

  // One objective type (classic mission) or an objective list of kill / loot / talk / pickpocket.
  const { main, kinds, mapped, keyIds, list } = mainObjectiveType(m);
  const roles = acRoles(m);
  if (!kinds.length) errors.push("Add an objective");
  if (kinds.length === 1 && !mapped && !list) {
    errors.push(`"${kinds[0]}" can't be played in AC Identity. Use eliminate-target, follow-npc, interact, find-object or escort-npc (rescue)`);
  }
  if (list) for (const o of main) {
    if (!goalOf(o, m)) errors.push(`Objective "${o.id}": in a list of objectives use eliminate-target (a person), collect-item (a chest to steal, or a person to pickpocket) or interact (a person to talk to)`);
  }
  if (m.objectives.length !== main.length) warnings.push("Optional objectives are left out of the export");
  if (m.failConditions?.length) warnings.push("Fail conditions are replaced by the game's own (e.g. the follow target escapes or an informant dies)");

  const npcs = m.entities.filter((e) => e.kind === "npc");
  const props = m.entities.filter((e) => propOf(e));
  for (const o of main) {
    const t = o.params?.target;
    if (typeof t !== "string" || !(npcs.some((e) => e.id === t) || (list && props.some((e) => e.id === t)))) {
      errors.push(`Objective "${o.id}" needs ${list ? "a person or chest" : "an NPC"} as its target`);
    }
  }

  const ignored = m.entities.filter((e) => e.kind !== "npc" && e.kind !== "player" && !propOf(e));
  if (ignored.length) warnings.push(`${ignored.length} marker/prop/zone entities are left out (AC Identity places people and chests)`);
  if (props.length && !list) warnings.push("Chests are only used when an objective steals them (collect-item): left out");
  if (npcs.length > 12) warnings.push(`${npcs.length} people: more than about 12 slows phones down`);

  // Restricted zones and path sticks (ADR-011).
  const zones = (opts.restrictedAreas ?? []).filter((a) => {
    if (a.points.length >= 3) return true;
    warnings.push(`Restricted zone "${a.name}" needs at least 3 corners: left out`);
    return false;
  });
  const paths = (opts.paths ?? []).filter((p) => {
    if (p.points.length >= 2) return true;
    warnings.push(`Path stick "${p.name}" needs at least 2 points: left out`);
    return false;
  });
  const pathOf = (e: Entity) => paths.find((p) => p.attachedTo === e.id) ?? paths.find((p) => p.id === followedPath(e));
  for (const p of paths) {
    const walkers = npcs.filter((e) => pathOf(e) === p);
    if (!walkers.length) warnings.push(`Nobody walks path stick "${p.name}": attach it to someone or make guards its followers`);
    if (p.attachedTo && !npcs.some((e) => e.id === p.attachedTo)) warnings.push(`Path stick "${p.name}" is attached to "${p.attachedTo}", who is not in the mission`);
  }
  for (const e of npcs) {
    const f = followedPath(e);
    if (f && !(opts.paths ?? []).some((p) => p.id === f)) warnings.push(`"${e.id}" follows a path stick that no longer exists`);
  }

  const outNpcs: AcMission["npcs"] = [];
  for (const e of npcs) {
    const character = characterOf(e);
    if (!character) {
      errors.push(`"${e.id}" needs an AC Identity character asset (acid:${CHARACTERS.join(", acid:")})`);
      continue;
    }
    const fighter = isFighter(character);
    const role = roles[e.id]!;
    if ((role === "target" || role === "suspect") && !fighter) errors.push(`"${e.id}" is a ${role} and must be a fighter (captain, guard, crossbow, brute)`);
    if ((role === "prisoner" || role === "informant") && fighter) errors.push(`"${e.id}" is a ${role} and must be a non-fighter (civilian_male, civilian_female, doctor, courtesan)`);

    const [x, y, z] = e.transform.position;
    if (start) {
      // Heights are kept (rooftops): the compiler passes y to the game, which may still settle people on its navmesh.
      if (y - start.y > 2) warnings.push(`"${e.id}" is ${Math.round((y - start.y) * 10) / 10} m above the start's ground: check in game that it stays up there`);
      const { area } = start;
      if (x < area.x[0] || x > area.x[1] || z < area.z[0] || z > area.z[1]) {
        warnings.push(custom
          ? `"${e.id}" is outside your target area (x ${area.x[0]}..${area.x[1]}, z ${area.z[0]}..${area.z[1]})`
          : `"${e.id}" is outside the tested area (x ${area.x[0]}..${area.x[1]}, z ${area.z[0]}..${area.z[1]}) and may spawn inside a wall`);
      }
    }
    const path = pathOf(e);
    outNpcs.push({
      name: e.name ?? e.id, character, role, x, y, z, rot: yawDegrees(e.transform.rotation),
      ...(path ? { path: path.id, ...(path.attachedTo === e.id ? { pathLeader: true } : {}) } : {}),
    });
  }

  if (mapped?.type === "follow" && keyIds.size !== 1) errors.push("Follow missions have exactly one target");
  if (mapped?.type === "rescue" && !outNpcs.some((n) => n.role === "guard")) errors.push("Rescue needs at least one fighter guarding the prisoner");

  const players = m.entities.filter((e) => e.kind === "player");
  if (start && players[0]) {
    const [px, , pz] = players[0].transform.position;
    if (px !== start.spawn[0] || pz !== start.spawn[2]) warnings.push(`The player starts at the start point (${start.spawn[0]}, ${start.spawn[2]}), not at the player entity's position`);
  }

  const next = opts.nextMission?.trim();
  if (next && (!/^[a-z0-9_]{3,40}$/.test(next) || next === missionId)) errors.push(`Next mission "${next}" must be another mission's id (3–40 of a-z 0-9 _)`);

  if (errors.length || !scene || !start || (!mapped && !list)) return { errors, warnings };
  const mission: AcMission = {
    missionId,
    title: m.title,
    ...(m.description ? { briefing: m.description } : {}),
    objective: main[0]!.title,
    missionType: mapped?.type ?? "assassinate",
    targetSlot,
    region: scene.region,
    mood: scene.mood,
    playerSpawn: { x: start.spawn[0], y: start.spawn[1], z: start.spawn[2], rot: start.spawn[3] },
    npcs: outNpcs,
  };
  if (list) {
    const outObjects = props.map((e) => {
      const [x, y, z] = e.transform.position;
      return { name: e.name ?? e.id, kind: propOf(e)!, x, y, z, rot: yawDegrees(e.transform.rotation) };
    });
    const stage = stages(main);
    // Same kind in the same stage = one objective ("kill 2"), as the game counts it.
    const goals: NonNullable<AcMission["objectives"]> = [];
    for (const o of main) {
      const type = goalOf(o, m)!;
      const pool = type === "loot" ? props : npcs;
      const target = pool.findIndex((e) => e.id === o.params!.target);
      const s = stage.get(o.id)!;
      const same = goals.find((g) => g.type === type && g.stage === s);
      if (same) { if (!same.targets.includes(target)) same.targets.push(target); } else goals.push({ type, title: o.title, targets: [target], stage: s });
    }
    goals.sort((a, b) => a.stage - b.stage);
    const kinds = new Set(goals.map((g) => g.type));
    mission.missionType = kinds.has("kill") ? "assassinate" : kinds.has("loot") ? "steal" : "talk";
    if (outObjects.length) mission.objects = outObjects;
    mission.objectives = goals;
    const used = new Set(goals.filter((g) => g.type === "loot").flatMap((g) => g.targets));
    const unused = outObjects.filter((_, i) => !used.has(i)).length;
    if (unused) warnings.push(`${unused} chest(s) are not in any objective: only scenery`);
  }
  if (next) mission.nextMission = next;
  if (zones.length) {
    mission.restrictedAreas = zones.map((a) => ({ name: a.name, y: Math.min(...a.points.map((p) => p[1])), points: a.points.map(([x, , z]) => ({ x, z })) }));
  }
  if (paths.length) mission.paths = paths.map((p) => ({ id: p.id, name: p.name, loop: p.loop, speed: p.speed, points: p.points.map(xyz) }));
  if (mapped?.type === "follow") {
    const p = main[0]!.params ?? {};
    const num = (v: unknown, d: number) => (typeof v === "number" && v > 0 ? v : d);
    mission.follow = { range: num(p.range ?? p.maxDistance, 15), seconds: num(p.seconds, 60), lostSeconds: num(p.lostSeconds, 10) };
  }
  return { mission, errors, warnings };
}
