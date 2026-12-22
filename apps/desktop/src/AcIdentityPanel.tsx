import { useState } from "react";
import type { Mission } from "@missionforge/mission-format";
import {
  assetId, CHARACTER_LABELS, CHARACTERS, CUSTOM_START, exportAcMission, findStart, followedPath, isFighter, PROP_LABELS, PROPS, SCENES, TARGET_SLOTS,
  withCustomStart, withRoute, type AcOptions, type PathStick, type RestrictedZone, type StartPoint,
} from "@missionforge/ac-identity-adapter";
import type { Placing, RouteKey } from "./Viewport";
import { api, pickSavePath } from "./api";
import { nextId } from "./missionChecks";
import { facing } from "./MissionBuilder";

/** New options for the mission; the game always spawns the player at the start point, so the player entity follows. */
export function withOptions(mission: Mission, next: Partial<AcOptions>): Mission {
  const { start: sp } = findStart(next);
  const entities = sp
    ? mission.entities.map((e) => (e.kind === "player"
      ? { ...e, transform: { ...e.transform, position: [sp.spawn[0], sp.spawn[1], sp.spawn[2]] as [number, number, number], rotation: facing(sp.spawn[3]) } }
      : e))
    : mission.entities;
  return { ...mission, entities, game: { ...mission.game, options: next } };
}

/** Moves the start (player spawn) or target area: the start becomes a custom one (ADR-009). */
export function withStart(mission: Mission, patch: Partial<Omit<StartPoint, "name">>): Mission {
  return withOptions(mission, withCustomStart((mission.game.options ?? {}) as Partial<AcOptions>, patch));
}

type RouteOf<K extends RouteKey> = K extends "paths" ? PathStick : RestrictedZone;

/** A restricted zone or path stick changed by `change` (null deletes it; deleting a path also clears its followers). */
export function updateRoute<K extends RouteKey>(mission: Mission, key: K, id: string, change: (r: RouteOf<K>) => RouteOf<K> | null): Mission {
  const opts = (mission.game.options ?? {}) as Partial<AcOptions>;
  const route = (opts[key] ?? []).find((r) => r.id === id) as RouteOf<K> | undefined;
  if (!route) return mission;
  const next = change(route);
  const entities = next === null && key === "paths"
    ? mission.entities.map((e) => { if (followedPath(e) !== id) return e; const { behaviour: _, ...rest } = e; return rest; })
    : mission.entities;
  return { ...mission, entities, game: { ...mission.game, options: withRoute(opts, key, id, next as never) } };
}

/** A new, empty restricted zone or path stick; the caller then draws its points in the world. */
export function addRoute(mission: Mission, key: RouteKey): { mission: Mission; id: string } {
  const opts = (mission.game.options ?? {}) as Partial<AcOptions>;
  const taken = [...(opts.restrictedAreas ?? []), ...(opts.paths ?? [])].map((r) => r.id);
  const id = nextId(key === "paths" ? "path" : "zone", taken);
  const n = (opts[key] ?? []).length + 1;
  const route: RestrictedZone | PathStick = key === "paths"
    ? { id, name: `Path ${n}`, points: [], loop: true, speed: "walk" }
    : { id, name: `Restricted ${n}`, points: [] };
  return { id, mission: { ...mission, game: { ...mission.game, options: withRoute(opts, key, id, route as never) } } };
}

/** Scene / start point settings and export for missions whose game adapter is "ac-identity" (ADR-008). */
export function AcIdentityPanel({ mission, onChange, toast }: {
  mission: Mission; onChange: (m: Mission) => void; toast: (e: unknown) => void;
}) {
  const [exported, setExported] = useState<string | null>(null);
  const opts = (mission.game.options ?? {}) as Partial<AcOptions>;
  const { scene, start, custom } = findStart(opts);
  const result = exportAcMission(mission);

  // Switching scene or tested start keeps people standing at the same height above the new start's ground.
  const setOptions = (o: Partial<AcOptions>) => {
    const next = { ...opts, ...o };
    const dy = (findStart(next).start?.y ?? 0) - (start?.y ?? 0);
    const lifted = start && dy ? mission.entities.map((e) => (e.kind === "npc"
      ? { ...e, transform: { ...e.transform, position: [e.transform.position[0], Math.round((e.transform.position[1] + dy) * 100) / 100, e.transform.position[2]] as [number, number, number] } }
      : e)) : mission.entities;
    onChange(withOptions({ ...mission, entities: lifted }, next));
  };
  const num = (v: string) => Number(v) || 0;

  const doExport = async () => {
    if (!result.mission) return;
    try {
      const path = await pickSavePath(`${result.mission.missionId}.json`);
      if (!path) return;
      await api.exportFile(path, JSON.stringify(result.mission, null, 2) + "\n");
      setExported(path);
    } catch (e) { toast(e); }
  };

  return (
    <section aria-label="AC Identity">
      <h2>AC Identity</h2>
      <div className="grid2">
        <label>Scene
          <select aria-label="Scene" value={scene ? `${scene.region}|${scene.mood}` : ""} onChange={(e) => {
            const [region, mood] = e.target.value.split("|");
            const s = SCENES.find((x) => x.region === region && x.mood === mood);
            setOptions({ region, mood, startPoint: s?.startPoints[0]?.name });
          }}>
            <option value="">choose…</option>
            {SCENES.map((s) => <option key={`${s.region}|${s.mood}`} value={`${s.region}|${s.mood}`}>{s.label}</option>)}
          </select>
        </label>
        <label>Start point
          <select aria-label="Start point" value={start?.name ?? ""} disabled={!scene} onChange={(e) => (e.target.value === CUSTOM_START
            ? onChange(withStart(mission, {})) : setOptions({ startPoint: e.target.value }))}>
            {scene?.startPoints.map((p) => <option key={p.name}>{p.name}</option>)}
            <option value={CUSTOM_START}>Custom (placed in the world)</option>
          </select>
        </label>
        <label>Plays in
          <select aria-label="Plays in" value={opts.targetSlot ?? "both"} onChange={(e) => setOptions({ targetSlot: e.target.value as AcOptions["targetSlot"] })}>
            {TARGET_SLOTS.map((t) => <option key={t} value={t}>{t === "both" ? "Contracts + Italy mission 1" : t === "story_0015" ? "Contracts" : "Italy mission 1"}</option>)}
          </select>
        </label>
        <label>Next mission (when won)
          <input aria-label="Next mission" placeholder="mission id, e.g. part_two" value={opts.nextMission ?? ""}
            onChange={(e) => setOptions({ nextMission: e.target.value || undefined })} />
        </label>
      </div>
      {start && !custom && (
        <p className="muted small">
          Place people inside x {start.area.x[0]}..{start.area.x[1]}, z {start.area.z[0]}..{start.area.z[1]}, at height {start.y}.
          Drag the start or the target area in the 3D view (or use Assets → Place) to make a custom start.
        </p>
      )}
      {start && custom && (
        <div aria-label="Custom start" className="custom-start">
          <p className="muted small">Custom start: drag the Start ring and the target area's handle in the 3D view, or type values.</p>
          <div className="grid4">
            {(["x", "y", "z"] as const).map((a, i) => (
              <label key={a}>Start {a}<input aria-label={`Start ${a}`} type="number" step="any" value={start.spawn[i]}
                onChange={(e) => { const s = [...start.spawn] as StartPoint["spawn"]; s[i] = num(e.target.value); onChange(withStart(mission, { spawn: s })); }} /></label>
            ))}
            <label>Start facing°<input aria-label="Start facing" type="number" step="any" value={start.spawn[3]}
              onChange={(e) => onChange(withStart(mission, { spawn: [start.spawn[0], start.spawn[1], start.spawn[2], num(e.target.value)] }))} /></label>
            {(["x", "z"] as const).map((a) => ([0, 1] as const).map((j) => (
              <label key={a + j}>Area {a} {j ? "to" : "from"}<input aria-label={`Area ${a} ${j ? "to" : "from"}`} type="number" step="any" value={start.area[a][j]}
                onChange={(e) => { const r = [...start.area[a]] as [number, number]; r[j] = num(e.target.value); onChange(withStart(mission, { area: { ...start.area, [a]: r } })); }} /></label>
            )))}
          </div>
        </div>
      )}
      <div className="checks" aria-label="AC Identity export check">
        {result.errors.length === 0 && <p className="ok">Ready to export as an AC Identity {result.mission?.objectives
          ? `mission with ${result.mission.objectives.length} objectives in ${new Set(result.mission.objectives.map((o) => o.stage)).size} stage(s)`
          : `${result.mission?.missionType} mission`}{result.mission?.nextMission ? `, then ${result.mission.nextMission}` : ""}.</p>}
        {result.errors.map((e) => <p key={e} className="err">Error: {e}</p>)}
        {result.warnings.map((w) => <p key={w} className="warn">Warning: {w}</p>)}
      </div>
      <div className="row">
        <button className="primary" disabled={!result.mission} onClick={doExport}>Export to AC Identity…</button>
      </div>
      {exported && (
        <p className="ok small" role="status">
          Exported to {exported}. On your phone: AC Identity Server → Upload → Upload File, then start the game and open Contracts (or Italy → mission 1).
        </p>
      )}
    </section>
  );
}

/** The AC Identity asset library: the start and target area (Place, then click in the world) and the characters (Add puts
 * one in the middle of the target area; Click to spawn puts one wherever you click, until Esc). */
export function AcAssetLibrary({ mission, onChange, onPlace }: {
  mission: Mission; onChange: (m: Mission) => void; onPlace: (p: Placing) => void;
}) {
  const { start } = findStart(mission.game.options as Partial<AcOptions> | undefined);
  return (
    <ul className="asset-grid">
      <li className="asset asset-start">
        <strong>Start point</strong>
        <span className="muted small">Where the player spawns. Any floor or roof.</span>
        <button aria-label="Place Start point" onClick={() => onPlace({ what: "start" })}>Place</button>
      </li>
      <li className="asset asset-start">
        <strong>Target area</strong>
        <span className="muted small">Where targets and guards go. Keeps its size.</span>
        <button aria-label="Place Target area" onClick={() => onPlace({ what: "area" })}>Place</button>
      </li>
      <li className="asset asset-zone">
        <strong>Restricted zone</strong>
        <span className="muted small">Ground to sky. Seen inside: alert fills fast, then every guard in sight attacks.</span>
        <button aria-label="Draw restricted zone" onClick={() => { const r = addRoute(mission, "restrictedAreas"); onChange(r.mission); onPlace({ what: "zone", id: r.id }); }}>Draw</button>
      </li>
      <li className="asset asset-path">
        <strong>Path stick</strong>
        <span className="muted small">A patrol route. Attach it to anyone; followers walk it with them.</span>
        <button aria-label="Draw path stick" onClick={() => { const r = addRoute(mission, "paths"); onChange(r.mission); onPlace({ what: "path", id: r.id }); }}>Draw</button>
      </li>
      {PROPS.map((p) => (
        <li key={p} className="asset asset-prop">
          <strong>{PROP_LABELS[p]}</strong>
          <span className="muted small">To steal: open it. Ground, bench, roof, anywhere. Put maps or info to find in a chest.</span>
          <button aria-label={`Spawn ${PROP_LABELS[p]} by clicking`} onClick={() => onPlace({ what: "spawn", character: p })}>Click to place</button>
        </li>
      ))}
      {CHARACTERS.map((c) => (
        <li key={c} className="asset">
          <strong>{CHARACTER_LABELS[c]}</strong>
          <span className="muted small">{isFighter(c) ? "Fighter: target, suspect or guard" : "Non-fighter: civilian, prisoner or informant"}</span>
          <button aria-label={`Add ${CHARACTER_LABELS[c]}`} onClick={() => {
            const x = start ? (start.area.x[0] + start.area.x[1]) / 2 : 0;
            const z = start ? (start.area.z[0] + start.area.z[1]) / 2 : 0;
            const id = nextId(c.replace(/_/g, "-"), mission.entities.map((e) => e.id));
            onChange({ ...mission, entities: [...mission.entities, {
              id, kind: "npc", assetId: assetId(c), name: CHARACTER_LABELS[c], transform: { position: [x, start?.y ?? 0, z] },
            }] });
          }}>Add</button>
          <button aria-label={`Spawn ${CHARACTER_LABELS[c]} by clicking`} onClick={() => onPlace({ what: "spawn", character: c })}>Click to spawn</button>
        </li>
      ))}
    </ul>
  );
}
