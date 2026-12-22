# Task board

Statuses: BACKLOG → READY → IN_PROGRESS → IMPLEMENTED → TESTING → INTEGRATION → ACCEPTED → DONE
(also BLOCKED, NEEDS_REDESIGN, REJECTED, DEFERRED). Only the validator recommends ACCEPTED.

## Phase 0 — Foundation
| ID | Task | Owner | Deps | Status | Evidence |
|---|---|---|---|---|---|
| MF-001 | Repo, npm workspaces, Cargo workspace | orchestrator | – | IMPLEMENTED | `npm run check` PASS 2026-12-22 |
| MF-002 | Mission JSON Schema + TS types + validateMission + tests | architect | MF-001 | IMPLEMENTED | 5 vitest tests |
| MF-003 | Rust mission types + parse_mission + tests on the shared example | rust-engine | MF-002 | IMPLEMENTED | 4 cargo tests |
| MF-004 | Adapter protocol contract (methods, events, capabilities) | architect | MF-002 | IMPLEMENTED | typecheck |
| MF-005 | ARCHITECTURE.md: packages, deps, interfaces, test commands, ownership | architect | MF-002, MF-004 | IMPLEMENTED | – |
| MF-006 | Agent definitions (12 roles) | orchestrator | – | IMPLEMENTED | `.claude/agents/` |
| MF-007 | Quality-check hook + CI on 3 OSes | integration | MF-001 | IMPLEMENTED | local PASS; CI not run (no remote) |
| MF-008 | Threat model | security | MF-004 | IMPLEMENTED | docs/architecture/threat-model.md |
| MF-009 | Gate 0 independent validation | validator | MF-001..008 | ACCEPTED (pending CI) | Run 1 FAIL; run 2 PASS from clean copy, 24/24 probes agree; CI item BLOCKED until a remote exists |
| MF-010 | Fix D1/D2: Rust validates against the shared schema; shared invalid fixtures (D6) | rust-engine | MF-009 | ACCEPTED | cargo 5 tests, vitest 18 tests |
| MF-011 | Fix D3–D5: .gitattributes, CI `shell: bash`, agent ownership, architecture deps | integration | MF-009 | ACCEPTED | validator run 2 |

## Phase 1 — App shell
| ID | Task | Owner | Deps | Status | Evidence |
|---|---|---|---|---|---|
| MF-101 | Confirm versions: Tauri 2.13 (3.0 is alpha), React 19.3, Vite 8.4, Playwright 1.66 | architect | Gate 0 | IMPLEMENTED | `npm view` 2026-12-22 |
| MF-102 | Desktop IPC + project file layout (ARCHITECTURE.md, ADR-005) | architect | MF-101 | IMPLEMENTED | – |
| MF-103 | Scaffold apps/desktop (create-tauri-app 4.7.5 react-ts), window launches | frontend + rust-engine | MF-102 | IMPLEMENTED | debug binary up 8 s, empty stderr (macOS) |
| MF-104 | Project create / open / save (atomic) / recent projects | storage | MF-102 | IMPLEMENTED | 7 cargo tests in project.rs |
| MF-105 | Splash, welcome, editor layout (hierarchy, viewport placeholder, inspector, asset library), settings, save indicator, error toasts, unsaved-changes guard | frontend | MF-103 | IMPLEMENTED | 6 Playwright tests |
| MF-106 | Gate 1 independent validation | validator | MF-103..105 | TESTING | run 1 FAIL (D1–D9), fixes applied |
| MF-107 | Early form-based mission builder (missions, entities, objectives, fail conditions, live validation) — ahead of Phase 4/5 at user request | frontend | MF-105 | IMPLEMENTED | 2 Playwright tests |

## Later phases
Broken down by the orchestrator at the start of each phase (see ROADMAP.md).
| ID | Task | Owner | Status | Evidence |
|---|---|---|---|---|
| MF-703 | AC Identity export adapter (ADR-008): catalog, exporter, AC panel in the builder, export command | sdk-developer + frontend | IMPLEMENTED (pulled forward at user request) | 7 vitest, 1 Playwright, 1 cargo test; 5 exported types (assassinate/follow/investigate/talk/rescue) compile in the real `mission_compiler.dart` with 0 compiler warnings, 2026-12-22 |
| MF-705 | Paused 3D world of the AC scene (ADR-009): extractor, world IPC, viewport with draggable people, inspector, bottom tabs | world-editor + frontend + storage | IMPLEMENTED (pulled forward at user request) | 17 scenes extracted; screenshots Florence/Forlì/Monteriggioni/Santa Croce/Colosseum; 12 Playwright, 13 desktop cargo tests |
| MF-701 | Mock adapter | sdk-developer | BACKLOG | – |
| MF-702 | AC Identity live-bridge spike (pause, list entities) for Q-1 | sdk-developer | BACKLOG | – |
| MF-704 | Play an exported mission on a device | human | READY | – |
