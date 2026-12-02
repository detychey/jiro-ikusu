#!/usr/bin/env bash
# Stylus gas of variant builds of the referee on nitro-devnode: the route of docs/VERIFICATION.md,
# "Stylus gas", run once per variant on a copy of the tree. A scratch tool of the review of
# 2026-12-02: no CI job runs it, and stylus-gas.yml stays the measurement of record.
#
# usage: WORK=<scratch directory outside the repository> stylus-gas-variants.sh <variant>...
# A variant is <name>:<opt-level>:<patch>[:<wasm-opt level>]:
#   <opt-level>  the opt-level of [profile.stylus]: keep, 3, 2, s or z
#   <patch>      a -p1 patch against the tree, by absolute path, or none
#   <wasm-opt>   the wasm-opt level of referee/build-wasm.sh, for example O3; the script's -Oz if absent
# Example: stylus-gas-variants.sh base:keep:none O3:3:none scan-O3:3:$PWD/../patches/scanline-fill-and-sweep.diff
# Output: $WORK/gas-<name>.txt, stylus-gas.mjs's table; stylus-gas-summary.py tabulates them.
# Requires: docker (started as docs/TOOLING.md says), cast, cargo-stylus, node with
# scripts/contracts/node_modules installed, the pinned rustc with wasm32-unknown-unknown.
set -uo pipefail

REPO="${REPO:-$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)}"
: "${WORK:?set WORK to a scratch directory outside the repository}"
RPC=http://127.0.0.1:8547
mkdir -p "$WORK"
log() { echo "[$(date -u +%T)] $*"; }

# Chain id 412346 is nitro-devnode's.
rpc_up() {
  curl -s -m 5 -X POST -H 'content-type: application/json' \
    --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' "$RPC" | grep -q 0x64aba
}

start_node() {
  rpc_up && return 0
  docker info >/dev/null 2>&1 || { log "docker is not running: start it as docs/TOOLING.md says"; return 1; }
  log "starting nitro-devnode"
  docker rm -f nitro-dev >/dev/null 2>&1
  (cd "$REPO/scripts/contracts/nitro" && setsid nohup bash run-dev-node.sh > "$WORK/devnode.log" 2>&1 < /dev/null &)
  for _ in $(seq 1 900); do grep -q 'press Ctrl-C to stop' "$WORK/devnode.log" && rpc_up && break; sleep 1; done
  rpc_up || { log "nitro-devnode did not become ready"; tail -30 "$WORK/devnode.log"; return 1; }
  log "devnode ready: $(docker image inspect --format '{{index .RepoDigests 0}}' "$(docker inspect --format '{{.Config.Image}}' nitro-dev)" 2>&1)"
}

start_node || exit 1
[ -d "$WORK/difffuzz" ] ||
  (cd "$REPO" && cargo run -p jiro-tools --release --locked -- difffuzz --seed 1 --cases 200 --out "$WORK/difffuzz" 2>&1 | tail -1)
dev_key="$(sed -n 's/^PRIVATE_KEY=//p' "$REPO/scripts/contracts/nitro/run-dev-node.sh")"
status=0

for spec in "$@"; do
  IFS=: read -r name level patch wasm_opt <<< "$spec"
  tree="$WORK/tree-$name"
  log "== variant $name (opt-level $level, patch $patch, wasm-opt ${wasm_opt:-Oz})"
  rm -rf "$tree"; mkdir -p "$tree"
  (cd "$REPO" && git ls-files -z --recurse-submodules -- . ':!contracts/lib' ':!reports' ':!docs' | tar -c --null -T -) | tar -x -C "$tree"
  if [ "$level" != keep ]; then
    case "$level" in [0-9]) value="$level" ;; *) value="\"$level\"" ;; esac
    grep -q '^opt-level = "z"$' "$tree/Cargo.toml" || { log "no opt-level = \"z\" line in the root Cargo.toml"; status=1; continue; }
    sed -i "s/^opt-level = \"z\"\$/opt-level = $value/" "$tree/Cargo.toml"
  fi
  if [ "$patch" != none ]; then (cd "$tree" && patch -f -s -p1 < "$patch") || { log "patch failed"; status=1; continue; }; fi
  if [ -n "${wasm_opt:-}" ]; then sed -i "s/\"\${wasm_opt\[@\]}\" -Oz/\"\${wasm_opt[@]}\" -$wasm_opt/" "$tree/referee/build-wasm.sh"; fi
  CARGO_TARGET_DIR="$WORK/target-$name" bash "$tree/referee/build-wasm.sh" > "$WORK/build-$name.log" 2>&1 ||
    { log "build failed"; tail -5 "$WORK/build-$name.log"; status=1; continue; }
  tail -1 "$WORK/build-$name.log"
  start_node || { status=1; continue; }
  (cd "$tree" && cargo stylus deploy --wasm-file "$WORK/target-$name/jiro_referee_stylus.opt.wasm" --endpoint "$RPC" \
    --private-key "$dev_key" --no-verify 2>&1 | sed 's/\x1b\[[0-9;]*m//g') > "$WORK/deploy-$name.log"
  address="$(sed -n 's/.*deployed code at address: \(0x[0-9a-fA-F]\{40\}\).*/\1/p' "$WORK/deploy-$name.log")"
  [ -n "$address" ] || { log "deploy failed"; tail -8 "$WORK/deploy-$name.log"; status=1; continue; }
  grep -o 'contract size: .*' "$WORK/deploy-$name.log"
  if (cd "$REPO" && node scripts/contracts/stylus-gas.mjs --rpc "$RPC" --referee "$address" vectors/ "$WORK/difffuzz") > "$WORK/gas-$name.txt" 2>&1; then
    grep -E '^(Maximum|Outcomes)' "$WORK/gas-$name.txt"
  else
    log "stylus-gas.mjs reported a mismatch or failed"; tail -5 "$WORK/gas-$name.txt"; status=1
  fi
done
exit "$status"
