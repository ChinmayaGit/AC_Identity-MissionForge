# Bugs

Format: see START_MISSIONFORGE.md "Failure record".

## Gate 0 validation run 1 (2026-12-22): FAIL → run 2: PASS (24/24 TS-vs-Rust probes agree; CI BLOCKED, no remote)
| ID | Sev | Finding | Fix | Status |
|---|---|---|---|---|
| D1 | high | Rust `parse_mission` accepted missions TS rejects (10 of 24 probes differed: id pattern, lengths, minItems, uniqueItems, nulls) | Rust validates against the shared schema (`jsonschema` crate) before deserialising | verified run 2 |
| D2 | high | Threat model claimed path-safe ids; Rust accepted `../escape` | as D1; threat model wording updated | verified run 2 |
| D3 | med | Windows CI: CRLF on .sh, `run: bash` under pwsh | `.gitattributes` eol=lf, `shell: bash` | fixed, CI never run (no remote) |
| D4 | low | performance/validator agents lacked file ownership | ownership lines added | fixed |
| D5 | low | mission-engine → mission-format dependency undocumented | ARCHITECTURE.md updated | fixed |
| D6 | low | No test fed the same invalid input to both sides | `examples/invalid/` (12 fixtures) run by both suites | fixed |

Known open: `npm run check` needs bash, so Windows developers need Git Bash.

## Gate 1 validation run 1 (2026-12-22): FAIL, fixes applied, awaiting re-validation
| ID | Sev | Finding | Fix |
|---|---|---|---|
| D1 | high | Edits typed during a save were reverted | save marks only the written snapshot as saved, merged into latest state; UI test "edits typed while a save is running" |
| D2 | high | `missionforge.json` → /dev/zero symlink: endless read, OOM | regular files only + capped read; Rust test |
| D3 | med | Cmd+Q may bypass unsaved-changes prompt (unverified) | custom macOS menu: Quit closes the window via close request. Dock "Quit" still unverified |
| D4 | med | save could write a file open refuses; duplicate mission ids | save_project schema-validates missions and rejects duplicate ids; UI blocks save too; Rust tests |
| D5 | low | recent-list write failure turned a good save into an error | recent list is best effort |
| D6 | low | closing during a save revived the editor | same fix as D1 |
| D7 | low | name saved untrimmed, reopened trimmed | save writes the trimmed name; Rust test |
| D8 | low | recent list not capped on load | truncated on load; Rust test |
| D9 | low | tmp file left when rename fails | removed on failure |
Not done: narrowing `core:default` capability (validator suggestion, untested).
