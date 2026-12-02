# Working notes of the refactoring and optimisation review

The report is [`../README.md`](../README.md). These notes hold what it rests on.

| File | What it holds |
| --- | --- |
| [`findings.md`](findings.md) | Every finding in full, as its verifier left it: what the code does today, the change, the benefit, what was checked, the risk. Generated from the verdicts |
| [`measurements.md`](measurements.md) | The tables behind the report's figures: RISC Zero's executor on three builds of the core, Stylus gas on nitro-devnode for twelve builds, RV32IM instruction counts, and the per-step profile |
| [`patches/scanline-fill.diff`](patches/scanline-fill.diff) | The scanline fill of `Grid::mark_boss_zone`, against commit `d259a1d` |
| [`patches/scanline-fill-and-sweep.diff`](patches/scanline-fill-and-sweep.diff) | The same, with the capture's pass over the cells moved into the grid: the variant the report measures |
| [`patches/minion-hits-on-scanline.diff`](patches/minion-hits-on-scanline.diff) | The minion hit predicate with the player's step pairs built once; applies on top of the previous patch |
| [`tools/`](tools/) | The scratch scripts of the RV32IM instruction counts and of the Stylus gas runs; the executor's commands are below |

The patches are prototypes. `scanline-fill-and-sweep.diff` passed every check of the report's section 4.2. The other two passed the vector check on RV32IM, and `scanline-fill.diff` clippy as well; they were not run through RISC Zero's executor, nitro-devnode or the differential harness. None is written as a pull request: the fill's documents (README §4.11 and §7.3, `docs/VERIFICATION.md`, the cycle-cap reports) are not in them.

## Repeating the measurements

Everything runs on scratch copies and writes under `$WORK`, a directory outside the repository. Nothing here is run by CI.

**RV32IM instruction counts and the vector check.** `tools/rv32-measure.sh` unpacks the counting interpreter of the review of 2026-11-10 (`docs/verification-review/notes/audit/scratch-tools.tar.gz`), builds `jiro_core::replay::replay` for `riscv32im-unknown-none-elf` against a copy of the core, checks every vector's Outcome or error code and `traceKeccak` natively, and counts instructions per vector.

```bash
export WORK="$(mktemp -d)"
bash docs/refactor-review/notes/tools/rv32-measure.sh base            # the committed core: the baseline
bash docs/refactor-review/notes/tools/rv32-measure.sh new scan        # a copy of core/ at $WORK/cores/scan/core
(cd "$WORK/cores/scan" && patch -p1 < "$OLDPWD/docs/refactor-review/notes/patches/scanline-fill-and-sweep.diff")
bash docs/refactor-review/notes/tools/rv32-measure.sh scan            # the check, the counts, the change against the baseline
```

`tools/rv32-attribute.py <ELF> $WORK/data/hist-<label> <out.json> <vector names>` attributes a build's counts to source lines, with `JIRO_CORE` set to the measured `core/src/` directory, its trailing slash included. The profile of `measurements.md` §4 came from a build for `riscv32im-risc0-zkvm-elf` with RISC Zero's toolchain; this command gives its counterpart for `riscv32im-unknown-none-elf`, whose shares are the same to within a point.

**RISC Zero's executor.** Build the host from a copy of the tree with the variant applied, in its own target directory, and run the gate set. The first build of `referee/zk` takes about an hour; a copy of its `target` directory makes the next ones a few minutes.

```bash
git ls-files -z | tar -c --null -T - | tar -x -C "$WORK/tree"          # into an empty $WORK/tree
(cd "$WORK/tree" && patch -p1 < <patch>)
CARGO_TARGET_DIR="$WORK/target-zk" cargo build --release --locked --manifest-path "$WORK/tree/referee/zk/Cargo.toml" -p zk-host
(cd "$WORK/tree" && "$WORK/target-zk/release/zk-host" execute "$OLDPWD/vectors/levels")
```

**Stylus gas.** `tools/stylus-gas-variants.sh` builds each variant with `referee/build-wasm.sh` on a copy of the tree, deploys it to nitro-devnode with `cargo stylus deploy --no-verify`, and runs `scripts/contracts/stylus-gas.mjs` over `vectors/` and the 200 fixed difffuzz cases. Docker must be running (`docs/TOOLING.md`, "Docker (started by hand)").

```bash
export WORK="$(mktemp -d)"
bash docs/refactor-review/notes/tools/stylus-gas-variants.sh base:keep:none O3:3:none \
  scan-O3:3:$PWD/docs/refactor-review/notes/patches/scanline-fill-and-sweep.diff
python3 docs/refactor-review/notes/tools/stylus-gas-summary.py "$WORK"
```
