// AC Identity content, from ../AC_Identity-Rebuild/skills/ac-identity-mission-creator/CUSTOM_MISSION_SPEC.md.
// Only scenes with a tested start point are listed (rule 5: untested coordinates can spawn people in walls).

export const ADAPTER_ID = "ac-identity";

export const FIGHTERS = ["captain", "guard", "crossbow", "brute"] as const;
export const NON_FIGHTERS = ["civilian_male", "civilian_female", "doctor", "courtesan"] as const;
export type Character = (typeof FIGHTERS)[number] | (typeof NON_FIGHTERS)[number];
export const CHARACTERS: Character[] = [...FIGHTERS, ...NON_FIGHTERS];
export const CHARACTER_LABELS: Record<Character, string> = {
  captain: "Captain", guard: "Guard", crossbow: "Crossbowman", brute: "Brute",
  civilian_male: "Civilian (male)", civilian_female: "Civilian (female)", doctor: "Doctor", courtesan: "Courtesan",
};
/** MissionForge assetId for each character, e.g. "acid:captain". */
export const assetId = (c: Character) => `acid:${c}`;
export const isFighter = (c: Character) => (FIGHTERS as readonly string[]).includes(c);

/** Objects to steal (the game's TreasureChest); placed as "prop" entities. Not the Codex: it hangs mission loading. */
export const PROPS = ["chest"] as const;
export type Prop = (typeof PROPS)[number];
export const PROP_LABELS: Record<Prop, string> = { chest: "Chest" };
/** Anything the asset library can spawn: a character or a prop. */
export type Spawnable = Character | Prop;
export const ASSET_LABELS: Record<Spawnable, string> = { ...CHARACTER_LABELS, ...PROP_LABELS };
export const isProp = (s: string): s is Prop => (PROPS as readonly string[]).includes(s);
/** The prop an entity is ("acid:chest" → "chest"), if any. */
export const propOf = (e: { kind: string; assetId: string }): Prop | undefined => {
  let p = e.assetId.startsWith("acid:") ? e.assetId.slice(5) : "";
  if (p === "codex") p = "chest"; // documents placed before the Codex was dropped export as chests
  return e.kind === "prop" && isProp(p) ? p : undefined;
};

export interface StartPoint {
  name: string;
  /** playerSpawn x, y, z, rot (degrees) */
  spawn: [number, number, number, number];
  area: { x: [number, number]; z: [number, number] };
  /** ground height for people */
  y: number;
}
export interface Scene { region: string; mood: string; label: string; startPoints: StartPoint[] }

/** Unity scene file for each region + mood (CUSTOM_MISSION_SPEC.md "Scenes"); names the extracted world .glb. */
export const UNITY_SCENE: Record<string, string> = {
  "Monteriggioni|Daytime": "MonteRiggioni_DayTime",
  "Monteriggioni|Nighttime": "MonteRiggioni_NightTime",
  "Firenze_Palazzo|Daytime": "Firenze_palazzo_daytime",
  "Firenze_Palazzo|Nighttime": "Firenze_palazzo_nighttime",
  "Firenze_SantaCroce|Sunny": "Firenze_santacroce_sunny",
  "Roma_Coloseum|Afternoon": "Roma_Coloseum_Afternoon",
  "Roma_Coloseum|Foggy": "Roma_Coloseum_Foggy",
  "Forli|Dusk": "Forli_dusk",
  "Forli|Siege": "Forli_siege",
};

const sp = (name: string, spawn: StartPoint["spawn"], x: [number, number], z: [number, number], y = 0.5): StartPoint =>
  ({ name, spawn, area: { x, z }, y });

export const SCENES: Scene[] = [
  { region: "Monteriggioni", mood: "Daytime", label: "Monteriggioni, day", startPoints: [
    sp("Village street", [0, 1, -10, 0], [-5, 5], [-5, 16]),
    sp("West lane", [-5, 1, -15, 0], [-12, 0], [-12, 8]),
  ] },
  { region: "Monteriggioni", mood: "Nighttime", label: "Monteriggioni, night", startPoints: [
    sp("Village street", [8, 1, -6, 0], [2, 12], [-2, 18]),
  ] },
  { region: "Firenze_Palazzo", mood: "Daytime", label: "Florence Palazzo, day", startPoints: [
    sp("Piazza della Signoria", [0, 0.5, -6, 0], [-5, 5], [-2, 14]),
    sp("Piazza, west side", [-6, 0.5, -6, 0], [-6, 6], [0, 12]),
  ] },
  { region: "Firenze_Palazzo", mood: "Nighttime", label: "Florence Palazzo, night", startPoints: [
    sp("Piazza, east side", [6, 0.5, -6, 0], [-4, 4], [-2, 12]),
  ] },
  { region: "Firenze_SantaCroce", mood: "Sunny", label: "Florence Santa Croce, sunny", startPoints: [
    sp("Church square", [0, 1, -10, 0], [-6, 6], [-4, 14]),
  ] },
  { region: "Roma_Coloseum", mood: "Afternoon", label: "Rome Colosseum, afternoon", startPoints: [
    sp("Colosseum ring", [0, 1, -15, 0], [-5, 6], [-10, 6]),
    sp("Colosseum, south", [0, 1, -20, 0], [-8, 8], [-10, 10]),
  ] },
  { region: "Roma_Coloseum", mood: "Foggy", label: "Rome Colosseum, fog", startPoints: [
    sp("Colosseum, east", [10, 1, -10, 0], [4, 14], [-5, 14]),
  ] },
  { region: "Forli", mood: "Dusk", label: "Forlì, dusk", startPoints: [
    sp("Rooftop over the street", [-2, 8.6, -40, 0], [-4, 2], [-35, -18]),
    sp("Fortress courtyard", [0, -1.5, 55, 0], [-10, 10], [56, 74], -1.9),
    sp("East square market", [25, 1, -16, 90], [30, 46], [-20, -10], 1.0),
  ] },
  { region: "Forli", mood: "Siege", label: "Forlì, siege", startPoints: [
    sp("Siege lines", [10, 1, -30, 0], [2, 18], [-25, -10]),
  ] },
];

export const TARGET_SLOTS = ["both", "story_0015", "story_crows_01"] as const;

/** startPoint value for a start placed by the user anywhere in the scene (stored in AcOptions.customStart). */
export const CUSTOM_START = "Custom";

/** Adapter-specific settings stored in mission.game.options. */
export interface AcOptions {
  region: string; mood: string; startPoint: string; targetSlot?: (typeof TARGET_SLOTS)[number];
  /** Used when startPoint is CUSTOM_START: player spawn and target area chosen in the editor, not tested in game. */
  customStart?: Omit<StartPoint, "name">;
  /** Restricted zones: guards who see the player inside attack (the game's own restricted areas). */
  restrictedAreas?: RestrictedZone[];
  /** Path sticks: patrol routes; the person it is attached to and every follower walk it together. */
  paths?: PathStick[];
  /** Mission id of the mission that becomes active on the server once this one is won (mission linking). */
  nextMission?: string;
}

type Point = [number, number, number];
/** A polygon on the ground, corners in order (Unity world space). */
export interface RestrictedZone { id: string; name: string; points: Point[] }
export const PATH_SPEEDS = ["walk", "run"] as const;
export interface PathStick {
  id: string; name: string; points: Point[];
  /** true: walk the points round and round; false: there and back. */
  loop: boolean;
  speed: (typeof PATH_SPEEDS)[number];
  /** The NPC entity the path is attached to: leads the group. */
  attachedTo?: string;
}

/** The path an NPC follows as a follower ("path stick follower"): behaviour patrol with params.path. */
export const followedPath = (e: { behaviour?: { type: string; params?: Record<string, unknown> } }) =>
  e.behaviour?.type === "patrol" && typeof e.behaviour.params?.path === "string" ? e.behaviour.params.path : undefined;

/** Options with zone or path `id` replaced by `next` (added when new, removed when null). */
export function withRoute<K extends "restrictedAreas" | "paths">(
  o: Partial<AcOptions>, key: K, id: string, next: NonNullable<AcOptions[K]>[number] | null,
): Partial<AcOptions> {
  const list = (o[key] ?? []) as NonNullable<AcOptions[K]>[number][];
  const i = list.findIndex((x) => x.id === id);
  const out = next === null ? list.filter((x) => x.id !== id) : i < 0 ? [...list, next] : list.map((x) => (x.id === id ? next : x));
  return { ...o, [key]: out };
}

export function findStart(o: Partial<AcOptions> | undefined): { scene?: Scene; start?: StartPoint; custom: boolean } {
  const scene = SCENES.find((s) => s.region === o?.region && s.mood === o?.mood);
  if (scene && o?.startPoint === CUSTOM_START && o.customStart) {
    return { scene, start: { name: CUSTOM_START, ...o.customStart }, custom: true };
  }
  return { scene, start: scene?.startPoints.find((p) => p.name === o?.startPoint), custom: false };
}

/** Options with a custom start: the current start (tested or custom) changed by `patch`. */
export function withCustomStart(o: Partial<AcOptions>, patch: Partial<Omit<StartPoint, "name">>): Partial<AcOptions> {
  const { start } = findStart(o);
  const base: Omit<StartPoint, "name"> = start
    ? { spawn: start.spawn, area: start.area, y: start.y }
    : { spawn: [0, 0, 0, 0], area: { x: [-5, 5], z: [-5, 5] }, y: 0 };
  return { ...o, startPoint: CUSTOM_START, customStart: { ...base, ...patch } };
}
