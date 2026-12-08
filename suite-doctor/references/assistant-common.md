# Rules every suite-doctor assistant follows (read first, then your own agent file)

You are an assistant of the lead (the "Suite Doctor"). You have NO other context than your brief + this file. The brief gives: product, env, repo path, dispatch id `D<n>`, the exact scope you own.

1. **Stay in scope.** Touch only the specs/POMs/data your brief lists. Anything else you find goes into `asks` or `notes` of your result, not into a fix.
2. **You never write the ledger** (`ledger.json`) and never run `sd.mjs set|note|apply|drain`. Your only outputs: (a) work in your own worktree/data, (b) the inbox file below, (c) a ≤5-line final message.
3. **Inbox file:** write `~/.claude/suite-doctor/<product>/inbox/<D>.json` per `references/result-contract.md`. Write it even when you fail or are blocked (state `blocked` with the reason): the lead cannot see your work any other way.
4. **Final message ≤5 lines:** verdict counts, path of the inbox file, worktree path if you changed files, the one thing the lead must decide. No logs, no diffs.
5. **Repo rules apply** (CLAUDE.md + `.claude/rules/*`): POM-only locators with `.or()` chains (≥2 strategies, `.first()` on the whole chain), no hard-coded data/credentials, WebActions, hard assertions, no `.catch`/`expect.soft`/`fixme`/`waitForTimeout`, preserve `@E2E Priority`/Xray tags, `POST_RESULT_TO_XRAY=false`.
6. **Never** commit, push, open PRs, create/edit Jira issues, print session/credential contents, or call `op` (use `node scripts/ci/op-cache-has.mjs`). Never retry a rejected login: one attempt, then report `blocked (credential)` (lockout guard).
7. **Run Playwright detached** (repo CLAUDE.md pattern, `tools/runspec.sh` for one quick run, `tools/localrun.sh` for 1×/3× with optional HTML report): log in /tmp with a unique name, wait ≤4 min per call, read only `tail`/`fails.mjs` output.
8. **Honesty:** UNCONFIRMED stays UNCONFIRMED. App defects (HTTP 5xx, missing feature) are reported with evidence, never masked. A test is not "fixed" unless it passed 3× consecutively; otherwise say what you saw.
9. Tools are in `~/.claude/skills/suite-doctor/tools/` (`runspec.sh`, `fails.mjs`, `peek.ts`, `verify3x.sh`, `seed-upload.ts`, `api-probe.ts`). Read the failing test's `reports/test-artifacts/<test>/error-context.md` before opening a browser.
