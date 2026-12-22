# Architecture

```
            ┌──────────── apps/desktop (Tauri 2: React UI + Rust backend) ─── Phase 1 ───┐
            │  editor-ui ─ world-viewport (R3F) ─ logic graph (React Flow)                 │
            │        │ Tauri IPC                                                            │
            │  mission-engine (Rust) ── adapter host (Rust, WebSocket JSON-RPC client)    │
            └───────────────────────────────────────────┬────────────────────────────────┘
                                                        │ adapter protocol (ADR-003)
                              adapters/<game> (own process, any language, beside or inside the game)
```

Dependency direction (arrows = "depends on"); nothing depends on an adapter, and no package depends on apps:

```
apps/desktop → editor-ui → world-viewport → asset-registry → mission-format
apps/desktop (Rust) → mission-engine → mission-format (schema + fixtures, read at build/test time)
adapter-sdk → mission-format
mission-validator → mission-format            adapters/* → adapter-sdk (TS) or the protocol doc (other languages)
```

## Packages

| Package | Status | Responsibility | Public interface | Test command | Owner |
|---|---|---|---|---|---|
| `packages/mission-format` | exists | Mission JSON schema, TS types, schema validation of untrusted input | `Mission` & sub-types, `missionSchema`, `validateMission()` | `npm test -w @missionforge/mission-format` | architect |
| `packages/adapter-sdk` | exists | Adapter protocol: methods, events, capabilities, error codes | `AdapterMethods`, `AdapterEvents`, `CAPABILITIES`, `METHOD_CAPABILITY`, `ErrorCode` | `npm run typecheck -w @missionforge/adapter-sdk` (types only, no runtime logic yet) | architect / sdk-developer |
| `packages/mission-engine` | exists (contract only) | Rust mission types, validated against the shared schema; runtime in Phase 4 | `Mission` types, `parse_mission()`, `SCHEMA` | `cargo test -p mission-engine` | rust-engine |
| `packages/mission-validator` | Phase 4 | Cross-reference checks: unique ids, `dependsOn` targets exist, no cycles, param targets exist | `validateReferences(mission)` | vitest | mission-system |
| `packages/asset-registry` | Phase 3 | Asset ids, metadata, categories, import, compatibility | tbd by architect before Phase 3 | vitest | storage |
| `packages/world-viewport` | Phase 2 | R3F scene, camera, selection, gizmos | tbd before Phase 2 | vitest + Playwright | world-editor |
| `packages/editor-ui` | Phase 1 | Panels, inspector, hierarchy, dialogs | tbd before Phase 1 | vitest + Playwright | frontend |
| `apps/desktop` | exists (Phase 1) | Tauri shell, project storage (ADR-005), welcome/editor/settings UI | Desktop IPC (below) | `cargo test -p missionforge-desktop`, `npm run test:e2e -w @missionforge/desktop` | frontend (src/), rust-engine (src-tauri/), storage (src-tauri/src/project.rs) |
| `adapters/example-adapter` | Phase 7 | Mock game for tests; implements every capability in memory | protocol | vitest | sdk-developer |
| `adapters/ac-identity` | exists (export only, ADR-008) | AC Identity catalog (scenes, start points, characters) + export to the Companion Server mission JSON; live bridge later (Q-1) | `exportAcMission()`, `SCENES`, `CHARACTERS`, `assetId()` | `npm test -w @missionforge/ac-identity-adapter` | sdk-developer |

Packages are created only when their phase starts; the architect writes the interface into this table first.

## Mission contract
See `packages/mission-format/schema/mission.schema.json`. A mission = `game.adapterId` + `entities`
(player/npc/prop/marker/zone, each with an `assetId`, a transform and optional behaviour) + `objectives`
(10 types, ordered by `dependsOn`) + `failConditions`. Per-objective `params` schemas come in Phase 4.

## Adapter protocol
JSON-RPC 2.0 over WebSocket. Handshake `adapter.hello` returns the manifest with its capabilities.
The live editing flow: `world.pause` → `world.listEntities` + `world.listAssets` → `world.spawn`/`setTransform`/`remove`
→ `mission.run` → `mission.*` events → `mission.stop` → `world.resume`.
Missing capability → the UI disables the feature and says why; calling anyway returns `ErrorCode.Unsupported`.

## Desktop IPC (Tauri commands, `apps/desktop/src-tauri/src/lib.rs`; TS mirror `apps/desktop/src/api.ts`)
| Command | Args | Returns | Errors (string) |
|---|---|---|---|
| `create_project` | `path`, `name` | `Project` | folder already has a project; name not 1–80 chars; I/O |
| `open_project` | `path` | `Project` | no project; damaged file; >16 MB; bad format; invalid mission. Also drops the path from recent. |
| `save_project` | `path`, `project` | – | bad name; I/O. Atomic (temp file + rename). |
| `recent_projects` | – | `{path,name}[]` (≤10, newest first) | – |
| `world_scenes` | – | extracted scene names | – |
| `world_file` | `scene` | raw .glb bytes (ArrayBuffer) | bad name; not extracted; >64 MB |
| `validate_mission` / `export_file` | mission / `path`,`text` | errors / – | .json only, ≤1 MB |

Editor layout: hierarchy (left), 3D viewport `src/Viewport.tsx` (centre, ADR-009), inspector `src/Inspector.tsx`
(right: selected entity or world details), bottom tabs Assets · Start & scene · Mission · Entities · Objectives & end.
World extraction: `tools/ac-world/` (Python, local only).

`Project = { formatVersion: "0.1.0", name, missions: Mission[] }`, stored at `<folder>/missionforge.json`.
Window capabilities: `core:default`, `dialog:allow-open`, `dialog:allow-message`, `core:window:allow-destroy` (close guard).

## Ownership (one writer per area)
| Area | Owner |
|---|---|
| `packages/mission-format/schema`, `packages/adapter-sdk/src`, ARCHITECTURE.md, DECISIONS.md | architect |
| `packages/mission-engine` | rust-engine (mission-system for objective logic in `src/objectives/`) |
| `packages/editor-ui`, `apps/desktop/src` (TS) | frontend |
| `packages/world-viewport` | world-editor |
| `packages/asset-registry`, project storage | storage |
| `adapters/` | sdk-developer |
| `tests/integration`, merges to main | integration |
| ROADMAP.md, TASK_BOARD.md, HANDOFF.md | orchestrator |
| BUGS.md validation reports | validator |
