// In-memory stand-in for the Rust backend, installed before the app loads.
// State lives in localStorage so it survives a page reload ("app restart").
// shortcut: duplicates project.rs rules the UI depends on; the real rules are unit-tested in Rust.
(() => {
  const load = () => JSON.parse(localStorage.getItem("mock.fs") || '{"projects":{},"recent":[]}');
  const store = (fs) => localStorage.setItem("mock.fs", JSON.stringify(fs));
  const remember = (fs, path, name) => {
    fs.recent = [{ path, name }, ...fs.recent.filter((r) => r.path !== path)].slice(0, 10);
  };
  const handlers = {
    "plugin:dialog|open": () => localStorage.getItem("mock.nextFolder"),
    "plugin:dialog|save": () => localStorage.getItem("mock.savePath"),
    export_file: ({ path, contents }) => {
      if (!path.endsWith(".json")) throw "Export files must end in .json";
      const fs = load(); fs.exports = { ...fs.exports, [path]: contents }; store(fs);
      return null;
    },
    "plugin:dialog|message": () => (localStorage.getItem("mock.ask") === "no" ? "No" : "Yes"),
    "plugin:event|listen": () => 1,
    "plugin:event|unlisten": () => null,
    recent_projects: () => load().recent,
    world_scenes: () => [],
    world_file: ({ scene }) => { throw `World ${scene} is not extracted yet (run tools/ac-world/extract.sh)`; },
    // Real schema validation, run in the Node test process (see project.spec.ts exposeFunction).
    validate_mission: async ({ mission }) => { const r = await window.__mfValidate(mission); return r.ok ? [] : r.errors; },
    create_project: ({ path, name }) => {
      const fs = load();
      if (fs.projects[path]) throw `${path} already contains a MissionForge project`;
      if (!name.trim() || name.trim().length > 80) throw "Project name must be 1–80 characters";
      const p = { formatVersion: "0.1.0", name: name.trim(), missions: [] };
      fs.projects[path] = p; remember(fs, path, p.name); store(fs);
      return p;
    },
    open_project: ({ path }) => {
      const fs = load();
      const p = fs.projects[path];
      if (!p) { fs.recent = fs.recent.filter((r) => r.path !== path); store(fs); throw `No MissionForge project in ${path}`; }
      remember(fs, path, p.name); store(fs);
      return p;
    },
    save_project: async ({ path, project }) => {
      await new Promise((r) => setTimeout(r, Number(localStorage.getItem("mock.saveDelay") || 0)));
      const fs = load();
      fs.projects[path] = project; remember(fs, path, project.name); store(fs);
      return null;
    },
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: (cb) => { const id = Math.floor(Math.random() * 1e9); window[`_${id}`] = cb; return id; },
    unregisterCallback: (id) => { delete window[`_${id}`]; },
    invoke: async (cmd, args) => {
      const h = handlers[cmd];
      if (!h) throw `mock: unhandled command ${cmd}`;
      return h(args);
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
})();
