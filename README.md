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

## Quick start

```
npm install
npm run check                          # typecheck, Vitest, Playwright e2e, cargo test, clippy
cd apps/desktop && npm run tauri dev   # run the app
cd apps/desktop && npx tauri build --debug --bundles app   # build target/debug/bundle/macos/AC_Identity-MissionForge.app
```

Requirements: Node + npm (not bun or pnpm), Rust, Python 3 (for the world extraction).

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
