import { describe, expect, it } from "vitest";
import { groundIndex, settle } from "./ground";

// A 20 x 20 m floor at y 0 and a 4 x 4 m roof at y 6 over x 0..4, Unity z 0..4 (view z 0..-4), in view space.
const quad = (x0: number, x1: number, vz0: number, vz1: number, y: number) => new Float32Array([
  x0, y, vz0, x1, y, vz0, x1, y, vz1,
  x0, y, vz0, x1, y, vz1, x0, y, vz1,
]);
const ground = groundIndex([quad(-10, 10, 10, -10, 0), quad(0, 4, 0, -4, 6)]);

describe("ground", () => {
  it("finds every surface above or below a point", () => {
    expect(ground(2, 2)).toEqual([0, 6]);
    expect(ground(-5, 5)).toEqual([0]);
    expect(ground(50, 50)).toEqual([]);
  });

  it("a little high or low settles onto the nearest surface", () => {
    expect(settle(ground, [-5, 0.8, 5])).toEqual({ y: 0, moved: true });
    expect(settle(ground, [-5, -1.2, 5])).toEqual({ y: 0, moved: true }); // steps up out of the ground
    expect(settle(ground, [2, 5.3, 2])).toEqual({ y: 6, moved: true }); // onto the roof
    expect(settle(ground, [-5, 0, 5])).toEqual({ y: 0, moved: false });
  });

  it("too far from any surface: a warning, and the height is left alone", () => {
    expect(settle(ground, [-5, 4, 5])).toMatchObject({ y: 4, moved: false, problem: expect.stringMatching(/floating 4 m/) });
    expect(settle(ground, [-5, -3, 5])).toMatchObject({ y: -3, problem: expect.stringMatching(/3 m below a surface: move it up/) });
    expect(settle(ground, [50, 0, 50]).problem).toMatch(/nothing to stand on/);
  });

  it("head inside something", () => {
    const low = groundIndex([quad(-10, 10, 10, -10, 0), quad(0, 4, 0, -4, 1)]); // a 1 m slab
    expect(settle(low, [2, -0.5, 2])).toMatchObject({ y: 0, problem: expect.stringMatching(/inside a wall/) });
  });
});
