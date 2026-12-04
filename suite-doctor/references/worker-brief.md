# Worker brief template (fill <...>, paste as the agent prompt; the worker has no other context)

You are fixing failing Playwright tests in <repo path>, product `<product>`, one cluster only. Work in your own worktree. Follow the repo's CLAUDE.md and `.claude/rules/*` (POM-only locators with `.or()` chains, no `.catch`/`expect.soft`/`fixme`, WebActions, data-isolation).

**Cluster:** <signature>   **Bucket:** <bucket>   **Tests (you own ONLY these specs):** <id → spec path:line list>
**Known fix / knowledge:** <kb id or "none">; read `tests/<product>/knowledge/README.md` index first, then only the rows that apply.
**Sessions:** reuse `tests/<product>/.auth/user-*-<env>.json` (fresh <8h). If stale, report it and stop; do not log in repeatedly (lockout guard). Never print session or credential contents.

Steps:
1. Reproduce ONE test (detached run pattern: log to /tmp/<id>.log, wait ≤4 min per call, `tail` only). Diagnose from a live snapshot/trace, not guesses.
2. If it is an app defect (HTTP 5xx, feature absent) or needs a config/data value you cannot create, STOP and report; do not mask.
3. Fix at the shallowest layer; edit only your own specs and the POM files listed: <POM paths or "none (report needed POM changes instead)">.
4. Xray audit per `~/.claude/skills/suite-doctor/references/xray-audit.md` for each test.
5. Verify 3× consecutive pass each, `npx tsc --noEmit` zero errors.
6. Do NOT commit, push, open PRs, create Jira issues, or touch the ledger.

**Return ≤15 lines:** per test `id: verdict(fixed|app-defect|needs-user|blocked) + one-line cause + files changed`; any new CONFIRMED signature (regex + bucket + fix) for the knowledge base; matrix verdict counts; anything unverified stated plainly.
