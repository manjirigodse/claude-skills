---
name: suite-doctor
description: Systematically fix a failing Playwright suite (PVTs, regression) for a NeoGov product, resumable across windows. Ingests a GitHub Actions run, clusters failures by root cause, fixes foundations (config, data, sessions) before individual tests, audits each test against its Xray steps and the live page, adds missing coverage, and keeps a reusable knowledge base in the repo. Use when the user types /suite-doctor, or asks to fix failing PVTs/regression, "continue fixing the suite", or analyze a CI run to repair tests.
---

# /suite-doctor

Fix a suite by **root-cause cluster**, not test by test. State lives in a ledger so a new window resumes exactly where the last stopped. Reusable knowledge lives in the repo so later work (other suites, other products) starts smarter.

`SD="node $HOME/.claude/skills/suite-doctor/sd.mjs"` — run from the repo root. Product = folder under `tests/` (e.g. `eforms`).

## 0. Start or resume (always first, ~1 call)

```
$SD resume <product>        # digest <40 lines: phase, counts, top clusters, in-progress, notes, sessions
```
- No ledger → `$SD init <product> --suite "<what>"`, then `$SD ingest <product> <runUrl>`.
- Ledger exists → **continue from the digest**. Do NOT re-ingest, re-read specs, or re-explore. Handle `IN PROGRESS` first, then `NEEDS USER DECISION`, then `next`.
- Read `tests/<product>/knowledge/README.md` (index only). Open other knowledge files only when their row matches the task.

## 1. Loop (one cluster per iteration)

1. `$SD next <product>` → one work unit (largest unresolved cluster). `$SD set <product> --cluster 1 in-progress`
2. **Foundation first.** Order of attack: infra-creds → config → data-prereq → shared POM/helper → individual specs. Never fix a spec whose cluster is blocked by a foundation problem (`set ... blocked-foundation`).
3. **Reproduce once** with a fresh saved session (section 3), on ONE member test. Diagnose from the live page (Playwright MCP snapshot) or trace, never from guesses.
4. Classify honestly: test bug / data-config / **app defect** (HTTP 5xx, missing feature → `set ... app-defect --note`, list for Jira, do not mask). Never `.catch`, `expect.soft`, `fixme`, or loosen the error monitor.
5. Fix at the shallowest shared layer (config → seed data → POM → spec). Apply to all cluster members.
6. Xray fidelity audit for each touched test → `references/xray-audit.md`.
7. Verify: spec passes **3× consecutively** (detached run pattern from the repo's CLAUDE.md), `npx tsc --noEmit` zero errors, data-isolation scan if data touched. Then `$SD set <product> <id> fixed-unverified`. (A later green CI ingest promotes it to `verified` automatically.)
8. **Write knowledge** (section 4), then `$SD note <product> "<what was done, what is next>"`.
9. Stop and report at natural boundaries (cluster done). Don't chain clusters without the user when a decision or defect needs them.

## 2. Parallel workers (only when it saves wall-clock)

Use when a cluster has ≥4 independent specs, or there are ≥3 independent clusters. Brief = `references/worker-brief.md` (fill placeholders; it is the only context the worker gets). Rules: ≤4 workers; each in its own `isolation: "worktree"`; each owns disjoint specs/POMs (shared POM edits stay with the orchestrator); workers must not run against a shared mutable user concurrently (data-isolation rule 2). Workers return a ≤15-line result; the orchestrator updates the ledger. Don't spawn for a handful of tests: do it inline.

## 3. Login sessions (saves time + 1Password prompts)

- Sessions: `tests/<product>/.auth/user-<name>-<env>.json` (gitignored, 8 h). `$SD sessions <product>` shows fresh/stale.
- Prime or refresh only when stale: `npx tsx tests/eforms/scripts/login-users.ts --env qa [--user X]`. Never print or paste session contents.
- Never loop on a rejected login (lockout guard). One `Login failed: username or password incorrect` = stop, find the account/password cause.
- The spec fixture does not yet reuse sessions; proposing that wiring is a separate, user-approved change (see `knowledge/sessions-and-users.md`).
- Do not call `op` to "check" logins: use `node scripts/ci/op-cache-has.mjs <field>` (repo rule).

## 4. Knowledge (do this every iteration, it is the payoff)

In `tests/<product>/knowledge/`:
- New CONFIRMED root cause → add row to `failure-signatures.json` (`match` regex, `bucket`, `fix`, `verified:true`, evidence). Future ingests auto-classify it.
- Area learned (route, key POMs, data it needs, Xray IDs, quirks) → `areas/<area>.md` (≤40 lines; update, don't duplicate).
- One-line lesson → `pitfalls.md`. Login/user facts → `sessions-and-users.md`.
- Hypotheses must say UNCONFIRMED. No secrets, ever. Keep the README index current.

## 5. Token + time discipline

- Never `cat` logs, big specs, or POMs: `$SD` digests, `grep -n`, `Read` with offset/limit. The ingest caches the CI log; don't re-download.
- Heavy reading (Xray, page crawl) goes to a worker or a script, returning only the matrix/diff.
- One reproduction per cluster, not per test. Reuse sessions. Use the repo's detached run pattern (CLAUDE.md "Running Playwright").
- Ingest a fresh CI run only after a batch of fixes is merged/pushed, to measure the pass-rate delta.

## 6. Hard rules (from the repo)

All locators in POMs with `.or()` chains (≥2 strategies, `.first()` on the whole chain); no hard-coded data; WebActions; hard assertions; preserve `@E2E Priority`; Xray posting stays off locally (`POST_RESULT_TO_XRAY=false`); one PR per feature area. Ask before anything outward-facing (PR, Jira create, shared-infra change).

## Ledger commands (cheat sheet)

`resume · status · clusters [--all] · next [--n 5] [--area X] · show <id> · set <id|--cluster N> <state> [--bucket B] [--note ".."] · note ".." · phase <name> · match "<err>" · sessions · ingest <run> · init`
States: new → triaged → in-progress → fixed-unverified → verified; exits: app-defect, needs-user, blocked-foundation, wontfix.
Phases: 0-baseline · 1-classify · 2-foundation · 3-xray-audit · 4-repair · 5-ship.
