# Threat model (Phase 0)

| Asset | Threat | Mitigation (phase) |
|---|---|---|
| User's machine | Malicious adapter runs arbitrary code | Adapters are separate processes; the editor never loads adapter code in process (ADR-003). Installing an adapter shows its manifest and needs explicit consent (7). |
| User's files | Mission/package file with path tricks (`../`, absolute paths, zip-slip) | ids restricted to `^[a-z0-9][a-z0-9._:-]{0,63}$` in both TS and Rust via the shared schema (done; fixture `invalid/path-traversal-id.json` tested on both sides); package extraction resolves paths and rejects anything outside the target dir (9). |
| Editor | Malformed or hostile mission JSON | Same JSON schema validation in TS and Rust, `additionalProperties: false` throughout (done, 12 shared invalid fixtures). Size limits on load (4). |
| Editor | Hostile adapter responses (huge lists, bad types) | Validate every adapter response at the protocol boundary; cap message size (7). |
| Network | Adapter WebSocket reachable by others on the LAN | Bind to localhost by default; pairing token for remote devices (7/8). |
| Supply chain | Compromised npm/crate dependency | Lockfiles committed; `npm audit` / `cargo audit` in the release gate (9). |
| Game | Editor leaves spawned entities behind | `spawnedByEditor` flag; reset removes only editor-spawned entities (8). |
