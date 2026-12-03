#!/usr/bin/env bash
# package-oneshot.sh — build the served tree and the drop-in demo package.
#
# What ships: the picker (index.html), about.html, and for every sandbox
# models/<slug>/ (one with a model.json) its top-level *.html files plus
# every file in the folders its model.json "ship" array names (multi-file
# apps). Packaging is a pure copy. Sources and tests never ship unless a
# sandbox puts them in a shipped folder.
#
# Usage:  scripts/package-oneshot.sh
# Output: dist/oneshot/      the served tree (the Dockerfile copies it)
#         dist/oneshot.zip   the same tree under folder oneshot/, byte-
#                            deterministic (drop on any static host)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
OUT_DIR="$ROOT/dist"
TREE="$OUT_DIR/oneshot"
OUT="$OUT_DIR/oneshot.zip"

# One source of truth with the picker: build-hub.mjs decides what ships
# (top-level *.html of each sandbox + the folders its model.json "ship" lists).
mapfile -t FILES < <(node "$ROOT/scripts/build-hub.mjs" --list-shipped)

# Fail loudly on a missing root source — a partial package is worse than none.
for f in index.html about.html; do
  [ -f "$ROOT/$f" ] || { echo "package-oneshot: missing $f (expected in repo root)" >&2; exit 1; }
done

rm -rf "$TREE" "$OUT"
mkdir -p "$TREE"
for f in "${FILES[@]}"; do
  mkdir -p "$TREE/$(dirname "$f")"
  cp "$ROOT/$f" "$TREE/$f"
done

# python3 stdlib only (no `zip` binary dependency); entries sorted and
# timestamps pinned so identical sources produce a byte-identical archive.
python3 - "$ROOT" "$OUT" "${FILES[@]}" <<'PY'
import sys, zipfile

root, out = sys.argv[1], sys.argv[2]
files = sorted(sys.argv[3:])
fixed_ts = (1980, 1, 1, 0, 0, 0)

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for name in files:
        info = zipfile.ZipInfo("oneshot/" + name, date_time=fixed_ts)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16  # regular file, rw-r--r--
        with open(root + "/" + name, "rb") as fh:
            zf.writestr(info, fh.read())
PY

echo "wrote $TREE/ and $OUT:"
python3 -c '
import sys, zipfile
for i in zipfile.ZipFile(sys.argv[1]).infolist():
    print("  %-44s %8d bytes" % (i.filename, i.file_size))
' "$OUT"
