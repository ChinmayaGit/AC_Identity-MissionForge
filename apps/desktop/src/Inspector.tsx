import type { BehaviourType, Entity, EntityKind, Mission, ObjectiveType } from "@missionforge/mission-format";
import { nextId } from "./missionChecks";
import {
  ADAPTER_ID, acRoles, assetId, CHARACTER_LABELS, CHARACTERS, findStart, followedPath, PATH_SPEEDS, propOf, yawDegrees, type AcOptions,
  type PathStick,
} from "@missionforge/ac-identity-adapter";
import { BEHAVIOURS, facing, KINDS, removeEntity, renameEntity, setEntityAt } from "./MissionBuilder";
import { routeSelection, type Placing } from "./Viewport";
import { updateRoute } from "./AcIdentityPanel";

/** Right panel: the selected entity, or the world and mission summary when nothing is selected. */
export function Inspector({ mission, selected, onSelect, onChange, onPlace }: {
  mission?: Mission; selected: string | null; onSelect: (id: string | null) => void; onChange: (m: Mission) => void;
  onPlace: (p: Placing) => void;
}) {
  if (!mission) return <p className="muted">Select or create a mission.</p>;
  const route = routeSelection(selected);
  if (route) return <RouteDetails mission={mission} sel={route} onSelect={onSelect} onChange={onChange} onPlace={onPlace} />;
  const i = mission.entities.findIndex((e) => e.id === selected);
  const e = mission.entities[i];
  return e ? <EntityDetails mission={mission} index={i} entity={e} onSelect={onSelect} onChange={onChange} onPlace={onPlace} />
    : <WorldDetails mission={mission} onSelect={onSelect} />;
}

function EntityDetails({ mission: m, index: i, entity: e, onSelect, onChange, onPlace }: {
  mission: Mission; index: number; entity: Entity; onSelect: (id: string | null) => void; onChange: (m: Mission) => void;
  onPlace: (p: Placing) => void;
}) {
  const isAc = m.game.adapterId === ADAPTER_ID;
  const role = isAc ? acRoles(m)[e.id] : undefined;
  const set = (next: Entity) => onChange(setEntityAt(m, i, next));
  const targetedBy = m.objectives.filter((o) => o.params?.target === e.id);
  return (
    <section aria-label="Selected entity" className="inspector-section">
      <div className="row spread">
        <h2>Selected</h2>
        <button onClick={() => onSelect(null)}>Deselect</button>
      </div>
      <label>Name<input aria-label="Selected name" value={e.name ?? ""} placeholder={e.id} onChange={(ev) => {
        const { name: _, ...rest } = e;
        set(ev.target.value ? { ...rest, name: ev.target.value } : rest);
      }} /></label>
      <label>Id<input aria-label="Selected id" value={e.id} onChange={(ev) => { onChange(renameEntity(m, i, ev.target.value)); onSelect(ev.target.value); }} /></label>
      <label>Kind<select aria-label="Selected kind" value={e.kind} onChange={(ev) => set({ ...e, kind: ev.target.value as EntityKind })}>
        {KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
      {isAc && e.kind === "npc" ? (
        <label>Character<select aria-label="Selected character" value={e.assetId} onChange={(ev) => set({ ...e, assetId: ev.target.value })}>
          {!e.assetId.startsWith("acid:") && <option value={e.assetId}>{e.assetId}</option>}
          {CHARACTERS.map((c) => <option key={c} value={assetId(c)}>{CHARACTER_LABELS[c]}</option>)}
        </select></label>
      ) : (
        <label>Asset<input aria-label="Selected asset" value={e.assetId} onChange={(ev) => set({ ...e, assetId: ev.target.value })} /></label>
      )}
      {role && <p><span className="muted">Game role:</span> <strong>{role}</strong></p>}
      <div className="xyz">
        {([0, 1, 2] as const).map((axis) => (
          <label key={axis}>{"XYZ"[axis]}
            <input aria-label={`Selected position ${"xyz"[axis]}`} type="number" step="any" value={e.transform.position[axis]} onChange={(ev) => {
              const position = [...e.transform.position] as Entity["transform"]["position"];
              position[axis] = Number(ev.target.value) || 0;
              set({ ...e, transform: { ...e.transform, position } });
            }} />
          </label>
        ))}
      </div>
      <button onClick={() => onPlace(e.kind === "player" && isAc ? { what: "start" } : { what: "entity", id: e.id })}>
        Place by clicking in the world (roofs too)
      </button>
      <label>Facing°<input aria-label="Selected facing" type="number" step="any" value={yawDegrees(e.transform.rotation)}
        onChange={(ev) => set({ ...e, transform: { ...e.transform, rotation: facing(Number(ev.target.value) || 0) } })} /></label>
      <label>Behaviour<select aria-label="Selected behaviour" value={e.behaviour?.type ?? ""} onChange={(ev) => {
        const { behaviour: _, ...rest } = e;
        set(ev.target.value ? { ...rest, behaviour: { type: ev.target.value as BehaviourType } } : rest);
      }}>
        <option value="">none</option>{BEHAVIOURS.map((b) => <option key={b}>{b}</option>)}</select></label>
      {isAc && e.kind === "npc" && <PathFollower mission={m} entity={e} set={set} />}
      <p className="muted small">{targetedBy.length ? `Target of: ${targetedBy.map((o) => o.title).join(", ")}` : "Not the target of any objective."}</p>
      {isAc && (e.kind === "npc" || propOf(e)) && <QuickObjectives mission={m} entity={e} onChange={onChange} />}
      <button onClick={() => { onChange(removeEntity(m, i)); onSelect(null); }}>Delete {e.name ?? e.id}</button>
    </section>
  );
}

/** Adds an objective on this person or object to the mission's list (Objectives & end tab sets the order). */
function QuickObjectives({ mission: m, entity: e, onChange }: { mission: Mission; entity: Entity; onChange: (m: Mission) => void }) {
  const name = e.name ?? e.id;
  const kinds: [string, ObjectiveType, string][] = propOf(e)
    ? [["Steal", "collect-item", `Steal from the ${name}`]]
    : [["Kill", "eliminate-target", `Kill ${name}`], ["Pickpocket", "collect-item", `Pickpocket ${name}`], ["Talk to", "interact", `Talk to ${name}`]];
  return (
    <div className="row wrap" aria-label="Add objective">
      <span className="muted small">Add objective:</span>
      {kinds.map(([label, type, title]) => (
        <button key={label} onClick={() => onChange({ ...m, objectives: [...m.objectives, {
          id: nextId(`${label.toLowerCase().replace(/ /g, "-")}-${e.id}`, m.objectives.map((o) => o.id)), type, title, params: { target: e.id },
        }] })}>{label}</button>
      ))}
    </div>
  );
}

/** "Path stick follower": walk a path stick with whoever it is attached to (behaviour patrol + params.path). */
function PathFollower({ mission: m, entity: e, set }: { mission: Mission; entity: Entity; set: (e: Entity) => void }) {
  const paths = (m.game.options as Partial<AcOptions> | undefined)?.paths ?? [];
  const leads = paths.find((p) => p.attachedTo === e.id);
  if (leads) return <p className="small">Leads path stick <strong>{leads.name}</strong></p>;
  if (!paths.length) return null;
  return (
    <label>Path stick follower<select aria-label="Path stick follower" value={followedPath(e) ?? ""} onChange={(ev) => {
      const { behaviour: _, ...rest } = e;
      set(ev.target.value ? { ...rest, behaviour: { type: "patrol", params: { path: ev.target.value } } } : rest);
    }}>
      <option value="">no: stays where placed</option>
      {paths.map((p) => <option key={p.id} value={p.id}>follows {p.name}</option>)}
    </select></label>
  );
}

function RouteDetails({ mission: m, sel, onSelect, onChange, onPlace }: {
  mission: Mission; sel: NonNullable<ReturnType<typeof routeSelection>>; onSelect: (id: string | null) => void;
  onChange: (m: Mission) => void; onPlace: (p: Placing) => void;
}) {
  const opts = (m.game.options ?? {}) as Partial<AcOptions>;
  // zones and paths share id / name / points; the path-only fields are read and written only when isPath
  const route = ((opts[sel.key] ?? []) as PathStick[]).find((r) => r.id === sel.id);
  if (!route) return <p className="muted">That zone or path no longer exists.</p>;
  const isPath = sel.key === "paths";
  const path = route;
  const what = isPath ? "path stick" : "restricted zone";
  const tag = isPath ? "path" : "zone";
  const edit = (change: (r: PathStick) => PathStick | null) => onChange(updateRoute(m, sel.key, sel.id, change as never));
  const npcs = m.entities.filter((e) => e.kind === "npc");
  const point = sel.point !== undefined ? route.points[sel.point] : undefined;
  const setFollower = (id: string, on: boolean) => onChange({ ...m, entities: m.entities.map((e) => {
    if (e.id !== id) return e;
    const { behaviour: _, ...rest } = e;
    return on ? { ...rest, behaviour: { type: "patrol" as const, params: { path: sel.id } } } : rest;
  }) });
  return (
    <section aria-label={`Selected ${what}`} className="inspector-section">
      <div className="row spread">
        <h2>{isPath ? "Path stick" : "Restricted zone"}</h2>
        <button onClick={() => onSelect(null)}>Deselect</button>
      </div>
      <label>Name<input aria-label={`${what} name`} value={route.name} onChange={(ev) => edit((r) => ({ ...r, name: ev.target.value }))} /></label>
      <p className="muted small">
        {isPath
          ? "The person it is attached to walks these points, followers walk with them as one group."
          : "Covers everything inside the outline, ground to sky (floors, stairs, roofs): the game checks only x and z. "
            + "A guard who notices you inside fills your alert fast; at full alert you are Exposed and every guard within "
            + "sight attacks, inside or out, until you break line of sight and hide. Red on the in-game mini map."}
      </p>
      {isPath && (
        <>
          <label>Attached to<select aria-label="Path attached to" value={path.attachedTo ?? ""} onChange={(ev) => {
            const id = ev.target.value;
            let next = updateRoute(m, "paths", sel.id, (r) => { const { attachedTo: _, ...rest } = r; return id ? { ...rest, attachedTo: id } : rest; });
            // the leader is not also a follower
            next = { ...next, entities: next.entities.map((e) => { if (e.id !== id || followedPath(e) !== sel.id) return e; const { behaviour: _, ...rest } = e; return rest; }) };
            onChange(next);
          }}>
            <option value="">nobody yet</option>
            {npcs.map((e) => <option key={e.id} value={e.id}>{e.name ?? e.id}</option>)}
          </select></label>
          <fieldset className="followers">
            <legend>Path stick followers</legend>
            {npcs.filter((e) => e.id !== path.attachedTo).map((e) => (
              <label key={e.id} className="check"><input type="checkbox" aria-label={`${e.name ?? e.id} follows`} checked={followedPath(e) === sel.id}
                onChange={(ev) => setFollower(e.id, ev.target.checked)} /> {e.name ?? e.id}</label>
            ))}
            {npcs.length === 0 && <span className="muted small">No people yet.</span>}
          </fieldset>
          <label className="check"><input type="checkbox" aria-label="Path loops" checked={path.loop}
            onChange={(ev) => edit((r) => ({ ...r, loop: ev.target.checked }))} /> Loop (else walk there and back)</label>
          <label>Speed<select aria-label="Path speed" value={path.speed} onChange={(ev) => edit((r) => ({ ...r, speed: ev.target.value as PathStick["speed"] }))}>
            {PATH_SPEEDS.map((s) => <option key={s}>{s}</option>)}</select></label>
        </>
      )}
      <p className="small">{route.points.length} {isPath ? "points" : "corners"}{!isPath && route.points.length < 3 ? " (needs 3)" : ""}{isPath && route.points.length < 2 ? " (needs 2)" : ""}</p>
      {point && (
        <div className="xyz">
          {(isPath ? [0, 1, 2] as const : [0, 2] as const).map((axis) => (
            <label key={axis}>{"XYZ"[axis]}
              <input aria-label={`Point ${"xyz"[axis]}`} type="number" step="any" value={point[axis]} onChange={(ev) => edit((r) => ({
                ...r, points: r.points.map((q, j) => { if (j !== sel.point) return q; const n = [...q] as typeof q; n[axis] = Number(ev.target.value) || 0; return n; }),
              }))} />
            </label>
          ))}
        </div>
      )}
      <div className="row">
        <button onClick={() => onPlace({ what: tag, id: sel.id })}>Add points by clicking</button>
        {point && <button onClick={() => { edit((r) => ({ ...r, points: r.points.filter((_, j) => j !== sel.point) })); onSelect(`${tag}:${sel.id}`); }}>Remove point</button>}
      </div>
      <button onClick={() => { onChange(updateRoute(m, sel.key, sel.id, () => null)); onSelect(null); }}>Delete {route.name}</button>
    </section>
  );
}

function WorldDetails({ mission: m, onSelect }: { mission: Mission; onSelect: (id: string | null) => void }) {
  const isAc = m.game.adapterId === ADAPTER_ID;
  const { scene, start } = isAc ? findStart(m.game.options as Partial<AcOptions> | undefined) : {};
  const roles = isAc ? acRoles(m) : {};
  const counts = Object.values(roles).reduce<Record<string, number>>((acc, r) => ({ ...acc, [r]: (acc[r] ?? 0) + 1 }), {});
  return (
    <section aria-label="World details" className="inspector-section">
      <h2>World</h2>
      {isAc ? (
        <>
          <p><strong>{scene?.label ?? "No scene chosen"}</strong>{start && <><br /><span className="muted">Start: {start.name}</span></>}</p>
          {start && <p className="muted small">Safe area x {start.area.x[0]}..{start.area.x[1]}, z {start.area.z[0]}..{start.area.z[1]}, ground {start.y}</p>}
          <p className="small">{Object.entries(counts).map(([r, n]) => `${n} ${r}`).join(" · ") || "No people yet"}</p>
        </>
      ) : <p className="muted small">Game: {m.game.adapterId}</p>}
      {isAc && (() => {
        const o = (m.game.options ?? {}) as Partial<AcOptions>;
        const routes = [...(o.restrictedAreas ?? []).map((r) => ({ key: `zone:${r.id}`, name: r.name, what: "restricted zone" })),
          ...(o.paths ?? []).map((r) => ({ key: `path:${r.id}`, name: r.name, what: "path stick" }))];
        return routes.length > 0 && (
          <>
            <h2>Zones &amp; paths</h2>
            <ul className="entity-list">
              {routes.map((r) => <li key={r.key}><button onClick={() => onSelect(r.key)}>{r.name} <span className="muted">{r.what}</span></button></li>)}
            </ul>
          </>
        );
      })()}
      <h2>Entities</h2>
      <ul className="entity-list">
        {m.entities.map((e) => (
          <li key={e.id}>
            <button onClick={() => onSelect(e.id)}>{e.name ?? e.id} <span className="muted">{roles[e.id] ?? e.kind}</span></button>
          </li>
        ))}
      </ul>
    </section>
  );
}
