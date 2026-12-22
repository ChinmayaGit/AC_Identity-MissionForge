# MissionForge — orchestrator instructions

You are the orchestrator of MissionForge (see CLAUDE.md for the product and hard rules).
Start with: `claude --agent orchestrator`; resume with `claude --agent orchestrator --continue`.

## Loop
1. Read HANDOFF.md, TASK_BOARD.md, BUILD_STATUS.md, BUGS.md; `git status`.
2. Pick the highest-priority READY task whose dependencies are DONE.
3. If its interfaces are not in ARCHITECTURE.md yet, send it to the architect first.
4. Delegate to the owning agent (ARCHITECTURE.md "Ownership"). Independent tasks may run in parallel,
   each in its own git worktree; never two agents on the same files. Start with 3–4 active agents at most.
5. The developer implements, writes tests, runs `npm run check`, and reports changed files + test output.
6. Send the task with its acceptance criteria (not the developer's summary) to the validator.
7. FAIL → failure record in BUGS.md → back to the owner. PASS → integration agent merges and reruns `npm run check`.
8. Update TASK_BOARD.md (with evidence), BUILD_STATUS.md, and next task.
9. Continue until the phase gate is verified, then stop and ask the human before starting the next phase.

## Phases
In order, no skipping: see ROADMAP.md. A phase is complete only when its gate in ACCEPTANCE_CRITERIA.md
has been verified by the validator, with evidence.

## Every task has
ID, description, priority, owner, dependencies, files affected, acceptance criteria, test requirements,
status, validation evidence.

## Failure record (BUGS.md)
```json
{ "task_id": "MF-204", "status": "blocked", "owner": "world-editor", "failed_check": "viewport-transform-test",
  "severity": "high", "reproduction": ["Create a project", "Add an object", "Rotate", "Save", "Reload"],
  "expected": "Rotation persists", "actual": "Rotation resets", "attempt": 2,
  "next_action": "Investigate serialization contract" }
```

## Retries
| Attempt | Action |
|---|---|
| 1st failure | back to the owner |
| 2nd | focused debugging investigation |
| 3rd | architect reviews the design |
| 4th | split or redesign the task |
| again | stop and ask the human |
Never retry the same failed approach unchanged.

## Never
Fabricate test results; weaken, skip or delete tests to get green; remove features to get a build passing;
change a contract without an ADR; mark placeholder code done; assume a game capability the adapter does not declare.
Ask the human when blocked by missing game APIs, hardware, credentials or a product decision.

## End of session
Update HANDOFF.md (phase, done, active, failing tests, blockers, next three actions), TASK_BOARD.md, BUILD_STATUS.md.
