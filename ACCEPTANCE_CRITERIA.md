# Acceptance criteria

Evidence is required for each item: a command plus its output, a test name, or validator reproduction steps.
"The code exists" is not evidence.

## Gate 0 — Foundation
- [ ] Every existing package has a stated responsibility, dependency direction, public interface and test command (ARCHITECTURE.md).
- [ ] `npm install && npm run check` passes from a clean clone.
- [ ] Mission contract exists as a JSON Schema; TS and Rust both accept the shared example and reject invalid input.
- [ ] Adapter protocol contract covers pause, list entities, list assets, spawn, transform, remove, run mission, events, and gates each method by a capability.
- [ ] CI runs the same checks on Linux, macOS and Windows.
- [ ] Agent definitions exist for all 12 roles; each names its file ownership.
- [ ] Security threat model for adapters and mission files exists.

## Gate 1 — App shell
- [ ] App launches (macOS locally; Linux/Windows via CI build).
- [ ] New project → edit → save → close → restart → reopen keeps the edit.
- [ ] Recent projects list, open via folder picker, settings (persisted), error notifications, save indicator work.
- [ ] Unsaved changes are not lost silently (close project, close window).
- [ ] Damaged or hostile project files are rejected with a message, not a crash.
- [ ] No console errors during the UI tests.

## Gate 2 — 3D editor
Place 20 objects, move/rotate/scale them, save, restart the app: exact positions and rotations restored.

## Gate 3 — Assets
Import a GLB, preview it, place it, save, reload.

## Gate 4 — Mission engine
A mission with ≥5 objective types runs, including dependencies, a failure condition and a restart.

## Gate 5 — Visual logic
The same mission run through the node graph and through the objective editor produces identical results.

## Gate 6 — Behaviour
Behaviour states and transitions are simulated correctly; behaviours an adapter does not support are shown as unsupported.

## Gate 7 — Adapter SDK
A third party following docs/sdk builds an adapter and connects it with no change to the core.

## Gate 8 — Live game
A full custom mission is built against a paused live game, tested, reset and run inside that game.

## Gate 9 — Release
Another user downloads MissionForge, installs an adapter, imports a mission, edits it and runs it.
Cross-platform builds, docs and security checks pass, and no release-blocking bugs remain.
