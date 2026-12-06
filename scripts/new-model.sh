#!/usr/bin/env bash
# new-model.sh — create an empty sandbox for a new model under test.
#
# Usage:  scripts/new-model.sh <slug> "<Display Name>" ["notes"] ["#accent"] [--no-commit]
#   e.g.  scripts/new-model.sh gemma4-12b "Gemma 4 12B"
#
# Creates models/<slug>/ with model.json, AGENTS.md, checks.json,
# docs/DECISIONS.md, HITL/README.md and tests/, rebuilds the root picker, and
# commits exactly those (unless --no-commit). It does NOT make the new
# sandbox active: run scripts/use-model.sh <slug> for that.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/commit-paths.sh
. "$ROOT/scripts/lib/commit-paths.sh"
commit=1; args=()
for a in "$@"; do [ "$a" = --no-commit ] && commit=0 || args+=("$a"); done
set -- "${args[@]+"${args[@]}"}"
slug=${1:-}; name=${2:-}; notes=${3:-}; accent=${4:-}
[ -n "$slug" ] && [ -n "$name" ] || { echo "usage: scripts/new-model.sh <slug> \"<Display Name>\" [\"notes\"] [\"#accent\"]" >&2; exit 2; }
[[ "$slug" =~ ^[a-z0-9][a-z0-9.-]*$ ]] || { echo "new-model: slug must be lower-case letters, digits, '.' and '-'" >&2; exit 2; }
dir="$ROOT/models/$slug"
[ ! -e "$dir" ] || { echo "new-model: models/$slug already exists" >&2; exit 1; }

mkdir -p "$dir/docs" "$dir/tests"
python3 -I - "$dir/model.json" "$name" "$slug" "$notes" "$accent" <<'PY'
import json, sys
out, name, slug, notes, accent = sys.argv[1:]
card = {"name": name, "slug": slug, "notes": notes}
if accent:
    card["accent"] = accent
open(out, "w").write(json.dumps(card, indent=2) + "\n")
PY
sed -e "s/__SLUG__/$slug/g" -e "s/__NAME__/$name/g" "$ROOT/scripts/templates/model-AGENTS.md" > "$dir/AGENTS.md"
cat > "$dir/checks.json" <<'JSON'
{
  "_comment": "This model's own gate. scripts/check-models.sh runs each command with this folder as the working directory.",
  "checks": [
    "for f in *.html; do [ -e \"$f\" ] || continue; head -c 15 \"$f\" | grep -qi '<!doctype html>' || { echo \"$f: no doctype\"; exit 1; }; done",
    "node ../../scripts/check-external-refs.mjs",
    "node ../../scripts/check-back-links.mjs",
    "for f in tests/*.test.mjs; do [ -e \"$f\" ] || continue; timeout 60 node \"$f\" || exit 1; done"
  ]
}
JSON
printf '# Decision log — %s\n' "$name" > "$dir/docs/DECISIONS.md"
mkdir -p "$dir/HITL"
printf '# HITL — graphics decisions for %s\n\nSee ../../STANDARDS.md section 3.\n\n## Pending decisions\n\n(none)\n\n## Decided\n\n(none)\n' "$name" > "$dir/HITL/README.md"
touch "$dir/tests/.gitkeep"

node "$ROOT/scripts/build-hub.mjs"
echo "new-model: created models/$slug/"
if [ "$commit" -eq 1 ]; then commit_paths "$ROOT" "chore: add the $slug sandbox ($name)" "models/$slug" index.html; fi
echo "next: scripts/use-model.sh $slug"
