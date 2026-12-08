# Tools and recipes (moved out of SKILL.md; assistants read this, the lead rarely needs to)

All tools in `~/.claude/skills/suite-doctor/tools/` (live copies used by the eForms run: `~/.claude/suite-doctor/eforms/tools/`; edit the REPO path at the top of each for another product).
- `runspec.sh <logname> <spec...>`: detached Playwright run (HEADLESS, RETRIES=0, no Xray post, no op freshness check), waits ≤230 s, prints a `fails.mjs` summary. Re-run it when it says STILL RUNNING.
- `localrun.sh <label> [--repeat 1|3] [--report none|html] [--trace] [--env K=V] -- <specs>` then `localrun.sh --wait <label>`: general local run; junit + `summary.md` always, `html-report/` on request, out in `<state>/localruns/`. Not MR evidence. NOTE: end-to-end untested; a first smoke run with a non-existent spec did not finish in 230 s (global-setup probably slow), so expect the first call to say STILL RUNNING.
- `verify3x.sh <label> <specs...>`: final 3x run with HTML + JUnit evidence and an MR-ready summary. `--repeat-each=3`, headless, RETRIES=0, Xray off, trace off. Output in `~/.claude/suite-doctor/<product>/evidence/<yyyymmdd-hhmm>-<label>/` (`html-report/`, `junit.xml`, `run.log`, `evidence-summary.md`, `evidence.zip`). `GREP_INVERT="EF-19050"` leaves out known-failing tests (state it in the MR). Takes ~3× the specs (about 10 min for 32 tests). Mark `verified` only from this summary (3 of 3), with the folder as `evidence`.
- `fails.mjs <log>`: one compact block per failure (spec | step, error, locator, POM line). Use instead of reading logs.
- `peek.ts` (`npx tsx` from repo root): real login with the password from `.op-secrets-cache.json` (never `op`), then `--path`, `--steps "sel;;sel"`, `--click`, `--fill 'sel|||text'`, `--frame`, `--rows`, `--eval`, `--upload`, `--shot`. Saved storageState goes stale fast (spinner forever): do not rely on it.
- `seed-upload.ts`, `api-probe.ts`: examples of seeding through the UI and probing an API.
- Failure snapshots: `reports/test-artifacts/<test>/error-context.md` = accessibility tree at failure; grep before opening a browser (overwritten by the next run).

## Diagnosis recipe (cheapest first)
1. `fails.mjs` on the log. 2. `error-context.md`. 3. `peek.ts --eval` for aut-ids/aria-labels. 4. Patch the POM with the NEW locator first in the `.or()` chain, keep old ones, `.first()` on the whole chain. 5. `runspec.sh` on that spec only.
- "strict mode violation" on a `.or()` union = add `.first()`.
- "No records"/missing element is often DATA: confirm with peek before touching locators.
- Prefer the UI helpers the repo already has (Process Builder, createDynamicForm, Upload Documents). Check the API client really works first (eForms process API 500s in the CMT tenant).
- Never `fields:["*all"]` on Jira; Xray steps are not in issue fields.
- Created QA data manifest: `~/.claude/suite-doctor/<product>/created-data.jsonl`; seeds idempotent, print `[SEED-CREATED] {json}`.
- Full-repo `npx tsc --noEmit` can crash: type-check only changed files with a /tmp tsconfig (see knowledge/pitfalls.md).

## Login sessions
Sessions `tests/<product>/.auth/user-<name>-<env>.json` (gitignored, 8 h); `sd.mjs sessions <product>`. Refresh only when stale: `npx tsx tests/eforms/scripts/login-users.ts --env qa [--user X]`. The spec fixture does not reuse sessions by default (`EFORMS_SESSION_REUSE=true` opts in; see `knowledge/sessions-and-users.md`). One rejected login = stop (lockout guard). Never `op` to check logins: `node scripts/ci/op-cache-has.mjs <field>`.
