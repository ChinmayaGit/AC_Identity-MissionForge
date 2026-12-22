import type { EntityKind, Mission, Transform } from "@missionforge/mission-format";

/**
 * Adapter protocol v0.1: JSON-RPC 2.0 over WebSocket, adapter runs out of process
 * (inside or beside the game). See ARCHITECTURE.md "Adapter protocol" and DECISIONS.md ADR-003.
 */
export const PROTOCOL_VERSION = "0.1.0";

export const CAPABILITIES = [
  "world.pause",            // freeze the live game so the editor can inspect it
  "world.entities.list",    // characters/NPCs/props currently in the world
  "world.assets.list",      // assets the game can spawn
  "world.entities.spawn",
  "world.entities.transform",
  "world.entities.remove",
  "mission.run",
  "events.subscribe",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export interface AdapterManifest {
  id: string;
  name: string;
  version: string;
  protocolVersion: string;
  game: { name: string; platforms: string[] };
  capabilities: Capability[];
}

export interface WorldEntity {
  id: string;
  assetId: string;
  kind: EntityKind;
  name?: string;
  transform: Transform;
  /** false for entities that belong to the game itself; the editor must not delete those on reset. */
  spawnedByEditor: boolean;
}

export interface AssetRef {
  id: string;
  kind: EntityKind;
  name: string;
  category?: string;
  /** URL or data: URI of a preview image. */
  thumbnail?: string;
}

type Empty = Record<string, never>;

/** Editor -> adapter requests. */
export interface AdapterMethods {
  "adapter.hello": { params: { protocolVersion: string }; result: AdapterManifest };
  "world.pause": { params: Empty; result: Empty };
  "world.resume": { params: Empty; result: Empty };
  "world.listEntities": { params: Empty; result: WorldEntity[] };
  "world.listAssets": { params: Empty; result: AssetRef[] };
  "world.spawn": { params: { assetId: string; transform: Transform }; result: WorldEntity };
  "world.setTransform": { params: { entityId: string; transform: Transform }; result: Empty };
  "world.remove": { params: { entityId: string }; result: Empty };
  "mission.run": { params: { mission: Mission }; result: { runId: string } };
  "mission.stop": { params: { runId: string }; result: Empty };
  "events.subscribe": { params: { events: (keyof AdapterEvents)[] }; result: Empty };
}
export type AdapterMethod = keyof AdapterMethods;

/** Adapter -> editor notifications. */
export interface AdapterEvents {
  "world.entityChanged": WorldEntity;
  "world.entityRemoved": { entityId: string };
  "mission.objectiveCompleted": { runId: string; objectiveId: string };
  "mission.ended": { runId: string; outcome: "success" | "failure" | "stopped"; reason?: string };
  "adapter.disconnecting": Empty;
}

/** Capability a method needs; the core must check the manifest before calling. null = always available. */
export const METHOD_CAPABILITY: Record<AdapterMethod, Capability | null> = {
  "adapter.hello": null,
  "world.pause": "world.pause",
  "world.resume": "world.pause",
  "world.listEntities": "world.entities.list",
  "world.listAssets": "world.assets.list",
  "world.spawn": "world.entities.spawn",
  "world.setTransform": "world.entities.transform",
  "world.remove": "world.entities.remove",
  "mission.run": "mission.run",
  "mission.stop": "mission.run",
  "events.subscribe": "events.subscribe",
};

/** JSON-RPC error codes beyond the standard -32700..-32600 range. */
export const ErrorCode = {
  Unsupported: -32001,
  NotPaused: -32002,
  UnknownEntity: -32003,
  UnknownAsset: -32004,
  ProtocolMismatch: -32005,
} as const;
