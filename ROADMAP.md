# Roadmap

Phases run in order. A phase ends only when its gate in ACCEPTANCE_CRITERIA.md is independently verified.

| Phase | Goal | Active agents |
|---|---|---|
| 0 Foundation | Repo, workspaces, contracts, agents, CI | architect, sdk-developer, security, validator |
| 1 App shell | Tauri 2 + React window, projects create/open/save, settings | frontend, storage, rust-engine, validator |
| 2 3D world editor | R3F viewport, camera, select, gizmos, snap, undo, hierarchy, inspector, persistence | world-editor, frontend, performance, validator |
| 3 Asset system | Asset registry, glTF/GLB import, previews, categories, compatibility flags | storage, world-editor, sdk-developer, validator |
| 4 Mission engine | Rust runtime: state, objectives, dependencies, events, conditions, timers, branching, reset, debug log | rust-engine, mission-system, frontend, validator |
| 5 Visual logic | React Flow node graph compiled to the same runtime | frontend, mission-system, rust-engine, validator |
| 6 NPC behaviour | Behaviour states/transitions, perception, waypoints; adapter maps what it can | mission-system, sdk-developer, world-editor, validator |
| 7 Adapter SDK | Adapter host, discovery, lifecycle, **mock adapter**, SDK docs | sdk-developer, rust-engine, security, validator |
| 8 Live game | Connect to a real game, pause, list characters/assets, edit, run mission, restore | sdk-developer, rust-engine, security, integration |
| 9 Ecosystem | Mission packages, import/export, hub, signing, docs, release | integration, security, performance, validator |

## First real adapter: AC Identity (Phase 8 target)
The original goal: a game running live but paused that shows every character and asset, and a mission builder.
The first real adapter targets the AC Identity rebuild (`../AC_Identity-Rebuild`). Its feasibility is
open question Q-1 in DECISIONS.md and must be investigated in Phase 7, before Phase 8 starts.
