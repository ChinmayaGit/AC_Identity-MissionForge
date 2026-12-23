# Build status

| Date | Commit | `npm run check` | Notes |
|---|---|---|---|
| 2026-12-22 | uncommitted | PASS (typecheck, 18 vitest, 5 cargo tests, clippy), macOS only | after Gate 0 run-1 fixes; CI not run (no remote) |
| 2026-12-22 | uncommitted | PASS (typecheck, 18 vitest, 6 Playwright, 12 cargo tests, clippy), macOS only | Phase 1 app shell; debug app binary launches |
| 2026-12-22 | uncommitted | PASS (typecheck, 25 vitest, 10 Playwright, 18 cargo tests, clippy), macOS | + mission builder, Gate 1 fixes, AC Identity export; exports compile in real AC compiler |
| 2026-12-22 | uncommitted | PASS (typecheck, 25 vitest, 12 Playwright, 18 cargo tests, clippy), macOS | + 3D world viewport, inspector, bottom tabs, world extractor |
| 2026-12-22 | uncommitted | PASS (typecheck, 25 vitest, 12 Playwright, 18 cargo tests, clippy), macOS | textured worlds (atlas shader), IPC bytes fix, load-world button; WebKit screenshots |
| 2026-12-22 | uncommitted | PASS (typecheck, 25 vitest, 12 Playwright, 18 cargo tests, clippy), macOS | character models (9) with game tint in the viewport |
| 2026-12-22 | uncommitted | PASS (typecheck, 26 vitest, 14 Playwright, 18 cargo tests, clippy), macOS | whole map + skyline, WASD, custom start/area placement, rooftop heights |
| 2026-12-22 | uncommitted | PASS (typecheck, 26 vitest, 15 Playwright, 18 cargo tests, clippy), macOS | undo/redo, rotate gizmo, click-to-spawn |
| 2026-12-22 | uncommitted | PASS (typecheck, 30 vitest, 15 Playwright, 18 cargo tests, clippy), macOS | ground settling (±1.5 m) + height warnings, Fix heights |
| 2026-12-22 | uncommitted | PASS (typecheck, 31 vitest, 16 Playwright, 18 cargo tests, clippy), macOS | restricted zones + path sticks (followers), export + compiler; not yet run in game |
| 2026-12-23 | ba1417f | not run | old debug build deleted; clean release build OK (`tauri build --bundles app`, 2m53s), app launches; README install steps; pushed, CI not checked |
| 2026-12-23 | c0ab223 | CI (Linux): FAIL clippy only (typecheck, 32 vitest, 17 Playwright, 18 cargo tests PASS) | first CI run; README screenshots; clippy failed on unused `app` outside macOS |
| 2026-12-23 | 8580d27 | clippy PASS on macOS; CI not checked | fix for the non-macOS unused-variable error |
