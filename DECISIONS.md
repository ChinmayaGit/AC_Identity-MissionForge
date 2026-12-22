# Decisions

## ADR-001 npm workspaces (2026-12-22, accepted)
bun and pnpm are not installed on the dev machine; npm 11 is. Use npm workspaces. Revisit only with a measured reason.

## ADR-002 JSON Schema is the mission contract (2026-12-22, accepted)
`packages/mission-format/schema/mission.schema.json` is the source of truth. TS types (`mission-format/src/index.ts`)
and Rust types (`mission-engine/src/lib.rs`) mirror it by hand for now. Both test suites load the same
`examples/rooftop-chase.mission.json`, so drift breaks a test. Every schema change bumps `formatVersion`.
Both sides validate untrusted input against that same schema file (TS: Ajv, Rust: `jsonschema` crate) before
using it, so the two cannot accept different missions. `examples/invalid/*.json` are shared fixtures that both
test suites must reject; add one for every rule that matters. Duplicate JSON keys: both keep the last value.

## ADR-003 Adapters run out of process, JSON-RPC 2.0 over WebSocket (2026-12-22, accepted)
Games run on other machines (phones, consoles) and in other languages (C#/Unity, Java), so an in-process plugin ABI
doesn't fit. Out of process also isolates untrusted adapter code from the editor (see threat model).
Contract: `packages/adapter-sdk/src/index.ts`. Every method except `adapter.hello` is gated by a capability
the adapter declares; the core must check before calling and show unsupported features as unsupported.

## ADR-004 Tauri 2 + React + R3F + React Flow + Zustand for the editor (2026-12-22, accepted, not installed)
As specified in START_MISSIONFORGE.md. Installed in Phase 1, when versions are confirmed. Nothing in Phase 0 depends on it.

## ADR-005 Project = folder with `missionforge.json`, no SQLite yet (2026-12-22, accepted)
Phase 1 has nothing to query; one human-readable JSON file is simpler to diff, back up and recover. Saves are atomic.
Missions inside are schema-validated on open. Recent projects: `<app config dir>/recent.json`. Revisit SQLite in
Phase 3 if the asset index needs queries. Zustand (ADR-004) also deferred: Phase 1 state fits in React state.

## ADR-006 UI tests run against a mocked Tauri backend (2026-12-22, accepted)
Playwright drives the real React UI in Chromium with `e2e/mock-tauri.js` standing in for `window.__TAURI_INTERNALS__`.
Backend rules are covered by Rust unit tests in `project.rs`. The real Tauri binary is only smoke-tested (launch,
stays up). shortcut: no automation of the native window (WebDriver for Tauri is Linux/Windows only); add tauri-driver
on Linux CI if mocked-IPC drift ever causes a bug.

## ADR-007 `game.options` for adapter settings; additive changes keep formatVersion (2026-12-22, accepted)
Games need settings the core doesn't understand (AC Identity: scene region + mood, start point, contract slot).
`mission.game.options` is an optional object owned by the adapter named in `game.adapterId`. Amends ADR-002:
formatVersion is bumped only for breaking changes; an optional field that old files don't use is not breaking.

## ADR-008 AC Identity export adapter first (2026-12-22, accepted; resolves the first half of Q-1)
`adapters/ac-identity` converts a MissionForge mission into the Companion Server's custom mission JSON
(CUSTOM_MISSION_SPEC.md). Mapping: eliminate-target→assassinate, follow-npc→follow, interact→talk,
find-object→investigate, escort-npc→rescue. Objective targets get the type's key role, other fighters become
guards and other non-fighters civilians. Characters are assets `acid:<character>`. The game's rules
(fighter targets, tested scenes/areas, one follow target, id format) are export errors or warnings.
The live adapter (pause, list entities) is still open, see Q-1.

## ADR-009 Paused 3D world from the game's own scenes, kept local (2026-12-22, accepted)
The viewport shows the real scene geometry, extracted offline from the user's own game install by
`tools/ac-world/extract.sh <cache folder>` (UnityPy). Output goes to the app data folder
(`~/Library/Application Support/dev.missionforge.desktop/worlds/<Scene>.glb` + `index.json`), never into the repo
(`*.glb` is gitignored): the geometry and textures are Ubisoft's. Textured like the game: each sub-mesh keeps its
material's main texture (ETC decoded by UnityPy, ≤1024 px); cut-out foliage uses an alpha mask; terrain shows its
dominant splat layer. The game's `*Tex2DBias` shaders sample a texture atlas tile packed in the vertex colour and are
unlit; the extractor writes that tile as the `_ATLAS` vertex attribute and `Viewport.tsx` patches the shader to match.
The whole map is kept, including the distant skyline (layer 22 / "background"): the game draws it with its own camera
first, so the viewer draws it at renderOrder -2, clears depth, then draws the world over it. Dropped: sky dome, additive
light effects, and lower LOD levels when a more detailed one of the same object draws. Unity objects are keyed by (file, path id): path ids repeat across a bundle's files.
People: the extractor also writes `Character_<id>.glb` for the 8 mission characters and the player (body LOD0 + the
"universal" head the game adds at runtime; model choice by name in `CHARACTER_MODELS`, the game's own table is
server-side). Bind pose (the game animates them). The CharacterBody2Col tint (texture × mix(1, _Color0, mask.r) ×
mix(1, _Color1, mask.g)) is exported as material extras and applied in `Viewport.tsx`. Without the files the viewer
falls back to capsules. Coordinates: missions stay in Unity world space; the view negates z
(`[x,y,-z]`). Tauri commands `world_scenes` / `world_file` serve the files (scene name whitelist, ≤64 MB).
This is a static "paused" world, not a live game; the live bridge is still Q-1.

## ADR-010 Custom start and free heights (2026-12-22, accepted)
`AcOptions.startPoint = "Custom"` with `customStart` (spawn, target area, ground y) lets the user put the start and the
target area anywhere: Assets → Place + a click on the world (first surface under the cursor, roofs included), or drag
the Start ring / area handle. Export keeps every person's own height (rooftops); the compiler passes y to the game.
Warnings: custom starts are untested, and people more than 2 m above the start's ground should be checked in game
(the game may settle people on its navmesh). Viewport: W A S D / Q E fly, Shift faster.
Ground settling (apps/desktop/src/ground.ts): a grid of the world's solid triangles gives every floor/roof height under a
point. A drag, a click placement or "Fix heights" lands a person on the nearest surface within ±1.5 m (stairs, kerbs,
a hand-typed y). Out of reach, a surface just above the feet (inside a wall or under a ceiling) or nothing below at all
shows a warning in the viewport; the height is then left as the user set it.

## Q-1 AC Identity adapter feasibility (open, owner: sdk-developer, due before Phase 8)
Facts found in `../AC_Identity-Rebuild`:
- Custom missions already exist as a file format (`skills/ac-identity-mission-creator/CUSTOM_MISSION_SPEC.md`),
  compiled by the companion server (`lib/mission_compiler.dart`) and loaded by the patched game.
- Known content: 8 character types, 5 roles, 5 mission types, 13 region+mood scenes with tested start points and
  per-scene "people areas". These can become the adapter's `world.listAssets` result and editor constraints.
- The game assemblies are patched .NET DLLs (`offline/patch_dll`), so an in-game bridge is plausible but unproven.

Two levels, decide in Phase 7:
1. **Export adapter** (low risk): capabilities `world.assets.list` + `mission.run`; the adapter translates a
   MissionForge mission to the AC Identity custom mission JSON and hands it to the companion server. No live pause.
2. **Live adapter** (needs research): a patched in-game WebSocket bridge giving `world.pause`,
   `world.entities.list`, spawn and transform. This is the "live but paused" goal and needs a spike on a device first.

## ADR-011 Restricted zones and path sticks (2026-12-22, accepted)
Both are the game's own mission nodes, stored in `AcOptions` (`restrictedAreas`, `paths`) so the mission schema is
unchanged. A restricted zone is a polygon (`MissionAreaContent` type Restricted + `AreaNode` corners): guards who see
the player inside build notoriety fast and attack (`PlayerAlertLevel`, `ENotorietyNpcContinuous.RestrictedArea`). The
game tests only x/z (`MissionArea` corners are `Vector2`), so a zone is a ground-to-sky column: the builder draws walls,
handles have no Y arrow and the export sends corners as x/z. Full notoriety = Exposed: every guard within detection
range attacks (inside the zone or not) until line of sight breaks; far guards don't come. A
path stick is a patrol route attached to one NPC (`attachedTo`, the leader); NPCs whose behaviour is `patrol` with
`params.path` are its followers. On export every walker gets `path` (+ `pathLeader`), and the compiler puts them all on
one formation node with `MissionWaypoint` children, so they walk it as a group (`Patrol.WarpPatrolAndMembers`). Points
are clicked in the 3D view (Assets → Draw, Enter ends) and settle on the ground like people. Not yet verified in game.

## ADR-012 Objective lists, stealable objects, mission linking (2026-12-22, accepted)
The game chains objectives itself (`MissionPhase.Progress`: an objective's `OnSuccessId` activates every node whose
`ActivateAtId` matches; `MissionManager.StillProgressing` ends the mission when all non-optional objectives are done and
the primary's `OnSuccessId` is -2). So the export turns MissionForge objectives into a staged list: `dependsOn` gives
the stage (1 + latest dependency), same kind in the same stage merges into one objective ("kill 2"). Mapping:
eliminate-target → kill, collect-item on a chest → loot, collect-item on a person → pickpocket (an
interaction: the game has no pickpocket objective), interact → talk. A single objective type without order still
exports as the classic one-type mission. Props: the game's interactable objects are only Bench, Pigeonry, Codex,
RooftopGarden, TreasureChest, Haystack, Portal (GameDB); only TreasureChest is offered (`acid:chest`).
The Codex was tried and dropped: it has no model, `MissionSpawnObject.OnDeserialized` throws and the mission never
finishes loading (seen on device); old `acid:codex` entities export as chests. No explosives: bombs are player skills, and `ObjectiveEffectSpawner` only
fades in Animus tutorial effects. Mission linking: `nextMission`; the server reads `won` (EndMissionRequest field 2)
and makes the next uploaded mission active.

