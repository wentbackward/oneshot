#!/usr/bin/env bash
# check-models.sh — run each model sandbox's own gate.
#
# Every sandbox models/<slug>/ carries a checks.json ({"checks": [...]})
# of plain shell commands. Each command runs with the sandbox folder as
# its working directory, in order; the first failure stops that sandbox.
#
# Usage:  scripts/check-models.sh            # every sandbox
#         scripts/check-models.sh <slug>...  # only the named sandboxes
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ "$#" -gt 0 ]; then
  slugs=("$@")
else
  slugs=()
  for d in "$ROOT"/models/*/; do [ -f "$d/model.json" ] && slugs+=("$(basename "$d")"); done
fi
[ "${#slugs[@]}" -gt 0 ] || { echo "check-models: no sandboxes under models/" >&2; exit 1; }

status=0
for slug in "${slugs[@]}"; do
  dir="$ROOT/models/$slug"
  [ -f "$dir/checks.json" ] || { echo "check-models: $slug has no checks.json" >&2; status=1; continue; }
  mapfile -t checks < <(python3 -I -c '
import json, sys
for c in json.load(open(sys.argv[1])).get("checks", []):
    print(c.replace("\n", " "))' "$dir/checks.json") || { echo "check-models: $slug checks.json does not parse" >&2; status=1; continue; }
  echo "== $slug (${#checks[@]} checks)"
  for c in "${checks[@]}"; do
    if ! (cd "$dir" && bash -c "$c"); then
      echo "FAIL [$slug]: $c" >&2
      status=1
      break
    fi
  done
  [ "$status" -eq 0 ] && echo "ok   [$slug]"
done
exit "$status"
