#!/usr/bin/env bash
# use-model.sh — choose which sandbox the dev loop works in.
#
# Usage:  scripts/use-model.sh                         # show the active model and the choices
#         scripts/use-model.sh <slug> [--no-commit]    # make models/<slug>/ the active sandbox
#         scripts/use-model.sh --disable [--no-commit] # no model under test: remove ACTIVE_MODEL
#
# Writes the slug to ACTIVE_MODEL at the repo root and commits that one file
# (unless --no-commit). The root AGENTS.md tells every agent to work only
# inside models/$(cat ACTIVE_MODEL)/. Push before you start the loop.
#
# --disable removes ACTIVE_MODEL: no model is under test. The loop's design
# stage then refuses to capture a sandbox (MULTIPI_VAR_SANDBOX is empty).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/commit-paths.sh
. "$ROOT/scripts/lib/commit-paths.sh"
commit=1; args=()
for a in "$@"; do [ "$a" = --no-commit ] && commit=0 || args+=("$a"); done
set -- "${args[@]+"${args[@]}"}"
if [ "$#" -eq 0 ]; then
  echo "active: $(cat "$ROOT/ACTIVE_MODEL" 2>/dev/null || echo none)"
  for d in "$ROOT"/models/*/; do [ -f "$d/model.json" ] && echo "  $(basename "$d")"; done
  exit 0
fi
if [ "$1" = --disable ]; then
  [ "$#" -eq 1 ] || { echo "use-model: --disable takes no other argument" >&2; exit 2; }
  if [ -e "$ROOT/ACTIVE_MODEL" ]; then
    git -C "$ROOT" rm -q -f -- ACTIVE_MODEL 2>/dev/null || rm -f "$ROOT/ACTIVE_MODEL"
  fi
  echo "use-model: no active model (ACTIVE_MODEL removed)"
  if [ "$commit" -eq 1 ]; then commit_paths "$ROOT" "chore: disable the active model" ACTIVE_MODEL; fi
  exit 0
fi
[ -f "$ROOT/models/$1/model.json" ] || { echo "use-model: no sandbox models/$1 (create it with scripts/new-model.sh)" >&2; exit 1; }
printf '%s\n' "$1" > "$ROOT/ACTIVE_MODEL"
echo "use-model: active sandbox is now models/$1/"
if [ "$commit" -eq 1 ]; then commit_paths "$ROOT" "chore: switch the active model to $1" ACTIVE_MODEL; fi
exit 0