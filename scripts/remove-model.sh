#!/usr/bin/env bash
# remove-model.sh — delete a model's sandbox (for example a superseded run).
#
# Usage:  scripts/remove-model.sh <slug> [--no-commit]
#
# Removes models/<slug>/ from the repo, rebuilds the root picker, and commits
# exactly that (unless --no-commit). It refuses to remove the active model:
# make another sandbox active first (scripts/use-model.sh <other>), so
# ACTIVE_MODEL never names a deleted folder. The old run stays in git history.
#
# The old run's open tickets, worktrees and loop reports stay: the loop works on
# every open ticket, so run scripts/fresh-run.sh --apply before the next session.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/commit-paths.sh
. "$ROOT/scripts/lib/commit-paths.sh"
commit=1; args=()
for a in "$@"; do [ "$a" = --no-commit ] && commit=0 || args+=("$a"); done
set -- "${args[@]+"${args[@]}"}"
slug=${1:-}
[ -n "$slug" ] || { echo "usage: scripts/remove-model.sh <slug> [--no-commit]" >&2; exit 2; }
[[ "$slug" =~ ^[a-z0-9][a-z0-9.-]*$ ]] || { echo "remove-model: bad slug '$slug'" >&2; exit 2; }
[ -f "$ROOT/models/$slug/model.json" ] || { echo "remove-model: no sandbox models/$slug" >&2; exit 1; }
active=$(cat "$ROOT/ACTIVE_MODEL" 2>/dev/null || true)
[ "$slug" != "$active" ] || { echo "remove-model: $slug is the active model; run scripts/use-model.sh <other> first" >&2; exit 1; }

git -C "$ROOT" rm -r -q --ignore-unmatch -- "models/$slug"
rm -rf -- "${ROOT:?}/models/$slug"   # untracked leftovers (node_modules, build output)
node "$ROOT/scripts/build-hub.mjs"
echo "remove-model: removed models/$slug/"
if [ "$commit" -eq 1 ]; then commit_paths "$ROOT" "chore: remove the $slug sandbox" "models/$slug" index.html; fi
echo "next: git push, then scripts/fresh-run.sh --apply (closes the old run's open tickets) before the next loop session"
exit 0
