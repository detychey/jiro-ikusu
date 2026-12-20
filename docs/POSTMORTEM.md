# Jiro-ikusu: post-mortem

From the first commit on 2026-10-26 to the close of testnet-1 on 2026-12-04: what was built, pull request by pull request, which design choice each step made and why, and what the first live playtest showed. It is written for the owner and for a blockchain game designer joining the project. [`README.md`](../README.md) remains the specification, [`IMPLEMENTATION_PLAN.md`](../IMPLEMENTATION_PLAN.md) the work breakdown, and testnet-1's full report is `docs/TESTNET-1-REPORT.md`, open in [detychey/jiro-ikusu#144](https://github.com/detychey/jiro-ikusu/pull/144) until the first prize is claimed. Where this page summarizes, they win.

## 1. The game in one page

**What it is.** A territory-capture arcade game in the line of *Qix* and *Volfied*. The player moves on the rail around a 60×60 field. Leaving the rail draws a trail, and reaching the rail again captures every region without the boss. The boss bounces around the open field and kills the player if it touches the trail; minions patrol the rail. Claiming the level's target clears it. Ticks run at 15 per second, and a level lasts at most 2,700 ticks, 3 minutes (README §1, §4).

**What makes it onchain.** Every game is a deterministic function of its level, its seed and the player's inputs. The browser records the inputs as a journal of a few bytes per input change. A paid run commits its six journals onchain, and a referee replays them to score the run: the chain never trusts the client's score (README §6, §7).

**Two modes.**

- **Training** is free and needs no wallet. It plays the 16 levels with local scores.
- **Challenge** runs are paid, in ETH on Arbitrum. Each run draws six levels from 16 paid levels with entropy from a future block, and is played back to back in the browser.

**A paid run, end to end** (README §7.2, §8.4):

| Step | Who | What happens onchain |
|---|---|---|
| Buy | player | `startRun` pays the fee to `Season` and asks `ArbBlockhashEntropy` for the block 40 blocks ahead |
| Reveal | player | `revealRun`, within 256 blocks of that block, derives the run nonce, which draws the six levels and seeds their bosses; the deadline clock starts |
| Play | browser | six levels, recorded as journals |
| Commit | player | `commitRun` stores the hash of the six journals and publishes them in calldata, before revealedAt + ⌈Σticks / 15⌉ + `commitSlack` |
| Settle | operator, or anyone | `settleRun` with a zk proof that the core replays the six journals to their Outcomes; a late run earns tickets of 0 |
| Close and claim | anyone, then each player | after the settlement grace, `closeSeason`, then `claim` |

**The payout (v1, D10).** Each paid game earns a ticket: its claim over the level's target, capped at 1, or 0 when the lives ran out. The season's pot, the fees less a 20 % rake, is shared among all its games by a "bot-neutral pot": no game earns more than its fee, so a perfect bot gains nothing by playing.

**The stack.** One Rust core (`core/`, `no_std`, integer only) compiled three ways: to wasm for the browser, natively for the tools, and to RISC-V for RISC Zero's zkVM, whose Groth16 proofs `ZkReferee` verifies on Arbitrum. Solidity contracts `Challenge` and `Season`, a Vite and TypeScript client with a plain canvas, and two Cloudflare Workers, one for the feedback form and one for the season index.

## 2. How the project was run

- **A normative specification first.** The README holds every rule as tagged text (`[R4.n-k]`), every byte format with worked examples, and every decision in its §13 table (D1 to D24). Code follows the README; a rule change edits the README in the same PR.
- **One work item, one pull request.** `IMPLEMENTATION_PLAN.md` breaks the roadmap into items with deliverables, objective "done when" lines and verification commands. Coding agents claimed an item, delivered one PR with the evidence of each line, and merged on green CI under the owner's standing instruction; the owner answered the decisions each item raised.
- **Determinism is enforced by CI, not by care.** Golden vectors with per-tick state hashes, a version gate (any change to a vector's outcome or trace must bump `RULES_VERSION`), a rule-tag check, no floats and no `usize` in the core, and differential fuzzing across the native build, the wasm build and the zk executor.
- **Owners of numbers.** Each number has one owner file (README §4–§5 for rules, `levels/README.md` for level knobs, `seasons/*.json` for season parameters); others derive from it, and `CLAUDE.md`'s sync table lists what must change together.

In numbers: 145 pull requests in 39 days, 135 merged; six rules versions; four contract generations on Arbitrum Sepolia; two seasons played (testnet-0, a one-day rehearsal, and testnet-1).

## 3. The timeline, pull request by pull request

Each table lists the pull requests of a phase with the design choice they made. Pull requests marked *(not merged)* were closed without merging; their choice was reversed or folded into another.

### 3.1 The specification and the plan (2026-10-26 to 10-28)

| PR | What | Design choice |
|---|---|---|
| #1 | README specification and agent skills | **One core for every target** instead of C++ on a device plus reimplementations elsewhere. Rust, to reuse ethblockdigger's referee pipeline (D1). The draft's agent prompts became Claude Code skills |
| #2 | Superchallenge deferred, one engine, verification cost | The tournament mode moved to `TODO.md` (D11). Verification cost was rewritten around the single engine: the referee runs the same core as the client |
| #3 | The implementation plan, M0 to M5 | 63 work items, each with done-when lines and verification commands, sized so that one agent delivers one PR |
| #4 | The owner's decisions D1–D13 | Rail-only movement (D3), the trail blocks rather than kills (D4), 3 lives, 2,700 ticks and a 75 % target (D5), a square boss of B × B cells (D9), native ETH on Arbitrum (D12), and Stylus first with zk as the fallback (D2) |

### 3.2 M0, the rules freeze (2026-10-28 to 10-29)

| PR | What | Design choice |
|---|---|---|
| #5 | Agent workspace and license | The production domain, `jiro-ikusu.win` |
| #6 | Environment probe, toolchain pins, tiered bootstrap | Exact version pins and a bootstrap that re-checks every install, so that agents' containers and CI build the same thing |
| #7 | Rules freeze A | 77 tagged rules and 18 pinned details (PIN-01…). **`RULES_VERSION` starts at 1 and is bumped on every behavior change** |
| #8 | Rules freeze B: byte formats | Level bytes v1 (472 bytes, fixed check order, error codes), journal v1, the state hash, each with a worked hex example computed by a committed script |
| #9 | Rules freeze C: run, settlement and season | The run flow of §7.2: future-block entropy, a reveal, a commit of the six journals, then settlement. The season's score formula and the draw check |
| #10 | Cargo workspace and CI gates | A workspace of `core`, `shell` and `tools`; CI jobs for rust, release builds, targets and determinism |
| #15 | Repository settings | Agents run with every access granted, at the owner's request, so that they work uninterrupted |
| #38 | The ethskills guides | Ethereum guidance committed as skills, never fetched again at run time |

### 3.3 M1, the core (2026-10-29 to 11-02)

| PR | What | Design choice |
|---|---|---|
| #11 | Core foundations, journal codec v1 | The journal is decoded in place with zero copies beyond its 66-byte header: the referee's cost is replay, not parsing |
| #12 | Level format v1, validity, rail and claim | One array pattern names all 472 bytes, so the layout is checked at compile time |
| #13 | Seeded boss randomness (D14) | **The level seed drives the boss through the whole level** (a 1-in-32 deflection per move), so no two runs share a game, and inputs can be neither copied from another run nor precomputed |
| #14 | Derivations and ethers fixtures | The run nonce, level seeds and the six-level draw, each cross-checked against ethers so that Solidity and Rust agree |
| #16 | Vector generator and drift gate | Vectors are generated, committed and checked for drift on every PR |
| #17 | Capture and boss | Capture keeps only the boss's region: the open field stays one connected region |
| #18 | Player, cuts, fast cut and slow shield | The first control set: A for a fast cut, B for a shield (both removed later, §3.9) |
| #19 | Minions and the D7 measurement | Measured the first patrol rule trapping a minion on 1.2 % of boards |
| #20, #21 | D7 replacement | A right-hand patrol with an orientation step that traps none on the same boards. **The first behavior change: `RULES_VERSION` 2** |
| #22 | Tick loop, hits, end of level, state hash, replay | A state hash after every tick, so that two targets that disagree are caught at the first differing tick |
| #23 | Golden vectors, coverage index, version gate | Every rule tag maps to a vector or test; the gate fails a PR that moves a vector without a version bump |
| #24 | wasm engine and Node parity runner | The browser runs the same core as the referee, checked vector by vector in Node |
| #32 | Property suite, no-panic fuzzing, nightly | Random cases shared between the property tests and the differential fuzzer |
| #43 | Docs: run nonces in the vectors | — |
| #44, #55 | zkVM trials: SP1, then RISC Zero | Both passed the four tooling checks, with cycles within 5 %. The image id depends on the build path, so deployments build the guest at a fixed path |
| #57 | zkVM choice: RISC Zero (D2, part 1) | Its run proof cost about a quarter of SP1's, and only RISC Zero produced an onchain-verifiable proof without a prover network |
| #60 | Differential fuzzing, native vs wasm vs zk executor | M1 closed |

### 3.4 M2, the browser game (2026-10-29 to 10-31)

| PR | What | Design choice |
|---|---|---|
| #25 | Browser shell | Vite, TypeScript, a plain canvas and no UI framework; ticks sample the controls once, so a tap shorter than a tick still counts |
| #26 | Per-PR preview deploy | Every PR gets its own Cloudflare Pages preview, linked in a comment |
| #27 | Level sources and the level tool | Levels are written as ASCII sources and built through the core's own codec, never a second one |
| #28, #29 | Playtest bots and the bold bot | **Levels are calibrated with scripted bots**: a reference mix whose clear rate on each level must fall in a target band (P11) |
| #30, #31 | Levels 1–16 | The ramp is set by boss speed and size, lives, minions and the target; the time limit stays 3 minutes everywhere |
| #33 | Replay viewer | Anyone can replay a journal tick by tick against its trace |
| #34 | Level editor | It writes level bytes through the core's codec, in the browser |
| #36 | Play test, calibration, weights; level freeze | The owner played all 16 levels; per-level weights normalized difficulty for the first scoring model |
| #37 | Training mode | Training imports nothing from the chain code: free play never needs a wallet. M2 closed |
| #84 | Replay: a journal alone | The viewer finds the level from the journal's header |
| #86 | Keys follow the keyboard layout | Defaults computed from the layout, so AZERTY players get usable keys |

### 3.5 M4, the referees and the contracts (2026-10-31 to 11-10)

| PR | What | Design choice |
|---|---|---|
| #35 | Stylus referee, TestVM parity, size gate | The core compiled to a Stylus contract implementing `IReferee` |
| #40 | Contracts project, ported base | Foundry, OpenZeppelin, and the reusable parts of ethblockdigger's contracts |
| #41 | `IReferee`, `MockReferee`, `RunDerivations` | The run commitment is computed from calldata, never copied into memory |
| #45 | Stylus gas on nitro-devnode | Measured, provisionally |
| #46 | `Season` with onchain best-run points | No oracle and no Merkle root: points accrue onchain. The rake goes to an immutable treasury, pulled by `withdrawRake`. Each season's parameters are fixed at `open`. (The best-run payout was replaced by v1, §3.9) |
| #47 | `Challenge`: pay, reveal, commit | It holds no ETH (fees go straight to `Season`) and has no owner; the season names its referee |
| #48 | Bot-advantage study | Fresh entropy per level does not stop bots, which play any level well: the bot question became an economic one, answered later by the bot-neutral pot |
| #49 | Settlement, run file, deadline fixtures | **A late run is marked Late and earns nothing, but is never reverted**; settlement checks every Outcome field against the run |
| #50 | Deploy tooling and local chain | Every deploy writes a new, complete **generation**; nothing is resumed or upgraded in place |
| #51 | Docs: the `commitRun` signature | — |
| #52 | End-to-end suite on nitro-devnode | `settleRun` on Stylus took 19.5 to 31.2 million gas, close to Arbitrum's 32 million cap |
| #58 | zk proving pipeline and costs | The guest replays all six levels and commits six Outcomes: one proof per run |
| #59 | D2, part 2: the backend | **zk for testnet**: Stylus activations were paused on both Arbitrum chains, and the Stylus gas gate failed (11.6 million against 1 million on the worst level) |
| #62 | `ZkReferee` | Verifies the Groth16 seal against its pinned image id, then checks each level's weight, journal hash and level id |
| #63 | Economy document and contract review | `ZkReferee` calls RISC Zero's emergency-stop wrapper, not the raw verifier: it adds a pause, never a forgery |
| #67 | Arbitrum Sepolia deployment, first settled run | Generation 1 and testnet-0's first settled run, on 2026-11-09. M4 closed |
| #68 | Run files rebuilt from chain data | **The operator rebuilds each committed run from chain data and settles it; players do nothing after committing** |

### 3.6 M5, the paid game in the browser (2026-11-01 to 11-11)

| PR | What | Design choice |
|---|---|---|
| #53 | Wallet and chain plumbing | An injected wallet only; the chain code lives apart from Training |
| #54, #56 | Challenge run flow, page wiring | Split in two at the plan's size cap |
| #61 | Settlement, season pages, replay of committed runs | Season pages read through a public RPC, pinned to one block, so they work without a wallet |
| #83, #96 | Season operations; testnet-0's close | `season.mjs` status, close, withdraw and claim; testnet-0 closed, claimed and withdrew as a rehearsal |
| #89 | Settlement plan and testnet-1 runbook | GPU proving, a settlement grace after each season, and the operator settling every scoring run |

### 3.7 The device detour, and back to the browser (2026-10-31 to 11-10)

The first plan put the game on a handheld (a Raspberry Pi Pico with a small LCD). It went through a firmware bring-up, then a [wedgie](https://wedgie.dev/) app with the core as a native module.

| PR | What | Design choice |
|---|---|---|
| #39 *(not merged)* | Firmware workspace, LCD and input | Superseded by the wedgie route |
| #42 *(not merged)* | Spike: the core as a wedgie native module | It fit: about 22 ms a tick against 66.7 ms, in a 64 KB stack |
| #64 | The device is a wedgie app, Training only | Paid play stays off the device |
| #65, #66 | Native module, reproducible build; Training with 16 levels | All 75 vectors checked on qemu and on the device |
| #69, #73, #74 *(not merged)* | Device follow-ups | Left for the separate repository |
| #71, #72 | Store icon and name | — |
| #75 | **Browser first** (D1, D15) | The device left the repository for its own (`jiro-ikusu-wedgie`); the browser became the platform |
| #76 | Genre notes kept to the browser | — |

### 3.8 Identity, site and phone (2026-11-09 to 11-12)

| PR | What | Design choice |
|---|---|---|
| #70 | Genre research | A catalog of territory-capture games and concept ideas; not normative |
| #77, #79, #81 | Favicon, README, docs | — |
| #78 | CI's public profile | The repository went public; workflows run on path filters and daily schedules |
| #80, #88 | Visual identity, then the main site | "Double Ruby": the name in Latin, katakana and hanzi on a pixel grid, every scene a legal game state one move before a capture, checked by the build |
| #82 | Keys with or without `0x` | Scripts never quote a key, even a malformed one |
| #85, #87 | Slow cuts; fast-cut use measured | No rule change before testnet-1 (later overtaken, §3.9) |
| #90, #93 | Phone version specification and decisions (D16) | **The same web client, touch-first**; Challenge on phones in a wallet's browser; no store build while paid runs exist |
| #94, #95, #97 | WebKit parity, touch controls, WebKit in CI | One input path for keys and touch, so journals are the same whatever the device |

### 3.9 Proving, the v1 payout and rules versions 3 to 6 (2026-11-11 to 11-29)

This was the densest stretch: on 2026-11-27 the owner took a batch of economic and rule decisions before testnet-1.

| PR | What | Design choice |
|---|---|---|
| #91 | GPU proving on a rented card | No key on the rented machine: `settle.mjs --export` writes the run files, the GPU proves them, and the operator settles from its own machine |
| #92 | Verification review | The proof-bounty escrow and other proposals, recorded for later |
| #98 | RISC Zero 3.1.0, generation 2 | After RISC Zero's Groth16 advisory and the stop of its 3.0 verifier, a new generation pinned to the patched verifier |
| #99 | Capture sparks | Effects in whole ticks and whole cells, nothing random |
| #100–#103 | Plan amendments | The cycle cap, settlement cost (M5.13, after testnet-1) and an x402 proof endpoint beside an onchain bounty; the v1 payout before testnet-1; the phone items put aside |
| #104, #106 | **The v1 payout** (D10, D17–D23) | Tickets capped at 1 and the bot-neutral pot replaced the best-run payout. Equal weights (D18), a 20 % rake (D19), the operator spending at most 80 % of each run's rake on proving and settling (D20), the house bot only in unpaid seasons (D22) |
| #105, #107 | Proving-cycle cap; **rules version 3** | A work budget bounds the cost of proving the worst run. The fast cut became always on and the shield was removed: fewer buttons (D6) |
| #108, #110, #111 | **Twin bosses, rules version 4**, level bytes v2 | A level may have two bosses that rebound off each other; separating them clears the level (D9) |
| #112 | **Rules version 5** | Separation clears only once half the target is claimed: the owner had cleared a twin-boss level in 66 ticks with two straight cuts |
| #109 | Paid levels and testnet-1's season file | Challenge draws copies of the 16 levels with 3 more lives and a 50 % target, tuned toward a people's average ticket of 0.80 to 0.85 (D17) |
| #118, #120 | **Rules version 6**: no commit (X) | X, which ended a level and kept its claim, was removed: bots used it on 7 % to 49 % of levels and the owner never did. Running out of lives still scores 0 (D5, D8) |
| #113, #121 | Generations 3 and 4 on Arbitrum Sepolia | Generation 4 carries rules version 6; testnet-1 opened on it |

### 3.10 Ready for testers (2026-11-29 to 11-30)

| PR | What | Design choice |
|---|---|---|
| #115 | About page | Restates the README, which wins where the page is shorter |
| #116 | Challenge as the landing page | A static swap with no runtime redirect; the old URL forwards |
| #117, #124 | Feedback form | A Worker on `/api/feedback`, since Pages Functions cannot send email; the inbox address lives only as a secret |
| #119 | Faucet links | Shown when a wallet cannot afford a run's worst-case gas |
| #122 | RPC load | The operator's scripts use a provider's RPC; the season's open block is recorded so scans start there |
| #123, #125, #126 | **The season index** (D24) | A Worker copies the season's events into D1 every minute, 64 blocks behind the head, so pages and the operator stop scanning logs. **It is a cache, never the referee**: pages check its totals against the contracts. Its access is limited to the site and the operator's token |
| #114, #128 | testnet-1 opened | Season 1 of generation 4, on 2026-11-30 at 18:01:40 UTC, for 72 hours (D12) |
| #127 *(not merged)* | The GPU session's brief | Kept outside the repository, at the owner's choice |

### 3.11 During the live season (2026-11-30 to 12-04)

Every one of these came from the owner playing testnet-1 (§4).

| PR | What | Design choice |
|---|---|---|
| #129, #130 | Every read through the page's RPC | **The wallet only signs and sends**; reads, estimates and receipts go through the page's own RPC. A hand-added wallet RPC on a free plan had made runs lapse |
| #131 | Paid-run safety | Retries of the page's RPC with backoff until each step's deadline, purchase recovery, and resuming a run after the season's end |
| #132 | Gas limit at the estimate plus half | The L1 part of Arbitrum's gas moves between the estimate and the player's confirmation; Arbitrum charges gas used, so the margin is free |
| #133 | Backup public RPC | A failover provider, with the backup preferred for 60 s after a failure |
| #134 | Season's Ranking, nav, share text | The ranking orders players by projected prize, for display only: prizes depend on no ranking |
| #135, #136, #137 | Replay and editor; Training practises Challenge; a paid run you can follow | From a UX review of the live site: a landing page with two paths, play cues, a "Get ready" countdown, and a question before committing a late run |
| #138 | Wallet send failures | A wallet's node failing to send is told apart from the network failing, and the reveal and commit re-prompt by themselves |
| #139 | The page sends the fee fields | MetaMask priced transactions at exactly Arbitrum Sepolia's 0.02 gwei floor, refused whenever the base fee was a little above it. The page now sends twice the base fee and no tip |
| #140 | Code refactoring and optimisation review | 135 verified findings; a scanline fill would halve proving cycles; changes to `core/` wait for the break between seasons |
| #141 | Buy under "How a run works" | — |
| #142 | Alchemy kept to the operator's scripts | An agent's block-by-block scan had hit the provider's rate limit |
| #143 | testnet-1's close | The bot moved to testnet-2; stale X wording removed |
| #144 *(open)* | testnet-1's report | Waits for the first claim |
| #145 *(open)* | Keeper design for generation 5 | Waits for the owner's decisions K1–K10 |

## 4. The design choices that shaped the game

The choices a newcomer most needs, with the reason each was taken.

- **Determinism over everything.** Integer-only Rust, a fixed tick order, a state hash per tick, and `RULES_VERSION` bumped on any change that moves a vector. A season names the rules version it accepts, so a journal is always replayed under the rules it was played with.
- **The chain verifies replays, not scores.** The client is never trusted. A proof shows that the core replays the committed journals to the claimed Outcomes, and `Challenge` binds every Outcome to the run: its nonce, its level, its draw slot, its mode.
- **Future-block entropy and a seeded boss.** The draw and the bosses come from a block that did not exist at purchase, and the boss keeps drawing from the seed all level long, so inputs cannot be copied from another run or computed in advance (D14).
- **zk over Stylus, by measurement.** The plan wanted Stylus first. It lost on facts: activations were paused, and replaying six levels came close to Arbitrum's per-transaction gas cap. RISC Zero proofs cost about 0.000018 ETH on a market and much less on a rented GPU, and verify for about 228,000 gas (D2).
- **Generations, not upgrades.** Contracts are immutable; a change deploys a new generation, and a season's referee is fixed at its open. Older seasons keep settling through their own referee.
- **Simplify the controls until only the directions remain.** The shield went in rules version 3 and the commit in version 6. Each removed button was one that bots used more than people.
- **Make bots unprofitable by the payout, not by detection.** Bots cannot be kept out of an open game, so the v1 payout caps every game's prize at its fee. A perfect bot earns its fee back, never more (D10, D22).
- **The operator settles; the house cannot lose on play.** Players do nothing after committing. The operator proves and settles every scoring run, and its spending on a run is capped at that run's rake (D20).
- **The chain is the referee; everything else is a cache.** The season index, the page's RPCs and the replay viewer all read data whose truth the contracts hold.
- **Paid play is a web page with an injected wallet.** No native client, no store build while paid runs exist (D16). The cost of this choice showed in testnet-1 (§5).

## 5. The first live playtest: testnet-1

**The season.** Season 1 of generation 4 on Arbitrum Sepolia, rules version 6, the zk referee. It ran for 72 hours from 2026-11-30 18:01:40 UTC, settled for 24 hours, and closed on 2026-12-04 at 18:04:10 UTC. A run cost 0.000176 test ETH, about 0.30 USD at the season's reference price, with a 20 % rake. Players were the owner, from two wallets (Rabby and MetaMask), and the house bot, one run a day from the tester key.

**The numbers.**

| | |
|---|---|
| Runs bought | 25: 22 by people, 3 by the bot |
| Committed, on time, settled | 22, 21, 21 |
| Games replayed | 132, all cleared |
| People's average ticket, on time | 1.00 |
| Commit margin, people's runs | 70 to 100 s of the 120 s slack |
| Fees, rake, pot | 0.0044 ETH; 0.00088 ETH to the treasury; 0.00352 ETH to players |
| Proving | 21 runs in two GPU sessions on an RTX 4090, 17 to 106 s a run, about 1.80 USD in all |
| Settlement gas | 0.98 to 1.91 million a run, 54 % to 71 % of it for posting calldata to Ethereum |

**What worked.**

- **The whole loop, end to end.** Buy, reveal, play, commit, prove, settle and close all ran on a public chain, with real wallets, a real GPU and no manual fix to any contract. Every committed journal replayed; no settlement was rejected; the season stayed solvent.
- **The tooling.** Export, prove and settle took minutes per batch, and the key never left the operator's machine. A mid-season settlement session cut the end-of-season queue to seven runs.
- **Fast iteration.** Twelve fixes and UX changes shipped to the live site during the season, under a freeze that kept `core/`, `levels/` and the run timing untouched.

**What did not.**

- **The wallet was the weakest link.** Every incident was a wallet failing to send a reveal or a commit in time:
  - runs 1 and 4 lapsed through a free-plan RPC in Rabby;
  - run 9 committed 345 s late after MetaMask refused an exact gas limit;
  - run 12 lapsed, and later runs needed many retries, because MetaMask priced every transaction at the network's floor fee.

  Each failure was fixed in the client (#129–#139), and Run 18, the first after the last fix, went through at the first prompt. The structural fix is the keeper design: the purchase becomes the player's only transaction.
- **The levels are too easy for the people who played.** All 114 people's games were cleared, in about 7 s of play a level on average, against D17's aim of an average ticket of 0.80 to 0.85. One player in two wallets is too few to retune levels on, but no level showed any difficulty.
- **Settlement costs more than the rake.** Settlement gas alone was 56 % to 109 % of a run's rake, before proving; the calldata of six journals is most of it. On mainnet, D20's cap would leave runs unsettled. M5.13's hashes-only settlement and proof aggregation are the fix.
- **One tester.** A playtest with only the owner says the system works; it says little about the game's balance or its appeal.

## 6. For a designer joining the project

- **Start with** README §1, §7.2 and §8.4, then the two open pull requests: testnet-1's report ([detychey/jiro-ikusu#144](https://github.com/detychey/jiro-ikusu/pull/144)) and the keeper design ([detychey/jiro-ikusu#145](https://github.com/detychey/jiro-ikusu/pull/145)).
- **The open decisions** are the keeper design's K1 to K10, the code review's eight decisions (`docs/refactor-review/` §9), the level review between seasons (`docs/SEASON_RUNBOOK.md` §7), and whether testnet-2 waits for generation 5.
- **What to change, and what not.** Changing a rule means a new rules version and, for paid play, a new referee and a new season; changing a contract means a new generation. Levels, season parameters and the client change freely between seasons.
- **What the next playtest needs most:** more players than the owner, harder paid levels, and the purchase as the only wallet transaction.
- **The game is archived** at [jiro-ikusu.win/archive](https://jiro-ikusu.win/archive/). Training plays there as before, and testnet-1's prizes can still be claimed from its Season's Ranking page.
