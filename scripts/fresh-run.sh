#!/usr/bin/env bash
# fresh-run.sh — clear what earlier runs left behind, before a new loop session.
#
# Usage:  scripts/fresh-run.sh            # dry run: list what would change
#         scripts/fresh-run.sh --apply    # do it
#
# The multipi loop works on EVERY open ticket and reads its old reports and
# wake messages, whatever model they came from. So, before you start a loop
# session for the active model (ACTIVE_MODEL), this script:
#
#   1. closes every open ticket NOT labelled model:<active slug>, as
#      "not planned", with a comment, and removes its dl/* loop labels;
#   2. removes the loop's ticket worktrees (<state>/worktrees/*/issue-<N>)
#      whose ticket is no longer open, and their local branches. A worktree
#      with uncommitted changes is KEPT (reported). The gate worktree and
#      worktrees outside the loop's state folder are never touched;
#   3. moves the loop's old reports (<state>/reports/*) and pending wake
#      messages (<state>/wake-inbox/*.json) into <state>/archive/<time>/.
#
# Refuses --apply while a loop session is running. Never pushes.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
apply=0
for a in "$@"; do
  case "$a" in
    --apply) apply=1 ;;
    *) echo "usage: scripts/fresh-run.sh [--apply]" >&2; exit 2 ;;
  esac
done
cd "$ROOT"
active=$(cat ACTIVE_MODEL 2>/dev/null || true)
[ -n "$active" ] && [ -f "models/$active/model.json" ] || { echo "fresh-run: ACTIVE_MODEL does not name a sandbox" >&2; exit 1; }
STATE=$(scripts/paths.sh state)
say() { if [ "$apply" -eq 1 ]; then echo "DO    $*"; else echo "WOULD $*"; fi; }
echo "fresh-run: active model is $active; loop state is $STATE"

# 0. No live loop session.
if [ "$apply" -eq 1 ] && [ -f "$STATE/orchestrator-state.json" ]; then
  read -r st pid < <(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("state") or "-", d.get("pid") or 0)' "$STATE/orchestrator-state.json")
  if [ "$st" != ended ] && [ "$pid" != 0 ] && kill -0 "$pid" 2>/dev/null; then
    echo "fresh-run: a loop session is running (pid $pid, state $st). Stop it first." >&2
    exit 1
  fi
fi

# 1. Tickets that do not belong to the active model.
command -v gh >/dev/null || { echo "fresh-run: gh is not installed" >&2; exit 1; }
tickets=$(gh issue list --state open --limit 500 --json number,title,labels \
  -q ".[] | select([.labels[].name] | index(\"model:$active\") | not) | \"\(.number)|\([.labels[].name | select(startswith(\"dl/\"))] | join(\",\"))|\(.title)\"")
n_tickets=0
while IFS='|' read -r num dl title; do
  [ -n "$num" ] || continue
  n_tickets=$((n_tickets + 1))
  say "close ticket #$num ($title)"
  if [ "$apply" -eq 1 ]; then
    gh issue close "$num" --reason "not planned" \
      --comment "Superseded: closed by scripts/fresh-run.sh before a new run of model:$active. Not part of the current run; do not use it as history." >/dev/null
    if [ -n "$dl" ]; then gh issue edit "$num" --remove-label "$dl" >/dev/null; fi
  fi
done <<< "$tickets"

# 2. Loop ticket worktrees whose ticket is no longer open.
open_now=" $(gh issue list --state open --limit 500 --json number -q '.[].number' | tr '\n' ' ') "
if [ "$apply" -eq 0 ]; then
  # In a dry run, count the tickets step 1 would close as closed.
  for num in $(printf '%s\n' "$tickets" | cut -d'|' -f1); do open_now=${open_now/ $num / }; done
fi
n_wt=0
wt=""; br=""
while IFS= read -r line; do
  case "$line" in
    "worktree "*) wt=${line#worktree }; br="" ;;
    "branch "*) br=${line#branch refs/heads/} ;;
    "")
      if [[ "$wt" == "$STATE"/worktrees/*/issue-* ]]; then
        num=${wt##*/issue-}
        if [[ "$num" =~ ^[0-9]+$ ]] && [[ "$open_now" != *" $num "* ]]; then
          if [ -n "$(git -C "$wt" status --porcelain 2>/dev/null)" ]; then
            echo "KEEP  $wt (uncommitted changes; remove it by hand if it is not needed)"
          else
            n_wt=$((n_wt + 1))
            say "remove worktree $wt${br:+ and branch $br}"
            if [ "$apply" -eq 1 ]; then
              git worktree remove "$wt"
              [ -z "$br" ] || git branch -D -q "$br"
            fi
          fi
        fi
      fi
      wt=""; br="" ;;
  esac
done < <(git worktree list --porcelain; echo)
[ "$apply" -eq 0 ] || git worktree prune

# 3. Old reports and pending wake messages.
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dest="$STATE/archive/$stamp"
n_files=0
for f in "$STATE"/reports/* "$STATE"/wake-inbox/*.json; do
  [ -e "$f" ] || continue
  n_files=$((n_files + 1))
  rel=${f#"$STATE"/}
  say "archive $rel"
  if [ "$apply" -eq 1 ]; then
    mkdir -p "$dest/$(dirname "$rel")"
    mv -- "$f" "$dest/$rel"
  fi
done

echo "fresh-run: $n_tickets ticket(s), $n_wt worktree(s), $n_files file(s)$([ "$apply" -eq 1 ] && echo " done" || echo " — dry run; run with --apply to do it")"
