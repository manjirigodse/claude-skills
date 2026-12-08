#!/bin/bash
# Installs the suite-doctor assistants as user-level subagents (symlinks, so edits here stay the source of truth).
# Run once per machine; restart Claude Code (or open a new window) so the new agent types are loaded.
set -e
SRC="$(cd "$(dirname "$0")" && pwd)"; DST="$HOME/.claude/agents"; mkdir -p "$DST"
for f in "$SRC"/sd-*.md; do ln -sf "$f" "$DST/$(basename "$f")"; echo "linked $(basename "$f")"; done
