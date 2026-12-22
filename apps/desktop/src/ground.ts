// Floors and roofs of the extracted world (ADR-009), for keeping people on something they can stand on.
// Heights are the same in mission (Unity) and view space; only z is negated.

/** People this far above or below a surface are moved onto it (stairs, kerbs, uneven floors, a hand-placed y). */
export const SETTLE_RANGE = 1.5;
/** A surface this close above someone's feet means their head is in a wall, a ceiling or the ground. */
const HEAD = 1.7;
const CELL = 4; // metres per grid cell

export type Ground = (x: number, z: number) => number[];

/** Grid index over triangles given in view space (x, y, -z), as flat [ax, ay, az, bx, by, bz, cx, cy, cz] arrays. */
export function groundIndex(triangles: Iterable<Float32Array>): Ground {
  const cells = new Map<string, number[]>();
  for (const t of triangles) {
    for (let i = 0; i + 8 < t.length; i += 9) {
      const xs = [t[i]!, t[i + 3]!, t[i + 6]!], zs = [t[i + 2]!, t[i + 5]!, t[i + 8]!];
      for (let cx = Math.floor(Math.min(...xs) / CELL); cx <= Math.floor(Math.max(...xs) / CELL); cx++) {
        for (let cz = Math.floor(Math.min(...zs) / CELL); cz <= Math.floor(Math.max(...zs) / CELL); cz++) {
          const k = `${cx},${cz}`;
          let list = cells.get(k);
          if (!list) cells.set(k, (list = []));
          for (let j = 0; j < 9; j++) list.push(t[i + j]!);
        }
      }
    }
  }
  /** Heights of every surface straight above or below a mission (Unity) point, lowest first. */
  return (x, z) => {
    const vz = -z;
    const list = cells.get(`${Math.floor(x / CELL)},${Math.floor(vz / CELL)}`) ?? [];
    const out: number[] = [];
    for (let i = 0; i < list.length; i += 9) {
      const ax = list[i]!, ay = list[i + 1]!, az = list[i + 2]!, bx = list[i + 3]!, by = list[i + 4]!, bz = list[i + 5]!;
      const cx = list[i + 6]!, cy = list[i + 7]!, cz = list[i + 8]!;
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue; // vertical wall: no floor here
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (vz - cz)) / d;
      const l2 = ((cz - az) * (x - cx) + (ax - cx) * (vz - cz)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 >= 0 && l2 >= 0 && l3 >= 0) out.push(l1 * ay + l2 * by + l3 * cy);
    }
    // a point on an edge shared by two triangles hits both: keep one height per surface
    return out.sort((a, b) => a - b).filter((h, i, a) => i === 0 || h - a[i - 1]! > 0.05);
  };
}

export type Settled = { y: number; moved: boolean; problem?: string };

/** Where someone at height y ends up: on the nearest surface within SETTLE_RANGE (they fall down or step up onto it),
 * with a problem when nothing is in reach or their head would be inside something. */
export function settle(ground: Ground, [x, y, z]: [number, number, number]): Settled {
  const hs = ground(x, z);
  if (!hs.length) return { y, moved: false, problem: "nothing to stand on here (outside the map?)" };
  const near = hs.filter((h) => Math.abs(h - y) <= SETTLE_RANGE).sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
  const round = (n: number) => Math.round(n * 100) / 100;
  if (near === undefined) {
    const below = hs.filter((h) => h < y).pop();
    const above = hs.find((h) => h > y);
    if (above !== undefined && (below === undefined || y - below > above - y)) {
      return { y, moved: false, problem: `${round(above - y)} m below a surface: move it up (it may be inside a wall or under the ground)` };
    }
    return { y, moved: false, problem: `floating ${round(y - below!)} m above the floor: move it down or onto a roof` };
  }
  const settled = round(near);
  const head = hs.find((h) => h > settled + 0.2 && h < settled + HEAD);
  return {
    y: settled, moved: settled !== y,
    ...(head !== undefined ? { problem: `something ${round(head - settled)} m above its feet: it may be inside a wall or under a ceiling` } : {}),
  };
}
