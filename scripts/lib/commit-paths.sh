# shellcheck shell=bash
# commit_paths ROOT MESSAGE PATH... — commit exactly these paths and nothing
# else (other staged or unstaged work stays out of the commit). Never pushes.
# Warns when the current branch is not main: the dev loop starts from main.
commit_paths() {
  local root=$1 msg=$2; shift 2
  local branch
  branch=$(git -C "$root" branch --show-current)
  [ "$branch" = main ] || echo "warning: committing on branch '$branch', not main — the dev loop starts from main" >&2
  # Stage the paths that exist; a deleted path is already staged by `git rm`
  # (git add fails on a path that matches no file).
  local p
  for p in "$@"; do
    [ -e "$root/$p" ] && git -C "$root" add -- "$p"
  done
  if git -C "$root" diff --cached --quiet -- "$@"; then
    echo "nothing to commit"
    return 0
  fi
  git -C "$root" commit -q -m "$msg" -- "$@"
  echo "committed: $(git -C "$root" log --oneline -1)  (not pushed: run git push)"
}
