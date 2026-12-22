import type {
  BehaviourType, ConditionType, Entity, EntityKind, Mission, Objective, ObjectiveType,
} from "@missionforge/mission-format";
import { ADAPTER_ID, CHARACTERS, PROPS, assetId, yawDegrees } from "@missionforge/ac-identity-adapter";
import { nextId, referenceWarnings } from "./missionChecks";

// Mission editing sections, shown as tabs in the editor's bottom panel (and the inspector for one entity).

export const KINDS: EntityKind[] = ["player", "npc", "prop", "marker", "zone"];
export const BEHAVIOURS: BehaviourType[] = ["idle", "patrol", "walk-route", "follow", "flee", "investigate", "search", "guard", "escort", "chase", "attack", "defend"];
const OBJECTIVES: ObjectiveType[] = ["reach-location", "find-object", "collect-item", "interact", "follow-npc", "eliminate-target", "escort-npc", "survive", "search-area", "escape"];
const CONDITIONS: ConditionType[] = ["player-dies", "target-dies", "detected", "timer-expires", "leave-area"];

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x));
const removeAt = <T,>(list: T[], i: number) => list.filter((_, j) => j !== i);

/** Quaternion for a facing in degrees around the up axis (0 = +Z, 90 = +X). */
export const facing = (deg: number): [number, number, number, number] => {
  const r = (deg * Math.PI) / 360;
  return [0, Math.sin(r), 0, Math.cos(r)];
};

export const setEntityAt = (m: Mission, i: number, e: Entity): Mission => ({ ...m, entities: replaceAt(m.entities, i, e) });

/** Rename an entity and keep objective targets pointing at it. */
export function renameEntity(m: Mission, i: number, id: string): Mission {
  const old = m.entities[i]!.id;
  const objectives = m.objectives.map((o) => (o.params?.target === old ? { ...o, params: { ...o.params, target: id } } : o));
  return { ...m, entities: replaceAt(m.entities, i, { ...m.entities[i]!, id }), objectives };
}

export const removeEntity = (m: Mission, i: number): Mission => ({ ...m, entities: removeAt(m.entities, i) });

export function MissionDetails({ mission: m, errors, onChange, onDelete }: {
  mission: Mission; errors: string[]; onChange: (m: Mission) => void; onDelete: () => void;
}) {
  const warnings = referenceWarnings(m);
  return (
    <section aria-label="Mission details" className="builder">
      <div className="row spread">
        <h2>Mission</h2>
        <button onClick={onDelete}>Delete mission</button>
      </div>
      <div className="grid2">
        <label>Title<input value={m.title} maxLength={120} onChange={(e) => onChange({ ...m, title: e.target.value })} /></label>
        <label>Mission id<input value={m.id} onChange={(e) => onChange({ ...m, id: e.target.value })} /></label>
        <label>Game adapter<input value={m.game.adapterId} onChange={(e) => onChange({ ...m, game: { ...m.game, adapterId: e.target.value } })} /></label>
      </div>
      <label>Description
        <textarea rows={2} value={m.description ?? ""} onChange={(e) => {
          const { description: _, ...rest } = m;
          onChange(e.target.value ? { ...rest, description: e.target.value } : rest);
        }} />
      </label>
      <div className="checks" aria-label="Validation">
        {errors.length === 0 && warnings.length === 0 && <p className="ok">Mission is valid.</p>}
        {errors.map((e) => <p key={e} className="err">Error: {e}</p>)}
        {warnings.map((w) => <p key={w} className="warn">Warning: {w}</p>)}
      </div>
    </section>
  );
}

export function EntitiesTable({ mission: m, onChange, selectedEntity, onSelectEntity }: {
  mission: Mission; onChange: (m: Mission) => void; selectedEntity: string | null; onSelectEntity: (id: string | null) => void;
}) {
  const entityIds = m.entities.map((e) => e.id);
  const setEntity = (i: number, e: Entity) => onChange(setEntityAt(m, i, e));
  return (
    <section aria-label="Entities" className="builder">
      <div className="row spread">
        <h2>Entities</h2>
        <button onClick={() => onChange({ ...m, entities: [...m.entities, {
          id: nextId("npc", entityIds), kind: "npc",
          assetId: m.game.adapterId === ADAPTER_ID ? assetId("civilian_male") : "example:npc",
          transform: { position: [0, 0, 0] },
        }] })}>Add entity</button>
      </div>
      <table>
        <thead><tr><th /><th>Id</th><th>Kind</th><th>Asset</th><th>Position x, y, z</th><th>Facing°</th><th>Behaviour</th><th /></tr></thead>
        <tbody>
          {m.entities.map((e, i) => (
            <tr key={i} className={e.id === selectedEntity ? "selected-row" : ""}>
              <td><button aria-label={`Select ${e.id}`} aria-pressed={e.id === selectedEntity} onClick={() => onSelectEntity(e.id)}>◎</button></td>
              <td><input aria-label="Entity id" value={e.id} onChange={(ev) => {
                onChange(renameEntity(m, i, ev.target.value));
                if (e.id === selectedEntity) onSelectEntity(ev.target.value);
              }} /></td>
              <td><select aria-label="Kind" value={e.kind} onChange={(ev) => setEntity(i, { ...e, kind: ev.target.value as EntityKind })}>
                {KINDS.map((k) => <option key={k}>{k}</option>)}</select></td>
              <td><input aria-label="Asset id" list="known-assets" value={e.assetId} onChange={(ev) => setEntity(i, { ...e, assetId: ev.target.value })} /></td>
              <td className="xyz">{([0, 1, 2] as const).map((axis) => (
                <input key={axis} aria-label={`Position ${"xyz"[axis]}`} type="number" step="any" value={e.transform.position[axis]}
                  onChange={(ev) => {
                    const position = [...e.transform.position] as Entity["transform"]["position"];
                    position[axis] = Number(ev.target.value) || 0;
                    setEntity(i, { ...e, transform: { ...e.transform, position } });
                  }} />
              ))}</td>
              <td><input aria-label="Facing" type="number" step="any" className="narrow" value={yawDegrees(e.transform.rotation)}
                onChange={(ev) => setEntity(i, { ...e, transform: { ...e.transform, rotation: facing(Number(ev.target.value) || 0) } })} /></td>
              <td><select aria-label="Behaviour" value={e.behaviour?.type ?? ""} onChange={(ev) => {
                const { behaviour: _, ...rest } = e;
                setEntity(i, ev.target.value ? { ...rest, behaviour: { type: ev.target.value as BehaviourType } } : rest);
              }}>
                <option value="">none</option>{BEHAVIOURS.map((b) => <option key={b}>{b}</option>)}</select></td>
              <td><button aria-label={`Remove entity ${e.id}`} onClick={() => {
                onChange(removeEntity(m, i));
                if (e.id === selectedEntity) onSelectEntity(null);
              }}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <datalist id="known-assets">
        {m.game.adapterId === ADAPTER_ID && [...CHARACTERS, ...PROPS].map((c) => <option key={c} value={`acid:${c}`} />)}
      </datalist>
    </section>
  );
}

export function ObjectivesEditor({ mission: m, onChange }: { mission: Mission; onChange: (m: Mission) => void }) {
  const entityIds = m.entities.map((e) => e.id);
  const setObjective = (i: number, o: Objective) => onChange({ ...m, objectives: replaceAt(m.objectives, i, o) });
  return (
    <div className="builder">
      <section aria-label="Objectives">
        <div className="row spread">
          <h2>Objectives</h2>
          <button onClick={() => {
            const ids = m.objectives.map((o) => o.id);
            const prev = ids[ids.length - 1];
            onChange({ ...m, objectives: [...m.objectives, {
              id: nextId("objective", ids), type: "reach-location", title: "New objective", ...(prev ? { dependsOn: [prev] } : {}),
            }] });
          }}>Add objective</button>
        </div>
        {m.game.adapterId === ADAPTER_ID && (
          <p className="muted small">
            AC Identity: eliminate-target = kill a person · collect-item = steal a chest, or pickpocket a person ·
            interact = talk to a person. "Depends on" makes stages: an objective starts once the ones it depends on are done
            (kill the courier, then take the map). Several kills in one stage count as one "kill 2" objective.
            Select a person or chest in the world to add objectives quickly.
          </p>
        )}
        {m.objectives.map((o, i) => (
          <fieldset key={i} className="objective" aria-label={`Objective ${o.id}`}>
            <div className="grid2">
              <label>Id<input aria-label="Objective id" value={o.id} onChange={(ev) => setObjective(i, { ...o, id: ev.target.value })} /></label>
              <label>Type<select aria-label="Objective type" value={o.type} onChange={(ev) => setObjective(i, { ...o, type: ev.target.value as ObjectiveType })}>
                {OBJECTIVES.map((t) => <option key={t}>{t}</option>)}</select></label>
              <label>Title<input aria-label="Objective title" value={o.title} maxLength={120} onChange={(ev) => setObjective(i, { ...o, title: ev.target.value })} /></label>
              {o.type === "survive" ? (
                <label>Seconds<input aria-label="Objective seconds" type="number" min={1} value={Number(o.params?.seconds ?? 60)}
                  onChange={(ev) => setObjective(i, { ...o, params: { ...o.params, seconds: Number(ev.target.value) || 1 } })} /></label>
              ) : (
                <label>Target<select aria-label="Objective target" value={String(o.params?.target ?? "")} onChange={(ev) => {
                  const { target: _, ...params } = o.params ?? {};
                  setObjective(i, { ...o, params: ev.target.value ? { ...params, target: ev.target.value } : params });
                }}>
                  <option value="">none</option>{entityIds.map((id) => <option key={id}>{id}</option>)}</select></label>
              )}
            </div>
            <div className="row wrap">
              <span className="muted">Depends on:</span>
              {m.objectives.filter((x) => x.id !== o.id).map((x) => (
                <label key={x.id} className="check">
                  <input type="checkbox" checked={o.dependsOn?.includes(x.id) ?? false} onChange={(ev) => {
                    const deps = ev.target.checked ? [...(o.dependsOn ?? []), x.id] : (o.dependsOn ?? []).filter((d) => d !== x.id);
                    const { dependsOn: _, ...rest } = o;
                    setObjective(i, deps.length ? { ...rest, dependsOn: deps } : rest);
                  }} />{x.id}
                </label>
              ))}
              <label className="check"><input type="checkbox" checked={o.optional ?? false} onChange={(ev) => {
                const { optional: _, ...rest } = o;
                setObjective(i, ev.target.checked ? { ...rest, optional: true } : rest);
              }} />optional</label>
              <span className="grow" />
              <button onClick={() => onChange({ ...m, objectives: removeAt(m.objectives, i) })}>Remove objective</button>
            </div>
          </fieldset>
        ))}
      </section>

      <section aria-label="Fail conditions">
        <div className="row spread">
          <h2>End: fail conditions</h2>
          <button onClick={() => onChange({ ...m, failConditions: [...(m.failConditions ?? []), { type: "detected" }] })}>Add fail condition</button>
        </div>
        <p className="muted small">The mission succeeds when every required objective is done, and fails on any of these.</p>
        {(m.failConditions ?? []).map((c, i) => (
          <div key={i} className="row">
            <select aria-label="Fail condition" value={c.type} onChange={(ev) => onChange({ ...m, failConditions: replaceAt(m.failConditions!, i, { ...c, type: ev.target.value as ConditionType }) })}>
              {CONDITIONS.map((t) => <option key={t}>{t}</option>)}</select>
            <button onClick={() => onChange({ ...m, failConditions: removeAt(m.failConditions!, i) })}>Remove</button>
          </div>
        ))}
      </section>
    </div>
  );
}
