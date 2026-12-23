# AC_Identity-MissionForge

A desktop mission builder for **Assassin's Creed Identity** (offline build). It shows the real game world in 3D,
lets you place people, chests, a start point, restricted zones and patrol paths anywhere (ground, benches,
roofs), and build an objective list. It exports a mission JSON that the AC Identity Server app turns into a
playable mission.

Built with Tauri 2, React and three.js (React Three Fiber). Rust handles the project files and the world loading.

## Related project

The game side lives in **[AC_Identity-Rebuild](https://github.com/ChinmayaGit/AC_Identity-Rebuild)**
(local folder: `../AC_Identity-Rebuild`). It holds:

- the offline-patched game APK and the title patch,
- the Flutter **AC Identity Server** app (`offline/companion_server`), which serves missions to the game,
- the **mission compiler**, which turns the JSON exported here into the game's mission binary:
  `offline/companion_server/lib/mission_compiler.dart`,
- the JSON format spec: `skills/ac-identity-mission-creator/CUSTOM_MISSION_SPEC.md` (a copy is in
  `offline/companion_server/assets/skill/`; keep both the same).

A change to the export format needs a change in both repos: `adapters/ac-identity/src/export.ts` here, and the
compiler plus spec there. To check an export against the real compiler:

```
cd ../AC_Identity-Rebuild/offline/companion_server
dart run tool/compile_mission.dart <mission.json> <out.bin>
```

## Screenshots

The mission editor: the 3D world in the middle, hierarchy on the left, inspector on the right, mission tabs below.

![Editor overview](docs/screenshots/editor-overview.jpg)

Restricted zone (red) and path stick (blue, dashed) seen from above. The inspector sets a guard to follow the path.

![Zones and paths](docs/screenshots/zones-and-paths.jpg)

Path stick points (numbered) next to the start ring and the target area.

![Path stick](docs/screenshots/path-stick.jpg)

NPC behaviours: patrol, follow, guard, escort, attack and more.

![Behaviours](docs/screenshots/behaviours.jpg)

Objectives and stages: kill, pickpocket or talk to a person, with "Depends on" making stages.

![Objectives](docs/screenshots/objectives.jpg)

## Quick start

```
npm install
npm run check                          # typecheck, Vitest, Playwright e2e, cargo test, clippy
cd apps/desktop && npm run tauri dev   # run the app
cd apps/desktop && npx tauri build --debug --bundles app   # build target/debug/bundle/macos/AC_Identity-MissionForge.app
```

Requirements: Node + npm (not bun or pnpm), Rust, Python 3 (for the world extraction).

## Installation

### macOS

1. Install the Xcode command line tools: `xcode-select --install`
2. Install Rust: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`
3. Install Node.js (LTS, includes npm) from https://nodejs.org or `brew install node`
4. Python 3 (only for the world extraction): `brew install python`
5. Build and run:

```
npm install
cd apps/desktop
npm run tauri dev                         # run in development mode (hot reload)
npm run tauri build -- --bundles app      # release build
open ../../target/release/bundle/macos/AC_Identity-MissionForge.app
```

The first Rust build takes a few minutes. The release build is not code-signed. If macOS blocks it, right-click the app,
choose Open, then confirm.

### Windows

1. Install the [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the
   "Desktop development with C++" workload.
2. WebView2 is built into Windows 10 (version 1803 and later) and Windows 11. On older systems, install the
   [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
3. Install Rust from https://rustup.rs (the default `x86_64-pc-windows-msvc` toolchain).
4. Install Node.js (LTS, includes npm) from https://nodejs.org
5. Python 3 (only for the world extraction) from https://python.org
6. Build and run (PowerShell):

```
npm install
cd apps\desktop
npm run tauri dev                         # run in development mode
npm run tauri build -- --bundles nsis     # release installer
..\..\target\release\missionforge-desktop.exe
```

The installer goes to `target\release\bundle\nsis\`. `npm run check` uses bash: run it from Git Bash or WSL.

**Game world on Windows:** `extract.sh` works on macOS only. Run the extractor directly instead:

```
cd tools\ac-world
python -m venv .venv
.venv\Scripts\pip install "UnityPy==1.*" "numpy==2.*" "Pillow>=10"
.venv\Scripts\python -I extract.py <AC Identity Unity cache dir> "$env:APPDATA\dev.missionforge.desktop\worlds"
```

### Game world (local only)

The viewport shows the game's own geometry and textures. Extract them once from the game's Unity cache:

```
tools/ac-world/extract.sh <AC Identity Unity cache dir>
```

The worlds go to `~/Library/Application Support/dev.missionforge.desktop/worlds`. **They are Ubisoft's assets:
never commit or share them.** `*.glb` is gitignored. The app identifier stays `dev.missionforge.desktop` (from
before the rename), so existing worlds and recent projects still load.

## Making an AC Identity mission

1. Create or open a project folder, then **New AC Identity mission**.
2. **Start & scene** tab: pick the region and time of day, place the start circle and target area.
3. **Assets** tab: click a card, then click in the world to place it.
   - People: fighters (target, guard) and non-fighters (civilian, informant). Rotate guards with the gizmo.
   - **Chest**: something to steal. Put maps or info to find in a chest.
   - **Restricted zone**: a ground-to-sky column. If you are spotted inside it, every guard in range attacks.
   - **Path stick**: a patrol route. Attach it to someone; guards set to follow walk it with them.
4. Select a person or chest. In the Inspector, **Add objective**: Kill, Pickpocket, Talk to, or Steal.
5. **Objectives** tab: use **Depends on** to make stages (stage 2 starts when stage 1 is done). Kills in the same
   stage merge into one objective ("kill 2").
6. Optional: **Next mission (when won)**, the id of another uploaded mission. The server app makes it the active
   mission after a win.
7. Cmd+Z undoes. When the export check says ready, export the JSON. Upload it in the server app's **Upload** tab.
   In the game it is the top mission under Campaign → Italy - A Murder of Crows, with your title.

### What was tested on the phone (2026-12-23)

| Feature | Result |
|---|---|
| Objective list, merged kills, staged objectives (stage 2 hidden until stage 1 is done) | Works |
| Chest as loot target | Shows in the HUD and on the minimap |
| Pickpocket | Works as an interaction ("Approach …"); the game has no real pickpocket objective |
| Restricted zone | Shows as a red area on the minimap; guards attacking inside it not checked yet |
| Mission linking (`nextMission`) | Works: a win makes the next mission active and its title shows |
| Custom title | Works |
| Patrol path walking, a full playthrough to the win | Not checked yet |

Not possible:

- **Explosives:** bombs are only player skills.
- **Documents:** the game's Codex object has no model and hangs mission loading. It was removed; old
  `acid:codex` entities export as chests.

Details and reasons are in DECISIONS.md (ADR-011, ADR-012).

## Layout

| Path | What |
|---|---|
| `apps/desktop` | The Tauri app: viewport, panels, inspector (`src/`), Rust backend (`src-tauri/`), e2e tests (`e2e/`) |
| `adapters/ac-identity` | AC Identity catalog (characters, chests, scenes) and the JSON export with its checks |
| `packages/mission-format` | Mission JSON schema (source of truth), TS types, `validateMission` |
| `packages/adapter-sdk` | Adapter protocol contract: methods, events, capabilities |
| `packages/mission-engine` | Rust mission types |
| `tools/ac-world` | Extracts game scenes to local `.glb` files for the viewport |

Process docs: CLAUDE.md, HANDOFF.md, TASK_BOARD.md, ROADMAP.md, DECISIONS.md.
# AC_Identity-MissionForge
