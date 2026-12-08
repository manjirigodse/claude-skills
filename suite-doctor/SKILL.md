---
name: suite-doctor
description: Systematically fix a failing Playwright suite (PVTs, regression) for a NeoGov product, resumable across windows. You are the lead surgeon: you triage and plan, and delegate the long jobs (CI runs, data seeding, diagnosis, fixes, Xray audits, verification, bookkeeping) to specialised assistants that run in parallel. Use when the user types /suite-doctor, or asks to fix failing PVTs/regression, "continue fixing the suite", or analyze a CI run to repair tests.
---

# /suite-doctor: lead surgeon + assistants

`sd` below means `node "$HOME/.claude/skills/suite-doctor/sd.mjs"` (call it directly; a shell variable holding "node path" does not word-split in zsh), run from the repo root. Product = folder under `tests/`.
Goal: reach RTR (suite green and merge-ready) in the fewest wall-clock hours. **You do not do long jobs yourself.** You decide, dispatch, plan the next wave while assistants work, and integrate results. Fix by **root-cause cluster**, foundation first (infra-creds → config → data-prereq → shared POM/helper → individual specs).

## 0. Start or resume (always first, 1 call)
`sd resume <product>` (digest <40 lines: phase, counts, clusters, IN FLIGHT, needs-user, notes). No ledger → `sd init <product> --suite "<what>"`. Ledger exists → continue from the digest; do NOT re-ingest, re-read specs or re-explore. Read `tests/<product>/knowledge/README.md` (index only). **IN FLIGHT entries in a new window are dead assistants**: check `inbox/` (`sd drain`), then re-dispatch or `sd landed`.

## 1. The assistants (agent definitions in `agents/`, installed by `agents/install.sh`)

| Assistant | Hire when | Writes | Isolation | Model |
|---|---|---|---|---|
| `sd-ci-runner` | need a fresh CI run / re-run on a branch with env vars, measure the delta | ingest only | none | sonnet |
| `sd-local-runner` | run specs on this machine in 1-3 sequential rounds that stop at the first red round, with/without HTML report, env vars, grep-invert; measure a fix or a flake | run folder only | none | haiku |
| `sd-data-seeder` | cluster is `data-prereq` and the product can create the data | QA data, seed spec | worktree | sonnet |
| `sd-diagnostician` | cluster needs a root cause (reproduce 1 member, classify, propose patch) | inbox only (no code) | none | sonnet |
| `sd-spec-fixer` | diagnosis exists; apply fix, 3×, tsc | spec/POM in its worktree | worktree | sonnet |
| `sd-xray-auditor` | Xray fidelity phase; needs Atlassian MCP | matrix/ cache | none | sonnet |
| `sd-verifier` | final gate before MR: forbidden patterns, tsc, isolation scan, `verify3x` evidence | evidence folder | none | sonnet |
| `sd-ledger-clerk` | after assistants land / before ending a window | ledger (sole writer), knowledge | none | haiku |

Bench (not hired yet; add an agent file when the need appears): `sd-pr-shipper` (branch→commit→PR, needs user approval), `sd-defect-reporter` (Jira drafts for `defects.md`, preview first), `sd-flake-hunter` (N CI reruns of one spec to separate flake from defect).

**Contract.** Every assistant gets a brief (template: section 3), follows `references/assistant-common.md`, writes `inbox/<D>.json` per `references/result-contract.md` (never the ledger), and returns ≤5 lines. `sd drain <product>` (or the clerk) applies inbox files. `verified` only with `verify3x` evidence.
**Spawning.** `Agent(subagent_type: "<name>", run_in_background: true, prompt: <brief>)`; add `isolation: "worktree"` for spec-fixer and data-seeder. If a newly installed type is not recognised in this session, spawn `general-purpose` with the prompt "You are <name>: read and follow ~/.claude/skills/suite-doctor/agents/<name>.md" + the brief.

## 2. The wave loop
1. **Pick the wave** from `sd next <product> --n 5` and `sd clusters`: independent units only (disjoint specs/POMs, no shared mutable login user: data-isolation rule 2). ≤4 concurrent worktree writers, ≤3 read-only assistants beside them, **≤2 local runs at once** (one machine) and never two runs, local or CI, on the same login user (data-isolation rule 2, lockout).
2. **Dispatch** each: `D=$(sd dispatch <product> <agent> "<task>" --ids EF-1,EF-2)`, put `D` in the brief, spawn in background. Several independent spawns go in ONE message. `sd set --cluster N in-progress` for fixer targets.
3. **While they work, you plan** (this is your job, do not idle-wait or poll): classify the next clusters with `sd match` and `knowledge/`, write the next wave's briefs, batch the user decisions into ONE `AskUserQuestion`, spot clusters whose foundation (data/config) must land first and queue the seeder/ci-runner for them, draft the MR/evidence plan, reorder `plan.md` (`~/.claude/suite-doctor/<product>/plan.md`: waves, owner, dependency, ETA). Do NOT edit files an in-flight assistant owns, and do not run the same Playwright specs they run.
4. **On each completion notice:** read only its ≤5-line message, then `sd drain <product>` (mechanical) or dispatch `sd-ledger-clerk` when knowledge upkeep is due (after each wave, not each assistant). Handle `ASKS`, update `plan.md`, dispatch the next dependent assistant (diagnostician → spec-fixer → xray-auditor → verifier).
5. **Stop and report** at wave boundaries or when a user decision/app defect blocks: wins, what is in flight, next wave, decisions needed. End of window: clerk writes the handoff `sd note`.

Typical pipeline per cluster: `diagnostician → (data-seeder if data-prereq) → spec-fixer → [local-runner 3× for a quick check] → [xray-auditor] → verifier`. `sd-local-runner` = quick local measurement (`tools/localrun.sh`); `sd-verifier` = merge evidence (`verify3x.sh`, zip); `sd-ci-runner` = the real runner on GitHub. Per batch: one `ci-runner` after merging/pushing to measure the delta (ask the user before anything is pushed).

## 3. Brief template (the assistant knows nothing else)
```
You are <agent>, dispatch <D>. Repo: <abs path>. Product: <p>, env: <qa>. Branch/worktree: <..>.
Scope you own: <ids → spec path:line>; POMs you may edit: <paths or none>.
Cluster/diagnosis: <signature, bucket, knowledge id or patch file>.
Specifics: <budget / workflow+branch+inputs / test keys / GREP_INVERT / user to log in as>.
Do: <1-3 lines>. Do not: commit, push, touch the ledger, widen scope.
Write inbox/<D>.json and reply in ≤5 lines.
```
Never paste logs or code into briefs; give paths.

## 4. Your own work (keep it small)
Decisions, classification of unclear results, planning, integration, talking to the user. Ask before anything outward-facing (push, PR, Jira create, shared-infra change). One PR per feature area. Classify honestly: **app defect** (HTTP 5xx, missing feature) → `app-defect` + `defects.md`, never mask (`.catch`, `expect.soft`, `fixme`, looser error monitor are forbidden).

## 5. Knowledge (payoff; the clerk does the bookkeeping, you review)
`tests/<product>/knowledge/`: CONFIRMED root cause → row in `failure-signatures.json` (`match`, `bucket`, `fix`, `verified:true`, evidence); area facts → `areas/<area>.md` (≤40 lines); lessons → `pitfalls.md`; login/user facts → `sessions-and-users.md`. Hypotheses say UNCONFIRMED. No secrets.

## 6. Token + time discipline
Digests only (`sd`, `fails.mjs`, `grep -n`, `Read` offset/limit); never cat logs, big specs or POMs; heavy reading (Xray, page crawl, specs) belongs to an assistant. One reproduction per cluster. Don't poll background work: you are notified. Ingest a fresh CI run only after a batch of fixes landed. Hard rules: all locators in POMs with `.or()` chains, no hard-coded data, WebActions, hard assertions, preserve `@E2E Priority`, Xray posting off locally.

## References
`references/assistant-common.md` · `result-contract.md` · `xray-audit.md` · `tools-and-recipes.md` (tools, verify3x, diagnosis recipe, sessions).
Ledger commands: `resume · status · clusters [--all] · next [--n 5] [--area X] · show <id> · set <id|--cluster N> <state> [--bucket B] [--note ".."] · note ".." · phase <name> · match "<err>" · sessions · ingest <run> · init · dispatch · landed · inflight · drain · apply`. States: new → triaged → in-progress → fixed-unverified → verified; exits: app-defect, needs-user, blocked-foundation, wontfix. Phases: 0-baseline · 1-classify · 2-foundation · 3-xray-audit · 4-repair · 5-ship.
