import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import example from "../examples/rooftop-chase.mission.json" with { type: "json" };
import { validateMission } from "./index";

describe("mission-format", () => {
  it("accepts the example mission", () => {
    const r = validateMission(example);
    expect(r.ok ? [] : r.errors).toEqual([]);
  });

  it("rejects an unknown objective type", () => {
    const bad = structuredClone(example);
    bad.objectives[0]!.type = "fly-to-moon";
    expect(validateMission(bad).ok).toBe(false);
  });

  it("rejects a mission with no objectives", () => {
    expect(validateMission({ ...example, objectives: [] }).ok).toBe(false);
  });

  it("rejects unknown top-level fields", () => {
    expect(validateMission({ ...example, script: "rm -rf /" }).ok).toBe(false);
  });

  it("rejects ids that could be used as paths", () => {
    expect(validateMission({ ...example, id: "../escape" }).ok).toBe(false);
  });

  // Same fixtures as mission-engine's rejects_every_shared_invalid_fixture: keeps TS and Rust in step.
  const dir = new URL("../examples/invalid/", import.meta.url);
  const fixtures = readdirSync(dir);
  it("has shared invalid fixtures", () => expect(fixtures.length).toBeGreaterThanOrEqual(5));
  it.each(fixtures)("rejects shared invalid fixture %s", (f) => {
    expect(validateMission(JSON.parse(readFileSync(new URL(f, dir), "utf8"))).ok).toBe(false);
  });
});
