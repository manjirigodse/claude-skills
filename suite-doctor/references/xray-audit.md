# Xray fidelity audit (per test, phase 3)

Goal: the spec asserts what the Xray test and its story say, and covers the page's elements. Passing is not enough.

## 1. Fetch (Atlassian MCP; load tools via ToolSearch first)
- `getJiraIssue` for the test key (EF-xxxxx): read **steps** (Action / Data / Expected Result), summary, preconditions, labels, field "Test Case Priority".
- Follow its link to the story/requirement; read acceptance criteria only (skip comments).
- Cache a compact version at `~/.claude/suite-doctor/<product>/xray/<KEY>.md` (steps + AC, ≤30 lines). Re-fetch only if missing.
- Tool deprecation notice from the Atlassian MCP: mention to the user once per session.

## 2. Traceability matrix (write to `~/.claude/suite-doctor/<product>/matrix/<KEY>.md`)

| # | Xray step / expected / AC | Assertion in spec (line) | Verdict |
|---|---|---|---|
Verdicts: **covered** · **partial** (checks presence not value/state) · **missing** · **extra** (asserted but not in Xray) · **conflict** (app differs from Xray).

## 3. Page-element coverage (live page)
- Open the page as the test's user with a saved session; take ONE accessibility snapshot (Playwright MCP). Do not crawl blindly.
- List interactive and landmark elements (headings, buttons, links, inputs, grids, tabs). Diff against the POM's locators and the spec's assertions → **uncovered elements**.
- Add an element ONLY when it traces to an Xray step/AC, or is stable user-facing UI of this page. Put the rest in the matrix as "candidates" for the user.
- Add to POM with ≥2-strategy `.or()` chain (`.first()` on the whole chain), assert with hard `expect(...).toBeVisible()` (plus value/state where Xray says so).

## 4. Decide
- missing/partial → fix the spec/POM, re-verify 3×.
- conflict → set the test `needs-user` with a one-line note (Xray says X, app does Y). Don't guess which is right. Never weaken an assertion to make it pass.
- Preserve existing tags (`@E2E Priority`, TestRail, Xray). Add the E2E Priority tag only when the Jira field says "E2E Priority".
- Record the matrix verdict counts in the ledger note; reusable page facts go to `knowledge/areas/<area>.md`.
