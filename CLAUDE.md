# MissionForge — instructions for Claude

MissionForge is a game-independent mission editor: pause a live game, see its characters and assets,
place/move them in a 3D viewport, build a mission (objectives, triggers, NPC behaviour), run it in the game.
Game-specific code lives only in adapters (`adapters/`), which talk to the core over the adapter protocol.

## Related project
The AC Identity game side (offline APK, AC Identity Server app, mission compiler, JSON spec) is
[AC_Identity-Rebuild](https://github.com/ChinmayaGit/AC_Identity-Rebuild), local folder `../AC_Identity-Rebuild`.
An export format change touches `adapters/ac-identity/src/export.ts` here and, there,
`offline/companion_server/lib/mission_compiler.dart` plus both copies of `CUSTOM_MISSION_SPEC.md`. See README.md.
Never commit the extracted game worlds (`*.glb`, Ubisoft's assets).

## Start of every session
Read in order: HANDOFF.md, TASK_BOARD.md, BUILD_STATUS.md, BUGS.md. Then `git status`.
Work from the highest-priority READY task. The full process is in START_MISSIONFORGE.md.

## Commands
- `npm run check` — every required check (TS typecheck, Vitest, cargo test, clippy). Must pass before a task leaves IMPLEMENTED.
- `npm test` / `npm run typecheck` — TS only. `cargo test --workspace` — Rust only.
- Package manager is **npm** (bun/pnpm are not installed; ADR-001).

## Hard rules
- Contracts first: `packages/mission-format/schema/mission.schema.json` and `packages/adapter-sdk/src/index.ts`
  are owned by the architect agent. Change them only through an ADR in DECISIONS.md, and update the TS types,
  Rust types (`packages/mission-engine/src/lib.rs`) and the shared example in the same change.
- One owner per file area (see ARCHITECTURE.md "Ownership"). Parallel agents use separate git worktrees.
- A developer agent never accepts its own work; only the validator agent recommends ACCEPTED.
- Never weaken or skip a test to get green, never fake a passing script, never mark placeholder code done.
- Do not assume a game supports pause/spawn/AI control: check the adapter manifest capabilities.
- After 3 failed attempts on one task: stop, write it up in BUGS.md and ask the architect; after 4, ask the human.
- Before ending a session update HANDOFF.md, TASK_BOARD.md and BUILD_STATUS.md.
