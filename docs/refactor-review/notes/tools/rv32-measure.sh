#!/usr/bin/env bash
# Counts the RV32IM instructions of jiro_core::replay::replay on every game and gate-set vector,
# for the repository's core or for a variant of it, and checks that the variant reproduces every
# vector's Outcome or error code and its traceKeccak. A scratch tool of the review of 2026-12-02:
# no CI job runs it. It builds on the counting interpreter of the review of 2026-11-10
# (docs/verification-review/notes/audit/scratch-tools.tar.gz), which is not RISC Zero's executor:
# its counts are within about 2% of the executor's user cycles (notes/measurements.md).
#
# usage: WORK=<scratch directory outside the repository> rv32-measure.sh base
#        WORK=... rv32-measure.sh new <label>      copies core/ to $WORK/cores/<label>/core to edit
#        WORK=... rv32-measure.sh <label>          measures that copy against the baseline
# Requires: the pinned rustc with its riscv32im-unknown-none-elf target, python3.
set -euo pipefail

REPO="${REPO:-$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)}"
: "${WORK:?set WORK to a scratch directory outside the repository}"
TOOLS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
channel="$(sed -n 's/^channel = "\(.*\)"$/\1/p' "$REPO/rust-toolchain.toml")"
mkdir -p "$WORK/data" "$WORK/cores"

setup() {
  [ -d "$WORK/scratch-tools" ] && return
  tar -xzf "$REPO/docs/verification-review/notes/audit/scratch-tools.tar.gz" -C "$WORK"
  (cd "$WORK/scratch-tools/rv32/emu" && CARGO_TARGET_DIR="$WORK/target" cargo "+$channel" build --release 2>&1 | tail -1)
  python3 "$TOOLS/vectors-tsv.py" "$REPO/vectors" > "$WORK/data/vectors.tsv"
}

# Builds the guest and the native check against the core at $2, and counts every vector.
measure() {
  local label="$1" core="$2" work="$WORK/variants/$1"
  rm -rf "$work/guest" "$work/check"; mkdir -p "$work" "$WORK/data/hist-$label"
  cp -r "$WORK/scratch-tools/rv32/guest" "$work/guest"; cp -r "$WORK/scratch-tools/check-base" "$work/check"
  sed -i "s#path = \"[^\"]*\"#path = \"$core\"#" "$work/guest/Cargo.toml" "$work/check/Cargo.toml"
  (cd "$work/check" && CARGO_TARGET_DIR="$work/target-native" cargo "+$channel" build --release 2>&1 | tail -1)
  "$work/target-native/release/check-base" "$WORK/data/vectors.tsv" | tail -2
  (cd "$work/guest" && CARGO_TARGET_DIR="$work/target-rv32" cargo "+$channel" build --release --target riscv32im-unknown-none-elf 2>&1 | tail -1)
  "$WORK/target/release/rv32-emu" "$work/target-rv32/riscv32im-unknown-none-elf/release/rv32-guest" \
    "$WORK/data/vectors.tsv" "$WORK/data/hist-$label" > "$WORK/data/rv32-$label.tsv"
  echo "ELF: $work/target-rv32/riscv32im-unknown-none-elf/release/rv32-guest"
}

case "${1:-}" in
  base)
    setup
    measure base "$REPO/core"
    python3 "$TOOLS/rv32-compare.py" "$WORK/data/rv32-base.tsv" "$WORK/data/rv32-base.tsv"
    ;;
  new)
    label="${2:?usage: rv32-measure.sh new <label>}"
    [ ! -e "$WORK/cores/$label" ] || { echo "rv32-measure: $WORK/cores/$label exists" >&2; exit 1; }
    mkdir -p "$WORK/cores/$label"
    cp -r "$REPO/core" "$WORK/cores/$label/core"
    # A one-member workspace: the copy keeps the root's profiles and drops the dev-dependency on
    # jiro-tools, which points outside it.
    python3 - "$REPO" "$WORK/cores/$label" <<'PY'
import re, sys
repo, copy = sys.argv[1], sys.argv[2]
root = open(repo + "/Cargo.toml").read()
root = re.sub(r"members = \[.*?\]", 'members = ["core"]', root, flags=re.S)
root = re.sub(r"exclude = \[.*?\]\n", "", root, flags=re.S)
open(copy + "/Cargo.toml", "w").write(root)
core = open(copy + "/core/Cargo.toml").read().split("[dev-dependencies]")[0]
open(copy + "/core/Cargo.toml", "w").write(core)
PY
    echo "$WORK/cores/$label/core"
    ;;
  "")
    echo "usage: rv32-measure.sh base | new <label> | <label>" >&2; exit 1
    ;;
  *)
    setup
    [ -f "$WORK/data/rv32-base.tsv" ] || { echo "rv32-measure: run 'rv32-measure.sh base' first" >&2; exit 1; }
    [ -d "$WORK/cores/$1/core" ] || { echo "rv32-measure: no variant $1; create it with 'new $1'" >&2; exit 1; }
    measure "$1" "$WORK/cores/$1/core"
    python3 "$TOOLS/rv32-compare.py" "$WORK/data/rv32-base.tsv" "$WORK/data/rv32-$1.tsv"
    ;;
esac
