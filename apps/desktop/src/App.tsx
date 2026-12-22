import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Mission } from "@missionforge/mission-format";
import { api, confirmDiscard, pickFolder, type Project, type RecentProject } from "./api";
import { EntitiesTable, MissionDetails, ObjectivesEditor } from "./MissionBuilder";
import { AcAssetLibrary, AcIdentityPanel, updateRoute, withStart } from "./AcIdentityPanel";
import { Inspector } from "./Inspector";
import { Viewport, type Placing } from "./Viewport";
import { ASSET_LABELS, findStart, isProp, type AcOptions, type Spawnable } from "@missionforge/ac-identity-adapter";
import { facing } from "./MissionBuilder";
import { newAcMission, newMission, nextId } from "./missionChecks";
import "./App.css";

type Open = { path: string; project: Project; saved: Project };
type Toast = { id: number; text: string };
type Theme = "dark" | "light";
const TABS = ["Assets", "Start & scene", "Mission", "Entities", "Objectives & end"] as const;
type Tab = (typeof TABS)[number];

/** A new AC Identity character (or chest) at a clicked point, facing the same way as the start. */
function spawn(m: Mission, character: Spawnable, position: [number, number, number]): { mission: Mission; id: string } {
  const id = nextId(character.replace(/_/g, "-"), m.entities.map((e) => e.id));
  const rot = findStart(m.game.options as Partial<AcOptions>).start?.spawn[3] ?? 0;
  return { id, mission: { ...m, entities: [...m.entities, {
    id, kind: isProp(character) ? "prop" : "npc", assetId: `acid:${character}`, name: ASSET_LABELS[character], transform: { position, rotation: facing(rot) },
  }] } };
}

/** Puts the start, the target area (same size, centred) or an entity at a point picked or dragged in the 3D view.
 * In AC Identity missions the player stands at the start, so moving the player moves the start. */
function place(m: Mission, what: Placing, [x, y, z]: [number, number, number]): Mission {
  const opts = (m.game.options ?? {}) as Partial<AcOptions>;
  const isAc = m.game.adapterId === "ac-identity";
  const player = what.what === "entity" && m.entities.find((e) => e.id === what.id)?.kind === "player";
  if (isAc && (what.what === "start" || player)) {
    const rot = findStart(opts).start?.spawn[3] ?? 0;
    return withStart(m, { spawn: [x, y, z, rot] });
  }
  if (isAc && what.what === "area") {
    const a = findStart(opts).start?.area ?? { x: [-5, 5], z: [-5, 5] };
    const hx = (a.x[1] - a.x[0]) / 2, hz = (a.z[1] - a.z[0]) / 2;
    const r = (n: number) => Math.round(n * 100) / 100;
    return withStart(m, { area: { x: [r(x - hx), r(x + hx)], z: [r(z - hz), r(z + hz)] }, y });
  }
  if (what.what !== "entity") return m;
  return { ...m, entities: m.entities.map((e) => (e.id === what.id ? { ...e, transform: { ...e.transform, position: [x, y, z] } } : e)) };
}

const errorText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong");

export default function App() {
  const [current, setCurrent] = useState<Open | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem("mf.theme") === "light" ? "light" : "dark"));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("mf.theme", theme);
  }, [theme]);

  const toast = useCallback((e: unknown) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text: errorText(e) }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const dirty = !!current && JSON.stringify(current.project) !== JSON.stringify(current.saved);

  // Guard the window close button against losing unsaved work.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    const off = getCurrentWindow().onCloseRequested(async (e) => {
      if (dirtyRef.current && !(await confirmDiscard())) e.preventDefault();
    });
    return () => void off.then((f) => f()).catch(() => {});
  }, []);

  return (
    <div className="app">
      {current ? (
        <Editor current={current} setCurrent={setCurrent} dirty={dirty} toast={toast} openSettings={() => setSettingsOpen(true)} />
      ) : (
        <Welcome onOpen={setCurrent} toast={toast} openSettings={() => setSettingsOpen(true)} />
      )}
      {settingsOpen && <Settings theme={theme} setTheme={setTheme} close={() => setSettingsOpen(false)} />}
      <div className="toasts" role="alert" aria-live="assertive">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.text}</span>
            <button aria-label="Dismiss" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>×</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Welcome({ onOpen, toast, openSettings }: { onOpen: (o: Open) => void; toast: (e: unknown) => void; openSettings: () => void }) {
  const [name, setName] = useState("");
  const [recent, setRecent] = useState<RecentProject[] | null>(null);

  useEffect(() => {
    api.recentProjects().then(setRecent, (e) => { toast(e); setRecent([]); });
  }, [toast]);

  const openAt = async (path: string) => {
    try {
      const project = await api.openProject(path);
      onOpen({ path, project, saved: project });
    } catch (e) {
      toast(e);
      setRecent((r) => r?.filter((x) => x.path !== path) ?? r);
    }
  };

  const create = async (ev: React.FormEvent) => {
    ev.preventDefault();
    try {
      const path = await pickFolder("Choose a folder for the new project");
      if (!path) return;
      const project = await api.createProject(path, name);
      onOpen({ path, project, saved: project });
    } catch (e) { toast(e); }
  };

  const browse = async () => {
    try {
      const path = await pickFolder("Open a MissionForge project folder");
      if (path) await openAt(path);
    } catch (e) { toast(e); }
  };

  return (
    <main className="welcome">
      <header className="welcome-head">
        <h1>AC_Identity-MissionForge</h1>
        <button onClick={openSettings}>Settings</button>
      </header>
      <section aria-labelledby="new-h">
        <h2 id="new-h">New project</h2>
        <form onSubmit={create} className="row">
          <label className="grow">
            <span className="sr-only">Project name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" maxLength={80} required />
          </label>
          <button type="submit" className="primary" disabled={!name.trim()}>Create…</button>
        </form>
      </section>
      <section aria-labelledby="open-h">
        <h2 id="open-h">Open</h2>
        <button onClick={browse}>Open project…</button>
        <h3>Recent projects</h3>
        {recent === null ? <p className="muted">Loading…</p> : recent.length === 0 ? (
          <p className="muted">No recent projects.</p>
        ) : (
          <ul className="recent">
            {recent.map((r) => (
              <li key={r.path}>
                <button onClick={() => openAt(r.path)}>
                  <strong>{r.name}</strong>
                  <span className="muted">{r.path}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function Editor({ current, setCurrent, dirty, toast, openSettings }: {
  current: Open; setCurrent: React.Dispatch<React.SetStateAction<Open | null>>; dirty: boolean; toast: (e: unknown) => void; openSettings: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<number | null>(current.project.missions.length ? 0 : null);
  const [errors, setErrors] = useState<string[][]>([]);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Assets");
  const [placing, setPlacing] = useState<Placing | null>(null);
  useEffect(() => {
    if (!placing) return;
    const esc = (e: KeyboardEvent) => {
      const drawing = placing.what === "zone" || placing.what === "path";
      if (e.key === "Enter" && drawing) e.preventDefault(); // else Enter re-clicks the focused Draw button: a second zone
      if (e.key === "Escape" || (e.key === "Enter" && drawing)) setPlacing(null);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [placing]);
  const { path, project } = current;
  // Undo / redo (Cmd/Ctrl+Z, Shift+Cmd+Z or Ctrl+Y): whole-project snapshots. Typing into one field with pauses under
  // a second is one step; every click, drag or placement is its own step.
  const history = useRef({ past: [] as Project[], future: [] as Project[], last: 0, field: null as Element | null });
  const setProject = (p: Project) => {
    const h = history.current;
    const now = Date.now();
    const field = document.activeElement?.matches("input:not([type=checkbox]), textarea") ? document.activeElement : null;
    if (!(field && field === h.field && now - h.last < 1000)) { h.past.push(project); if (h.past.length > 200) h.past.shift(); }
    h.last = now;
    h.field = field;
    h.future = [];
    setCurrent({ ...current, project: p });
  };
  const undo = (redo: boolean) => {
    const h = history.current;
    const next = (redo ? h.future : h.past).pop();
    if (!next) return;
    (redo ? h.past : h.future).push(project);
    h.last = 0;
    setCurrent({ ...current, project: next });
  };
  const undoRef = useRef(undo);
  undoRef.current = undo; // the key handler always undoes against the latest project

  // Schema errors come from the Rust validator (same schema file; keeps the CSP free of eval).
  const missionsJson = JSON.stringify(project.missions);
  useEffect(() => {
    let live = true;
    const ids = project.missions.map((m) => m.id);
    Promise.all(project.missions.map((m) => api.validateMission(m))).then((r) => {
      // Duplicate mission ids: the backend refuses to save them, so block here too.
      if (live) setErrors(r.map((e, i) => (ids.indexOf(ids[i]!) !== i ? [...e, `Mission id "${ids[i]}" is used by another mission`] : e)));
    }, toast);
    return () => { live = false; };
  }, [missionsJson]); // eslint-disable-line react-hooks/exhaustive-deps
  const invalid = errors.some((e) => e.length > 0);
  const selectedMission = selected !== null ? project.missions[selected] : undefined;
  const addAcMission = () => {
    setProject({ ...project, missions: [...project.missions, newAcMission(project.missions.map((m) => m.id))] });
    setSelected(project.missions.length);
  };
  const updateSelected = (m: Mission) => setProject({ ...project, missions: project.missions.map((x, i) => (i === selected ? m : x)) });

  const save = useCallback(async () => {
    if (saving || invalid) return;
    setSaving(true);
    try {
      await api.saveProject(path, project);
      setCurrent((c) => (c && c.path === path ? { ...c, saved: project } : c));
    } catch (e) { toast(e); } finally { setSaving(false); }
  }, [path, project, saving, invalid, setCurrent, toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (dirty) void save(); }
      // ours, also in text fields: their native undo would fight the controlled inputs
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undoRef.current(e.shiftKey); }
      if (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "y") { e.preventDefault(); undoRef.current(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, save]);

  const close = async () => {
    if (dirty && !(await confirmDiscard())) return;
    setCurrent(null);
  };

  const status = saving ? "Saving…" : dirty ? (invalid ? "Unsaved changes (fix mission errors to save)" : "Unsaved changes") : "Saved";

  return (
    <div className="editor">
      <header className="topbar">
        <strong className="title">{project.name}</strong>
        <span className={`status ${dirty ? "dirty" : ""}`} role="status" aria-live="polite">{status}</span>
        <span className="grow" />
        <button className="primary" onClick={save} disabled={!dirty || saving || invalid} title="Save (Ctrl/Cmd+S)">Save</button>
        <button onClick={openSettings}>Settings</button>
        <button onClick={close}>Close project</button>
      </header>
      <aside className="panel hierarchy" aria-label="Hierarchy">
        <h2>Hierarchy</h2>
        <ul className="missions">
          {project.missions.map((m, i) => (
            <li key={i}>
              <button className={i === selected ? "selected" : ""} aria-pressed={i === selected} onClick={() => { setSelected(i); setSelectedEntity(null); }}>
                {m.title || m.id} {errors[i]?.length ? <span className="err">(errors)</span> : null}
              </button>
            </li>
          ))}
        </ul>
        <div className="stack">
          <button onClick={() => {
            setProject({ ...project, missions: [...project.missions, newMission(project.missions.map((m) => m.id))] });
            setSelected(project.missions.length);
          }}>New mission</button>
          <button onClick={addAcMission}>New AC Identity mission</button>
        </div>
      </aside>
      <section className="viewport" aria-label="Viewport">
        <Viewport mission={selectedMission} selected={selectedEntity} onSelect={setSelectedEntity} onLoadWorld={addAcMission}
          placing={placing} onPick={(p) => {
            if (!selectedMission || !placing) return;
            if (placing.what === "spawn") { // stays on: every click spawns another one
              const { mission, id } = spawn(selectedMission, placing.character, p);
              updateSelected(mission);
              setSelectedEntity(id);
              return;
            }
            if (placing.what === "zone" || placing.what === "path") { // each click adds a point, until Enter / Esc
              const key = placing.what === "zone" ? "restrictedAreas" : "paths";
              updateSelected(updateRoute(selectedMission, key, placing.id, (r) => ({ ...r, points: [...r.points, p] })));
              setSelectedEntity(`${placing.what}:${placing.id}`);
              return;
            }
            updateSelected(place(selectedMission, placing, p));
            setPlacing(null);
          }}
          onRoutePoint={(key, id, i, p) => selectedMission && updateSelected(updateRoute(selectedMission, key, id,
            (r) => ({ ...r, points: r.points.map((q, j) => (j === i ? p : q)) })))}
          onRotate={(id, deg) => selectedMission && updateSelected(id === "@start"
            || (selectedMission.game.adapterId === "ac-identity" && selectedMission.entities.find((e) => e.id === id)?.kind === "player")
            ? withStart(selectedMission, { spawn: [...(findStart(selectedMission.game.options as Partial<AcOptions>).start?.spawn.slice(0, 3) ?? [0, 0, 0]), deg] as [number, number, number, number] })
            : { ...selectedMission, entities: selectedMission.entities.map((e) => (e.id === id ? { ...e, transform: { ...e.transform, rotation: facing(deg) } } : e)) })}
          onStartChange={(patch) => selectedMission && updateSelected(withStart(selectedMission, patch))}
          onMove={(id, position) => selectedMission && updateSelected(place(selectedMission, { what: "entity", id }, position))} />
      </section>
      <aside className="panel inspector" aria-label="Inspector">
        <Inspector mission={selectedMission} selected={selectedEntity} onSelect={setSelectedEntity} onChange={updateSelected} onPlace={setPlacing} />
        <section className="inspector-section project-section">
          <h2>Project</h2>
          <label>
            Project name
            <input value={project.name} maxLength={80} onChange={(e) => setProject({ ...project, name: e.target.value })} />
          </label>
          <p className="muted small">{path}</p>
        </section>
      </aside>
      <footer className="panel bottom">
        <div role="tablist" aria-label="Mission panels" className="tabs">
          {TABS.map((t) => (
            <button key={t} role="tab" id={`tab-${t}`} aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="tabpanel">
          {!selectedMission ? <p className="muted">Select or create a mission.</p> : (
            <>
              {tab === "Assets" && (
                <section aria-label="Asset library">
                  {selectedMission.game.adapterId === "ac-identity" ? (
                    <AcAssetLibrary mission={selectedMission} onChange={updateSelected} onPlace={setPlacing} />
                  ) : (
                    <p className="muted">Select an AC Identity mission to see its characters (or click New AC Identity mission).
                      Reading characters live from a running, paused game isn't built yet.</p>
                  )}
                </section>
              )}
              {tab === "Start & scene" && (selectedMission.game.adapterId === "ac-identity"
                ? <AcIdentityPanel mission={selectedMission} onChange={updateSelected} toast={toast} />
                : <p className="muted">Scene and start point settings apply to AC Identity missions.</p>)}
              {tab === "Mission" && (
                <MissionDetails mission={selectedMission} errors={errors[selected!] ?? []} onChange={updateSelected}
                  onDelete={() => {
                    setProject({ ...project, missions: project.missions.filter((_, i) => i !== selected) });
                    setSelected(null);
                    setSelectedEntity(null);
                  }} />
              )}
              {tab === "Entities" && (
                <EntitiesTable mission={selectedMission} onChange={updateSelected} selectedEntity={selectedEntity} onSelectEntity={setSelectedEntity} />
              )}
              {tab === "Objectives & end" && <ObjectivesEditor mission={selectedMission} onChange={updateSelected} />}
            </>
          )}
        </div>
      </footer>
    </div>
  );
}

function Settings({ theme, setTheme, close }: { theme: Theme; setTheme: (t: Theme) => void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={close} aria-labelledby="settings-h">
      <h2 id="settings-h">Settings</h2>
      <label>
        Theme
        <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </select>
      </label>
      <form method="dialog"><button className="primary">Done</button></form>
    </dialog>
  );
}
