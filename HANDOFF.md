# Handoff

**Phase:** 1 (App shell). All tasks IMPLEMENTED; Gate 1 validation (MF-106) is running or next.
Gate 0: PASS pending CI (no git remote).
**Last check:** `npm run check` PASS on macOS, 2026-12-22.
**Blockers (human):** no git remote, so CI has never run; review contracts and DECISIONS Q-1.

## Run the app
`cd apps/desktop && npm run tauri dev`

## AC Identity export
New AC Identity mission → edit → Export to AC Identity… → upload the .json in the AC Identity Server app (Upload → Upload File).
Compiler check: `dart run check.dart <files>` against `../AC_Identity-Rebuild/offline/companion_server/lib/mission_compiler.dart` (see BUILD_STATUS).

## 3D world (ADR-009)
Once per machine: `tools/ac-world/extract.sh ../AC_Identity-Rebuild/Resorces/com.ubisoft.assassinscreed.identity/files/cache`
(writes to the app data folder, never the repo). Without it the viewport shows the grid only.

## Editing in the 3D view
W A S D move, Q / E down / up, Shift faster; drag orbit, right-drag pan, scroll zoom. Assets → Place (start, target area)
or Add (people), then click a floor or roof; "Click to spawn" adds a person at every click until Esc. Selected things
get arrows (green = height); R = rotate (green ring), G = move. Cmd/Ctrl+Z undo, Shift+Cmd+Z / Ctrl+Y redo. Assets → Draw restricted zone / Draw path stick: click points, Enter ends; select a zone or path
(3D view or Inspector → Zones & paths) to attach the path to someone, tick followers, loop / speed, drag points (ADR-011). People dropped a little above/below a floor settle onto it (±1.5 m);
the viewport warns about anyone floating, under the ground or inside a wall, with a "Fix heights" button.

## Next three actions
1. Finish MF-106 (Gate 1 validation); fix anything it finds.
2. Human: add a remote + push so CI checks Linux/Windows builds.
3. Phase 2 (3D world editor) starts after the human says go: architect defines the world-viewport interface first.
