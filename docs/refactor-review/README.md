# Jiro-ikusu: code refactoring and optimisation review

As of 2 December 2026, at commit `d259a1d` (rules version 6). The findings in full are in [`notes/findings.md`](notes/findings.md), the measurements in [`notes/measurements.md`](notes/measurements.md), and the patches and scratch tools beside them ([`notes/`](notes/README.md)). This review records proposals; it sets no rule and changed no code.

## 1. Summary

The code is in good shape: small modules, one core, tests that pin behaviour, and documents that say why. Of 160 findings raised, 8 repeated another and were merged; of the 152 left, 135 survived an adversarial check, most of them small. Nothing found changes a rule or a byte format. What is worth doing falls into five groups.

- **Verification cost: two changes cut most of it, and both are measured.**
  - **The capture's flood fill is two thirds of a replay.** The index fill that the review of 2026-11-10 left unmerged still halves the gate set on today's core: 509.1 to 244.2 million user cycles and 526 to 258 segments in RISC Zero's executor. As written it fails CI's clippy gate ([CORE-3](notes/findings.md#core-3)). A scanline fill, which the README's own rationale names as equivalent, does better: 224.4 million user cycles and 243 segments, 55.9% under today ([CORE-1](notes/findings.md#core-1)). Every vector keeps its Outcome and its trace, and so do 18,000 random replays (section 4).
  - **On Stylus, the build profile costs more than the code.** `[profile.stylus]` builds at `opt-level = "z"`. At `opt-level = 3` the referee costs 69% less gas over the gate set, and the module is smaller after brotli, 19,123 bytes against 19,687 ([REF-1](notes/findings.md#ref-1)). With the scanline fill as well, the gate set's maximum falls from 12.30 to 1.28 million gas, and 27 of its 32 vectors pass the 1,000,000 gate that plan item M4.15 was deferred on. Measured on nitro-devnode with the repository's own script.
- **The browser replays ten times slower than it needs to, and ships 142 KB of zeros.** Every replay in the client hashes the state on every tick for a trace that only the Replay page reads ([WASM-1](notes/findings.md#wasm-1)). Since level format v2, the wasm module is 175,260 bytes where 33,202 would do ([WASM-2](notes/findings.md#wasm-2)).
- **Small defects on the paid pages.** The review was not a bug hunt, but reading every line found some: Challenge never shows "Bosses apart" ([WEB-3](notes/findings.md#web-3)), it forgets a failing RPC between actions ([WEB-2](notes/findings.md#web-2)), Season's Ranking prompts without checking the wallet's network ([WEB-4](notes/findings.md#web-4)), and the editor's drag sticks on WebKit ([WEB-1](notes/findings.md#web-1)). Section 6 lists every defect.
- **CI and test time.** A handful of small changes save runner minutes on every pull request: one invariant suite is the long pole of `forge test`, one client test file is the slowest of `npm test`, two workflows link `zk-host` twice, and each of the core's 14 test files is linked as its own binary (sections 5.1, 5.4, 5.6 and 5.10).
- **Duplication is mostly in tests and operator scripts.** The core and the client's libraries have little. The same fixtures, fake chains and key handling are written several times around them (sections 5.5 to 5.9).

**Timing.** testnet-1 is open until 2026-12-03 18:00 UTC and settles until 2026-12-04 18:00 UTC, and the runbook freezes `core/` and `levels/` until its close. 115 findings can merge at any time, 16 wait for the break between seasons, 3 for the next contract generation, and 1 matters only when Stylus activations reopen (section 3).

Section 8 proposes the work as items of one pull request each, and section 9 lists the decisions left to the owner, each with a recommendation.

## 2. Scope, method and evidence labels

The review ran on 1 and 2 December 2026 against commit `d259a1d` and changed nothing in the repository. File and line references are to that commit. It asked two questions of every hand-written source file: where would a refactoring delete code or make it simpler, and where would an optimisation save something that is measured in the currency of that code: cycles and gas for the core and the referees, gas for the contracts, requests and frames for the client, minutes for CI.

| Step | What was done | How it was checked |
| --- | --- | --- |
| Reading | 18 units, each read in full by one reviewer: the core (twice, for structure and for cost), its tests, the tools (three units), the referees, the wasm boundary, the client (four units), its tests, the Workers and the web package's scripts, the contracts, the operations scripts, CI and shell, the brand build | Each reviewer listed the files it read: 286 of the 317 hand-written source files (section 10) |
| Sweeps | Four tool-assisted passes over the whole tree: copy-paste detection (jscpd and a token detector that ignores names), dead code (knip, `tsc` with the unused flags, a search for each export's importers), strict lints (clippy's pedantic and nursery groups, typescript-eslint's strict type-checked set), and structure metrics with a search for swallowed errors | Every hit was opened and judged by hand; raw tool output is not a finding |
| Measurement | RISC Zero's executor on three builds of the core; Stylus gas on nitro-devnode for twelve builds; RV32IM instruction counts for each variant; a per-step profile; gas reports, bundle sizes and test timings where a finding rests on one | Section 4 and [`notes/measurements.md`](notes/measurements.md); every build reproduced all the vectors |
| Verification | Each finding went to a second reviewer whose task was to refute it: reopen the code, look for the documented reason, attack the proposal, recount the benefit | 152 verdicts: 55 confirmed, 80 corrected, 2 refuted, 15 true but not worth doing (section 7) |
| This report | The tables of sections 5 to 7 and [`notes/findings.md`](notes/findings.md) are generated from the verdicts; the rest of the text was written by hand | A last reviewer checked the hand-written text against the repository and the measurements |

Each figure in this report carries one of three labels.

| Label | Meaning |
| --- | --- |
| repo | Recorded in the repository's own documents or code |
| measured | Measured during this review on scratch copies of the code; the repository's code was not changed |
| estimate | Derived from the figures above |

**What was respected.** The review did not propose changing a rule, a byte format or a documented decision. A reviewer had to search the README, the plan and `docs/` for the reason behind anything that looked odd before reporting it, and a verifier searched again. Deliberate redundancy was left alone: `tools/xcheck`, `RunDerivations.sol`, the Cargo profiles repeated in each workspace root, the pages' hand-written HTML (`docs/STYLE_GUIDE.md` §8 and §16). So were ported, vendored and generated files.

**Limits.**

- **A usage limit cut the first run short.** Four reviewers' results survived whole. The other units were read again by new reviewers, who started from the first ones' experiments where these were on disk.
- **A verifier is another reviewer.** It starts from a fresh context and its task is to refute, but a blind spot that both share can survive verification.
- **Some test files were read in part.** About 30 of the smaller test files of `web/test`, `scripts/contracts` and `contracts/test` were covered by the sweeps and by a skim, not line by line (section 10).
- **No proof was made.** Cycles come from the executor, which is how the repository measures them. Stylus gas comes from nitro-devnode, not from a public chain, where activations are paused.
- **Contract gas** comes from the repository's Foundry gas tests on a prototype, not from a deployment.
- **Not every reviewer's measurement was repeated.** Each verdict says what the verifier re-ran and what it took from the reviewer's logs.
- **The Playwright suite was not run as a whole.**

## 3. When each change can merge

The freeze rule of [`docs/SEASON_RUNBOOK.md`](../SEASON_RUNBOOK.md) §2 decides the order more than value does. testnet-1 is open; no pull request that changes `core/` or `levels/` merges before its close.

| When | Findings | What |
| --- | ---: | --- |
| Any time | 115 | The client, the Workers, the scripts, the tools outside `core/`, CI, the documents. A change to the paid pages still deserves a quiet moment: after the last commit of a season, before the next open. A client change that touches the hidden-page policy, its threshold, the frame-gap bound or `xHold` waits until no run can still be committed on time (the runbook's §2, second paragraph) |
| After the season | 16 | Everything under `core/`, tests included. A change to `core/src` also moves the zk guest's image id, which a deployed `ZkReferee` pins: these changes belong in one pull request series, taken together before the next referee generation (section 8, item B1) |
| Next contract generation | 3 | Changes to the deployed contracts of `contracts/src`; a mock that nothing deploys can go at any time. Deployed contracts are immutable. Offchain readers call the getters of every generation through one binding per contract (`web/src/chain/bindings/`), so a storage change must keep the public getters' tuples as they are |
| When Stylus reopens | 1 | The Stylus profile. It can merge earlier, since nothing deploys the Stylus referee today, but its gain starts with plan item M4.15 |

## 4. Verification cost

A paid run settles through a proof of its six replays, so the core's cost per replay is paid in proving time on every scoring run, and in gas on Stylus if activations reopen. The repository already measures both; this section measures them again on today's core and on the candidate changes. All figures are **measured** unless marked, and the tables behind them are in [`notes/measurements.md`](notes/measurements.md).

### 4.1 Where a replay spends its cycles

Over the 32 gate-set vectors, the committed core spends its RV32IM instructions as follows.

| Part of the replay | Share |
| --- | ---: |
| Capture: the flood fills (`Grid::mark_boss_zone`, `core/src/grid.rs:70-96`) | 65.9% |
| Capture: the pass over the 3,600 cells (`core/src/capture.rs:49-61`) | 8.9% |
| The bosses' step | 6.1% |
| Level validity and `Game::new` | 4.8% |
| The minions' step and respawn search | 4.5% |
| keccak256: level id, level seed, draw, journal hash | 3.7% |
| The minion hit predicate | 2.1% |
| The player's step, without the capture | 1.8% |
| Everything else: decoding, the tick loop, time and work | 2.3% |

The review of 2026-11-10 found 70.6% in the same loop on rules version 2 (`docs/verification-review/notes/audit/cost.md`, repo; its README's §15 A rounds it to 71%). Four rules versions later the picture is the same, and its patch is still not merged: its work item 4 waits for a break between seasons.

### 4.2 The fill

The fill pops a cell, turns its index into a position with a division and a remainder, and for each of four neighbours runs two checked additions, two range tests, a multiplication and a bounds-checked read. Two rewrites were measured.

- **The index fill** is the patch of 2026-11-10, [`flood-fill-index-arithmetic.diff`](../verification-review/notes/audit/flood-fill-index-arithmetic.diff): the same stack fill, with the neighbours at index − 60, + 1, + 60 and − 1.
- **The scanline fill** ([`notes/patches/scanline-fill.diff`](notes/patches/scanline-fill.diff)) marks a popped cell's row left and right up to the walls, then pushes the first `EMPTY` cell of each run in the rows above and below. A cell is still marked when it is pushed, so it is pushed at most once and the stack of 3,364 entries still cannot overflow. A span cannot leave its row, because the border is `CLAIMED`. [`notes/patches/scanline-fill-and-sweep.diff`](notes/patches/scanline-fill-and-sweep.diff) adds to it the move of the pass over the 3,600 cells into the grid: about 100 changed lines in three files, against about 55 in two for the fill alone. It is the variant measured below.

| Gate set, 32 vectors, RISC Zero's executor | Committed core | Index fill | Scanline fill and sweep |
| --- | ---: | ---: | ---: |
| User cycles | 509,103,407 | 244,217,606 (−52.0%) | 224,439,812 (−55.9%) |
| Proving cycles | 539,000,832 | 261,718,016 (−51.4%) | 241,008,640 (−55.3%) |
| Segments | 526 | 258 | 243 |
| Heaviest vector, `13-worst`: user cycles | 34,021,451 | 13,232,989 | 11,361,070 |
| Heaviest vector: segments | 34 | 14 | 12 |

**Why the result cannot differ.** R4.8-2 and R4.8-3 describe a 4-neighbour stack fill, but what they fix is its result: README §4.8's rationale says that the result depends only on which `EMPTY` cells are 4-connected to a boss's body, and names a scanline fill as one that gives the same grid ("Visit order doesn't matter"). Both rewrites mark the `EMPTY` cells 4-connected to the seeds and no others, so `Capture.size`, `Capture.boss_zone` and `Capture.separated` are unchanged, and with them the work of §4.11, the grid and the state hash. The stack is scratch space and is not hashed. So no rule text changes, `RULES_VERSION` stays, and `scripts/check-rules-version.sh --reverse` is the gate. The scanline patch rewords the doc comment of `Grid::mark_boss_zone`, which cites the stack fill, and keeps its rule tags.

**What was checked.**

- All 78 vectors of `vectors/game` and `vectors/levels` keep their Outcome or error code and their `traceKeccak`, natively and on RV32IM.
- RISC Zero's executor passes the 32 gate-set vectors on both rewrites.
- On nitro-devnode, the Stylus build of each rewrite returns native's Outcome on the 78 vectors and the 200 fixed difffuzz cases.
- A differential harness replayed 18,000 inputs through the committed core and the scanline core side by side: the 2,000 difffuzz cases of seed 1, random journals and mutated levels, 5.4 million hashed ticks, no difference. (The reviewer's run; the verifier did not repeat it.)
- `cargo clippy -- -D warnings` passes on the scanline core, natively and for wasm32, with no `unsafe`, no heap and no `usize` in a struct.

**What the index fill needs before it can merge.** As written it leaves `NEIGHBORS_4` and `CellIndex::from_raw` without a caller, and CI's clippy step fails on both. It also keeps a scratch comment, the literal 60 and an `as u16` cast ([CORE-3](notes/findings.md#core-3)). `docs/verification-review/README.md` §13 row 6 and §14 item 4 recommend "the faster flood fill" without naming a patch; its notes name this diff, and already say that it is a scratch experiment not written to the core's rules.

**What comes with either.** The pull request that lands a fill re-measures and updates the figures that quote today's cost: README §4.11's rationale (about 152 cycles a unit of work, the caps of 62 and 370 million proving cycles) and §7.3, the tables of `docs/VERIFICATION.md`, and the cycle-cap reports. None of them is rule text. The work budget itself does not move: it counts cells, and the count is the same. Its cap in cycles falls with the cost of a cell. The verify program's image id changes, so the next `ZkReferee` generation pins a new one. The sha256 of both wasm modules, which the build scripts print and nothing pins, changes too.

### 4.3 The Stylus profile

`[profile.stylus]` inherits `release` and sets `opt-level = "z"`, the size settings of ethblockdigger's referee (plan §3.3, repo). At that level rustc stops inlining the core's small accessors: on `levels/13-worst`, 52% of the gas is the fixed charge at the head of each basic block and 18% is calls (a scratch ink meter, within about 1% of the node's figures). The limit that "z" protects is not near: the module is 19,687 bytes after brotli, against 24,576.

| Build, gate set, `eth_estimateGas` of `verify` on nitro-devnode | Brotli bytes | Median | Maximum | Sum of the 32 | At or under 1,000,000 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Committed: `opt-level = "z"` | 19,687 | 5,505,239 | 12,295,125 | 178,433,756 | 0 |
| `opt-level = "s"` | 18,649 | 2,593,809 | 5,759,708 | −52.7% | 2 |
| `opt-level = 2` | 18,838 | 1,711,308 | 3,728,113 | −68.7% | 5 |
| `opt-level = 3` | 19,123 | 1,701,750 | 3,703,196 | −69.0% | 5 |
| Index fill, `opt-level = "z"` | 19,638 | 3,147,262 | 6,655,813 | −40.0% | 0 |
| Index fill, `opt-level = 3` | 19,143 | 901,159 | 1,686,717 | −83.3% | 21 |
| Scanline fill and sweep, `opt-level = "z"` | 19,882 | 1,882,205 | 3,185,186 | −66.7% | 4 |
| Scanline fill and sweep, `opt-level = 3` | 19,215 | 765,099 | 1,283,124 | −86.0% | 27 |

Every build returned native's Outcome or error on all 78 vectors and all 200 difffuzz cases. Each is smaller than the limit by more than 4,600 bytes.

- **The profile is one line**, repeated in each of the four workspace roots as plan §3.3 requires (`scripts/check-profiles.sh` checks only their `overflow-checks`), plus plan §3.3's text and the Stylus tables of `docs/VERIFICATION.md` ([REF-1](notes/findings.md#ref-1)). It changes no core code, so the freeze does not hold it, and it changes nothing that is deployed.
- **The gate of M4.15 comes within reach.** With the scanline fill at `opt-level = 3`, five gate-set vectors remain above 1,000,000, the heaviest at 1,283,124. `game/work-budget`, the vector that runs a level to its work budget, falls from 16,031,468 to 1,330,994. Two more measured steps are listed in 4.4.
- **`wasm-opt` is not a lever.** `referee/build-wasm.sh` runs `wasm-opt -Oz` after rustc. With `-O3` or `-O4` instead, the `opt-level = 3` build costs 7% more gas, and the committed build costs the same.
- **The zk guest is already at its best level.** It builds at `opt-level = 3`. At 2 it costs 1% more RV32IM instructions on `13-worst`, at "s" 78% more, at "z" 221% more.

### 4.4 What is left, and what was tried and rejected

After the scanline fill and sweep, the gate set spends 27% of its instructions in the fill, 18% in the pass over the cells, 13% in the bosses' step, 9% in keccak256, 7% in the minions and 5% in the hit predicate.

| Idea | Result on the gate set, in RV32IM instructions, against the variant before it | Verdict |
| --- | --- | --- |
| Build the player's step pairs once in the minion hit predicate | −3.2% | Kept, low value: [CORE-12](notes/findings.md#core-12) |
| The pass over the cells as a method of the grid | −1.45%, and +0.6% on `game/worst-case` | Kept, low value: [CORE-8](notes/findings.md#core-8) |
| The bosses' leading-edge test without a position per cell | −3.0% | Not worth a consensus change by itself: [X-1](notes/findings.md#x-1) |
| The rows above and below a span in one loop | 11.7% slower than two loops | Rejected: [CORE-9](notes/findings.md#core-9) |
| Level validity's passes | 4.4% of the gate set in all, 0.7% for the one avoidable pass | Not a lever: [X-2](notes/findings.md#x-2) |
| An accelerated keccak256 in the guest | At most 3.7% today; the core would stop being one implementation | Not proposed |

**What it means for proving** (estimate). The repository's model of a rented RTX 4090 is 7.3 s plus 2.15 s per segment of 2^20 cycles (`reports/gpu-bench-2026-11-26/summary.md` and `docs/VERIFICATION.md`, repo). The heaviest gate-set level then takes about 80 s today and 33 s with the scanline fill. A run of six such levels, proven as one proof, falls from about 446 s to 162 s. The saving applies to every scoring run of every later season.

## 5. Findings by area

Each table lists the findings that survived verification, most valuable first. The identifier links to the finding in full: what the code does today, the change, the benefit, what the verifier checked, and the risk. "Size" uses the plan's sizes by changed lines.

### 5.1 Core

Apart from the fill, the core gave little: its modules are small and each rule has one home. The remaining findings are tidying that should ride with the fill's pull request series, since any change to `core/src` moves the image id once more.

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [CORE-1](notes/findings.md#core-1) | Replace the capture's 4-neighbour stack fill with a push-once scanline fill: -56.2% RV32IM instructions on the gate set, 8.5% beyond the audit's index-arithmetic patch | cycles and gas | high | S | after the season |
| [CORE-2](notes/findings.md#core-2) | Build core/tests as one test binary (autotests = false, tests/main.rs declaring the 14 files as modules): a release rebuild of jiro-core's tests after a core change drops from about 134 s to 29 s of CPU, because each of the 14 binaries is fat-LTO-linked on its own | build and CI time | medium | S | after the season |
| [CORE-3](notes/findings.md#core-3) | The audit's flood-fill index-arithmetic diff halves the gate set's instructions but fails CI's clippy -D warnings as written (NEIGHBORS_4 and CellIndex::from_raw become dead); superseded by the scanline fill | cycles and gas | medium | S | after the season |
| [CORE-4](notes/findings.md#core-4) | Two heavy core tests lack the plan's #[cfg_attr(debug_assertions, ignore)]: the 32 gate-set replays (28 s in a local debug build) and the 10,000-journal round trip (8.6 s) make up about 15 of the 21 s jiro-core spends in CI's debug test step | code rules | medium | S | after the season |
| [CORE-5](notes/findings.md#core-5) | Addition to sweep-duplication-1/-7: the grid helpers index/paint, the random-rectangle board painter, the quiet deflection key search and the worked-example nonce are repeated across core/tests; a support module saves about 20 net lines | duplication | low | S | after the season |
| [CORE-6](notes/findings.md#core-6) | Four level.rs tests assert two independent cases in one tuple, against the repository's one-scenario-per-test rule; split them (the boss.rs and derivations.rs tests the finding also names are not violations) | tests | low | S | after the season |
| [CORE-7](notes/findings.md#core-7) | Journal::event_count() and its stored field are read only by two test assertions; events().len() is the same number | dead code | low | S | after the season |
| [CORE-8](notes/findings.md#core-8) | Move capture's settling pass into Grid::settle_capture with wrapping counters: -1.45% on the gate set on top of the scanline fill, but +0.6% on game/worst-case | cycles and gas | low | S | after the season |
| [CORE-9](notes/findings.md#core-9) | Rejected alternative: scanning the rows above and below a span in one zipped loop is 11.7% slower than the scanline fill's two row loops | cycles and gas | low | S | any time |
| [CORE-10](notes/findings.md#core-10) | Unreachable branches return rule codes 35, 6, 1 and 7 instead of Error::Invariant, so the fuzz property that watches for code 15 cannot see them fire | code rules | low | S | after the season |
| [CORE-11](notes/findings.md#core-11) | core/src/player.rs carries the crate's only in-crate test module (lines 176-603, 428 of 603 lines); move it to core/tests/player.rs like the other 14 test files | structure | low | S | after the season |
| [CORE-12](notes/findings.md#core-12) | minion_hits rebuilds the player's step pairs with once/chain/zip iterators for every minion: computing them once saves 3.2% of the gate set (measured) | cycles and gas | low | S | after the season |
| [CORE-13](notes/findings.md#core-13) | properties.rs's determinism property keccak-hashes every tick of both replays to compare them; comparing the 955-byte hash preimages instead is at least as strong and halves the slowest property (13.3 s -> 6.4 s at 2,000 cases) | build and CI time | low | S | after the season |

### 5.2 Referees and proving

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [REF-1](notes/findings.md#ref-1) | [profile.stylus] opt-level "z" makes the Stylus referee cost about 3.3x the gas of opt-level 3, whose module is also smaller after wasm-opt -Oz | cycles and gas | high | S | when Stylus reopens |
| [REF-2](notes/findings.md#ref-2) | gpu-measure.sh copies the two GPU logs committed at the repository root into previous/ on a fresh clone, so a later benchmark's summary takes the 2026-11-26 pod's 2,099 s build as its own | defect | low | S | any time |
| [REF-3](notes/findings.md#ref-3) | gpu_bench.py restates the proof of record's image id and selector as literals | duplication | low | S | any time |
| [REF-4](notes/findings.md#ref-4) | verify_native.rs re-types the verify and verifyRun calls for its two proof tests, and its two valid-vector tests assert no count | tests | low | S | any time |

### 5.3 The browser engine and its binding

The wasm boundary is `web/wasm/src/lib.rs` and `web/src/core.ts`. Neither is under the freeze. The trace finding matters most where replays run in bulk on the main thread: Season's Ranking and the settlement page replay six levels for each unsettled run.

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [WASM-1](notes/findings.md#wasm-1) | Every Core.replay hashes the state of every tick for a trace that only the Replay page and the parity runners read: an opt-in trace makes Outcome-only replays about 10x faster for Training, Challenge resumes, Season's Ranking and the operator's settlement | run time | high | S | any time |
| [WASM-2](notes/findings.md#wasm-2) | jiro_wasm.wasm carries 142 KB of zeros: since M5.18 the engine's empty level slot is niche-encoded, so the static engine left .bss (175,260 -> 33,202 bytes with an explicit zero tag) | size | medium | S | any time |
| [WASM-3](notes/findings.md#wasm-3) | Four sites load a level, throw on its code and start it, and the landing page builds a throwaway tick loop only to do the same; Core.loadLevel can throw, as Core.start already does | duplication | low | S | any time |
| [WASM-4](notes/findings.md#wasm-4) | The engine snapshot fills minion heading and player cutting, which nothing reads, through two wasm exports kept only for them; Margin.commitBound has had no reader since M5.32 | dead code | low | S | any time |
| [WASM-5](notes/findings.md#wasm-5) | The two build-wasm.sh scripts repeat the same toolchain check and path-remapping preamble | duplication | low | S | any time |
| [WASM-6](notes/findings.md#wasm-6) | The wasm boundary's doc comments name superseded formats (state hash v1, level bytes v1), and one line runs to 131 columns | code rules | low | S | any time |
| [WASM-7](notes/findings.md#wasm-7) | jiro-shell's dirty diff keeps a public Shadow type with a per-cell state callback that only the removed device used; fold it into DirtyCells | simplification | low | S | any time |

### 5.4 Contracts

All gas findings wait for the next generation, and at Arbitrum's prices each is worth a fraction of a cent a run: they are worth taking when a generation is deployed for another reason, not as a reason to deploy one. The test findings can merge at any time.

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [SOL-1](notes/findings.md#sol-1) | Pack Challenge's Run into 4 slots and keep each run's settlement in the run's commit slot, with hand-written runs()/settlements() views that keep the ABI: startRun -21.8k gas, first settleLevel -19k, settleRun -21.1k | cycles and gas | medium | S | next contract generation |
| [SOL-2](notes/findings.md#sol-2) | Challenge.levelInSeason makes two external calls to Season per level (12 per settleRun); one Season.levelOf(season, levelId) returning (slot, weightBp) halves them: settleRun -6.7k gas, settleLevel -1.1k | cycles and gas | low | S | next contract generation |
| [SOL-3](notes/findings.md#sol-3) | ChallengeInvariantTest is covered by InvariantTest (same five handler selectors, two of its three invariants verbatim); fold its one extra assertion in and delete the suite | tests | low | S | any time |
| [SOL-4](notes/findings.md#sol-4) | Pack SeasonState's start, closed, games and tickets into one slot, behind a hand-written seasons() view that keeps the ABI: startRun -1.7k gas, about -2.1k per on-time settlement, -20.7k once per season | cycles and gas | low | S | next contract generation |
| [SOL-5](notes/findings.md#sol-5) | PayoutTest re-types SeasonTest's 'Season driven as its Challenge' fixture, SettlementTest has a third close helper, and Challenge.t.sol and RunDerivations.t.sol each keep sixJournals and an entryKey | duplication | low | S | any time |
| [SOL-6](notes/findings.md#sol-6) | SeasonInvariantTest runs at forge's default 256 x depth 500 and is the long pole of CI's forge test step; pin depth 200 as InvariantTest does | build and CI time | low | S | any time |
| [SOL-7](notes/findings.md#sol-7) | Three gas tests read the deprecated vm.lastCallGas, and ChallengeGasTest and SettlementGasTest each define a logLastCallGas helper; move to vm.lastFrameGas and share one helper in ChallengeFixture | duplication | low | S | any time |
| [SOL-8](notes/findings.md#sol-8) | contracts/src/mocks/MockEntropy.sol is used by no test, script or deployment; its ABI and binding are generated for nothing | dead code | low | S | any time |

### 5.5 Web client

The largest group, because the client is the largest body of hand-written code and the one that changes most. Its libraries (`web/src/run`, `web/src/chain`) are tight; the findings concentrate in the pages, where a few rules of a run are restated and pages import one another's modules for small helpers.

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [WEB-1](notes/findings.md#web-1) | Editor: each drag move that changes the level repaints all 3,600 cells and calls history.replaceState; past WebKit's 100 calls per 10 s the throw skips endDrag's `drag = undefined`, so the pointer keeps dragging with no button pressed | defect | high | S | any time |
| [WEB-2](notes/findings.md#web-2) | Challenge page builds a new failover provider per action, so the 60 s backup preference of M5.36 is lost between actions | run time | high | S | any time |
| [WEB-3](notes/findings.md#web-3) | Challenge never passes `apart` to showHud, so its twin-boss levels never show "Bosses apart"; the per-tick drawing block is written on three pages | defect | medium | S | any time |
| [WEB-4](notes/findings.md#web-4) | Season's Ranking sends close, collect and settle to the wallet without checking the wallet's network before each prompt | defect | medium | S | any time |
| [WEB-5](notes/findings.md#web-5) | The run panel's action (and Buy) play their run outside playUnfinished's loop, so a late run the player skips is asked about a second time | defect | medium | S | any time |
| [WEB-6](notes/findings.md#web-6) | Replay's play loop redraws on every animation frame, ticked or not, and each speed change while playing starts another rAF chain that pumps and draws again | run time | medium | S | any time |
| [WEB-7](notes/findings.md#web-7) | The editor's two spawn-area colours re-type the boss hexes that BOSS_COLORS already exports, and effects.ts re-types the player's white: derive them, and the build's spawn-area scrape and CLAUDE.md's boss clause go away | duplication | medium | S | any time |
| [WEB-8](notes/findings.md#web-8) | The run clock's text is rewritten on every animation frame and the HUD's cells on every tick, so the page lays out on every frame of play | run time | medium | S | any time |
| [WEB-9](notes/findings.md#web-9) | Training imports the editor page's module and About imports the Season page's module for small helpers, so each loads the other page's chunk | structure | medium | S | any time |
| [WEB-10](notes/findings.md#web-10) | about.ts imports phaseClock from pages/season.ts, so the About page loads the Season's Ranking page's chunk and its store, score, calldata and shipped chunks | size | medium | S | any time |
| [WEB-11](notes/findings.md#web-11) | A pending purchase whose transaction is known, and whose run another browser has already revealed, is reported as "No payment found: nothing was paid." | defect | low | S | any time |
| [WEB-12](notes/findings.md#web-12) | The Challenge page's season card turns a failed read into "No season has opened yet." after 60 s, and keeps "open · 0 s left" after the season's end | defect | low | S | any time |
| [WEB-13](notes/findings.md#web-13) | Training's Play and Replay's run and file buttons reload the page when pressed before the engine has loaded, dropping ?level, ?nonce, ?hex, ?network and ?run | defect | low | S | any time |
| [WEB-14](notes/findings.md#web-14) | "I've got funds" and a network switch rerun the whole Connect sequence, and the run's cost re-reads the season that is read right after | run time | low | S | any time |
| [WEB-15](notes/findings.md#web-15) | "The latest block, or throw 'the node returned no latest block'" is written seven times, and seasonIndex.ts repeats checkIndex's head check inside indexedSeasonPlayers | duplication | low | S | any time |
| [WEB-16](notes/findings.md#web-16) | 96 exports under web/ are imported by no module; un-exporting them puts them under the existing unused-variable lint, which today finds one dead constant (SPEEDS in replay.ts) | code rules | low | S | any time |
| [WEB-17](notes/findings.md#web-17) | A load of Season's Ranking reads the latest block three times and the season's sums up to three times | run time | low | S | any time |
| [WEB-18](notes/findings.md#web-18) | A season's facts are assembled twice and the season page patches two rows by label; a ticket is formatted in three places, one of which rounds up | duplication | low | S | any time |
| [WEB-19](notes/findings.md#web-19) | Editor: the level-file import is an async listener whose rejection nobody shows, unlike the hex import beside it (and, minor, readIndex drops the cause of a fetch failure) | code rules | low | S | any time |
| [WEB-20](notes/findings.md#web-20) | Five web exports or members have no production caller: closable, attemptScore, noSecondBoss, SPEEDS and Wallet.removeListener | dead code | low | S | any time |
| [WEB-21](notes/findings.md#web-21) | Four optional parameters that no call site passes | simplification | low | S | any time |
| [WEB-22](notes/findings.md#web-22) | Four rules of a run are restated in the client: unfinished, the step reached, on time from the outcomes, and the deadline on the page's clock | duplication | low | S | any time |
| [WEB-23](notes/findings.md#web-23) | HeldKeys.mask() has only tests as callers; endReasonCode() is not dead, the local-chain e2e uses it | dead code | low | S | any time |
| [WEB-24](notes/findings.md#web-24) | Inside web/src and scripts/contracts, the tick rate, the run length and the chain ids are declared again or written as literals beside their named constant | duplication | low | S | any time |
| [WEB-25](notes/findings.md#web-25) | The 289 kB shared chunk mixes ethers with the site's own chain code, so a deploy that touches web/src/chain makes returning players download ethers again; a vendor group in Rolldown's codeSplitting keeps it cached | run time | low | S | any time |
| [WEB-26](notes/findings.md#web-26) | The engine pages discover the wasm only after their module graph has run: a preload link in the head of the five engine pages overlaps the two downloads (built output only; the dev server serves it wrong) | run time | low | S | any time |
| [WEB-27](notes/findings.md#web-27) | The operator's run selection reads runs() and settlements() of every run of the generation one awaited eth_call at a time: read them in chunks with Promise.all as forfeitLapsedRuns does | run time | low | S | any time |
| [WEB-28](notes/findings.md#web-28) | The overlay colour rgb(11 13 18 / 0.85) is --bg retyped three times outside the build's palette check; derive it once from var(--bg) | duplication | low | S | any time |
| [WEB-29](notes/findings.md#web-29) | The reveal's wait re-reads the run's entropy id, target block and read window on every poll: 5 JSON-RPC calls in 2 round trips where 2 in 1 do | run time | low | S | any time |
| [WEB-30](notes/findings.md#web-30) | Training and the editor each hand-copy downloadJson's object-URL download for bytes: one download helper in page.ts serves all four call sites | duplication | low | S | any time |
| [WEB-31](notes/findings.md#web-31) | Training fetches its 16 levels and their 16 paid copies only after the engine has loaded, in three phases one after the other | run time | low | S | any time |
| [WEB-32](notes/findings.md#web-32) | Training hashes the state on every frame that ran a tick only to fill data-state-hash, which the smoke test reads once, after the level ends | run time | low | S | any time |
| [WEB-33](notes/findings.md#web-33) | Two ways to find the wallet: Challenge takes window.ethereum or EIP-6963, Season's Ranking window.ethereum only; plan M3.18 already schedules one discovery in wallet.ts | duplication | low | S | any time |
| [WEB-34](notes/findings.md#web-34) | challenge.ts: mount() is a 632-line closure; the season card's read and state can move to landing.ts and a run's result rows to runView.ts | structure | low | S | any time |
| [WEB-35](notes/findings.md#web-35) | committedRun reads challenge.runs(runId) a second time right after committedJournals read it, and settle.mjs's selection reads it and the season's params again per run | run time | low | S | any time |
| [WEB-36](notes/findings.md#web-36) | flow.ts computes commitRun's bound three times, and commit's too-late catch repeats forfeitIfCommitClosed; a generic send-step helper for reveal and commit is not worth it | duplication | low | S | any time |
| [WEB-37](notes/findings.md#web-37) | formatEth and formatEthApprox live in the wallet module, so the About page loads the EIP-1193 wallet code once it stops importing pages/season.ts: move them to their own module | size | low | S | any time |
| [WEB-38](notes/findings.md#web-38) | index.html states the season's commit slack, 120 s, as fixed text beside a fee the page fills from the season | code rules | low | S | any time |
| [WEB-39](notes/findings.md#web-39) | page.ts holds the engine loader, so the Feedback page, which uses only its DOM helpers, loads core.ts, level.ts and the wasm URL: move WASM_URL, engineBytes and loadCore into core.ts | structure | low | S | any time |
| [WEB-40](notes/findings.md#web-40) | pages/settle.ts keeps a second, narrower 'network failure' classifier (isTransient) beside chain/retry.ts's isRpcFailure, and EIP-1193's 4001 is declared twice | duplication | low | S | any time |
| [WEB-41](notes/findings.md#web-41) | refresh() builds a signer it discards, and Connect and Buy each build a second run environment that differs only in its status element or message | simplification | low | S | any time |
| [WEB-42](notes/findings.md#web-42) | style.css keeps a selector for the removed touch pads: `.pad.pressed > div` matches nothing since M5.24 removed the X pad | dead code | low | S | any time |
| [WEB-43](notes/findings.md#web-43) | style.css restates three declaration sets rule by rule: the uppercase label (5 rules), the pixel face's settings (3 rules) and the overlay box of .end and .how-to (9 shared declarations) | duplication | low | S | any time |
| [WEB-44](notes/findings.md#web-44) | training.ts: mount() is 458 lines; its controls-rebinding panel (about 90 lines) is a separate unit that only Training uses | structure | low | S | any time |
| [WEB-45](notes/findings.md#web-45) | vitest isolate: false cuts the web unit suite's CPU time by about 30 % and its wall time by 20-30 %, all 1,436 tests passing | build and CI time | low | S | any time |
| [WEB-46](notes/findings.md#web-46) | web/src keeps two copies of the ticket formatter and of the hex codec | duplication | low | S | any time |

### 5.6 Client tests

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [WT-1](notes/findings.md#wt-1) | vectors-page.test.ts replays all 141 vectors in 4 of its 5 tests to check one file's failure: the slowest file of `npm test`, and its 5-s timeouts fail under load | build and CI time | medium | S | any time |
| [WT-2](notes/findings.md#wt-2) | Four tests pack independent cases into one array assertion, against the repository's one-scenario-per-test rule; three more cited ones are contrasts of one scenario | tests | low | S | any time |
| [WT-3](notes/findings.md#wt-3) | playwright.config.ts's comment says the phone projects run the specs meant for phones, but they run every spec but smoke; fix the comment rather than drop the specs, since webkit-iphone is the suite's only WebKit coverage | tests | low | S | any time |
| [WT-4](notes/findings.md#wt-4) | season.spec.ts re-implements the JSON-RPC route handler and block object of web/e2e/chain-stub.ts; a shared stubRpc layer in chain-stub.ts would serve both | duplication | low | S | any time |
| [WT-5](notes/findings.md#wt-5) | smoke.spec.ts and training.spec.ts each hand-parse a journal and re-type the same key-driving loop; one e2e/play.ts helper over src/journal.ts's journalEvents would serve both | duplication | low | S | any time |
| [WT-6](notes/findings.md#wt-6) | training.spec.ts sleeps 300 ms of real time to show that no tick ran, and smoke.spec.ts hand-rolls a 50-ms polling loop that expect.poll provides | tests | low | S | any time |
| [WT-7](notes/findings.md#wt-7) | web/test re-types the level-directory reader, a fake clock, a failing-first stub, an in-memory storage, a fake JSON-RPC transport and a fake node with RunStarted logs that one support module could export | duplication | low | S | any time |

### 5.7 Workers

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [WKR-1](notes/findings.md#wkr-1) | A HEAD request to the index skips the edge cache and reads D1 in full every time, breaking docs/INDEXER.md's bound of one D1 read per answer per 15 s per location | defect | medium | S | any time |
| [WKR-2](notes/findings.md#wkr-2) | The season answer's two GROUP BY player aggregates scan every event of the address, all seasons, through events_by_player: with no statistics in D1, the planner prefers the index that orders by player | run time | medium | S | any time |
| [WKR-3](notes/findings.md#wkr-3) | seasonOf reads the head and then its five queries as separate D1 requests, in two round trips with no common snapshot; one db.batch gives one round trip and totals that match the head | run time | low | S | any time |

### 5.8 Operations and end-to-end scripts

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [OPS-1](notes/findings.md#ops-1) | season.mjs status prints the season's average ticket 10,000 times too large (testnet-1: 7368.4210 instead of 0.7368) | defect | medium | S | any time |
| [OPS-2](notes/findings.md#ops-2) | Six operator-script entry points each re-implement the key intake and scrub; three of them leave TESTER_KEY (in e2e.mjs both keys) in the environment of third-party build scripts, contrary to docs/DEPLOYMENT.md | duplication | medium | S | any time |
| [OPS-3](notes/findings.md#ops-3) | e2e.mjs's test season keeps a 420 s grace that the late run no longer needs; 330 s saves 90 s of real-time waiting per nitro-devnode e2e run | build and CI time | medium | S | any time |
| [OPS-4](notes/findings.md#ops-4) | scripts/contracts/activation.mjs keeps the old entry-point test: started through a symlinked path it prints nothing and exits 0 | defect | low | S | any time |
| [OPS-5](notes/findings.md#ops-5) | verify-proof.mjs's END_REASONS table is stale: a level that ends on the work budget prints as undefined | defect | low | S | any time |
| [OPS-6](notes/findings.md#ops-6) | The zk-host image check is written in settle.mjs's checkProverImage and again in e2e.mjs, and `zkHost(["image-id"]).trim()` three times; zk-host.mjs can own both | duplication | low | S | any time |
| [OPS-7](notes/findings.md#ops-7) | deploy.sh reads any failure of its Pages and D1 existence probes as 'missing' and discards the cause; prove-runs.sh does not name the log of a failed proof | code rules | low | S | any time |
| [OPS-8](notes/findings.md#ops-8) | localnet.mjs's checkHappyPath re-implements e2e.mjs's totals() and assertRunSettled(); move both, and their three constants, into localnet.mjs, which e2e.mjs already imports from | duplication | low | S | any time |
| [OPS-9](notes/findings.md#ops-9) | settle.mjs --from-index asks the index for each run (one Worker request per committed unsettled run, in sequence) where indexedCommits reads every commit of the season in one request | run time | low | S | any time |
| [OPS-10](notes/findings.md#ops-10) | settle.mjs builds its read and signing providers by hand instead of deploy.mjs's connect(): it repeats the chain check, and its signer polls receipts every 4 s instead of the network's 1 s | duplication | low | S | any time |
| [OPS-11](notes/findings.md#ops-11) | web/scripts sets up the Vite SSR loader three times, reads the paid levels and the wasm path twice (one copy ignoring CARGO_TARGET_DIR), builds the same static JsonRpcProvider five times, and challenge-e2e.mjs re-types its own moveTo twice | duplication | low | S | any time |

### 5.9 Tools

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [TOOL-1](notes/findings.md#tool-1) | Greedy's best_cut keeps testing wider rectangles after one fails, although every test is monotone in width, and it rebuilds its prefix sums with a division per cell: break instead of continue plus a row-sum fill cut 42 % of a bold playtest's instructions, with byte-identical reports | run time | medium | S | any time |
| [TOOL-2](notes/findings.md#tool-2) | No CI job runs worked-examples.mjs --check README.md, so the README's worked examples (draw, boss starts, deflection keys, fmix32, twin-field, run nonce, deadline) can drift from the code unnoticed | tests | medium | S | any time |
| [TOOL-3](notes/findings.md#tool-3) | The open-field Level fixture is copied into 7 core test files (plus shell and player.rs) and the twin-field one into 3; move both into the jiro-tools library that core/tests already link | duplication | medium | S | after the season |
| [TOOL-4](notes/findings.md#tool-4) | calibrate computes the 32 gate-set vectors and their traces on one thread after gate_set's per-level threads end; computing each in its gate thread saves about 9 s of a debug calibration, byte-identical | build and CI time | medium | S | any time |
| [TOOL-5](notes/findings.md#tool-5) | playtest keeps three hand-written thread pools: play_all and openings::measure can use shard::parallel, which already returns results in job order | duplication | medium | S | any time |
| [TOOL-6](notes/findings.md#tool-6) | MAX_RUNS keeps one policy's per-mille rates within u32, but the pooled reference-mix stats of playtest and calibrate cover up to five policies: Stats::per_mille overflows once a pooled count passes 4,294,967, and the run panics after all its games are played | defect | low | S | any time |
| [TOOL-7](notes/findings.md#tool-7) | A level's id is re-derived from its bytes at nine sites of playtest, shard, merge, edge and calibrate, and openings re-implements quartile() inline | duplication | low | S | any time |
| [TOOL-8](notes/findings.md#tool-8) | Hex encode and decode are re-typed in five core test files; the jiro-tools binary has the same two functions but outside its library | duplication | low | S | after the season |
| [TOOL-9](notes/findings.md#tool-9) | The obstacle-bit writer is re-typed in four core test files and rows_blocked in a fifth, though jiro_tools::cases::with_obstacles is already exported by the library that core/tests link | duplication | low | S | after the season |
| [TOOL-10](notes/findings.md#tool-10) | The scenario drivers repeat themselves: first_run re-types first_run_until's 200-nonce loop, game_cuts' private scripted() is written out again at three other sites, and the boss-corridor wall set is built twice | duplication | low | S | any time |
| [TOOL-11](notes/findings.md#tool-11) | The tools drop error context: measured_rates replaces serde's line and column with a fixed message, and five read_dir loops report a failed directory entry without the directory's name | code rules | low | S | any time |
| [TOOL-12](notes/findings.md#tool-12) | calibrate re-declares playtest's reference run count, seed and run cap, and the --runs range check is written three times; openings hard-codes 1_000 and 1 and accepts more than 1,000,000 runs | duplication | low | S | any time |
| [TOOL-13](notes/findings.md#tool-13) | calibrate's gate_set is another hand-written scope/spawn/join pool beside shard::parallel, and play_all's split by run ranges leaves calibrate --runs 1 and --runs 2 (the two slowest calibrate tests) on one and two threads | duplication | low | S | any time |
| [TOOL-14](notes/findings.md#tool-14) | jiro-tools turns a missing JSON field or a broken core invariant into a default instead of an error in five places: openings' claim_bp().unwrap_or(0), merge's policy unwrap_or(""), two unwrap_or("") that fail with the wrong message, and a dropped serde error | code rules | low | S | any time |
| [TOOL-15](notes/findings.md#tool-15) | jiro-tools writes a report file four ways, and its test modules each re-create the scratch-directory and level-1 loaders | duplication | low | S | any time |
| [TOOL-16](notes/findings.md#tool-16) | no_level_hits_the_player_on_its_first_tick builds Game::new (level validation included) 2,048 times for 16 start states; building one start game per level and cloning it cuts the debug test from about 6.5 s to 0.2 s | tests | low | S | any time |
| [TOOL-17](notes/findings.md#tool-17) | preimage.rs re-types its field table from README section 6.4 and nothing ties the widths to hash::PREIMAGE_LEN: if the preimage grows, describe and --diff silently ignore the new trailing bytes | tests | low | S | any time |
| [TOOL-18](notes/findings.md#tool-18) | vectors.rs writes the 'core result vs scenario expectation' match three times (journal, level, game); one generic helper can replace the shared error and mismatch arms | duplication | low | S | any time |
| [TOOL-19](notes/findings.md#tool-19) | xorshift64 is written six times in core/tests although their dev-dependency exports it as jiro_tools::random::Rng | duplication | low | S | after the season |
| [TOOL-20](notes/findings.md#tool-20) | levels.rs (811 lines) mixes the level source format, the generated levels table and the CLI; split it, and on the way drop a redundant decode, a duplicated key-line lookup and table()'s re-derivation of index, name and id | structure | low | M | any time |
| [TOOL-21](notes/findings.md#tool-21) | scenarios/play.rs is the de facto shared toolkit of the bots, playtest and calibrate (driver, grid helpers, CaptureBot, walk_rail, an Rng re-export): ten non-scenario modules import crate::scenarios::play | structure | low | M | any time |

### 5.10 CI workflows and shell scripts

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [CI-1](notes/findings.md#ci-1) | cargo-stylus is compiled from source on the first e2e and stylus-gas run of every PR: its cache is saved per PR ref and no workflow that installs it runs on main | build and CI time | medium | S | any time |
| [CI-2](notes/findings.md#ci-2) | check-no-float.sh's symbol check exits 0 having scanned nothing when no archive member matches the crate pattern | code rules | medium | S | any time |
| [CI-3](notes/findings.md#ci-3) | ci.yml's rust filter matches all of scripts/** and referee/**, so PRs that change only scripts/contracts, scripts/deploy or referee/zk run the whole 4-6-minute rust job | build and CI time | medium | S | any time |
| [CI-4](notes/findings.md#ci-4) | e2e-zk compiles and fat-LTO-links zk-host twice per run (about 85 s each): once in the workflow's build step, again when e2e.mjs builds it before the suite | build and CI time | medium | S | any time |
| [CI-5](notes/findings.md#ci-5) | vectors-drift regenerates vectors/ with the debug jiro-tools (about 11 s) although the same job already built the release binary (0.4 s, byte-identical output) | build and CI time | medium | S | any time |
| [CI-6](notes/findings.md#ci-6) | zk-exec's dev-mode round trip recompiles zk-host with fat LTO (about 90 s) to run a 0.13-s test; the zk-host binary the job just built does the same round trip in under half a second | build and CI time | medium | S | any time |
| [CI-7](notes/findings.md#ci-7) | CI repeats the nitro-devnode and cargo-stylus bootstrap in 2 workflows and the zk toolchain setup in 4 jobs, each restating pins scripts/bootstrap.sh owns | duplication | low | S | any time |
| [CI-8](notes/findings.md#ci-8) | bootstrap.sh's contracts tier installs a global binaryen that no script runs, restating the wasm-opt pin owned by referee/build-wasm.sh | dead code | low | S | any time |
| [CI-9](notes/findings.md#ci-9) | check-no-usize.sh passes `isize`, and `usize` reached through a type alias, though both change width between targets | code rules | low | S | any time |
| [CI-10](notes/findings.md#ci-10) | ci.yml's four checkouts keep the job token in .git/config while every other workflow sets persist-credentials: false, and these jobs run npm ci and cargo build scripts | code rules | low | S | any time |
| [CI-11](notes/findings.md#ci-11) | ci.yml's zk-exec job gates its Format, Build and executor steps on implicit success() while its later steps use !cancelled(): a cargo fmt slip hides the executor check and leaves the difffuzz step to fail on a missing binary | code rules | low | S | any time |
| [CI-12](notes/findings.md#ci-12) | levels-drift re-proves, with 17 extra cargo runs, what level build, check-drift and the unit tests already prove: drop the validate line and the 16-iteration render loop, or call the built binary once | build and CI time | low | S | any time |

### 5.11 Brand build

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [BRAND-1](notes/findings.md#brand-1) | brand/build.mjs hand-rolls the 4-neighbour stack flood fill twice (glyph counters and the scene's open regions); one fill helper serves both | duplication | low | S | any time |
| [BRAND-2](notes/findings.md#brand-2) | favicon-16.png and favicon-32.png are built and served but linked by no page, manifest or test; favicon.ico already carries the 16 and 32-px entries | dead code | low | S | any time |

### 5.12 Documents

| Id | Finding | Kind | Value | Size | When |
| --- | --- | --- | --- | --- | --- |
| [DOC-1](notes/findings.md#doc-1) | README §6.4's state hash v3 table gives the version byte as 2; the core and tools/xcheck write 3 | defect | medium | S | any time |

## 6. Defects noticed

The review was not a bug hunt. These came up while reading and passed verification; each is also in its area's table. None touches the contracts' accounting.

| Id | Defect | Value | When |
| --- | --- | --- | --- |
| [WEB-1](notes/findings.md#web-1) | Editor: each drag move that changes the level repaints all 3,600 cells and calls history.replaceState; past WebKit's 100 calls per 10 s the throw skips endDrag's `drag = undefined`, so the pointer keeps dragging with no button pressed | high | any time |
| [OPS-1](notes/findings.md#ops-1) | season.mjs status prints the season's average ticket 10,000 times too large (testnet-1: 7368.4210 instead of 0.7368) | medium | any time |
| [WKR-1](notes/findings.md#wkr-1) | A HEAD request to the index skips the edge cache and reads D1 in full every time, breaking docs/INDEXER.md's bound of one D1 read per answer per 15 s per location | medium | any time |
| [WEB-3](notes/findings.md#web-3) | Challenge never passes `apart` to showHud, so its twin-boss levels never show "Bosses apart"; the per-tick drawing block is written on three pages | medium | any time |
| [WEB-4](notes/findings.md#web-4) | Season's Ranking sends close, collect and settle to the wallet without checking the wallet's network before each prompt | medium | any time |
| [WEB-5](notes/findings.md#web-5) | The run panel's action (and Buy) play their run outside playUnfinished's loop, so a late run the player skips is asked about a second time | medium | any time |
| [DOC-1](notes/findings.md#doc-1) | README §6.4's state hash v3 table gives the version byte as 2; the core and tools/xcheck write 3 | medium | any time |
| [REF-2](notes/findings.md#ref-2) | gpu-measure.sh copies the two GPU logs committed at the repository root into previous/ on a fresh clone, so a later benchmark's summary takes the 2026-11-26 pod's 2,099 s build as its own | low | any time |
| [OPS-4](notes/findings.md#ops-4) | scripts/contracts/activation.mjs keeps the old entry-point test: started through a symlinked path it prints nothing and exits 0 | low | any time |
| [OPS-5](notes/findings.md#ops-5) | verify-proof.mjs's END_REASONS table is stale: a level that ends on the work budget prints as undefined | low | any time |
| [WEB-11](notes/findings.md#web-11) | A pending purchase whose transaction is known, and whose run another browser has already revealed, is reported as "No payment found: nothing was paid." | low | any time |
| [WEB-12](notes/findings.md#web-12) | The Challenge page's season card turns a failed read into "No season has opened yet." after 60 s, and keeps "open · 0 s left" after the season's end | low | any time |
| [WEB-13](notes/findings.md#web-13) | Training's Play and Replay's run and file buttons reload the page when pressed before the engine has loaded, dropping ?level, ?nonce, ?hex, ?network and ?run | low | any time |
| [TOOL-6](notes/findings.md#tool-6) | MAX_RUNS keeps one policy's per-mille rates within u32, but the pooled reference-mix stats of playtest and calibrate cover up to five policies: Stats::per_mille overflows once a pooled count passes 4,294,967, and the run panics after all its games are played | low | any time |

## 7. Not kept

Claims that a verifier refuted or judged not worth doing. They are listed so that they are not raised again without new evidence.

| Id | Claim | Verdict | Why |
| --- | --- | --- | --- |
| [X-1](notes/findings.md#x-1) | Boss::move_axis's per-edge-cell Pos, CellIndex and covers tests: a faithful rewrite saves 3.0% of the gate set after the fill change, half the finding's 5-7% estimate | not worth doing | For each of the B leading-edge cells, Boss::move_axis (core/src/boss.rs:133-167) builds a Pos through edge.zip(across.checked_add(offset)), tests other.covers(pos) and reads grid.at(pos), which runs CellIndex::new's range checks and multiply. The finding proposed computing the edge's first index once, walking it with stride 1 or W, and replacing the per-cell covers test with one interval test, and estimated 5-7% of the gate set after the fill change. A faithful prototype on top of the scanline+settle variant (a Boss::covers_edge interval test, a Grid::cell(usize) reader, the column/row bound kept as a u8 counter so that an off-grid cell still blocks) keeps all 78 vectors and is lint-clean, but saves only 2.97% of the gate set. The interval test is a second definition of body overlap that must equal Boss::covers on every edge cell, and the stride walk relies on the CLAIMED border for its row wrap; for 3% of proving cycles on a consensus path that the two-boss levels exercise, the gain does not pay for the added reasoning and review on its own. If the core is reopened for the fill change anyway, it can ride in the same image-id move, with an equal-results property test against the per-cell form. |
| [X-2](notes/findings.md#x-2) | Level validity's fixed passes (body_area_open, level_start, two Grid::count) cost about 4.4% of the gate set, body_area_open 0.7%: not a lever for a consensus change | not worth doing | validate (core/src/level.rs:296-335) builds the level-start grid, counts EMPTY cells, fills from the first EMPTY cell, counts BOSS_ZONE, replaces it, and runs body_area_open (level.rs:416-421) once per boss, which filters all 3,600 cells through BossRecord::covers, recomputing footprint() (a checked_sub and two checked_add, level.rs:40-52) for each. Iterating only the footprint rectangle would cut body_area_open, and the finding itself recommends no change: body_area_open is about 0.7% and all of validity about 4.4% of the gate set after the fill change, a fixed cost per replay independent of the journal. Error codes 35 to 39, 44 and 45 depend on this code, so a rewrite for under 1% is not worth a consensus edit; if level.rs is touched for another reason, the rectangle walk must still return true when footprint() is None and ignore off-grid cells. |
| [X-3](notes/findings.md#x-3) | The step `pos.offset(dir.offset())` is a private fn in core/src/minion.rs, a pub copy in tools, and inline twice; grid.rs's NEIGHBORS_4 restates N, E, S, W as offsets. Unifying it saves no lines and moves the zk image id | not worth doing | core/src/minion.rs:186-189 defines a private `fn neighbor(pos, direction)` as `let (dx, dy) = direction.offset(); pos.offset(dx, dy)`; because it is private, jiro-tools defines the same body as `pub fn neighbor` at tools/src/scenarios/play.rs:221-224 for its 12 call sites (bots/search.rs, bots/splitter.rs, playtest/openings.rs, scenarios/game_hits.rs, game_long.rs, play.rs), and player.rs:137-138 and core/tests/minion_coverage.rs:119-121 inline the two lines. grid.rs:7's `NEIGHBORS_4` is minion.rs:10's `ORIENTATION_ORDER` mapped through `Dir::offset`. The finding proposes a public `Pos::neighbor` in types.rs used everywhere, and optionally a shared `Dir::CLOCKWISE` table replacing NEIGHBORS_4 in the flood fill. All of this is true, but the change adds a public item to the consensus crate to serve a test-tool crate, leaves the line count flat (47 insertions, 44 deletions in the reviewer's prototype), and changes the compiled replay path (riscv32im archive of `replay` 357,738 to 357,698 bytes without the fill change, 358,298 with it), so the verify program's image id and a new referee generation follow. The reviewer also did not finish jiro-tools' tests on the prototype nor measure cycles. |
| [X-4](notes/findings.md#x-4) | level::encode and hash::preimage could be written as one iterator chain in byte order, 41 lines shorter, at a measured instruction cost and the loss of encode's mirror of decode | not worth doing | `level::encode` (level.rs:222-287) destructures a `[u8; LEVEL_LEN]` into the same 23 names that `level::decode` binds at level.rs:162-185, assigns them, builds the second boss's six bytes in a closure and copies both into a `[0; LEVEL_V2_LEN]` buffer. `hash::preimage` (hash.rs:13-69) turns its four counters into ten named bytes and reassembles them as a `counters` array. The finding proposes writing both as a single `once(version).chain(...)` sequence in byte order, with a shared boss closure in encode and the counters' `to_be_bytes()` chained directly in preimage, for 41 fewer lines. The facts hold, but the change is a style rewrite of two consensus byte writers: encode's 23-name pattern deliberately mirrors decode's line for line, which is what makes the pair reviewable side by side, and the reviewer's own callgrind run shows the rewrite is slower (preimage +9.9 %, 51,358 to 56,430 instructions a call; encode +65 %, 7,063 to 11,665). It also changes jiro_wasm.wasm and, being in core/src, cannot merge before the season ends. |
| [X-5](notes/findings.md#x-5) | The previous/ build-time mechanism of gpu-measure.sh is not dead: it prices a session's build when the build is cached | refuted | The finding, an addition to sweep-dead-code-5, proposes deleting the root-log copies (gpu-measure.sh:182-185), the previous/ copy (104-108), the previous/ glob of build_seconds() and its test. The mechanism is documented and live. build_seconds() feeds overhead_s = build + cold extra (gpu_bench.py:548-549), which the cost table shares over RUNS_PER_SESSION = 30 runs to price an operator session on a fresh rented pod that clones and builds again (referee/zk/README.md:107). README.md:149 states the intent: previous/ keeps the earlier logs 'whose build time counts when a later build has nothing to do', that is, a rerun with a new --out on a machine whose build is cached. Deleting it makes such a summary price a session without the roughly 35-minute build, which underprices the case the cost table exists for. The finding calls the result 'the actual cost on that machine', but the table prices fresh-pod sessions. The real defect is that the two committed root logs make a fresh clone count another machine's 2,099 s build. sweep-dead-code-5's narrower proposal fixes it (untrack both logs, gitignore them, point the docs at the archive) and keeps the mechanism working as intended. |
| [X-6](notes/findings.md#x-6) | core.ts and vectors.mjs each decode the Outcome and write the input buffer, but both copies are already checked against the vectors | not worth doing | The duplication is real. Core's private input() (core.ts:312-320) and decodeOutcome() (332-349) restate bindWasm()'s input() and outcome() in vectors.mjs (52-80), and vectors.mjs's events() (158-166) restates journal.ts's journalEvents() (23-29). The proposal, Core holding bindWasm(instance.exports) and delegating to it, does not pay. Its main benefit claim is wrong: web/test/replay.test.ts already checks the app's decoder against every played game vector's recorded Outcome ('ends $name on the vector's final state hash and Outcome', through ReplayView and Core.replay), so each copy has its own vector check today. Delegating would type a consensus layout through vectors.mjs's Record<string, string \| number> and an `as Outcome` cast. It would lose CoreError("input", MISUSE) unless the error were re-wrapped: the finding's 'let vectors.mjs's Error stand' option would break chain/operator.ts:83 and chain/ranking.ts:70, which reject a run only on a CoreError. It would also make the app's typed core binding depend on the parity runner module. That is the opposite of web-lib-1's verdict on sweep-duplication-9, which prefers a tiny shared hex module so that vectors.mjs does not become the app's library. |
| [X-7](notes/findings.md#x-7) | scripts/contracts/e2e.mjs is both the end-to-end driver and the run library of season.mjs and fork-rehearsal.mjs, which share its two module-level log arrays | not worth doing | e2e.mjs (881 lines) holds three things: the local/nitro suite, the live Arbitrum Sepolia cases, and the run steps (rowOf, record, advanceBlocks, chainClockOf, totals, liveContext, botRun, liveCommittedRun, liveHappyPath, liveFullCommit). It exports two module-level arrays, `transactions` and `measurements`, that record() and the live steps push to. season.mjs imports LEVEL_DIRS, botRun, liveCommittedRun, liveContext, measurements and totals, and prints the measurements its bot runs added. Importing it evaluates e2e.mjs's top level, which includes a read of vectors/game/full-journal.json. The proposal moves the run steps to a runs.mjs and replaces the arrays with a log object per context. The finding misses a third consumer, fork-rehearsal.mjs. It imports chainClockOf, levelsOfRunFile, liveContext, liveFullCommit, liveHappyPath, measurements, printResults, rowOf and transactions. It pushes its own deploy rows and a measurement into the shared arrays (lines 76, 114) and prints them with printResults. The shared arrays are therefore how that script's deploy rows reach the same gas table, and the change would have to rework that too. |
| [X-8](notes/findings.md#x-8) | The index's cron step could pair its four sequential RPC requests into two batches, but the gain is two background HTTP requests a minute | not worth doing | A steady-state step makes four sequential RPC requests: eth_getBlockByNumber for the cursor's block (follow.ts:73), eth_blockNumber (81), one eth_getLogs chunk for the ~170 new blocks of a minute (89-92), and eth_getBlockByNumber for `to` (96). The finding proposes batching the first two together, and the last getLogs chunk with the last block read. That is true and safe: rpc.ts fails a batch over as a whole, as it does a single call. But the step is a background cron job whose duration no reader waits on. Providers count the same number of JSON-RPC calls; only the HTTP requests drop from 4 to 2. The Worker subrequest budget in docs/INDEXER.md binds only past about 700 commits per step. Against that, rpc.batch<T> is typed for one result type, so a block read batched with eth_blockNumber or with eth_getLogs needs a mixed-type batch or casts, and the last chunk becomes a special case in the getLogs loop. |
| [X-9](notes/findings.md#x-9) | editor.test.ts runs jiro-tools through cargo to check the plan's M2.5 criterion; replacing it with calibration-2.json's ids saves only a one-time debug build | not worth doing | editor.test.ts's beforeAll runs `cargo run -q -p jiro-tools --locked -- level id levels/*.bin` with a 600-s timeout. Its 16 cases, 'shows the level id that jiro-tools gives for %s', compare the wasm's level id with that output. The finding proposes comparing with seasons/calibration-2.json's levelIds instead. That is true but not worth it. The test is the literal check of plan M2.5's Done-when: 'the level_id shown equals `jiro-tools level id`'. After the change it would repeat what training.test.ts already checks through trainingLevels (wasm ids against calibration-2.json), and no web test would compare the editor's id with native code any more. The saving is a one-time debug build of jiro-tools per fresh target directory. Once built, the call takes 0.24 s, and in ci.yml's web job the build only moves to the later `cargo run -p jiro-tools` step. |
| [X-10](notes/findings.md#x-10) | run-view.spec.ts's 67-ms stepping to level 1's end is not slow; one long runFor makes the test 2.7x slower | refuted | The claim: the loop at web/e2e/run-view.spec.ts:112 steps 180 s of fake time 67 ms at a time, about 2,690 iterations of isVisible plus runFor(67), and replacing most of it with one page.clock.runFor(firstLevelMs - 5_000) would save tens of seconds per project. The loop count is right: run 7's level 1 ends at its time limit, 2,700 ticks. The proposed bound would also be correct, because a closed level plays on standing still (README §7.2). The saving is not real. After every timer it fires, Playwright 1.63's fake clock awaits a real setTimeout(0) (_callFirstTimer in playwright-core/lib/coreBundle.js). Inside one long runFor those setTimeouts nest, so Chromium clamps each to 4 ms, and the ~10,900 animation frames of 175 s cost at least 44 s. Each short runFor(67) hands control back to the test before the nesting reaches the clamp. On the real spec the proposal turns a 19.6-s test into a 52.1-s one. |
| [X-11](notes/findings.md#x-11) | Extending web-pages-challenge-4's shared draw to the probe, the landing field and Training's first frame, and sharing a frame driver between Training and Replay, is line-neutral and the extra copies differ on purpose | not worth doing | The finding adds to web-pages-challenge-4 (the six-call per-tick draw on Challenge, Training and Replay) three more places that draw the core, and proposes routing them through the shared draw and adding a `runLoop` driver in loop.ts for Training and Replay. The three extra places are not copies of the per-tick block: probe.ts:432-433 draws the dirty cells and a frame with no effects and no HUD, behind its own ticksRun guard, inside a measuring loop; landing.ts:56-58 (drawLevelStart) draws all 3,600 cells of a fresh session with no effects; training.ts:480-483 draws the ready state without effects, then showHud. Each is two or three calls, so sharing them saves a line apiece at the cost of options on the shared helper. The driver half would serve two call sites only (run/play.ts's loop, with its save interval, margin and stop request, and probe's measured loop are excluded by the finding itself), and Training's frame carries its own serial and attempt guards. The reviewer's prototype (exp-playloop.patch) is +72 -69 over 8 files, touches challenge.ts's ticked callback in the paid run's view, and left one unit test failing that was not recorded. Replay's real defect, the redraw on every frame and the stacked chains, is fixed on its own by web-pages-play-1 in about 10 lines. |
| [X-12](notes/findings.md#x-12) | Replay loads the ethers chunk statically although only a committed run needs it; a dynamic import would add a stale-chunk failure for a gain limited to cold caches | not worth doing | replay.ts imports calldata, contracts, deployments and networks statically (lines 12-15). They serve `committed(runId)` (328-340), which runs only for a `?run=` link or the run form, plus `networkOfPage` at mount (278) for the explorer link. So the built replay.html names 354,445 bytes of JavaScript, of which the shared ethers chunk is 289,091 and calldata 2,780, even when the page replays a file, hex or a vector. The proposal loads them with `await import(...)` inside `committed`, and moves the Network records and `networkOfPage` out of networks.ts, which imports ethers and holds plan M5.36's RPC failover. The facts hold, but the change is not worth it. The ethers chunk has the same hashed file name on Challenge, Season and About, so anyone who opened one of those pages in the last 4 hours (max-age=14400, docs/PHONE.md §5.2) already has it cached; the saving only reaches a cold visit to Replay without a run link. Against that, the client has no dynamic import today, and docs/PHONE.md:217 relies on that fact ("no chunk is loaded later by a dynamic import()") in its argument that every page runs one consistent build. Every push to main deploys, and Cloudflare answers a vanished /assets/ path with 200 text/html, so a Replay tab left open across a deploy would fail to load the chain chunk when its run form is used. |
| [X-13](notes/findings.md#x-13) | The nine HTML pages repeat the identity's head tags, the header bar and the Tools footer by hand; a Vite transformIndexHtml plugin could write them, but the copies are a documented choice already held in sync by pages.test.ts | not worth doing | Each of the nine pages carries the same head tags (charset, viewport, icons, stylesheet, font preload, theme-color, description, apple-touch-icon, manifest, Open Graph and Twitter card), the header bar with its five nav links (one marked aria-current) and the three-line Tools footer; the only differences are deliberate (title and og:title, Training's description, the preview pages' manifest and viewport-fit, the aria-current link, Challenge's testnet line). The finding proposes replacing them with markers that a new transformIndexHtml plugin in vite.config.ts fills (reviewer's prototype: 9 pages -279 +26, vite.config.ts +73). The duplication is real, but the hand-written pages are the documented design: web/README.md:38-39 ('written by hand into each page'), pages.test.ts's header ('The nine pages, written by hand (docs/STYLE_GUIDE.md §8, §16)') and STYLE_GUIDE §16's page wiring, and pages.test.ts checks every page against SHARED_HEAD, NAV and TOOLS so no copy can drift (none has). The plugin would need a per-page table for the deliberate differences, make the source pages incomplete HTML that only Vite (dev or build) can serve correctly, and move static markup into build code, against the repository's 'Readable & Explicit' rule, for about 180 net lines and a nav edit in one file instead of nine, an edit that happens rarely (7 multi-page commits so far) and that the test already makes mechanical. |
| [X-14](notes/findings.md#x-14) | paidRun rescans RunStarted from the purchase's block on every poll; a cursor would cut calls only for a purchase left pending for hours, in the flow that decides 'No payment found' | not worth doing | paidRun polls every REVEAL_POLL_MS (1 s). On each poll it reads RunStarted for the player and season with eventLogs, from purchase.fromBlock to the latest block, in chunks of logChunkBlocks (10,000), with the whole scan inside one read() retry. It stops once PURCHASE_CONFIRMATIONS (64) blocks have passed since its first poll. For a fresh purchase the range is under one chunk, so a poll is one eth_getLogs. The range is large only for a purchase that a reload left pending and that a later Connect checks hours or days later: one day on Arbitrum Sepolia is about 345,600 blocks, or 35 sequential calls. The proposal keeps a cursor that rescans only the last PURCHASE_CONFIRMATIONS blocks after the first poll. The arithmetic holds, but there are fewer polls than claimed: a 35-call scan takes several seconds, so the 64-block window (about 16 s) ends after 2 to about 5 polls, not up to 16. The gain is a factor of 2 to 5 on a rare path. The change adds state to the step that, when it finds nothing, tells the player 'No payment found: nothing was paid.' and deletes the pending purchase (plan M5.31). |
| [X-15](notes/findings.md#x-15) | synthetic() writes longest()'s tie-break again with a five-field tuple; a shared first-maximum helper would cost about as much code as it saves | not worth doing | longest() and synthetic() both keep the first sample with the strictly greatest (ticks_used, events). synthetic's doc comment says so ('with the same tie-breaks as longest'). synthetic keeps an Option<(u16, u16, u32, Vec<u8>, EndReason)> and copies the journal on each improvement. The proposal adds a first_longest(lengths) helper, a fold with strict > because max_by_key returns the last maximum. It rewrites longest() over a flattened index that is split back by run count, and makes synthetic() collect the lengths and replay the chosen run. The duplicated rule is a single tuple comparison. The replacement adds a helper, index arithmetic in longest and a replay in synthetic, and it would have to be re-proved against the_longest_sample_has_the_most_ticks_then_the_most_events_then_comes_first and the committed gate set. The journal copies happen only on improvements and cost nothing measurable. |
| [X-16](notes/findings.md#x-16) | bootstrap.sh's rust_complete runs rustup 7 times; batching to 3 saves about 0.3 s per session start and CI job | not worth doing | rust_complete runs `rustup toolchain list`, then `rustup +<toolchain> target list --installed` once per target (3, from rust-toolchain.toml) and `component list --installed` once per component (3). Listing targets and components once and grepping the combined list (the reviewer's prototype) gives the same answers with 3 calls. The claim is true, but the saving is about 4 rustup calls of roughly 85 ms each, about 0.3 s, on a no-op bootstrap that takes 0.45-0.5 s here and inside CI jobs that run for minutes. That does not justify a pull request of its own; it can ride along with another bootstrap.sh change (ci-and-shell-8) if someone wants it. |
| [X-17](notes/findings.md#x-17) | Brand PNGs could be 4-bit indexed (24,160 -> about 12,000 bytes), at the cost of a larger hand-written encoder and decoder | not worth doing | raster() emits 8-bit RGB, or RGBA when a cell is transparent, and encodePng() writes colour type 2 or 6 with the Up filter on rows after the first; decodePng() accepts only that, for --check's pixel comparison. Every PNG output uses at most 11 colours (transparency counted), so 4-bit indexed PNGs with PLTE (and tRNS) would hold the same pixels in about half the bytes. The measurement is right, but the saving is about 12 KB over 11 files that are fetched rarely (platform icons, the social card by link-preview crawlers), all already well under STYLE_GUIDE §12's budgets (icons 4 KB, other 32 KB). The change grows the hand-written codec: palette mapping and nibble packing in the encoder, PLTE/tRNS parsing and unpacking in the decoder, plus a fallback to depth 8 if a future scene exceeds 16 colours, while favicon.ico's entries must stay RGBA PNGs and are compared byte for byte, so the RGBA encoder stays. The Up filter is the only code that would go. AGENTS_COMETH.md's 'less code is better' outweighs 12 KB of rarely fetched assets. |

## 8. Proposed work

Items of one pull request each, in the order this review would take them. Each takes the next free id in its milestone when the owner schedules it; none is in the plan yet. Sizes are the plan's.

**A. Any time**

| Item | Findings | Size | Why now |
| --- | --- | --- | --- |
| A1. The paid pages' defects | [WEB-4](notes/findings.md#web-4), [WEB-3](notes/findings.md#web-3), [WEB-2](notes/findings.md#web-2), [WEB-5](notes/findings.md#web-5), [WEB-12](notes/findings.md#web-12), [WEB-11](notes/findings.md#web-11) | S | The network check on Collect matters from testnet-1's close, when prizes open |
| A2. The documents | [DOC-1](notes/findings.md#doc-1) | S | The README is normative and its state-hash table names the wrong version byte |
| A3. The operator's scripts | [OPS-1](notes/findings.md#ops-1), [OPS-2](notes/findings.md#ops-2), [OPS-5](notes/findings.md#ops-5), [OPS-4](notes/findings.md#ops-4) | S | `season.mjs status` runs daily and prints a wrong average; the keys reach build scripts |
| A4. The engine in the browser | [WASM-1](notes/findings.md#wasm-1), [WASM-2](notes/findings.md#wasm-2) | S | Ten times faster replays in the client and a module a fifth of the size. After testnet-1's settlement closes: the operator settles with this module |
| A5. The editor's drag and the replay loop | [WEB-1](notes/findings.md#web-1), [WEB-6](notes/findings.md#web-6), [WEB-8](notes/findings.md#web-8) | S | A stuck drag on WebKit; work on every frame that draws nothing new |
| A6. CI and test time | [SOL-6](notes/findings.md#sol-6), [WT-1](notes/findings.md#wt-1), [CI-4](notes/findings.md#ci-4), [CI-6](notes/findings.md#ci-6), [CI-1](notes/findings.md#ci-1), [CI-3](notes/findings.md#ci-3), [CI-5](notes/findings.md#ci-5), [OPS-3](notes/findings.md#ops-3) | S | Runner minutes on every pull request, for changes of a few lines |
| A7. The gates that can pass having checked nothing | [CI-2](notes/findings.md#ci-2), [CI-9](notes/findings.md#ci-9), [TOOL-2](notes/findings.md#tool-2) | S | A determinism gate that scans nothing is worse than none |
| A8. The season index | [WKR-1](notes/findings.md#wkr-1), [WKR-2](notes/findings.md#wkr-2) | S | The documented bound on D1 reads does not hold for HEAD |
| A9. Pages that load other pages | [WEB-9](notes/findings.md#web-9), [WEB-10](notes/findings.md#web-10), [WEB-42](notes/findings.md#web-42) | S | About and Training stop shipping the Season's and the editor's code |
| A10. The bots and calibration | [TOOL-1](notes/findings.md#tool-1), [TOOL-5](notes/findings.md#tool-5), [TOOL-6](notes/findings.md#tool-6), [TOOL-4](notes/findings.md#tool-4) | S | 42% fewer instructions in a bold playtest and a shorter calibration, with byte-identical reports |
| A11. One source for the editor's colours | [WEB-7](notes/findings.md#web-7) | S | A manual row of `CLAUDE.md`'s sync table goes away |
| A12. The rest, by area | The low-value rows of sections 5.2 to 5.11 whose "When" is any time | S each | When the files are next opened |

**B. After the season**

| Item | Findings | Size | Note |
| --- | --- | --- | --- |
| B1. The fill | [CORE-1](notes/findings.md#core-1), [CORE-8](notes/findings.md#core-8), [CORE-12](notes/findings.md#core-12) | M with the documents | One series, so that the image id moves once: the fill, the re-measured documents, then the tidying of B2. It supersedes the index fill and the correction it would need ([CORE-3](notes/findings.md#core-3)) |
| B2. Core tidying | The other low-value rows of section 5.1 that change `core/src` | S | Only together with B1 |
| B3. The core's tests | [CORE-2](notes/findings.md#core-2), [CORE-4](notes/findings.md#core-4), [TOOL-3](notes/findings.md#tool-3), and the rows of sections 5.1 and 5.9 that change only `core/tests` | S | No image id moves, but the freeze covers `core/` |

**C. Next contract generation**

| Item | Findings | Size | Note |
| --- | --- | --- | --- |
| C1. Storage packing and one lookup per level | [SOL-1](notes/findings.md#sol-1), [SOL-2](notes/findings.md#sol-2), [SOL-4](notes/findings.md#sol-4) | S | Keep the getters' tuples byte-identical |

**D. With plan item M4.15, or earlier**

| Item | Findings | Size | Note |
| --- | --- | --- | --- |
| D1. The Stylus profile | [REF-1](notes/findings.md#ref-1) | S | One line in each workspace root, plan §3.3, and the Stylus tables re-measured by `stylus-gas.yml` |

## 9. Decisions for the owner

| # | Decision | Recommendation | Why |
| --- | --- | --- | --- |
| 1 | Which fill to merge in the break between seasons | The scanline fill, with the sweep | It is 3.9 points better than the index fill on zk and 26.7 points better on Stylus at the committed profile, and it has passed the same checks plus 18,000 differential replays. The index fill is the smaller diff: about 25 lines against about 100. Either halves proving time |
| 2 | Take every `core/src` change in one series | Yes | Each one moves the image id and the wasm hashes; the next `ZkReferee` generation should pin one new id, not three |
| 3 | Say in `docs/verification-review` which fill its work item 4 now means | Yes, with B1 | Its §13 row 6 and §14 item 4 recommend "the faster flood fill", and its notes point at the index diff, which fails clippy as written |
| 4 | Change the Stylus profile now, or with M4.15 | Now | It touches no core code and nothing deployed, the measurement is done, and M4.15 then starts from 3.7 million instead of 12.3 |
| 5 | Reopen M4.15's gate question | When Stylus reopens | With both changes five gate-set vectors are above 1,000,000, the heaviest at 1.28 million. Beyond the measured variant, 4.4 has one kept step worth 3.2% of the instructions on RV32IM, the hit predicate, and one worth 3.0% that was judged not worth a change by itself, the bosses' edge test; their effect on Stylus gas was not measured. Whether that closes the gap, or the gate is restated, needs the run on the day |
| 6 | Merge A1 before testnet-1's close | Yes, after its last commit | Collect opens at the close, and the page should check the wallet's network before that prompt. The other A1 changes are a few lines each |
| 7 | Take the contract findings | Only with a generation deployed for another reason | A fraction of a cent a run at Arbitrum's prices |
| 8 | Keep the measurement tools | Keep them in `notes/` | M4.15 and item B1 both need the same two measurements for a variant build: the gate set through the executor (the commands are in `notes/README.md`) and the vectors on nitro-devnode (`notes/tools/`) |

## 10. Appendix: coverage and tools

**Units and files.** Each reviewer listed the files it read in full. 286 of the 317 hand-written source files (Rust, TypeScript, JavaScript, Solidity, shell, Python, YAML, HTML and CSS; without the vendored, ported and generated ones) are on at least one list. The others are the two ported contracts, which were read for context only, and about 30 small test files, which the sweeps covered.

| Unit | Files read in full | Findings raised | Kept after verification |
| --- | ---: | ---: | ---: |
| Core: structure | 43 | 7 | 5 |
| Core: cost, with the profile | 20 | 7 | 5 |
| Core: tests | 17 | 5 | 5 |
| Tools: playtest and bots | 25 | 4 | 4 |
| Tools: levels and calibration | 23 | 8 | 7 |
| Tools: scenarios, vectors, replay, fuzzing, xcheck | 23 | 7 | 7 |
| Referees and proving scripts | 31 | 4 | 3 |
| The wasm module, its binding and jiro-shell | 16 | 3 | 3 |
| Client: the paid pages | 55 | 17 | 17 |
| Client: the free pages | 26 | 7 | 5 |
| Client: the run flow and the chain layer | 32 | 7 | 6 |
| Client: runtime modules, styles and build | 27 | 10 | 9 |
| Workers and the web package's scripts | 31 | 6 | 5 |
| Client tests | 48 | 10 | 8 |
| Contracts and their tests | 23 | 7 | 7 |
| Operations and end-to-end scripts | 16 | 5 | 5 |
| CI workflows and shell scripts | 29 | 12 | 11 |
| Brand build and level sources | 24 | 5 | 4 |
| Sweep: copy-paste detection | 135 | 12 | 12 |
| Sweep: dead code and unused exports | 95 | 10 | 9 |
| Sweep: strict lints | 16 | 2 | 2 |
| Sweep: structure metrics and swallowed errors | 32 | 5 | 4 |

**Measurements.** [`notes/measurements.md`](notes/measurements.md) holds the tables, and [`notes/README.md`](notes/README.md) says how to repeat them with the scripts of [`notes/tools/`](notes/tools/). Tool versions: rustc 1.98.0, RISC Zero 3.1.0 with its toolchain `r0.1.97.0`, cargo-stylus 0.10.10, binaryen 120.0.0, Foundry 1.8.6, Node 22, `offchainlabs/nitro-node` v3.12.2 (digest `sha256:87548501…680d`).

**Findings.** [`notes/findings.md`](notes/findings.md) is generated from the verifiers' verdicts. A finding that two units raised appears once there, and counts in both rows of the table above, so its last column sums to more than the 135 kept.
