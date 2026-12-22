import type { Mission } from "@missionforge/mission-format";

/**
 * Cross-reference warnings the schema can't express. They don't block saving (the file stays openable).
 * shortcut: lives in the desktop app until packages/mission-validator exists (Phase 4); move it there then.
 */
export function referenceWarnings(m: Mission): string[] {
  const out: string[] = [];
  const dupes = (ids: string[]) => [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  const entityIds = m.entities.map((e) => e.id);
  const objectiveIds = m.objectives.map((o) => o.id);
  for (const id of dupes(entityIds)) out.push(`Entity id "${id}" is used more than once`);
  for (const id of dupes(objectiveIds)) out.push(`Objective id "${id}" is used more than once`);
  if (!m.entities.some((e) => e.kind === "player")) out.push("No player entity: the mission has no start position");

  for (const o of m.objectives) {
    const target = o.params?.target;
    if (typeof target === "string" && !entityIds.includes(target)) out.push(`Objective "${o.id}" targets missing entity "${target}"`);
    for (const d of o.dependsOn ?? []) {
      if (!objectiveIds.includes(d)) out.push(`Objective "${o.id}" depends on missing objective "${d}"`);
    }
  }

  // Dependency cycle: depth-first search over dependsOn.
  const deps = new Map(m.objectives.map((o) => [o.id, o.dependsOn ?? []]));
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string): boolean => {
    if (state.get(id) === "done" || !deps.has(id)) return false;
    if (state.get(id) === "visiting") return true;
    state.set(id, "visiting");
    const cyclic = deps.get(id)!.some(visit);
    state.set(id, "done");
    return cyclic;
  };
  if (objectiveIds.some(visit)) out.push("Objectives depend on each other in a loop");
  return out;
}

/** Next free id like "npc-3". */
export function nextId(prefix: string, taken: string[]): string {
  for (let i = 1; ; i++) if (!taken.includes(`${prefix}-${i}`)) return `${prefix}-${i}`;
}

export function newMission(taken: string[]): Mission {
  return {
    formatVersion: "0.1.0",
    id: nextId("mission", taken),
    title: "New mission",
    game: { adapterId: "example-adapter" },
    entities: [
      { id: "player", kind: "player", assetId: "example:player", transform: { position: [0, 0, 0] } },
      { id: "waypoint-1", kind: "marker", assetId: "example:waypoint", transform: { position: [10, 0, 10] } },
    ],
    objectives: [{ id: "objective-1", type: "reach-location", title: "Reach the waypoint", params: { target: "waypoint-1", radius: 3 } }],
    failConditions: [{ type: "player-dies" }],
  };
}

/** Starter mission for AC Identity: a guarded captain to assassinate in the Florence piazza at night. */
export function newAcMission(taken: string[]): Mission {
  const back: [number, number, number, number] = [0, 1, 0, 0]; // facing 180°, toward the start
  return {
    formatVersion: "0.1.0",
    id: nextId("ac-mission", taken),
    title: "New AC Identity mission",
    game: { adapterId: "ac-identity", options: { region: "Firenze_Palazzo", mood: "Nighttime", startPoint: "Piazza, east side", targetSlot: "both" } },
    entities: [
      { id: "player", kind: "player", assetId: "acid:player", transform: { position: [6, 0.5, -6] } },
      { id: "target", kind: "npc", assetId: "acid:captain", name: "Target", transform: { position: [0, 0.5, 8], rotation: back } },
      { id: "bodyguard", kind: "npc", assetId: "acid:brute", name: "Bodyguard", transform: { position: [-3, 0.5, 11], rotation: back } },
    ],
    objectives: [{ id: "kill-target", type: "eliminate-target", title: "Assassinate the target", params: { target: "target" } }],
  };
}
