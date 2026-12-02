# Measurements

Raw tables behind the report's figures ([`../README.md`](../README.md)). Everything here was measured on 1 and 2 December 2026 at commit `d259a1d` (rules version 6), in the agents' container (4 CPUs, 15 GiB), on scratch copies of the tree: the repository's code was not changed. The three core variants are the committed core, the **index fill** ([`../../verification-review/notes/audit/flood-fill-index-arithmetic.diff`](../../verification-review/notes/audit/flood-fill-index-arithmetic.diff), the patch of the review of 2026-11-10) and the **scanline fill and sweep** ([`patches/scanline-fill-and-sweep.diff`](patches/scanline-fill-and-sweep.diff)).

## 1. RISC Zero executor: the gate set

`zk-host execute vectors/levels` (RISC Zero 3.1.0, `RISC0_DEV_MODE` unset, executor only), with the host built from each variant of the core. The executor checks every vector's Outcome against the native record: 32 of 32 pass on each build. Proving cycles pad each segment to its power of two; segments set the proving time and price (`docs/VERIFICATION.md`, "Proving on a GPU"). The image ids differ because the guest's ELF differs, and because these builds were not made at the fixed path of `referee/zk/README.md`.

| Gate set, 32 vectors | Committed core | Index fill | Change | Scanline fill and sweep | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| User cycles | 509,103,407 | 244,217,606 | -52.0% | 224,439,812 | -55.9% |
| Proving cycles | 539,000,832 | 261,718,016 | -51.4% | 241,008,640 | -55.3% |
| Segments | 526 | 258 | -51.0% | 243 | -53.8% |
| Heaviest vector (`13-worst`): user cycles | 34,021,451 | 13,232,989 | -61.1% | 11,361,070 | -66.6% |
| Heaviest vector: segments | 34 | 14 | | 12 | |
| Median vector: user cycles | 15,642,939 | 7,594,257 | | 6,928,805 | |

Verify image ids of the three scratch builds: `0x796e514e18f7c57afebf8b56643d47f8ce5abf3f3070283a9ccc8a07b4fa7d22` (committed core), `0x326768007726e6da3cf672b74482886554dbdea6a5663ea7784faadabb575d4a` (index fill), `0xf6aa684730b781b5531955d07fc14766af3baa61dd0e7f513601c75ecbe44f3f` (scanline).

| Vector | Ticks | User cycles: committed | Index fill | Scanline | Segments: committed | Index fill | Scanline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `01-synthetic` | 2,700 | 7,667,349 | 4,487,443 | 4,259,546 | 8 | 5 | 5 |
| `01-worst` | 2,700 | 15,914,678 | 6,553,912 | 5,755,283 | 16 | 7 | 6 |
| `02-synthetic` | 2,680 | 8,008,667 | 4,819,760 | 4,585,997 | 9 | 5 | 5 |
| `02-worst` | 2,700 | 16,285,264 | 6,913,879 | 6,111,535 | 17 | 7 | 7 |
| `03-synthetic` | 1,923 | 20,940,297 | 9,236,475 | 8,428,509 | 21 | 10 | 9 |
| `03-worst` | 2,700 | 22,058,103 | 9,192,040 | 8,177,465 | 23 | 10 | 9 |
| `04-synthetic` | 2,700 | 7,225,378 | 4,863,690 | 4,694,707 | 8 | 5 | 5 |
| `04-worst` | 2,285 | 26,399,865 | 11,156,327 | 9,930,291 | 27 | 12 | 10 |
| `05-synthetic` | 1,351 | 13,578,593 | 6,478,538 | 6,175,838 | 14 | 7 | 7 |
| `05-worst` | 2,090 | 6,010,962 | 4,246,925 | 4,193,194 | 7 | 5 | 5 |
| `06-synthetic` | 943 | 16,180,512 | 7,009,110 | 6,299,523 | 17 | 8 | 7 |
| `06-worst` | 1,686 | 10,168,075 | 5,127,372 | 4,710,933 | 11 | 6 | 5 |
| `07-synthetic` | 2,150 | 13,621,383 | 7,723,267 | 7,308,838 | 14 | 8 | 8 |
| `07-worst` | 2,609 | 15,371,200 | 7,983,563 | 7,480,201 | 16 | 8 | 8 |
| `08-synthetic` | 2,136 | 13,477,478 | 7,694,077 | 7,293,905 | 14 | 8 | 8 |
| `08-worst` | 2,334 | 20,090,950 | 9,459,067 | 8,687,264 | 21 | 10 | 9 |
| `09-synthetic` | 1,082 | 13,528,854 | 6,279,680 | 5,771,149 | 14 | 7 | 6 |
| `09-worst` | 2,700 | 5,948,816 | 4,445,225 | 4,364,385 | 6 | 5 | 5 |
| `10-synthetic` | 799 | 12,674,630 | 5,933,582 | 5,410,298 | 13 | 6 | 6 |
| `10-worst` | 1,585 | 21,829,647 | 10,004,980 | 9,137,650 | 22 | 11 | 10 |
| `11-synthetic` | 687 | 11,258,245 | 5,434,515 | 4,982,941 | 12 | 6 | 6 |
| `11-worst` | 1,523 | 16,435,671 | 7,929,761 | 7,330,191 | 17 | 8 | 8 |
| `12-synthetic` | 1,514 | 17,289,397 | 8,820,176 | 8,333,871 | 18 | 9 | 9 |
| `12-worst` | 1,782 | 26,308,552 | 11,650,334 | 10,617,403 | 27 | 12 | 11 |
| `13-synthetic` | 935 | 18,547,472 | 7,905,019 | 7,005,771 | 19 | 8 | 8 |
| `13-worst` | 1,499 | 34,021,451 | 13,232,989 | 11,361,070 | 34 | 14 | 12 |
| `14-synthetic` | 1,598 | 12,033,751 | 6,673,017 | 6,305,039 | 13 | 7 | 7 |
| `14-worst` | 2,638 | 25,571,455 | 11,941,250 | 10,993,860 | 26 | 12 | 11 |
| `15-synthetic` | 1,061 | 16,557,852 | 7,591,196 | 6,851,838 | 17 | 8 | 7 |
| `15-worst` | 1,845 | 13,737,344 | 7,597,318 | 7,159,310 | 14 | 8 | 8 |
| `16-synthetic` | 1,171 | 10,844,574 | 5,941,622 | 5,542,285 | 11 | 6 | 6 |
| `16-worst` | 1,971 | 19,516,942 | 9,891,497 | 9,179,722 | 20 | 10 | 10 |

## 2. Stylus gas on nitro-devnode

The route of `docs/VERIFICATION.md`, "Stylus gas": `scripts/contracts/nitro/run-dev-node.sh` (`offchainlabs/nitro-node` digest `sha256:87548501c3ee41cff84e6764cc86f65eb7f0a14e2e50a0d3219d462e5793680d`), `referee/build-wasm.sh`, `cargo stylus deploy --no-verify` (cargo-stylus 0.10.10) and `scripts/contracts/stylus-gas.mjs` over `vectors/` and the 200 fixed difffuzz cases. Each figure is `eth_estimateGas` of `verify`. On every build below, all 78 vectors and all 200 cases returned native's Outcome or error: 0 mismatches. A build differs from the committed one only by the `opt-level` of `[profile.stylus]`, by the `wasm-opt` level in `referee/build-wasm.sh` where the row says so (the committed script runs `-Oz`), and by the core variant.

| `[profile.stylus]` and `wasm-opt` | Core | Module bytes | Brotli bytes (limit 24,576) | Gate set: minimum | Median | Maximum | Sum of the 32 | Change | Vectors at or under 1,000,000 | `game/work-budget` | `game/open-field-empty` |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| committed: opt-level "z" | committed | 46,019 | 19,687 | 1,518,567 | 5,505,239 | 12,295,125 | 178,433,756 |  | 0 | 16,031,468 | 537,706 |
| opt-level "s" | committed | 45,628 | 18,649 | 816,179 | 2,593,809 | 5,759,708 | 84,314,128 | -52.7% | 2 | 7,598,357 | 330,434 |
| opt-level 2 | committed | 47,416 | 18,838 | 629,836 | 1,711,308 | 3,728,113 | 55,871,687 | -68.7% | 5 | 4,808,370 | 265,211 |
| opt-level 3 | committed | 49,024 | 19,123 | 613,852 | 1,701,750 | 3,703,196 | 55,403,050 | -69.0% | 5 | 4,808,653 | 255,655 |
| opt-level "z", wasm-opt -O3 | committed | 46,260 | 19,772 | 1,518,590 | 5,504,885 | 12,295,953 | 178,358,514 | -0.0% | 0 | 16,032,006 | 539,134 |
| opt-level 3, wasm-opt -O3 | committed | 49,278 | 19,071 | 641,924 | 1,814,743 | 3,984,534 | 59,137,362 | -66.9% | 5 | 5,182,747 | 264,877 |
| opt-level 3, wasm-opt -O4 | committed | 49,292 | 19,098 | 644,363 | 1,828,615 | 4,019,274 | 59,579,332 | -66.6% | 5 | 5,232,309 | 265,367 |
| opt-level "z" | index fill | 45,889 | 19,638 | 1,129,127 | 3,147,262 | 6,655,813 | 107,003,880 | -40.0% | 0 | 7,974,064 | 444,768 |
| opt-level 3 | index fill | 48,931 | 19,143 | 473,915 | 901,159 | 1,686,717 | 29,832,663 | -83.3% | 21 | 1,926,953 | 221,574 |
| opt-level 3, wasm-opt -O3 | index fill | 49,185 | 18,944 | 488,558 | 934,312 | 1,773,547 | 31,102,183 | -82.6% | 20 | 2,023,163 | 227,596 |
| opt-level "z" | scanline fill and sweep | 46,485 | 19,882 | 918,328 | 1,882,205 | 3,185,186 | 59,440,843 | -66.7% | 4 | 3,442,718 | 410,301 |
| opt-level 3 | scanline fill and sweep | 49,284 | 19,215 | 448,247 | 765,099 | 1,283,124 | 25,006,352 | -86.0% | 27 | 1,330,994 | 216,908 |

The brotli size is `referee/build-wasm.sh`'s (quality 11); `cargo stylus` reported within 150 bytes of it on every build (19,668 for the committed one, 19,147 at opt-level 3, 19,173 for the scanline core at opt-level 3). The heaviest gate-set vector is `levels/13-worst` on every build.

| Vector | Committed | opt-level 3 | Index fill, opt-level 3 | Scanline, opt-level "z" | Scanline, opt-level 3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `game/full-journal` | 839,711 | 442,344 | 408,263 | 712,306 | 403,597 |
| `game/open-field-capture` | 1,411,318 | 516,734 | 326,500 | 597,206 | 289,583 |
| `game/open-field-empty` | 537,706 | 255,655 | 221,574 | 410,301 | 216,908 |
| `game/work-budget` | 16,031,468 | 4,808,653 | 1,926,953 | 3,442,718 | 1,330,994 |
| `game/worst-case` | 11,944,079 | 3,244,181 | 2,170,196 | 5,929,138 | 2,014,770 |
| `levels/01-synthetic` | 2,254,273 | 855,687 | 549,577 | 926,070 | 488,864 |
| `levels/01-worst` | 5,586,831 | 1,740,164 | 832,826 | 1,510,751 | 651,556 |
| `levels/02-synthetic` | 2,325,604 | 891,346 | 585,236 | 997,381 | 524,523 |
| `levels/02-worst` | 5,666,335 | 1,778,458 | 871,119 | 1,590,235 | 689,850 |
| `levels/03-synthetic` | 7,545,451 | 2,304,712 | 1,169,637 | 2,242,107 | 962,929 |
| `levels/03-worst` | 7,732,568 | 2,399,554 | 1,152,595 | 2,183,144 | 917,094 |
| `levels/04-synthetic` | 1,936,669 | 797,882 | 573,371 | 972,696 | 529,176 |
| `levels/04-worst` | 9,817,256 | 2,892,782 | 1,415,344 | 2,838,559 | 1,124,789 |
| `levels/05-synthetic` | 4,750,835 | 1,496,583 | 810,387 | 1,604,194 | 707,621 |
| `levels/05-worst` | 1,873,087 | 642,337 | 476,418 | 1,053,961 | 450,597 |
| `levels/06-synthetic` | 5,862,804 | 1,781,329 | 892,421 | 1,696,533 | 722,704 |
| `levels/06-worst` | 3,366,230 | 1,099,966 | 613,802 | 1,166,292 | 518,672 |
| `levels/07-synthetic` | 4,746,224 | 1,488,850 | 921,151 | 2,021,343 | 812,617 |
| `levels/07-worst` | 5,423,647 | 1,663,336 | 952,320 | 1,896,732 | 816,056 |
| `levels/08-synthetic` | 4,512,951 | 1,463,883 | 909,897 | 1,880,519 | 805,656 |
| `levels/08-worst` | 7,136,415 | 2,168,533 | 1,144,155 | 2,331,667 | 951,836 |
| `levels/09-synthetic` | 4,845,171 | 1,491,364 | 789,963 | 1,492,065 | 660,395 |
| `levels/09-worst` | 1,518,567 | 613,852 | 473,915 | 918,328 | 448,247 |
| `levels/10-synthetic` | 4,540,616 | 1,390,803 | 739,615 | 1,446,840 | 614,871 |
| `levels/10-worst` | 8,042,873 | 2,365,848 | 1,224,118 | 2,529,230 | 1,007,657 |
| `levels/11-synthetic` | 4,117,318 | 1,236,763 | 674,347 | 1,487,456 | 568,447 |
| `levels/11-worst` | 5,832,663 | 1,783,615 | 964,345 | 1,934,055 | 813,524 |
| `levels/12-synthetic` | 6,249,875 | 1,888,338 | 1,073,041 | 2,261,844 | 932,280 |
| `levels/12-worst` | 9,534,603 | 2,858,678 | 1,442,698 | 2,913,902 | 1,184,510 |
| `levels/13-synthetic` | 6,684,451 | 2,032,149 | 1,000,546 | 1,924,761 | 798,583 |
| `levels/13-worst` | 12,295,125 | 3,703,196 | 1,686,717 | 3,185,186 | 1,283,124 |
| `levels/14-synthetic` | 4,053,392 | 1,309,021 | 794,119 | 1,649,610 | 700,484 |
| `levels/14-worst` | 9,130,138 | 2,755,983 | 1,441,187 | 2,921,192 | 1,199,427 |
| `levels/15-synthetic` | 5,792,584 | 1,800,303 | 934,008 | 1,883,890 | 768,504 |
| `levels/15-worst` | 4,771,832 | 1,459,407 | 871,774 | 1,946,254 | 761,693 |
| `levels/16-synthetic` | 3,588,750 | 1,168,701 | 698,158 | 1,475,843 | 608,863 |
| `levels/16-worst` | 6,898,618 | 2,079,627 | 1,153,856 | 2,558,203 | 981,203 |

## 3. RV32IM instruction counts

The counting interpreter of the review of 2026-11-10 (`docs/verification-review/notes/audit/scratch-tools.tar.gz`: a bare-metal `riscv32im-unknown-none-elf` build of `jiro_core::replay::replay` and an RV32IM interpreter that counts instructions per pc), rebuilt against the current core with rustc 1.98.0. It is not RISC Zero's executor: over the gate set it counts 503,512,657 instructions against the executor's 509,103,407 user cycles (ratio 0.9890; per vector 0.9771 to 0.9941). Each variant reproduces the Outcome or error code and the `traceKeccak` of all 78 vectors of `vectors/game` and `vectors/levels`.

| Variant of the core | Gate set | Change | `levels/13-worst` | `game/worst-case` | `game/open-field-empty` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Committed | 503,512,657 |  | 33,819,799 | 29,107,941 | 2,334,138 |
| Index fill | 240,873,623 | -52.2% | 13,096,899 | 18,074,545 | 1,992,657 |
| Scanline fill | 220,508,533 | -56.2% | 11,316,601 | 17,599,620 | 1,963,222 |
| Scanline fill and sweep | 217,313,330 | -56.8% | 10,996,345 | 17,707,395 | 1,963,224 |

## 4. Where a replay spends its instructions today

The committed core on RV32IM (built with RISC Zero's toolchain for `riscv32im-risc0-zkvm-elf`; this build's counts are within 0.1% to 2.2% of the executor's user cycles on each gate-set vector), attributed to the steps of a replay through the inline chains of the debug information.

| Part of the replay (RV32IM instructions) | gate set, 32 vectors | share | 16 worst | share | 16 synthetic | share | heaviest six (13, 04, 12, 14, 03, 10 worst) | share |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| journal decode (journal.rs decode) | 680,902 | 0.13% | 143,324 | 0.05% | 537,578 | 0.25% | 70,626 | 0.05% |
| level decode and range rules (level.rs decode) | 1,606,390 | 0.31% | 803,195 | 0.27% | 803,195 | 0.37% | 301,122 | 0.19% |
| level validity: region fill (validate, mark_boss_zone) | 16,134,362 | 3.15% | 8,067,181 | 2.71% | 8,067,181 | 3.75% | 3,026,130 | 1.93% |
| level validity and Game::new, rest | 8,572,084 | 1.67% | 4,286,042 | 1.44% | 4,286,042 | 1.99% | 1,620,989 | 1.03% |
| keccak: level id | 2,229,008 | 0.43% | 1,114,504 | 0.37% | 1,114,504 | 0.52% | 417,960 | 0.27% |
| keccak: level seed | 555,264 | 0.11% | 277,632 | 0.09% | 277,632 | 0.13% | 104,112 | 0.07% |
| keccak: journal hash | 12,873,953 | 2.51% | 2,823,362 | 0.95% | 10,050,591 | 4.68% | 1,359,624 | 0.87% |
| keccak: draw (6 hashes) | 3,352,192 | 0.65% | 1,676,096 | 0.56% | 1,676,096 | 0.78% | 628,536 | 0.40% |
| journal pre-pass (replay.rs:50) | 320,892 | 0.06% | 66,576 | 0.02% | 254,316 | 0.12% | 32,986 | 0.02% |
| tick loop: event lookup (next_if) | 1,302,633 | 0.25% | 565,019 | 0.19% | 737,614 | 0.34% | 220,470 | 0.14% |
| step 1 input | 436,919 | 0.09% | 157,189 | 0.05% | 279,730 | 0.13% | 63,851 | 0.04% |
| step 3 player, without the capture | 9,124,450 | 1.78% | 5,244,642 | 1.76% | 3,879,808 | 1.80% | 2,001,291 | 1.28% |
| capture: fills (mark_boss_zone) | 337,671,797 | 65.86% | 203,303,921 | 68.28% | 134,367,876 | 62.50% | 115,931,121 | 73.88% |
| capture: sweep over 3,600 cells and the rest of capture() | 45,378,048 | 8.85% | 27,004,228 | 9.07% | 18,373,820 | 8.55% | 15,070,573 | 9.60% |
| after a capture: minions.after_capture | 291,570 | 0.06% | 172,178 | 0.06% | 119,392 | 0.06% | 102,023 | 0.07% |
| after a capture: claim_bp | 12,850 | 0.00% | 7,630 | 0.00% | 5,220 | 0.00% | 4,240 | 0.00% |
| step 4 bosses | 31,284,338 | 6.10% | 18,822,942 | 6.32% | 12,461,396 | 5.80% | 6,786,939 | 4.32% |
| step 5 minions, without the respawn search | 19,917,462 | 3.88% | 11,857,423 | 3.98% | 8,060,039 | 3.75% | 4,559,797 | 2.91% |
| step 5 respawn search (minion.rs respawn) | 2,936,313 | 0.57% | 1,131,314 | 0.38% | 1,804,999 | 0.84% | 680,536 | 0.43% |
| step 6 minion hit predicate | 10,671,127 | 2.08% | 6,222,061 | 2.09% | 4,449,066 | 2.07% | 2,462,833 | 1.57% |
| step 6 resolve, without abandon_cut | 240,762 | 0.05% | 138,774 | 0.05% | 101,988 | 0.05% | 50,034 | 0.03% |
| step 6 abandon_cut (grid.replace over 3,600 cells) | 1,536,555 | 0.30% | 668,487 | 0.22% | 868,068 | 0.40% | 270,852 | 0.17% |
| step 7 time and work | 180,220 | 0.04% | 103,935 | 0.03% | 76,285 | 0.04% | 37,464 | 0.02% |
| Game::step and tick, own code | 4,648,382 | 0.91% | 2,680,815 | 0.90% | 1,967,567 | 0.92% | 970,225 | 0.62% |
| replay loop, Outcome and the harness | 770,849 | 0.15% | 408,318 | 0.14% | 362,531 | 0.17% | 150,389 | 0.10% |
| **total** | 512,729,322 | 100% | 297,746,788 | 100% | 214,982,534 | 100% | 156,924,723 | 100% |

