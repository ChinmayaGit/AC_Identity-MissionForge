import { describe, expect, it } from "vitest";
import { validateMission, type Mission } from "@missionforge/mission-format";
import { exportAcMission, withCustomStart, withRoute, yawDegrees, type AcOptions } from "./index";

// The SKILL.md sample mission ("Shadows over the Signoria"), built the MissionForge way.
const signoria = (): Mission => ({
  formatVersion: "0.1.0",
  id: "shadows-over-the-signoria",
  title: "Shadows over the Signoria",
  description: "A Borgia spy has slipped into Florence.",
  game: { adapterId: "ac-identity", options: { region: "Firenze_Palazzo", mood: "Nighttime", startPoint: "Piazza, east side" } },
  entities: [
    { id: "player", kind: "player", assetId: "acid:player", transform: { position: [6, 0.5, -6] } },
    { id: "spy", kind: "npc", assetId: "acid:captain", name: "Borgia spy", transform: { position: [0, 0.5, 8], rotation: [0, 1, 0, 0] } },
    { id: "bodyguard", kind: "npc", assetId: "acid:brute", name: "Bodyguard", transform: { position: [-3, 0.5, 11], rotation: [0, 1, 0, 0] } },
    { id: "watchman", kind: "npc", assetId: "acid:civilian_male", name: "Night watchman", transform: { position: [0, 0.5, -1], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] } },
  ],
  objectives: [{ id: "kill-spy", type: "eliminate-target", title: "Assassinate Borgia spy.", params: { target: "spy" } }],
});

describe("AC Identity export", () => {
  it("the fixture itself is a valid MissionForge mission", () => {
    expect(validateMission(signoria()).ok).toBe(true);
  });

  it("produces the SKILL.md sample mission", () => {
    const r = exportAcMission(signoria());
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.mission).toEqual({
      missionId: "shadows_over_the_signoria",
      title: "Shadows over the Signoria",
      briefing: "A Borgia spy has slipped into Florence.",
      objective: "Assassinate Borgia spy.",
      missionType: "assassinate",
      targetSlot: "both",
      region: "Firenze_Palazzo",
      mood: "Nighttime",
      playerSpawn: { x: 6, y: 0.5, z: -6, rot: 0 },
      npcs: [
        { name: "Borgia spy", character: "captain", role: "target", x: 0, y: 0.5, z: 8, rot: 180 },
        { name: "Bodyguard", character: "brute", role: "guard", x: -3, y: 0.5, z: 11, rot: 180 },
        { name: "Night watchman", character: "civilian_male", role: "civilian", x: 0, y: 0.5, z: -1, rot: 90 },
      ],
    });
  });

  it("follow: one target and a follow block from params", () => {
    const m = signoria();
    m.objectives = [{ id: "tail", type: "follow-npc", title: "Tail the spy", params: { target: "spy", maxDistance: 20, seconds: 90 } }];
    const r = exportAcMission(m);
    expect(r.errors).toEqual([]);
    expect(r.mission?.missionType).toBe("follow");
    expect(r.mission?.follow).toEqual({ range: 20, seconds: 90, lostSeconds: 10 });
  });

  it("rescue: escort target becomes the prisoner and needs a guard", () => {
    const m = signoria();
    m.entities[3]!.assetId = "acid:doctor";
    m.objectives = [{ id: "free", type: "escort-npc", title: "Free the doctor", params: { target: "watchman" } }];
    const r = exportAcMission(m);
    expect(r.errors).toEqual([]);
    expect(r.mission?.npcs.map((n) => n.role)).toEqual(["guard", "guard", "prisoner"]);
    m.entities.splice(1, 2); // drop both fighters
    expect(exportAcMission(m).errors).toContain("Rescue needs at least one fighter guarding the prisoner");
  });

  it("enforces the game's rules", () => {
    const civTarget = signoria();
    civTarget.objectives[0]!.params = { target: "watchman" };
    expect(exportAcMission(civTarget).errors.join()).toMatch(/must be a fighter/);

    const mixed = signoria();
    mixed.objectives.push({ id: "tail", type: "follow-npc", title: "x", params: { target: "spy" } });
    expect(exportAcMission(mixed).errors.join()).toMatch(/Objective "tail": in a list of objectives/);

    const unsupported = signoria();
    unsupported.objectives = [{ id: "go", type: "reach-location", title: "x" }];
    expect(exportAcMission(unsupported).errors.join()).toMatch(/can't be played/);

    const noScene = signoria();
    noScene.game = { adapterId: "ac-identity" };
    expect(exportAcMission(noScene).errors.join()).toMatch(/scene/);

    const badAsset = signoria();
    badAsset.entities[1]!.assetId = "example:npc";
    expect(exportAcMission(badAsset).errors.join()).toMatch(/needs an AC Identity character/);

    const story = signoria();
    story.id = "story_0015";
    expect(exportAcMission(story).errors.join()).toMatch(/story_/);

    expect(exportAcMission(signoria()).mission).toBeDefined();
  });

  it("warns about positions outside the tested area; keeps heights (rooftops) with a check-in-game warning", () => {
    const m = signoria();
    m.entities[1]!.transform.position = [40, 9, 8];
    const r = exportAcMission(m);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join()).toMatch(/outside the tested area/);
    expect(r.warnings.join()).toMatch(/8.5 m above/);
    expect(r.mission?.npcs[0]!.y).toBe(9);
  });

  it("custom start: spawn and target area from the editor, with an untested warning", () => {
    const m = signoria();
    m.game.options = withCustomStart(m.game.options as unknown as AcOptions, { spawn: [30, 8, 12, 90], area: { x: [25, 35], z: [10, 20] } }) as Mission["game"]["options"];
    m.entities[1]!.transform.position = [28, 8, 15];
    const r = exportAcMission(m);
    expect(r.errors).toEqual([]);
    expect(r.mission?.playerSpawn).toEqual({ x: 30, y: 8, z: 12, rot: 90 });
    expect(r.warnings.join()).toMatch(/Custom start point: not tested/);
    expect(r.warnings.join()).toMatch(/"bodyguard" is outside your target area/);
    expect(r.warnings.join()).not.toMatch(/"spy" is outside/);
    expect(validateMission(m).ok).toBe(true);
  });

  it("yaw conversion", () => {
    expect(yawDegrees(undefined)).toBe(0);
    expect(yawDegrees([0, 0, 0, 1])).toBe(0);
    expect(yawDegrees([0, Math.SQRT1_2, 0, Math.SQRT1_2])).toBe(90);
    expect(yawDegrees([0, -Math.SQRT1_2, 0, Math.SQRT1_2])).toBe(-90);
    expect(yawDegrees([0, 1, 0, 0])).toBe(180);
  });

  it("exports restricted zones and path sticks: leader, followers, and what is left out", () => {
    const m = signoria();
    let o = m.game.options as Partial<AcOptions>;
    o = withRoute(o, "restrictedAreas", "z1", { id: "z1", name: "Yard", points: [[-6, 0.5, 0], [6, 9, 0], [6, 0.5, 14]] });
    o = withRoute(o, "restrictedAreas", "z2", { id: "z2", name: "Line", points: [[0, 0, 0], [1, 0, 0]] });
    o = withRoute(o, "paths", "p1", { id: "p1", name: "Round", loop: true, speed: "walk", attachedTo: "spy", points: [[0, 0.5, 8], [4, 0.5, 8]] });
    o = withRoute(o, "paths", "p2", { id: "p2", name: "Empty", loop: false, speed: "run", points: [[0, 0, 0], [1, 0, 1]] });
    m.game.options = o;
    m.entities = m.entities.map((e) => (e.id === "bodyguard" ? { ...e, behaviour: { type: "patrol", params: { path: "p1" } } } : e));
    expect(validateMission(m).ok).toBe(true);
    const r = exportAcMission(m);
    expect(r.errors).toEqual([]);
    expect(r.mission?.restrictedAreas).toEqual([{ name: "Yard", y: 0.5, points: [{ x: -6, z: 0 }, { x: 6, z: 0 }, { x: 6, z: 14 }] }]);
    expect(r.mission?.paths?.map((p) => p.id)).toEqual(["p1", "p2"]);
    const byName = Object.fromEntries(r.mission!.npcs.map((n) => [n.name, n]));
    expect(byName["Borgia spy"]).toMatchObject({ path: "p1", pathLeader: true });
    expect(byName["Bodyguard"]).toMatchObject({ path: "p1" });
    expect(byName["Bodyguard"]!.pathLeader).toBeUndefined();
    expect(byName["Night watchman"]!.path).toBeUndefined();
    expect(r.warnings).toContain('Restricted zone "Line" needs at least 3 corners: left out');
    expect(r.warnings.some((w) => w.includes('Nobody walks path stick "Empty"'))).toBe(true);
    expect(withRoute(o, "paths", "p2", null).paths?.map((p) => p.id)).toEqual(["p1"]);
  });
it("objective list: kill 2 + steal a chest, then pickpocket and steal an old document (now a chest); next mission", () => {
    const m = signoria();
    m.entities.push(
      { id: "chest", kind: "prop", assetId: "acid:chest", name: "Ledger chest", transform: { position: [1, 0.5, 4] } },
      { id: "map", kind: "prop", assetId: "acid:codex", name: "City map", transform: { position: [-1, 3, 4] } },
    );
    m.game.options = { ...m.game.options, nextMission: "part_two" };
    m.objectives = [
      { id: "kill-spy", type: "eliminate-target", title: "Kill the spy", params: { target: "spy" } },
      { id: "kill-guard", type: "eliminate-target", title: "Kill the bodyguard", params: { target: "bodyguard" } },
      { id: "steal", type: "collect-item", title: "Steal the ledger", params: { target: "chest" } },
      { id: "lift", type: "collect-item", title: "Pickpocket the watchman", params: { target: "watchman" }, dependsOn: ["kill-spy"] },
      { id: "read", type: "find-object", title: "Take the map", params: { target: "map" }, dependsOn: ["kill-spy", "steal"] },
    ];
    const r = exportAcMission(m);
    expect(r.errors).toEqual([]);
    expect(r.mission?.missionType).toBe("assassinate");
    expect(r.mission?.objectives).toEqual([
      { type: "kill", title: "Kill the spy", targets: [0, 1], stage: 1 },
      { type: "loot", title: "Steal the ledger", targets: [0], stage: 1 },
      { type: "pickpocket", title: "Pickpocket the watchman", targets: [2], stage: 2 },
      { type: "loot", title: "Take the map", targets: [1], stage: 2 },
    ]);
    expect(r.mission?.objects).toEqual([
      { name: "Ledger chest", kind: "chest", x: 1, y: 0.5, z: 4, rot: 0 },
      { name: "City map", kind: "chest", x: -1, y: 3, z: 4, rot: 0 },
    ]);
    expect(r.mission?.npcs.map((n) => n.role)).toEqual(["target", "target", "informant"]);
    expect(r.mission?.nextMission).toBe("part_two");

    m.objectives.push({ id: "bad", type: "collect-item", title: "Kill a chest", params: { target: "player" } });
    expect(exportAcMission(m).errors.join()).toMatch(/Objective "bad"/);
  });
});
