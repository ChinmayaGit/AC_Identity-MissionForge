#!/usr/bin/env bash
# Runs every required check; exits 1 if any fails. Used by `npm run check`, CI and the validator agent.
set -uo pipefail
cd "$(dirname "$0")/../.."
FAILED=0
run_check() {
  local name=$1; shift
  echo "== $name"
  if "$@"; then echo "PASS $name"; else echo "FAIL $name"; FAILED=1; fi
}
run_check "TS typecheck" npm run --silent typecheck
run_check "TS tests"     npm test --silent
run_check "UI e2e"       npm run --silent test:e2e -w @missionforge/desktop
run_check "Rust tests"   cargo test --workspace --quiet
run_check "Rust lint"    cargo clippy --workspace --all-targets --quiet -- -D warnings
[ "$FAILED" -eq 0 ] && echo "ALL QUALITY CHECKS PASSED" || { echo "QUALITY CHECKS FAILED"; exit 1; }
