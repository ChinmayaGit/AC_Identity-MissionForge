import Ajv from "ajv";
import schema from "../schema/mission.schema.json" with { type: "json" };

// Hand-written mirror of schema/mission.schema.json (the source of truth, see DECISIONS.md ADR-002).
// shortcut: types and schema are kept in sync by hand; generate types from the schema once it stabilises (Phase 4).
export const FORMAT_VERSION = "0.1.0";

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export interface Transform { position: Vec3; rotation?: Quat; scale?: Vec3 }

export type EntityKind = "player" | "npc" | "prop" | "marker" | "zone";
export type BehaviourType =
  | "idle" | "patrol" | "walk-route" | "follow" | "flee" | "investigate"
  | "search" | "guard" | "escort" | "chase" | "attack" | "defend";
export type ObjectiveType =
  | "reach-location" | "find-object" | "collect-item" | "interact" | "follow-npc"
  | "eliminate-target" | "escort-npc" | "survive" | "search-area" | "escape";
export type ConditionType = "player-dies" | "target-dies" | "detected" | "timer-expires" | "leave-area";

export type Params = Record<string, unknown>;

export interface Entity {
  id: string;
  kind: EntityKind;
  assetId: string;
  name?: string;
  transform: Transform;
  behaviour?: { type: BehaviourType; params?: Params };
}

export interface Objective {
  id: string;
  type: ObjectiveType;
  title: string;
  params?: Params;
  dependsOn?: string[];
  optional?: boolean;
}

export interface Condition { type: ConditionType; params?: Params }

export interface Mission {
  formatVersion: typeof FORMAT_VERSION;
  id: string;
  title: string;
  description?: string;
  /** options: adapter-specific settings, e.g. scene and start point (ADR-007). */
  game: { adapterId: string; adapterVersion?: string; options?: Params };
  entities: Entity[];
  objectives: Objective[];
  failConditions?: Condition[];
}

export { schema as missionSchema };

const validate = new Ajv({ allErrors: true }).compile<Mission>(schema);

/** Schema check for untrusted mission JSON. Cross-reference checks (dependsOn, targets) belong to mission-validator. */
export function validateMission(data: unknown): { ok: true; mission: Mission } | { ok: false; errors: string[] } {
  if (validate(data)) return { ok: true, mission: data };
  return { ok: false, errors: (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message}`) };
}
