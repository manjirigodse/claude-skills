# Assistant result contract (inbox file)

Path: `~/.claude/suite-doctor/<product>/inbox/<D>.json` (D = dispatch id from the brief). Applied by `sd.mjs drain <product>`; only the lead/clerk runs that.

```json
{
  "dispatch": "D3",
  "agent": "sd-spec-fixer",
  "results": [
    {"id": "EF-18200", "state": "fixed-unverified", "bucket": "locator-drift", "note": "one line cause + files changed"}
  ],
  "notes": ["handoff-grade sentence the next window needs"],
  "signatures": [
    {"id": "kebab-id", "match": "regex", "bucket": "data-prereq", "meaning": "..", "fix": "..", "verified": true, "evidence": "run/trace/path"}
  ],
  "defects": [{"ids": ["EF-18084"], "summary": "POST /x returns 500", "evidence": "trace path / status"}],
  "asks": ["decision the user must make, one line each"],
  "worktree": "/abs/path or empty",
  "evidence": "verify3x folder (only with state verified)"
}
```

- `state` ∈ new | triaged | in-progress | fixed-unverified | app-defect | needs-user | blocked-foundation | wontfix | verified.
- `verified` is accepted ONLY with `evidence` (a `verify3x.sh` folder whose summary shows 3/3). Everything else you fixed is `fixed-unverified`.
- `signatures`: only CONFIRMED root causes get `"verified": true`; hypotheses `false` and the meaning starts with "UNCONFIRMED".
- Omit empty keys. No secrets, no log dumps; paths instead of content.
