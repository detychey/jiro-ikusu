# Jiro-ikusu

A deterministic, onchain-verifiable area-capture game in the spirit of *Qix* and *Volfied*. It plays in the browser; a phone version comes later. An independent training app is available for the [wedgie](https://wedgie.dev/) and maintained [here](https://github.com/jdetychey/jiro-ikusu-wedgie). 

The project's [post-mortem](docs/POSTMORTEM.md) tells how the game was built and what its first test season, testnet-1, showed; [jiro-ikusu.win](https://jiro-ikusu.win) links it. The browser build of `main` is archived at [jiro-ikusu.win/archive](https://jiro-ikusu.win/archive/). Every pull request that touches the game gets its own preview, linked in a comment on the pull request. The site wears the visual identity of the style guide, [`docs/STYLE_GUIDE.md`](docs/STYLE_GUIDE.md).

> **Status: rules frozen (milestone M0, 2026-10-28); the browser game is done (milestone M2, 2026-10-31): all 16 levels, calibrated with bots, play in Training with local scores. The core is done (milestone M1, 2026-11-02): golden vectors, property tests, RISC Zero chosen as the zkVM with its cycle counts recorded, and the native build, wasm and RISC Zero's executor agreeing on random games. The referees and the contracts are done (milestone M4, 2026-11-09): the zk referee over RISC Zero's Groth16 verifier, and the contracts deployed on Arbitrum Sepolia, where a bot run was proven and settled end to end ([`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)). The phone version, milestone M3, was scheduled on 2026-11-11: the same web client, touch-first, installable for Training, with Challenge in wallet browsers ([§13](#13-open-decisions) D16, [`docs/PHONE.md`](docs/PHONE.md)). M5 closed with M5.6 on 2026-12-20: testnet-1, a 72-hour season of people and the house bot, opened, was settled, closed and paid out on Arbitrum Sepolia ([`docs/TESTNET-1-REPORT.md`](docs/TESTNET-1-REPORT.md)), and the game then moved to [jiro-ikusu.win/archive](https://jiro-ikusu.win/archive/) ([`docs/POSTMORTEM.md`](docs/POSTMORTEM.md)).** This README is the project specification. It grew out of an original draft, and it fixes the parts of that draft that would break determinism or the economics, and records the decisions, taken and still open, in [§13](#13-open-decisions). A rule tied to a decision is tagged with its ID, e.g. *(D3)*.

## Contents

1. [Concept](#1-concept)
2. [Platform](#2-platform)
3. [Architecture](#3-architecture)
4. [Game rules](#4-game-rules)
5. [Levels](#5-levels)
6. [Input journal and byte formats](#6-input-journal-and-byte-formats)
7. [Verification and trust model](#7-verification-and-trust-model)
8. [Game modes and economy](#8-game-modes-and-economy)
9. [Roadmap](#9-roadmap)
10. [Reuse from ethblockdigger](#10-reuse-from-ethblockdigger)
11. [Reference implementations](#11-reference-implementations)
12. [Agent skills](#12-agent-skills)
13. [Open decisions](#13-open-decisions)

## 1. Concept

The player moves along the edge of a 60×60 field. Leaving the edge draws a trail, and reaching the edge again captures every region without the boss. The boss bounces around the open field and kills the player if it touches the trail, while minions patrol the edges. Claiming enough of the field clears the level.

Every game must be replayable, bit for bit, by a smart contract:

- **A game is a pure function** of (level, seed, input journal). It uses integer math only, no wall-clock time, and a fixed 15 Hz tick.
- **The browser records only input changes** (the journal). A referee replays the journal and computes the score itself, so a submitted score is never trusted.
- **One core implementation** runs in the browser and in the referee.

There are three modes ([§8](#8-game-modes-and-economy)):

- **Training:** free, all 16 levels, in the browser.
- **Challenge:** a fee in ETH, about 0.30 USD, for 6 random levels, each game earning a share of the season's pot, played in the browser.
- **Superchallenge:** player-minted maps with bounties, deferred ([`TODO.md`](TODO.md)).

## 2. Platform

The game plays in the browser *(D1)*: [jiro-ikusu.win/archive](https://jiro-ikusu.win/archive/) serves the build of `main`, under the post-mortem's page at the root. On phones it is the same web client, made touch-first *(D16)* in milestone M3 ([§9](#9-roadmap), [`docs/PHONE.md`](docs/PHONE.md)).

The draft names the controls a joystick and Key0–Key3. The keys map to A, B, X, Y in that order *(D8)*:

| Control | Action |
|---|---|
| Directions | Move one cell per tick on the rail; two while cutting, the **fast cut** |
| Key0 = A, Key1 = B, Key2 = X, Key3 = Y | Unused and not journaled. Until rules version 3, A held the fast cut, now always on ([§4.5](#45-player)), and B held the slow shield, now removed *(D6)*. Until rules version 6, X was the **commit**, which ended the level and kept its claim, now removed *(D8)* |

The draft's Key2 is "Commit/Forfeit (ends game immediately)". Until rules version 6 it ended the current level, not the whole run, and the level kept its claim. The owner removed it on 2026-11-29 ("Remove X and keep the zero"): a level now ends only when it is cleared, at its time limit or work budget, or when its last life is lost, which still scores zero *(D5)* ([§4.10](#410-end-of-level)).

**The keys are configurable** *(D8)*: each direction can be bound to any key, and the choice is stored per browser. The journal records controls, not keys, so remapping never changes a game's outcome. By default, the directions are the arrow keys.

**On a touchscreen,** an on-screen stick produces the same directions ([`docs/PHONE.md`](docs/PHONE.md#34-sampling-releases-and-parameters)).

The core allocates nothing: its buffers have fixed sizes.

| Buffer | Bytes |
|---|---|
| Grid: 3,600 cells × 1 byte | 3,600 |
| Capture stack: at most 3,364 cells × 2 bytes ([§4.8](#48-capture)) | 6,728 |
| Journal: at most 1 event per tick × 2,700 ticks × 3 bytes ([§6.2](#62-events)) | 8,100 |

A tick changes only a handful of cells, so the browser redraws only the cells that changed: `jiro-shell`'s dirty-cell diff ([§3](#3-architecture)).

## 3. Architecture

**One deterministic core, compiled for every target.** The draft implies three implementations of the rules: one in C++, the browser version, and one in Solidity in the verifier. Any disagreement between them would silently invalidate games. With a single core there is nothing to keep in sync, and golden test vectors prove that every build still agrees (M1 in [§9](#9-roadmap)).

```text
                 ┌──────────────────────────────────────────────────┐
                 │  core: Rust, no_std, no heap, integer-only       │
                 │  rules · capture · scoring · codec · seeds       │
                 └──────────────────────────────────────────────────┘
                        │                │                │
                        ▼                ▼                ▼
                    web (wasm)        referee          native
                    game, replays,    Stylus or        tests, vectors,
                    editor, dApp      zkVM guest       playtest bots
                         │                ▲
                         └──── wallet ────┴─ contracts (Solidity)
```

| Directory (planned) | Built from the core as | Responsibilities outside the core |
|---|---|---|
| `core/` | the crate itself | All game rules, capture, scoring, journal codec, seed derivation, state hash |
| `shell/` | `no_std` library, `jiro-shell` | Code the web app uses that is not consensus: the dirty-cell diff. Never hashed. |
| `tools/` | native binary, `jiro-tools` | The native target: vectors, replay, level tool, playtest bots, calibration, differential fuzzing. `tools/xcheck/` (Node and ethers) computes the worked examples and fixtures independently of the core. |
| `web/` | `wasm32` module | Canvas rendering, keyboard, replay viewer, level editor, wallet |
| `referee/` | Stylus contract or zkVM guest *(D2)* | `IReferee`: `verifyRun`, `verify` and `rulesVersion` ([§7.3](#73-verification-cost)) |
| `contracts/` | (Solidity) | Payments, entropy, runs, seasons, maps |
| `levels/` | (data) | The 16 levels: ASCII sources in `src/`, their level bytes, and a generated table |
| `vectors/` | output of the native build | Golden test vectors that every target must reproduce |

**Core language: Rust** *(D1, decided)*. The draft specifies C++; the core is written in Rust instead, for three reasons:

- **Existing pipeline.** ethblockdigger already has a `no_std` Rust referee crate, its Stylus packaging, pinned wasm builds and cross-language conformance tests ([§10](#10-reuse-from-ethblockdigger)). Jiro can reuse that pipeline instead of building one.
- **On-chain targets are Rust-first.** Stylus contracts and zkVM guests (RISC Zero, SP1) are written in Rust, so the core can become the onchain referee or a proof guest without a port.
- **No undefined behavior.** Overflow can be made explicit everywhere: `wrapping_*` and `checked_*` in the code, plus `overflow-checks = true` in every build profile so that debug and release builds behave the same.

## 4. Game rules

These rules are normative. Every target implements them through the core, and the golden vectors pin them down.

Every rule carries a stable tag that tests and vectors cite: `[R4.<n>-<k>]`, or `[PIN-<nn>]` for a detail pinned in M0.5. A new rule takes the next free number, and a removed rule's tag is never reused. A paragraph or bullet that only gives a rationale, history or an example ends with the marker `<!-- rationale -->`, which does not render. `scripts/check-rule-tags.sh` prints every other line from §4.1 to the end of §4 that carries no tag, and every repeated or misplaced tag. Tables in §4 use outer pipes.

### 4.1 Grid

- **Layout.** 60×60 cells in a flat `u8` array, row-major: `index = y * 60 + x`. (0, 0) is the top-left corner, x grows to the right and y grows down. Each cell is drawn as a 4×4-pixel square. Up and N step to (x, y − 1), right and E to (x + 1, y), down and S to (x, y + 1), left and W to (x − 1, y). A neighbor outside the grid is neither open field nor a rail cell. [R4.1-1]
- **Cell states:** [R4.1-2]

  | Value | State | Drawn as |
  |---|---|---|
  | 0 | `EMPTY`: open field, boss territory | black [R4.1-3] |
  | 1 | `CLAIMED`: solid (the border, obstacles, captured cells) | blue [R4.1-4] |
  | 2 | `TRAIL`: the cut being drawn, vulnerable | red [R4.1-5] |
  | 3 | `BOSS_ZONE`: temporary marker, exists only during a capture | not drawn [R4.1-6] |

- **Level start.** The border (x = 0, x = 59, y = 0, y = 59) and the level's obstacles are `CLAIMED`. Everything else is `EMPTY`. [R4.1-7]
- **Claim** is measured in basis points of the cells that were `EMPTY` at level start: `claim_bp = captured_cells * 10_000 / claimable_cells`, with integer division. The border and obstacles never count. On a level without obstacles, `claimable_cells` is the 58×58 interior: 3,364 cells. [R4.1-8]

### 4.2 Rail

A **rail cell** is a `CLAIMED` cell with at least one `EMPTY` or `TRAIL` cell among its 8 neighbors. The player and the minions walk on the rail. [R4.2-1]

- **Diagonal neighbors count,** so the rail stays connected around corners. With only 4 neighbors, the four corners of the starting border would not be rail cells, and the rail would break there. [R4.2-2]
- **`TRAIL` counts as open,** so the rail changes only on capture, never while a cut is being drawn. [R4.2-3]

### 4.3 Entities

All entity fields are small integers: [R4.3-1]

| Entity | State |
|---|---|
| Player | position; cutting flag; cut start cell; lives; invulnerability ticks; previous direction [R4.3-2] |
| Boss (1 or 2 per level: boss 0, and boss 1 on a level with two) | position (the top-left cell of its body); body size B (set per level); vx, vy ∈ {−1, +1}; move period (moves every N ticks, set per level) [R4.3-3] |
| Minions (0–3 per level; the draft has 3) | position; heading 0–3 (N, E, S, W); move period; respawn countdown [R4.3-4] |

- **Field values.** The cut start keeps the last cut's start cell between cuts. Invulnerability ticks counts the protected ticks left: the player is invulnerable at step 6 while it is above 0; after the hits are resolved, a life lost sets it to 30, and otherwise it drops by one if above 0; starting a cut sets it to 0 at step 3. A destroyed minion's position and heading are 0 until it respawns, and a live minion's respawn countdown is 0. [R4.3-5]

### 4.4 Tick order

- **Tick numbering.** Ticks are numbered from 0 within each level. A level with a time limit of T ticks runs at most ticks 0 to T − 1. [R4.4-1]
- **Periodic movement.** An entity with a move period of N moves on the ticks where `tick % N == 0`. The phase is global and never resets. [R4.4-2]
- **Order.** The order of steps is part of the rules: a different order is a different game. [R4.4-3]
- **Ending a level.** The level ends at the first step where an end condition occurs ([§4.10](#410-end-of-level)), and the remaining steps don't run on that tick. [R4.4-4]

Once per tick, in this order: [R4.4-5]

1. **Input.** A journal event at this tick replaces the current input mask ([§6](#6-input-journal-and-byte-formats)). [R4.4-6]
2. **No step.** Until rules version 6 this was the commit: X ended the level, and an unfinished cut was discarded (owner, 2026-11-29: "Remove X and keep the zero"). Its rules were R4.4-7, R4.10-2 and PIN-07; the other steps keep their numbers. <!-- rationale -->
3. **Player.** The player moves 0, 1 or 2 sub-steps ([§4.5](#45-player)). A cut that reaches `CLAIMED` captures at once ([§4.8](#48-capture)), and the player moves no further this tick. If the capture brings the claim to the level's target, or leaves two bosses separated with the claim at half the target or more, the level is cleared. [R4.4-8]
4. **Bosses.** The boss moves ([§4.6](#46-boss)), or, on a level with two, boss 0 moves and then boss 1. If a boss bumps into `TRAIL`, the player is hit. [R4.4-9]
5. **Minions.** The minions move, in index order ([§4.7](#47-minions)). Respawn countdowns also tick down here. [R4.4-10]
6. **Collisions.** The tick's hits are resolved ([§4.9](#49-hits-lives-and-respawn)). [R4.4-11]
7. **Time and work.** If this was tick T − 1, the level ends. Otherwise, if the level's work has reached the work budget ([§4.11](#411-work-budget)), the level ends. [R4.4-12]

### 4.5 Player

- **Initial state.** At level start the player stands on cell (30, 59), which level validity keeps a rail cell ([§5](#5-levels)), with the level's lives, invulnerability 0, previous direction none, not cutting, and cut start (30, 59). [PIN-01]
- **Direction.** The direction is resolved on every tick, whether or not the player moves. If the direction resolved on the previous tick is still held, keep it. Otherwise take the first held direction in the order up, down, left, right. If none is held, the direction is none, and the player stands still. The draft doesn't say what happens when two directions are held, but a 5-way joystick reports two at once while rolling from one direction to the next. [R4.5-1]
  - A move that doesn't happen (onto the own trail, onto a boss's body, or off the rail) still keeps the resolved direction as the previous direction. [PIN-05]
- **On the rail,** the player moves only from rail cell to rail cell *(D3)*. Stepping into `EMPTY` starts a cut: the cell the player leaves becomes the **cut start**, and every `EMPTY` cell entered becomes `TRAIL`. [R4.5-2]
- **Off the rail.** A capture can leave the player's own cell off the rail, for example when a cut closes into a pocket next to an obstacle. While off the rail, the player may step onto any `CLAIMED` cell, until back on the rail. [R4.5-3]
- **Own trail.** The player cannot step onto `TRAIL`; the move is ignored *(D4)*. The draft only forbids moving backward, which is one case of this rule. [R4.5-4]
- **Closing a cut.** Stepping from `TRAIL` onto `CLAIMED` completes the cut and triggers a capture: from that sub-step on, the player is no longer cutting. That cell is a rail cell at that moment, though the capture can take it off the rail (see "Off the rail" above). [R4.5-5]
- **Fast cut.** If the player is cutting at the start of the tick, the player takes two sub-steps. On the rail, and on the tick a cut starts, speed stays normal. [R4.5-6]
  - If sub-step 1 is blocked by the own trail, hits a boss's body, or closes the cut, there is no sub-step 2. [PIN-04]
  - **Always on since rules version 3** (owner, 2026-11-27). Before, it needed A held. Its trigger stays "cutting at the start of the tick", so a capture still takes two ticks, one to enter the field and one to close the cut; a cut that could start and close in one tick would about double the captures a level can hold ([`reports/cycle-cap-2026-11-27.md`](reports/cycle-cap-2026-11-27.md) §4). <!-- rationale -->
- **No slow shield** since rules version 3 (owner, 2026-11-27: "let's remove the shield and simplify the game play, less button to press is better"). Until then, B held moved the player every second tick and spent the level's one shield charge on a hit *(D6)*; its rules were R4.5-7, PIN-03 and R4.9-15. <!-- rationale -->
- **Stopping mid-cut** is allowed: there is no *Qix*-style fuse *(D4)*. [R4.5-8]

### 4.6 Boss

The boss is a square body of B × B cells *(D9)*, closer to *Volfied* than the draft's single cell. B is set per level ([§5](#5-levels)); its position (x, y) is the top-left cell of the body. The body only ever covers `EMPTY` cells. [R4.6-1]

The boss moves one axis at a time, testing the whole leading edge of its body, and inverts the velocity component that hits something: [R4.6-2]

```text
# [R4.6-3]
if the boss moves this tick:
    edge = the B cells of column x + B (if vx = +1) or x − 1 (if vx = −1), rows y to y + B − 1
    if any edge cell is CLAIMED or TRAIL:  vx = -vx;  if any is TRAIL: the player is hit
    else:                                  x = x + vx
    edge = the B cells of row y + B (if vy = +1) or y − 1 (if vy = −1), columns x to x + B − 1
                                           # uses the x just computed
    if any edge cell is CLAIMED or TRAIL:  vy = -vy;  if any is TRAIL: the player is hit
    else:                                  y = y + vy
```

The edge cells always exist: the body stays inside the border, which is `CLAIMED`. With B = 1 the procedure tests single cells. [R4.6-4]

The draft tests `grid[next_x][y]` and `grid[x][next_y]` from the same starting cell, then moves diagonally. That puts the boss inside a wall in two cases: <!-- rationale -->

- **Outside corner:** both side cells are open but the diagonal cell is solid. <!-- rationale -->
- **Corridor as wide as the boss:** after flipping, the new direction points into the opposite wall. <!-- rationale -->

Testing one axis at a time, with the second test made after the first move, never enters a solid cell and needs no special cases. This is how the Xonix reference moves its enemies ([§11](#11-reference-implementations)). A quick simulation (not committed) ran bodies with B = 2, 3, 5 and 7 for 3,000 ticks on 232 random boards, and no body ever covered a cell that wasn't `EMPTY`. <!-- rationale -->

The draft starts the boss at (30, 30). Here the level defines a spawn area, the set of cells where the body's top-left cell may start. The level seed picks the start position inside it and the diagonal direction ([§6.4](#64-seeds-and-commitments)), for each boss from its own seed bytes. [R4.6-5]

**Seeded deflections** *(D14)*. The level seed keeps steering the boss through the level, so that no two runs share a game ([§7.4](#74-bots)). On each tick the boss moves, a draw computed from the level seed and the tick may invert vx or vy, before the first edge test of R4.6-3. [R4.6-6]

```text
# [R4.6-7]
at level start:
    key = the big-endian u32 of the boss's key bytes of the level seed
          # bytes 5 to 8 for boss 0 and 25 to 28 for boss 1 (§6.4), the first the most significant
if the boss moves this tick, before the first edge test of R4.6-3:
    r = fmix32(key XOR tick) >> 26         # tick (R4.4-1) as a u32; r is 0 to 63
    if r = 0:  vx = -vx
    if r = 1:  vy = -vy
```

`fmix32` is the 32-bit finalizer of MurmurHash3. Every value in it is a u32, `>>` shifts right and fills with zeros, and a multiplication keeps the low 32 bits of the product: [R4.6-8]

```text
# [R4.6-9]
fmix32(h):
    h = h XOR (h >> 16)
    h = (h × 0x85ebca6b) mod 2^32
    h = h XOR (h >> 13)
    h = (h × 0xc2b2ae35) mod 2^32
    h = h XOR (h >> 16)
    return h
```

- **The edge tests are unchanged.** A deflection only inverts vx or vy, which stay ±1. It never sets a position and never skips a move. R4.6-3 then runs as written with the new velocity, so the body still only ever covers `EMPTY` cells. A deflection toward a blocked edge is undone by that edge's own test on the same move, and if that edge holds `TRAIL`, the player is hit, as with any bounce. [R4.6-10]
- **No state.** The draw is a pure function of the key and the tick, used only by R4.6-7, and a tick on which the boss doesn't move draws nothing. The key is a constant of the level, derived from the level seed like the boss start. It is not boss state, and it is not in the state hash ([§6.4](#64-seeds-and-commitments)). [R4.6-11]
- **Divergence** *(D14)*. On a level with one boss, two level seeds with the same bytes 0 to 4, so the same boss start and direction, but different keys give boss trajectories, the (x, y, vx, vy) after each move, that part at the first move on which their draws differ in effect, on any board and journal they share. For two different random keys, that move comes by the boss's 400th move (N = 400) except with probability about 1.1 × 10^−11, that is by tick 399 × the move period in a level that lasts that long. M1.5's property test checks N = 400 on seed pairs whose bytes 5 to 8 are drawn at random and differ. [R4.6-12]
- **Why it diverges on any board.** The bosses of two runs that share a board and a journal move alike until the first move on which their draws differ in effect: one draw is 0 or 1 and the other is not, or one is 0 and the other 1. On that move, one boss tests the opposite edge of one axis from the other. Whatever the two edges hold, the bosses leave that axis with a different coordinate or a different velocity component, and the other axis's test changes neither. <!-- rationale -->
- **Why 400.** For two different random keys, the draws of a move differ in effect with probability q = 1 − (62/64)^2 − 2 × (1/64)^2 ≈ 0.061, independently from move to move, so a pair agrees on its first 400 moves with probability (1 − q)^400 ≈ 1.1 × 10^−11. A throwaway prototype for M1.18 measured a median of 12 moves and a maximum of 248 over 6,000,000 key pairs at move periods 1 to 6, and no unsafe body on 5,000 random boards × 2,700 ticks for each B from 2 to 8. <!-- rationale -->
- **Limits of N.** Two equal keys never part; two keccak256-derived seeds share a key with probability 2^−32. Keys that differ only in their low 12 bits diverge about half as fast (up to 433 moves measured); two such seeds give such keys with probability 2^−20. A level with move period 7 or more has fewer than 400 boss moves, and two of its runs still end on the same trajectory with probability 6 × 10^−10 at period 8 and 2 × 10^−5 at period 16. M1.5's test therefore draws two different random values for bytes 5 to 8 and uses move periods 1 to 6. <!-- rationale -->
- **Why fmix32.** It is a bijection on u32 in which each input bit flips each output bit with probability close to 1/2, for two multiplications per move. With no generator state, the draw for any tick stands alone, and every key, 0 included, is valid. <!-- rationale -->
- **Play.** A deflection is a quarter turn, as if the boss bounced off an invisible wall, and comes on 1 move in 32: about 42 times in a 2,700-tick level at move period 2. Without deflections, the boss repeats one closed loop for a given start and direction, and on the open-field level three quarters of the interior is never under its body: a safe zone that a player or a bot could learn. With them, the body passes over 95% of the interior. <!-- rationale -->

**Two bosses** *(D9)*. A level has one boss or two ([§5](#5-levels)). With two, boss 0 is the boss of the level bytes' first boss fields and boss 1 the second boss of level bytes v2, each with its own body size, spawn area, move period, start, direction and deflection key ([§6.4](#64-seeds-and-commitments)). At step 4, boss 0 moves, then boss 1, each on its own move period (R4.4-2), by R4.6-7 with its own key and then R4.6-3. [R4.6-13]

- **The other body is a wall.** In R4.6-3's edge tests, a cell under the other boss's body blocks like `CLAIMED`, with no hit: the boss bounces off it as off a wall. Boss 0 tests boss 1's body where it is before boss 1 moves, and boss 1 tests boss 0's body where boss 0 has just moved, one axis at a time, so the two bodies never overlap. An edge that holds `TRAIL` hits the player, whatever else it holds. [R4.6-14]
- **Pinned.** A boss blocked on both axes, by walls, `TRAIL` or the other body, inverts vx and vy and holds still for that move, as R4.6-3 does with any edge. [R4.6-15]
- **Divergence with two bosses** *(D14)*. Two level seeds that give both bosses the same starts and directions, and one boss the same key, but the other boss different keys give pair trajectories, both bosses' (x, y, vx, vy) after each tick on which a boss moves, that part at the first move on which that other boss's draws differ in effect, on any board and journal they share; for two different random keys, by that boss's 400th move except with probability about 1.1 × 10^−11, as in R4.6-12. M1.5's property test checks it on pairs: 2,000 random boards for each B of boss 0 from 2 to 8, with a second boss of random size, move periods 1 to 6, and half of the pairs differing in boss 0's key, half in boss 1's. [R4.6-16]
- **Why the pair diverges.** Until the trajectories part, both runs hold the same bodies at the same cells, so each boss tests the same edges, the other body included, and the boss whose keys agree draws alike. On the first move on which the other boss's draws differ in effect, that boss tests opposite edges of one axis in the two runs, and R4.6-12's argument holds whatever those edges hold: the other body is one more wall. So the pair parts on that move, and the bound of R4.6-12 applies to that boss's moves. <!-- rationale -->
- **Why a wall** (owner, 2026-11-27: "just make them rebound as if they hit a wall"). Bodies that passed through each other would read as one blob while they overlap. Treating the other body as a wall reuses R4.6-3 as it is: a deflection, a bounce and a hold are the same edge tests, and each body still only ever covers `EMPTY` cells. The bodies are not in the grid, so the fill of [§4.8](#48-capture) and the minions ignore them; only the edge tests and the player's step see them. <!-- rationale -->

### 4.7 Minions

- **Movement.** Minions walk on rail cells only, one cell per move. [R4.7-1]
- **Right-hand rule** (from the draft). A minion tries to turn right, then to go straight, then to turn left, then to turn back, and takes the first direction whose target is a rail cell. [R4.7-2]
  - A minion with no direction leading to a rail cell, for example on a one-cell obstacle, stays in place and keeps its heading. [PIN-18]
- **Orientation.** At spawn, at respawn and after every capture, a minion turns to the first heading, in the order N, E, S, W, that has open field (`EMPTY` or `TRAIL`) on its right. If none has, it turns to the first heading, in the same order, that has open field behind its right. If none has either, which cannot happen on a rail cell, it keeps its current heading. With the field on their right, minions circle it clockwise. [R4.7-3]
  - For a tested heading h, "on its right" is the 4-neighbor of the minion's cell a quarter turn clockwise from h: E for N, S for E, W for S, N for W. "Behind its right" is the diagonal neighbor one step to that side and one step back: SE for N, SW for E, NW for S, NE for W. [PIN-06]
  - At level start and at every respawn, a minion's heading is set to N just before its orientation step, so a minion for which no heading qualifies faces N. A destroyed minion keeps no heading. Every minion runs the orientation step at level start. [PIN-16]
- **Coverage property** *(D7)*, which M1's property test checks, while the open field is one region: separated bosses under the floor leave two ([§4.8](#48-capture)). [PIN-14]
  - Let C be the 4-connected component of rail cells that contains the minion's cell. Its target cells are all the cells of C, the border corners and other cells that touch open field only diagonally included. [R4.7-4]
  - After its spawn and after each capture, while the rail stays unchanged, a minion is **trapped** if its (cell, heading) state repeats before it has visited every cell of C. [R4.7-5]
  - There are at most 4 × |C| states, so this is the same as coverage being incomplete after 4 × |C| moves. [R4.7-6]
- **Why the patrol covers the rail** *(D7)*. The open field is one 4-connected region: the validity rule with code 35 (§5) requires it at level start, a capture keeps only the boss's region, or both bosses' while they share one, and a trail is laid inside that region. So each 4-connected group of `CLAIMED` cells meets the field along one closed boundary, and each of its rail cells lies on that boundary: it shares an edge with the field, or it is the corner cell where the boundary turns around a corner of the field. A minion that faces a heading with open field on its right, or behind its right, is on that boundary, and the right-hand rule then traces it with the field on its right. It turns right around each outer corner of the field, through the corner cell, and left at each inner corner. Its patrol is the whole boundary, so it visits every cell of C before its state repeats. <!-- rationale -->
- **Earlier orientation** *(D7)*. Until M1.14, a heading also needed a rail cell ahead, and a minion whose cell touched the field only diagonally, such as a border corner, kept its old heading. Such a minion could circle counterclockwise with the field on its left, missing bumps of the rail or circling a 2×2 block of rail cells forever. M1.7's coverage test (`core/tests/minion_coverage.rs`) measured this rule on random boards that can occur in play: obstacle blocks, bands one or two cells thick and up to three captures mid-patrol, each followed by a capture that keeps only the boss's region. It trapped the minion on 131 of 10,000 boards and 1,213 of 100,000, about 1.2 %. The current rule traps none on the same boards (M1.15), nor, in M1.14's prototype, on harsher boards with up to 40 obstacles, single cells, diagonal pairs and checkerboard patches among them. <!-- rationale -->
- **Stranded minions** *(D7)*, a case the draft doesn't cover: after a capture, a minion whose cell is no longer on the rail is destroyed, and respawns later as the lifecycle below defines. It respawns, oriented, at its spawn cell, or at the first rail cell in row-major order if the spawn is no longer on the rail. [R4.7-7]
- **Lifecycle,** step by step. [PIN-17]
  - At a capture (step 3), each live minion whose cell is no longer a rail cell is destroyed, with its countdown set to R. Every other live minion runs the orientation step. [R4.7-8]
  - At step 5, minions are processed in index order. A destroyed minion's countdown drops by one, from the tick of its destruction on. At zero, the minion respawns, oriented, and does not move on that tick: a minion destroyed at tick t respawns at step 5 of tick t + R − 1. [R4.7-9]
  - A live minion moves when `tick % period == 0`. [R4.7-10]
  - A respawn cell always exists: the boss's body is always on `EMPTY` cells, so the rail is never empty. [R4.7-11]

### 4.8 Capture

When a cut reaches `CLAIMED`: [R4.8-1]

1. Mark every cell of boss 0's body `BOSS_ZONE` and push it on a stack. [R4.8-2]
2. Pop a cell. Mark each of its 4 neighbors that is `EMPTY` as `BOSS_ZONE`, and push it. Repeat until the stack is empty. `TRAIL` and `CLAIMED` stop the fill, so the trail acts as a wall. [R4.8-3]
3. On a level with two bosses, if boss 1's top-left cell is not `BOSS_ZONE` now, the bosses are **separated**: mark every cell of boss 1's body `BOSS_ZONE`, push it, and fill as in step 2. [R4.8-5]
4. Make one pass over all 3,600 cells: `BOSS_ZONE` becomes `EMPTY`, and `EMPTY` and `TRAIL` become `CLAIMED`. The number of cells that became `CLAIMED` is the capture size. [R4.8-4]

**The dividing wall.** The **separation floor** is half the level's target, rounded down: target / 2 in integers, 3,750 bp for the default target. If a capture leaves the bosses separated and `claim_bp` at the floor or above, the level is cleared at step 3, and the level's claim is then the larger of `claim_bp` and the level's target: the Outcome's `claimBp` ([§7.3](#73-verification-cost)) is max(claim_bp, target). A capture that separates the bosses while `claim_bp` is under the floor has no effect of its own: both bosses' regions stay open, the capture takes its trail and the regions with no boss in them, and the level goes on. Walls only grow, so the bosses stay separated, and every later capture's step 3 finds them apart again: the first capture that brings `claim_bp` to the floor clears the level the same way. [R4.8-6]

Why this procedure: <!-- rationale -->

- **No recursion.** A cell is marked when it is pushed, not when it is popped, so it is pushed at most once. A static stack of 3,364 entries can therefore never overflow. A recursive fill needs up to 3,364 nested calls, so its stack use would depend on the level. <!-- rationale -->
- **Visit order doesn't matter.** The result depends only on which `EMPTY` cells are 4-connected to a boss's body. A stack, a queue or a scanline fill all give the same grid. <!-- rationale -->
- **The boss's side stays open, as one region.** Since the boss moves one axis at a time, it cannot cross a gap that is only diagonal, so it never reaches a cell that the fill treats as a separate region. The fill may include pockets narrower than the body, which the boss can't physically enter. They stay open because they connect to the boss's side: as in *Qix* and *Volfied*, a capture takes the regions without the boss, not the cells the boss can't reach. <!-- rationale -->
- **One pass instead of three.** The draft's steps 3–5 (claim unreached cells, convert the trail, revert `BOSS_ZONE`) collapse into the single pass of step 4. <!-- rationale -->
- **One cell decides the separation.** Each body covers only `EMPTY` cells, which are 4-connected to each other, so if the fill from boss 0 did not reach boss 1's top-left cell, it reached no cell of boss 1's body. When the bosses share a region, boss 1's body is already `BOSS_ZONE` after step 2, so step 3 does nothing, and the capture is the one that marking both bodies at step 1 gave until rules version 4. Step 3 pushes only cells that step 2 left `EMPTY`, so each cell is pushed at most once over both fills, and the stack still never overflows. <!-- rationale -->
- **Why a floor** (owner, 2026-11-27; [plan](IMPLEMENTATION_PLAN.md) M5.20, rules version 5). Under rules version 4 any separating capture cleared the level, and a straight blind cut split the bosses and cleared level 16 in 4.4 s. A fixed straight opening cut splits them on 22 % to 57 % of seeds on every layout M5.19 measured, the open field included, so no layout prevents it. With the floor, separation is a finisher, not an opener: it pays only once the player has claimed half the target by area. The level pays the target and no more, so a player who can clear by area keeps the larger claim, and a split is a second way to reach the target, not a bonus (catalogue idea "Twin bosses and the dividing wall"). <!-- rationale -->
- **No state for the separation.** Each capture derives it from its own fills, as step 3 does, so the state hash of [§6.4](#64-seeds-and-commitments) needs nothing new: between captures the grid and the bodies decide it, and `claim_bp` only changes at a capture. <!-- rationale -->
- **Two regions and the minions** *(D7)*. Under the floor, the open field can now stay in two regions, one for each boss, until the level ends. D7's argument that a minion's patrol covers its rail component (PIN-14) assumes one region, and it does not hold there: the rail of the wall between the regions joins both regions' boundaries into one component, and a minion traces the boundary of the one region it faces, so it never visits the rail that only the other region touches. What holds instead is the argument for each region: a minion's patrol is the whole boundary of the region it faces. On 20,000 random boards split by a straight or bent wall, with blobs and captures mid-patrol as in M1.7's test, each of the 29,377 patrols whose component touches both regions visited every rail cell of its component that touches one of them, and no cell that touches only the other (M5.20). After the separating capture, each minion faces the region its orientation step picks, so all of them can face one region and leave the other's rail unpatrolled. With one boss, and with two until they separate, the field is one region and PIN-14 holds as stated. <!-- rationale -->

### 4.9 Hits, lives and respawn

- **Hits.** The player is hit in these cases: [R4.9-1]
  - a boss bumps into `TRAIL`; [R4.9-2]
  - the player tries to step onto a cell of a boss's body. The move doesn't happen, so the body never covers the trail. [R4.9-3]
  - a minion meets the player at step 5: they share a cell, swap cells, or the minion stops on the cell a fast cut passed through, as the predicate below defines. [R4.9-4]

  Hits set a single flag for the tick, so several hits in one tick count as one. [R4.9-5]
- **Minion hits,** exactly. [PIN-15]
  - Let P0 be the player's cell at the start of step 3, and P1 … Pn the cells it actually entered at step 3, with n = 0, 1 or 2. [R4.9-6]
  - For each minion present after step 5, let a be its cell at the start of step 5 and b its cell at the end of step 5. a = b if it did not move; a = b = its respawn cell if it respawned this tick. A destroyed minion has no cell and cannot hit. [R4.9-7]
  - The minion hits the player if any of these holds: [R4.9-8]
    - **share:** b = Pn; [R4.9-9]
    - **swap:** a = Pk and b = Pk−1, for some k in 1 … n; [R4.9-10]
    - **pass:** b = Pk for some k in 1 … n − 1, the intermediate fast-cut cell. [R4.9-11]
  - When n ≥ 1, a minion that moves into P0 from any cell other than P1 does not hit: once the player has left P0, only the swap case can involve it. [R4.9-12]
  - A minion that respawns at step 5 onto the player's cell hits the player, by the share case. [PIN-11]
- **Resolution** (at step 6), in this order: [R4.9-13]
  1. If the player is invulnerable, nothing happens. [R4.9-14]
  2. Otherwise, the player loses a life (see the next point). All its effects apply even to the last life; the level then ends at step 6 ([§4.10](#410-end-of-level)). [R4.9-16]
- **Losing a life.** The trail is erased. If the player is still cutting when the hit is resolved, they return to the cut start; otherwise, including after a cut closed at step 3 of the same tick, they stay in place. They are then invulnerable during the 30 ticks (2 s) after the hit tick, or until they start a cut, whichever comes first. Without that limit, invulnerability would be a window for a risk-free cut. [R4.9-17]
  - A life lost at tick h makes the player invulnerable on ticks h + 1 to h + 30 inclusive. Starting a cut ends that invulnerability at step 3 of that tick, before that tick's collisions. [PIN-02]
- **Respawn point.** The draft respawns the player at (30, 59). That stops working after the first capture along the bottom border: (30, 59) is no longer a rail cell, so a rail-bound player would be stuck there. The cut start, by contrast, is always a rail cell, because the rail only changes on capture. <!-- rationale -->

### 4.10 End of level

The first condition met ends the level, in tick-step order: [R4.10-1]

| Condition | Step | Result |
|---|---|---|
| `claim_bp` ≥ the level's target (default 7,500), or two bosses separated with `claim_bp` ≥ half the target ([§4.8](#48-capture)) | 3 | Cleared [PIN-10] |
| No lives left (default 3) | 6 | Over, and the level scores zero *(D5)* [R4.10-3] |
| Tick T − 1 processed (default T = 2,700, i.e. 3 min) | 7 | Over, claim kept [R4.10-4] |
| Work budget reached ([§4.11](#411-work-budget)) | 7 | Over, claim kept [R4.10-5] |

- **A clear wins the tick.** A clear at step 3 ends the level before that tick's hits are resolved. [PIN-09]
- **No commit** since rules version 6 (owner, 2026-11-29: "Remove X and keep the zero"). Until then X ended the level with its claim kept (`endReason` 1, Committed, which no level returns any more), so a player could bank a claim rather than lose the level to its last life. The scripted players of the reference mix banked with it on 7 % to 49 % of levels, and the owner never used it ([`TODO.md`](TODO.md)). Losing the last life still scores zero *(D5)*: a level is now played out, or its claim risked, to its end. <!-- rationale -->

**Ticks used** is t + 1 when the level ends during tick t, whatever the step that ends it: the number of ticks processed. The core computes the level score from the season's scoring parameters ([§8.4](#84-season-scoring)). [PIN-08]

### 4.11 Work budget

- **Work.** The core counts the work of each level, from 0 at level start: [R4.11-1]
  - a capture adds 150 plus the number of cells marked `BOSS_ZONE` in its steps 1 to 3, both fills included once the bosses are separated ([§4.8](#48-capture)); [R4.11-2]
  - a minion respawn adds the number of cells it tests for the rail: 1 for its spawn cell, and, when that is not a rail cell, each cell of the row-major search up to and including the one it takes (R4.7-7). [R4.11-3]
- **Budget.** A level ends at step 7 of the first tick after which its work is at least 300,000, unless it ended earlier in that tick or at its time limit ([§4.10](#410-end-of-level)). It keeps its claim. [R4.11-4]
- **Why.** The referee proves each replay, and a capture's fill costs the same whatever it captures, so captures of one cell every other tick drove a level to about 590 million proving cycles, and a run to 3.5 billion ([`reports/cycle-cap-2026-11-27.md`](reports/cycle-cap-2026-11-27.md)). The work counts what the core spends on captures and respawn searches, about 152 cycles a unit, so the budget caps a level at about 62 million proving cycles and a run at 370 million, on any valid level, with one boss or two: a second boss adds about 678 cycles a tick and 430 a capture, inside the bound's allowance ([`reports/cycle-cap-twin-2026-11-27.md`](reports/cycle-cap-twin-2026-11-27.md)). Since rules version 5 every capture after a separation under the floor runs both fills; their cells are counted, at most the 3,364 interior cells together, and the second fill costs no more per cell than the first: 146 user cycles a unit of work with the bosses apart, 148 with them together ([`reports/cycle-cap-separated-2026-11-27.md`](reports/cycle-cap-separated-2026-11-27.md)). No run of the reference playtest reaches it. <!-- rationale -->
- **Why 150.** The pass over 3,600 cells (R4.8-4) costs about as much as 150 filled cells. <!-- rationale -->

## 5. Levels

A level is data, not code. The 16 built-in levels use this format, and so will Superchallenge maps if that mode comes back ([`TODO.md`](TODO.md)):

| Field | Meaning |
|---|---|
| Obstacles | Cells that start `CLAIMED` (a 3,600-bit bitmap, 450 bytes) |
| Boss | Body size B, the side of the square body (B = 2 to 8, default 5); spawn area, the cells where the body's top-left cell may start; move period |
| Second boss | None, or a second boss with its own B, spawn area and move period ([§4.6](#46-boss)), whose possible start bodies never meet the first boss's |
| Minions | Count (0–3); spawn cells; move period; respawn delay R |
| Rules | Time limit (at most 2,700 ticks), lives, target claim. Defaults: 2,700 ticks, 3 lives, 7,500 bp. The work budget is the same for every level ([§4.11](#411-work-budget)). |

`level_id = keccak256(level bytes)`. Contracts store level ids, clients ship the level bytes, and the referee checks the bytes against the id.

**Level bytes** are big-endian. **v1** is 472 bytes, a level with one boss, and **v2** is 478 bytes, a level with two: v1's fields at v1's offsets, with version 2, then the second boss's 6 bytes. The core reads both, in this order, and rejects the first broken rule with its code:

| Offset | Field | Type | Rule (code) |
|---|---|---|---|
| | whole level | 472 or 478 bytes | exactly 472 or 478 bytes (20) |
| 0 | version | u8 | 1 for 472 bytes, 2 for 478 (21) |
| 1 | obstacle bitmap | 450 bytes | cell i = y × 60 + x is bit 7 − i % 8 of byte i / 8, so the first byte's high bit is cell (0, 0); a set bit is an obstacle; border bits must be 0 (22) |
| 451 | boss body size B | u8 | 2 to 8 *(D9)* (23) |
| 452 | boss spawn rectangle | 4 × u8: x0, y0, x1, y1 | the top-left cells the body may start on, inclusive. x0 ≤ x1 and y0 ≤ y1 (24). x0 ≥ 1, y0 ≥ 1, x1 ≤ 59 − B and y1 ≤ 59 − B, so the body stays inside the border; B is checked first, so 59 − B cannot underflow (25) |
| 456 | boss move period | u8 | at least 1 (26) |
| 457 | minion count | u8 | 0 to 3 (27) |
| 458 | minion spawns | 3 × (u8 x, u8 y) | the first `count` slots: both coordinates below 60 (28). The other slots: all zero (29) |
| 464 | minion move period | u8 | at least 1 with minions, 0 without (30) |
| 465 | respawn delay R | u16 | at least 1 with minions, 0 without (31) |
| 467 | time limit T | u16 | 1 to 2,700, the size of the static journal buffer ([§6.2](#62-events)) (32) |
| 469 | lives | u8 | at least 1 (33) |
| 470 | target | u16, basis points | 1 to 10,000 (34) |
| 472 | second boss body size B | u8, v2 only | 2 to 8 *(D9)* (40) |
| 473 | second boss spawn rectangle | 4 × u8: x0, y0, x1, y1, v2 only | as at offset 452: x0 ≤ x1 and y0 ≤ y1 (41); x0 ≥ 1, y0 ≥ 1, x1 ≤ 59 − B and y1 ≤ 59 − B, with the second boss's B (42) |
| 477 | second boss move period | u8, v2 only | at least 1 (43) |

The zero rules keep the bytes canonical, and a level with one boss is always v1, so a level has exactly one id: every v1 level keeps the id it had before v2.

**Validity.** After the bytes, the core checks the level itself, in this order. A valid level meets these conditions:

- the open area, the cells `EMPTY` at level start, is a single 4-connected region (35), of at least 1,682 cells, half of the 3,364-cell interior (36). An empty open area is not a region;
- from every cell of the boss spawn rectangle, the B × B body covers only open cells (37);
- the spawn of each of the first `count` minion slots is a rail cell (38);
- the player start (30, 59) is a rail cell (39);
- in v2, from every cell of the second boss's spawn rectangle, its body covers only open cells (44);
- in v2, the two bosses' possible start bodies are disjoint: the first spawn rectangle grown by its B − 1 to the right and down, and the second grown by its own, share no cell (45). Any two starts then leave the bodies apart, as R4.6-14 keeps them.

**Worked example.** The **open-field level** is the reference level of the worked examples and of the `open-field-*` vectors: no obstacles, B = 5, spawn rectangle (20, 20) to (34, 34), boss move period 2, no minions, T = 2,700, 3 lives and a 7,500 bp target. Its bytes are `0x01`, then 450 zero bytes, then bytes 451 to 471 below. Obstacles at (29, 58), (30, 58) and (31, 58) set the low three bits of the bitmap byte printed below, whose level offset is one more, and leave the player start with no open neighbor. [`tools/xcheck/worked-examples.mjs`](tools/xcheck/worked-examples.mjs) prints these lines; validity 0 means valid:

```text
open-field level bytes 451-471: 0x051414222202000000000000000000000a8c031d4c
open-field level_id: 0x04e24fd698778a8dbcf62ab0c9ed0228d67be3ddd3aeb682f4a67a53410dacc9
open-field validity: 0
blocked-start bitmap byte 438: 0x07
blocked-start validity: 39
twin-field level bytes 472-477: 0x042828323203
twin-field level_id: 0x5f3f47b7edde1cb69ab633fce643a984415694732a671a68b2ff58087045082d
twin-field validity: 0
```

The **twin-field level** is the open-field level with a second boss of B = 4, spawn rectangle (40, 40) to (50, 50) and move period 3: its v2 bytes are the open-field bytes with version 2, then the six bytes printed above.

**The 16 levels** ramp up difficulty with the knobs in the table above: boss body size, boss and minion periods, minion count, obstacle layouts that create corridors, time limit, lives and target. Levels 10, 13, 15 and 16 have two bosses, in gate layouts: bars of obstacles with two or three doors, each wider than both bosses, which the bosses cross and a player closes to separate them ([§4.8](#48-capture)). Each level gets a target clear rate for a reference mix of scripted playtest bots, the method ethblockdigger uses for balancing ([§10](#10-reuse-from-ethblockdigger)). `levels/targets.json` holds the mix, each level's target rate with its tolerance, and the claim floor under calibration's weights *(P11)*. Since rules version 6 the targets are the reference mix's measured clear rates (owner, 2026-11-29: "Keep the zero, and reset the difficulty targets to version 6's measurements"). As a consequence, the floor bounds only calibration's weights: the mix's median effective claim is 0 on levels 09 to 16, so no floor could stay under it, and the check that the median stays above the floor, which held until then, is dropped. The effective claim of a level played is the claim it scores: `claim_bp`, or 0 when the lives ran out *(D5)*. Before the v1 payout, the bots' completion data seeded the scoring weights of the testnet seasons; under it, every weight is equal *(D18, [§8.4](#84-season-scoring))*.

**Authoring** *(P10)*. The 16 levels are authored as ASCII sources in `levels/src/`, compiled by the level tool, or in the browser's level editor. The same build writes each level's paid copy to `levels/paid/`, which Challenge seasons draw from ([§8.2](#82-challenge-paid-runs)). Both produce level bytes through the core's single level codec. A source gives the minion slots to its spawn cells in row-major order, one minion per cell, and the editor numbers the spawns it exports the same way. So every level the editor draws has a source, and a level drawn either way has the same bytes and the same `level_id`. The Superchallenge map generator is deferred with its mode.

## 6. Input journal and byte formats

### 6.1 Input mask

| Bit | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| Input | Up | Down | Left | Right | Unused, ignored | Unused, ignored | Unused, ignored | Reserved, must be 0 |

Until rules version 3, bit 4 was A, the fast cut, now always on ([§4.5](#45-player)), and bit 5 was B, the slow shield, now removed. Until rules version 6, bit 6 was X, the commit, now removed ([§4.10](#410-end-of-level)). The rules ignore all three, and the decoder accepts them, so the journal format stays v1; clients never set them.

Inputs are sampled once per tick, at the tick boundary. Sampling at 15 Hz also debounces the buttons, whose contacts bounce for a few milliseconds.

### 6.2 Events

- **Format.** An event is `(u16 tick, u8 mask)`, recorded only when the mask changes, as in the draft. A mask applies from its tick until the next event. Before the first event, the mask is 0, so every event must change the mask; a first event with mask 0 is invalid.
- **Capacity.** Ticks strictly increase, so a level has at most one event per tick. Time limits are capped at 2,700 ticks ([§5](#5-levels)), so a static array of 2,700 events (8,100 bytes) can never overflow. This replaces the "dynamic array" that the draft's Phase 2 asks for, which contradicts the draft's own no-heap rule.
- **Single input path.** The core reads the journal, never the raw inputs: inputs → journal → core, on every target. The browser and the referee therefore run on identical inputs by construction.

### 6.3 Journal bytes (v1)

The encoding is big-endian and fixed-width: a 71-byte header, then 3 bytes per event.

```text
u8       version       1: the format version
u16      rulesVersion  the core's RULES_VERSION the journal was played under
u8       mode          0 training · 1 challenge · 2 reserved (superchallenge)
bytes32  runNonce      from the chain in paid modes; any value in training
bytes32  levelId       keccak256 of the level bytes
u8       levelIndex    position of the level in the run
u16      eventCount
eventCount × (u16 tick, u8 mask)
```

**Rules version.** `RULES_VERSION` starts at 1 [PIN-13]. It is bumped on every behavior change: a change that alters the outcome, error code or trace of a committed vector, or that implements an edit to §4-§6 rule text made after the rule was first implemented. Implementing a frozen rule for the first time is not a behavior change. Each season names the rules version it accepts, and the referee rejects any other, so a journal is always replayed under the rules it was played with.

**Decoding.** The decoder rejects what the bytes alone show. It checks in this order and returns the first broken rule's code:

1. fewer than 71 bytes: truncated (1);
2. `version` other than 1 (3);
3. `rulesVersion` other than the core's `RULES_VERSION` (4);
4. `mode` 2 or above (5): unknown modes, and
   - mode 2, reserved for Superchallenge: v1 decoders reject it until that mode returns [PIN-12];
5. `levelIndex` 6 or above (6);
6. `eventCount` above 2,700 (7);
7. fewer than 71 + 3 × `eventCount` bytes: truncated (1); more: trailing bytes (2);
8. the events, one at a time in journal order. For each event, the first of these rules it breaks: a tick of 2,700 or more (8), a tick not above the previous event's (9), reserved bit 7 set (10; bits 4 and 5, unused since rules version 3, and bit 6, unused since rules version 6, are accepted, [§6.1](#61-input-mask)), a mask equal to the previous one, which is 0 before the first event (11).

**Replay** knows the level. Before play, it checks in this order and returns the first broken rule's code: the journal, as above (1 to 11); the level bytes and the level's validity, in the order of [§5](#5-levels) (20 to 45); a `levelId` other than keccak256 of the level bytes (12); an event at or after the level's time limit (13). Then it plays the level. After play, it rejects an event after the tick on which the level ended (14). Code 15 marks a broken internal invariant, such as a capture-stack overflow, which the rules exclude: no input reaches it, and a target that returns it has a bug.

**Worked example.** The journal of `open-field-empty`, a training run of the open-field level at `levelIndex` 0 with no events, played under the worked-example `runNonce` of [§6.4](#64-seeds-and-commitments):

```text
open-field-empty journal: 0x01000600277b9e3cebd776c6d46a8b4eb9b83ac165961f4b46a79baef5df1514bb5219cd04e24fd698778a8dbcf62ab0c9ed0228d67be3ddd3aeb682f4a67a53410dacc9000000
```

**No struct dumps.** Never serialize an event as a C struct: padding makes `struct { uint16_t tick; uint8_t mask; }` 4 bytes long, not 3.

**Absolute ticks.** The draft's State Mapper prompt suggests packing tick deltas. This format keeps absolute ticks, which make decoding trivial, and a full journal is at most about 8 KB. Revisit only if calldata cost matters.

### 6.4 Seeds and commitments

- **Level seed:** `keccak256("jiro.level" ‖ runNonce ‖ levelIndex)`.
  - **What it decides.** Each boss's start position (its body's top-left cell) inside its spawn rectangle, its diagonal direction, and the key of its deflections, which keep steering it through the whole level, so that no two runs share a game *(D14)* ([§4.6](#46-boss)). Minions start at their level-defined spawn cells, with headings from the orientation step ([§4.7](#47-minions)).
  - **Boss start.** The candidates are the cells of the boss's spawn rectangle in row-major order: y from y0 to y1, and within each row x from x0 to x1. Validity ensures the body covers only `EMPTY` cells at any of them. With index = the big-endian u32 of the boss's 4 start bytes, the first the most significant, modulo the number of candidates, the start is candidate number index, counting from 0. vx = +1 if the boss's vx bit of seed byte 4 is set, otherwise −1; vy is the same, from its vy bit. There are at most 57 × 57 = 3,249 candidates, under 2^12, so the modulo bias stays below 2^12 / 2^32 = 2^−20.
  - **Deflection key** *(D14)*. The big-endian u32 of the boss's 4 key bytes, the first the most significant ([§4.6](#46-boss), R4.6-7).
  - **Seed bytes.** This table allocates the level seed's 32 bytes, once for every rule: a later rule that needs seed material takes it from the unused rows and adds its own. Boss 1's bytes are unused on a level with one boss.

    | Seed bytes | Use |
    |---|---|
    | 0 to 3 | boss 0's start index |
    | 4, bits 0 and 1 | boss 0's vx and vy |
    | 4, bits 2 and 3 | boss 1's vx and vy |
    | 4, bits 4 to 7 | unused |
    | 5 to 8 | boss 0's deflection key |
    | 9 to 20 | unused |
    | 21 to 24 | boss 1's start index |
    | 25 to 28 | boss 1's deflection key |
    | 29 to 31 | unused |

    Boss 1's bytes are those of the catalogue idea the owner chose ("Twin bosses and the dividing wall", [`docs/genre/ideas/level-structure-and-progression.md`](docs/genre/ideas/level-structure-and-progression.md#twin-bosses-and-the-dividing-wall)). Every byte a boss uses is its own, so its start and key are independent of the other boss's, and D14 holds for each boss.
  - **Once per level.** keccak256 runs once per level, never per tick. Any randomness during play comes from an integer PRNG seeded from the level seed *(D14)*: each boss's deflection draw, fmix32(key XOR tick) with 32-bit wrapping multiplications ([§4.6](#46-boss), R4.6-7 to R4.6-9). It keeps no state.
  - **Packing.** Every derivation in this section packs its inputs as Solidity's `abi.encodePacked` would: tags as ASCII bytes, `bytes32` values such as `runNonce` as 32 bytes, `levelIndex` as one byte, and `runId` as a 32-byte `uint256`.
  - **Domain tags.** Every tagged derivation (level seed, run nonce, draw) has its own tag, so two of them never share an input.
- **Run nonce** (Challenge): `keccak256("jiro.run" ‖ entropy ‖ runId)`, where `entropy` is the `bytes32` that the entropy source returns for the run ([§7.2](#72-run-flow)) and `runId` is the run's `uint256` id. Only the `Challenge` contract computes it, when the player reveals the run. The core takes `runNonce` as an input and never derives it.
- **The chain chooses the seed** in paid modes ([§7.2](#72-run-flow)), never the client. Otherwise a player could try seeds offline until the spawns were easy.
- **Run commitment** (Challenge): `keccak256(keccak256(journal₀) ‖ … ‖ keccak256(journal₅))`. `Challenge` computes it from the six journals at commit ([§7.2](#72-run-flow)). Settlement checks the journals against it, for the whole run at once or one level at a time.
- **State hash** (tests and debugging): keccak256 over a fixed-order, fixed-width serialization of the whole state: tick, grid at 2 bits per cell, player, bosses, minions, counters. Version 3 is the 955-byte preimage below.
- **Settlement submits the level bytes and the journals,** plus a proof on zk ([§7.2](#72-run-flow)). The weights come from the season. The seed is never submitted, because the chain already has the run nonce, and neither is the score, because the referee computes it. The draft's Phase 6 submits seed, score, claim and events; a score or claim may still travel along for display, offchain and never in a contract call, but nothing trusts it.

The draft also asks for a C++ PRNG that matches "the state-transition hashing logic of keccak256" in Solidity. With one core, and keccak used only to derive seeds, there is no second implementation to match.

**State hash v3.** The core records keccak256 of this preimage after every processed tick, the ending tick included. Fields follow the order of [§4.3](#43-entities), at fixed widths, big-endian:

| Bytes | Field | Encoding |
|---|---|---|
| 1 | version | 2 |
| 2 | tick | u16, the tick just processed |
| 1 | input mask | u8, the mask in force on that tick ([§6.1](#61-input-mask)) |
| 900 | grid | 2 bits per cell: cell i is in byte i / 4, its value's high bit at bit 7 − 2 × (i % 4) |
| 2 | player position | u8 x, u8 y |
| 1 | cutting | u8, 1 if cutting, else 0 |
| 2 | cut start | u8 x, u8 y |
| 1 | lives | u8 |
| 1 | invulnerability ticks | u8 ([§4.3](#43-entities)) |
| 1 | previous direction | u8: 0 none, 1 up, 2 down, 3 left, 4 right; the direction resolved at this tick's step 3, unchanged on a tick that ends at step 2 |
| 2 | boss position | u8 x, u8 y, the body's top-left cell |
| 1 | boss body size B | u8 |
| 2 | vx, vy | i8 each: +1 is `0x01`, −1 is `0xff` |
| 1 | boss move period | u8 |
| 6 | second boss | the 6 bytes above for boss 1, in the same order; all zero on a level with one boss |
| 21 | 3 minion slots of 7 bytes, in index order | u8 presence (0 unused slot, 1 live, 2 destroyed), u8 x, u8 y, u8 heading (0 N, 1 E, 2 S, 3 W), u8 move period, u16 respawn countdown. An unused slot is all zero. |
| 2 | captured cells | u16, cells captured so far in the level |
| 4 | work | u32, the level's work so far ([§4.11](#411-work-budget)) |
| 2 | claimable cells | u16 ([§4.1](#41-grid)) |
| 2 | next event index | u16, the index of the first journal event not yet applied |

The preimage is 955 bytes in all. Version 2, under rules version 3, had no second boss: 949 bytes. Version 1, before rules version 3, also held the shield charges and `press_tick` after the lives and the invulnerability ticks, and no work: 948 bytes. The deflection keys ([§4.6](#46-boss)) are not in it: like the boss starts, they are functions of the level seed, and a deflection leaves nothing behind but the boss's velocity. Nor is the separation of [§4.8](#48-capture): since rules version 5 separated bosses can stay in play, but which region each boss is in is a function of the grid and the bodies, which the preimage holds.

**Worked examples.** The examples use `runNonce` = keccak256(`"jiro.example.9"`), chosen so that the draw of [§8.2](#82-challenge-paid-runs) both keeps a card in place and revisits a swapped position. For the open-field level ([§5](#5-levels)) at `levelIndex` 0, the seed, the boss start, and the state after tick 0 of `open-field-empty` are:

```text
runNonce: 0x277b9e3cebd776c6d46a8b4eb9b83ac165961f4b46a79baef5df1514bb5219cd
level seed (levelIndex 0): 0x3747fcd23494676303f1ee35d499ae727c0d8e373f013491d394bd9fcaacd7d7
boss start: candidates 225, index 33, top-left (23, 22), vx -1, vy -1
boss start (levelIndex 2): candidates 225, index 180, top-left (20, 32), vx +1, vy -1
boss start (spawn rectangle (20, 20) to (34, 25)): candidates 90, index 78, top-left (23, 25), vx -1, vy -1
deflection key (levelIndex 0): 0x94676303
fmix32 test values: fmix32(0x00000000) 0x00000000, fmix32(0x00000001) 0x514e28b7, fmix32(0xffffffff) 0x81f16f39
open-field-empty tick 0 boss: top-left (22, 21), vx -1, vy -1
open-field-empty tick 0 preimage length: 955
open-field-empty tick 0 state hash: 0xb5535231486623b9396b6d436769db5fc7ba3518b3b37de5e3a9ddf08343d4ab
open-field-empty tick 0 deflection draw: fmix32(0x94676303) 0x5cb2ceac, r 23, no deflection
open-field-empty first deflection: tick 82, r 1 inverts vy; boss after the move: top-left (20, 19), vx +1, vy -1
open-field-empty second deflection: tick 140, r 0 inverts vx; boss after the move: top-left (47, 11), vx -1, vy +1
open-field-empty boss after tick 2699: top-left (3, 18), vx +1, vy -1, after 43 deflections
second boss start (levelIndex 0): candidates 121, index 52, top-left (48, 44), vx +1, vy -1
second deflection key (levelIndex 0): 0x94bd9fca
twin-field bosses after tick 2699, standing still: boss 0 top-left (54, 11), vx -1, vy +1; boss 1 top-left (36, 17), vx +1, vy -1; 10 bounces off the other boss
```

The second and third lines check the bit order of seed byte 4 and the row-major order of a non-square rectangle. On tick 0 the boss moves (0 % 2 = 0) one step diagonally, from its start to the `tick 0 boss` position, and the player stands still. The tick-0 deflection draw is 23, neither 0 nor 1, so the boss doesn't deflect on tick 0. With the player standing still for the whole level, the boss first deflects on tick 82, then on tick 140, and 43 times in all by the last tick, 2,699.

The last three lines are the twin-field level ([§5](#5-levels)) at `levelIndex` 0, with the same seed: boss 1's start from seed bytes 21 to 24 (0x013491d3) and bits 2 and 3 of byte 4 (0x34), and its key from bytes 25 to 28. With the player standing still for the whole level, a boss's move differs from the one it would have made alone on 10 moves, where it bounces off the other body.

The run nonce of run 1, with the entropy keccak256(`"jiro.example.entropy"`):

```text
run nonce entropy: 0xdf60591bfe4f361c147f862a9a94eb17a8a7288bfc32fe85e746df6da70babd8
run nonce (runId 1): 0xde7b230b4cdb45439578e3b94628bb69f470fd84bf8424e123e8db198378fbd8
```

### 6.5 Clients

A client samples the controls once per tick and records the journal ([§6.2](#62-events)); it never computes game state or a score. In v1 the browser is the only client, and it also holds the wallet. On phones it is the same client *(D16)*.

### 6.6 Vector files

Golden vectors live in `vectors/`, one JSON file per vector, and every target must reproduce them. Each vector file has a `kind` key. Byte strings are lowercase hex with a `0x` prefix, and error codes are those of [§5](#5-levels) and [§6.3](#63-journal-bytes-v1).

- **`journal`** (`vectors/format/journal-*.json`): `name`, `input`, and either `reencoded`, the decoded journal encoded again, or `error`.
- **`level`** (`vectors/format/level-*.json`): `name`, `input`, and either `levelId` and `reencoded`, or `error`.
- **`game`** (`vectors/game/*.json`, and the M4 gas-gate set in `vectors/levels/*.json`):
  - `name`, and `covers`, the README sections and rule tags it exercises;
  - the inputs: `rulesVersion`, `level`, `runNonce`, `levelIndex`, `mode`, `weightBp` and `journal`;
  - either `outcome`, the expected `Outcome` of [§7.3](#73-verification-cost) as an object whose keys are its eleven field names (`journalHash`, `levelId`, `runNonce`, `levelIndex`, `drawSlot`, `mode`, `rulesVersion`, `endReason`, `claimBp`, `ticksUsed`, `levelScore`), or `error`, the code replay returns;
  - `trace`, the file name of its trace, and `traceKeccak`, the keccak256 of that file.

  Integers, inside `outcome` and out, are JSON numbers.

A **trace** (`.trace`, binary) holds the 32-byte state hash of every processed tick, in tick order. A vector that replay rejects before play has an empty trace; one rejected after play (14) holds the hashes of the ticks it played. Derivation fixtures (level seeds, level ids, boss starts, draws, run commitments, run nonces, and later deadline cases) live in `vectors/derivations.json`, a single fixture file without a `kind` key.

**Diagnosis.** A target that disagrees with a vector reports the first tick whose hash differs. A target that can expose its state (native, wasm, the emulator) also prints its state-hash preimage at that tick. `jiro-tools replay --dump-tick <t> --diff <hex>` decodes that preimage, compares it with the native one, and names the fields that differ.

## 7. Verification and trust model

### 7.1 What verification proves

The referee replays (level, run nonce, journal) and computes the claim and score itself. That proves the journal produces the score. It does **not** prove that a human produced the journal: any program can write a journal.

Paid runs are played in the browser, which attests nothing: its journal verifies exactly like one a program wrote.

### 7.2 Run flow

The flow is the same keyless one as ethblockdigger's `Vault`. It is split between two contracts: `Challenge` runs it, and `Season` holds the money and each season's parameters ([§8.4](#84-season-scoring)). Every step emits an event. Runs are numbered from 1 with a `uint256` `runId`, across all seasons, and a player may hold several runs at once.

1. **Pay.** `startRun(uint256 season)` is `payable`. It reverts unless `season` is the season accepting runs, so a run never lands in a season the player didn't choose. It also reverts unless `msg.value` equals that season's run fee exactly *(D12)*. The run belongs to that season, and its fee joins that season's pot for good. The payment also commits to entropy from an Arbitrum block 40 blocks ahead (`ArbBlockhashEntropy`).
2. **Reveal.** Once that block exists, usually 10 to 20 seconds later, the player calls `revealRun(runId)`. It derives the run nonce from the block's hash ([§6.4](#64-seeds-and-commitments)) and records `revealedAt = block.timestamp`. The hash did not exist when the player paid, so nobody can preview the levels and pay only for easy ones.
   - **Only the player reveals and commits:** the reveal starts the deadline clock, and the single commit fixes the run's journals.
   - **A lapsed reveal forfeits the run.** The hash stays readable for 256 blocks, about a minute at 0.25 s per block. After that, the run can never be revealed, and its fee stays in the pot. There is no re-anchor, which would move the run to a fresh entropy block and so give a free re-roll.
3. **Play and commit.** The player plays the six drawn levels ([§8.2](#82-challenge-paid-runs)), then calls `commitRun(runId, bytes[6] journals)` once, after the reveal, with the journals in `levelIndex` order. The contract computes the run commitment from them ([§6.4](#64-seeds-and-commitments)), and records it with `committedAt = block.timestamp`. It never parses the journals: they are in the call to publish them *(P5)*. Anyone can replay a committed run from the call's data, read from the transaction, or from its trace if a smart-account wallet made the call. The commitment proves that this data is what was committed.
   - **Deadline.** A run is on time if

     ```text
     committedAt ≤ revealedAt + (Σ ticksUsed + 14) / 15 + commitSlack
     ```

     The values are `uint64` seconds of `block.timestamp`, and the division is integer division. Σ ticksUsed sums the six levels' ticks used ([§4.10](#410-end-of-level)) and is at most 16,200. The playing time at 15 Hz is therefore rounded up to a whole second, and is at most 1,080 s. `commitSlack` is a season parameter that covers level transitions and transaction latency ([§8.4](#84-season-scoring)). For example, 5,432 ticks round up to 363 s:

     ```text
     deadline (revealedAt 1,000,000, ticks used 1 + 2,700 + 1,800 + 900 + 15 + 16, commitSlack 120): 1,000,483
     ```
   - **Checked at settlement.** The ticks used are known only once the journals are replayed, so the deadline is checked at settlement. At commit, the only time check is a bound: `commitRun` reverts if `block.timestamp > revealedAt + 1,080 + commitSlack`, when no run can be on time any more.
   - **Why the actual duration.** A fixed window, like ethblockdigger's 450 s, would give even an unmodified client every early-ending level's unused minutes for free. The player could replay a level whose seed they already know and commit the best attempt, or practice the next level before playing it for real.
     - With a deadline that follows the journals' own length, that time has to appear in the journals as ticks used. A player can still put it there, by idling, or with a client that writes inputs later than they were pressed. The contract cannot tell idle ticks from play.
     - So the deadline bounds a run's wall time by the drawn levels' time limits plus `commitSlack`, at most 1,080 s plus `commitSlack`, and padding costs no money: no payout depends on ticks ([§8.4](#84-season-scoring)).
     - Fresh entropy per level ([§7.4](#74-bots)) would remove practice on later levels.
   - **Real-time play.** Inputs must therefore be produced within that time, which stops slow-motion play and long offline search after the reveal. Inputs prepared before the run are covered by D14 ([§7.4](#74-bots)).
   - **Closing a level.** The client closes a level that has not ended but will not be played on: an unplayed or abandoned level, or one interrupted by a page reload. Unless the mask in force is already 0, it appends one event, with mask 0 (no control held), at tick c = max(n, e + 1). Here n is the number of the level's ticks the client knows were processed, and e is the tick of the journal's last event, or −1 if there is none. An unplayed level therefore gets no event.
     - The client first replays the journal it holds through tick c − 1. If the level ends by then, the journal is complete as it is, and nothing is appended. This covers every c at or past the level's time limit T.
     - No input ends a level since rules version 6 ([§4.10](#410-end-of-level)), so a closed level plays on with the player standing still until it ends: at its time limit, or earlier if a boss or a minion takes its last life, which scores zero *(D5)*. Its ticks used therefore count to that end, beyond the time actually spent, which only moves the deadline later. Until rules version 6 the event held X alone, `0x40`, which ended the level at tick c with its claim kept.
     - The contract cannot tell a closed level from a played one.
4. **Settle,** only when money depends on the run ([§7.3](#73-verification-cost)). Anyone may submit a settlement, and the credit always goes to the run's player. Settlement submits the level bytes and the journals, plus a proof on zk; the weights come from the season. `settleRun(runId, bytes[6] levels, bytes[6] journals, bytes proof)` checks, in this order, and reverts on the first failure:
   1. the run is committed and not yet settled, and `block.timestamp ≤ end + grace` for the run's season;
   2. `keccak256(keccak256(journals[0]) ‖ … ‖ keccak256(journals[5]))` equals the commitment;
   3. each `keccak256(levels[i])` is one of the season's 16 `levelIds`. Its index there is the level's slot, `slot[i]`, and the season's `weightsBp[slot[i]]` is its weight, `weight[i]`;
   4. `verifyRun(levels, journals, weight, proof)`, on the referee of the run's season ([§7.3](#73-verification-cost)), returns six Outcomes;
   5. each Outcome i has `journalHash = keccak256(journals[i])`, `levelId = keccak256(levels[i])`, the run's `runNonce`, `levelIndex = i`, `mode = 1`, the season's `rulesVersion`, and `drawSlot = slot[i]`. This last check is the draw check *(P17)*: the contracts never compute the draw.

   Settlement then records the run:
   - its score, the sum of the six `levelScore` values, a `uint32`, at most 393,210;
   - its ticks, the sum of the six `ticksUsed` values, a `uint32`, at most 16,200;
   - its clears, the number of levels whose `endReason` is Cleared, a `uint8`;
   - its tickets *(D10)*, the sum of its six levels' tickets, a `uint32`, at most 60,000, each computed from its Outcome's `endReason` and `claimBp` and the target in the submitted level's bytes ([§8.4](#84-season-scoring)).

   If the deadline is missed, the run is marked late for good, and its tickets count as 0; this is a result, not a revert. Its games still count in its season's and its player's games, which `startRun` counted, so they earn the prize of games of ticket 0, as they would unsettled: settling a rival's late run takes nothing from that rival. Otherwise its tickets are added to its player's and to its season's ([§8.4](#84-season-scoring)). A settled or late run cannot be settled again. The v1 payout is implemented by M5.15, from generation 3 of the contracts; generations 1 and 2 rank each player's best run instead ([§8.4](#84-season-scoring)).

   **Fallback: `settleLevel(runId, uint8 i, bytes32[6] journalHashes, bytes level, bytes journal, bytes proof)`**, for a run that does not fit in one transaction.
   - On every call, `keccak256(journalHashes[0] ‖ … ‖ journalHashes[5])` must equal the commitment, and `keccak256(journal)` must equal `journalHashes[i]`. The checks above then run for level i alone, through `verify`.
   - Each level settles once.
   - `settleRun` stays available after a partial `settleLevel`, so a third party cannot force the run onto the six-transaction path.
   - A run counts only once all six levels are settled, by `end + grace` inclusive.

### 7.3 Verification cost

The draft's gas skill asks for full replay verification under 1,000,000 gas. A replay written in Solidity can't meet that. A 3-minute level is 2,700 ticks, so 1M gas leaves about 370 gas per tick: a few dozen opcodes to cover the player, the boss, three minions and the collision checks. For scale, ethblockdigger's gas spike measured a synthetic Solidity tick of its tower-defense simulation (`contracts/src/spike/ReplayTickSpike.sol`) at 11.6k–54.6k gas, with 10 to 50 enemies. A Solidity referee would also be a second implementation of the rules, which the one-engine decision rules out ([§3](#3-architecture)).

So the verifier runs the Rust core itself, in one of two ways:

| Path | How it works | Cost | Status |
|---|---|---|---|
| **Stylus referee** | The core, compiled to wasm, is deployed as an Arbitrum Stylus contract that replays the journal. | Measured by ethblockdigger on Arbitrum Sepolia: 0.84M–3.25M gas per full replay of its heavier game, with games of up to 6 minutes ([`docs/DEPLOYMENT.md`](https://github.com/detychey/ethblockdigger/blob/main/docs/DEPLOYMENT.md) B2). Jiro's, measured on a local Arbitrum node (M4.2, M4.9): 5.1M to 11.6M gas per level, each level's heavier gate-set journal, above the 1M gate ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#d2-the-backend)). | New Stylus activations on Arbitrum One, Nova and Sepolia [are paused since 2026-10-02](https://cryptobriefing.com/arbitrum-pauses-new-stylus-activations/), with no reopening date announced |
| **zkVM proof** | The core, compiled to RISC-V, runs as the guest of a RISC-V zkVM (RISC Zero, SP1 or another), and a proof of the replay is verified onchain. | About 300k gas per verification, on any chain, and many proofs can be aggregated into one. Measured in M4.8 with RISC Zero: 227,591 gas per Groth16 verification, and about 0.000018 ETH per proof on its Boundless market, a level's or a run's alike; CPU proving takes about an hour on 4 CPUs for six small levels ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#zk-costs)). | Available |

**zkVM target: standard RISC-V.**

- **The target.** Most zkVMs prove RISC-V programs. The Ethereum Foundation's [zkVM standards v0](https://zkevm.ethereum.foundation/blog/zkevm-standards-v0-release) (February 2026) make RV64IM their common target, and eight zkVMs are working toward it. The core needs nothing beyond RV64IM: it uses integers only, no floats and no heap.
- **Thin wrappers.** Each zkVM still needs its own build, because memory layouts differ. So the core has no zkVM dependency, and each zkVM gets a thin guest wrapper: read the journal, replay it, commit the outcome. The prover stays replaceable behind the same verifier interface.
- **Choosing the zkVM: tooling first.** The framework is the one whose tooling the coding agent can rely on best. In practice, it must pass four checks:
  - it installs and runs in the agent's cloud environment;
  - it executes guests locally, with cycle counts and without a GPU;
  - it has a fast mock or dev mode for tests;
  - it has a verifier contract on Arbitrum, with Foundry test support.

  Among the frameworks that pass, measured cycles and price decide. If the best-tooled zkVM still targets 32-bit RISC-V, that's fine: the core builds unchanged for either width. M1.12 chose RISC Zero, which targets RV32IM *(D2)*.

**Agreed approach *(D2)*:**

1. **Measure first.** In M1, try two or three zkVMs hands-on, pick the one with the best tooling, and run the golden vectors in its executor. Executors run a guest without proving it, which yields cycle counts per level, and cycles set the proving cost. In M4, measure Stylus gas per level on a local Arbitrum node, which the public chains' pause shouldn't affect.
2. **Verify by exception.** Playing a run costs one commit transaction, whose calldata publishes the six journals *(P5)*, so anyone can replay them offchain for free. A run is verified onchain only when money depends on it. Under the v1 payout *(D10)*, that is every **scoring run**, one with at least one ticket above 0 ([§8.4](#84-season-scoring)): a run whose six tickets are 0 earns the same settled or not, so it is never settled. M4.9 measured a verified run at about 69% of the then 0.00005 ETH fee, on zk at a prover network's price, and more on Stylus ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#costs-side-by-side)). On a rented GPU, at the references of [§8.4](#84-season-scoring), it costs about 0.03 to 0.11 USD, 9% to 37% of a 0.30 USD run fee, and the operator's spending on each run is capped *(D20)*.
3. **One verifier interface,** `IReferee` (below), backed either by the Stylus referee or by a proof verifier. The money contracts don't change when the backend does.
4. **Stylus first, zk as the fallback.** If activations reopen, the Stylus referee needs no prover infrastructure. If they don't, each verified run gets a zk proof. Aggregating a season's proofs would keep verification gas nearly constant, but not the proving price, so testnet seasons verify each run's proof on its own, and aggregation is reconsidered before mainnet *(D2)*.

The draft's 1M-gas figure stays as the M4 gate, applied per level on Stylus rather than to a whole game in Solidity. M4.9's gate run failed, at 11.6M gas on `10-worst`, while activations were paused: testnet uses zk, which meets the M4 gate through its measured costs *(D2)*. The approach is also the draft's "optimistic" model in its simplest form: nothing is verified until money depends on it, and then it is proven rather than disputed.

**The verifier interface** *(P4)*. The draft's `verify(journal) → outcome` is not enough: the referee also needs the level bytes, because a journal carries only the level id, and the level's weight, because the core computes the score ([§8.4](#84-season-scoring)). It returns the decoded header fields and the draw slot, so the contracts never parse journal bytes or recompute the draw.

```solidity
struct Outcome {
    bytes32 journalHash;  // keccak256 of the journal bytes
    bytes32 levelId;      // the header's levelId, which replay checks against the level bytes
    bytes32 runNonce;     // from the header
    uint8 levelIndex;     // from the header
    uint8 drawSlot;       // draw(runNonce)[levelIndex] (§8.2), computed by the core
    uint8 mode;           // from the header
    uint16 rulesVersion;  // from the header
    uint8 endReason;      // 2 Cleared, 3 out of lives, 4 time limit, 5 work budget (§4.10); 1, Committed, until rules version 6
    uint16 claimBp;       // claim_bp when the level ended, at least the target after a separation at the floor (§4.8)
    uint16 ticksUsed;     // §4.10
    uint32 levelScore;    // claimBp × weightBp / 10_000, rounded down; 0 if endReason is 3
}

interface IReferee {
    function verifyRun(bytes[6] calldata levels, bytes[6] calldata journals,
        uint16[6] calldata weightsBp, bytes calldata proof)
        external view returns (Outcome[6] memory);
    function verify(bytes calldata level, bytes calldata journal, uint16 weightBp,
        bytes calldata proof) external view returns (Outcome memory);
    function rulesVersion() external view returns (uint16);
}
```

- **Rejections revert.** Every function is `view`, and no Outcome is ever returned for a journal or a level that replay rejects ([§6.3](#63-journal-bytes-v1)).
  - On Stylus, the call reverts with replay's error code. On zk, no valid proof can exist, so the call reverts on the proof.
  - A revert records nothing. A settlement that failed on what the settler submitted, such as wrong level bytes or a bad proof, can therefore be submitted again.
  - Replay is deterministic, so a run whose committed journal replay rejects can never settle, and its fee stays in the pot.
- **Independent replays.** `verifyRun` replays its six levels in order, each as `verify` would, with no check across them. Binding the six to one run is the contract's job ([§7.2](#72-run-flow)).
- **`proof`** is empty on Stylus, where a non-empty proof reverts. On zk it carries the proof, whose public values bind keccak256 of each level and journal, each weight and each Outcome. Their byte encoding, fixed in M4.8 ([`referee/zk/README.md`](referee/zk/README.md#public-values)), is `abi.encode(uint16 weightBp, Outcome)` per level, in order, whose `journalHash` and `levelId` are the two hashes.
- **`rulesVersion()`** is the core's `RULES_VERSION`. A season accepts only a referee that reports the season's rules version ([§8.4](#84-season-scoring)).

**Settlement shape** *(P16)*. A run settles in one transaction, `settleRun`, which calls `verifyRun` once.
- **On Stylus,** the referee replays the six levels in that one transaction. Six replays at the 1M-gas gate would fit well within Arbitrum's cap of 32M L2 gas per transaction; at the gas M4.9 measured, a run of the gate set's journals needs 33M to 51M, so it would settle level by level. A full `settleRun`, with about 53 KB of calldata, also fits within the sequencer's 95,000-byte transaction size limit.
- **On zk,** one guest execution replays the six levels and commits six Outcomes, so each verified run gets one proof, as point 4 above says. To fit within that size limit, the proof must be wrapped: compressed into the small SNARK that the frameworks' onchain verifiers check.
- **Fallback.** `settleLevel` settles one level per transaction, for a run that does not fit in one.
- **Aggregation.** Testnet seasons do not aggregate proofs *(D2)*: M4.8 measured aggregation cheaper onchain from two runs, but each run still needs its own proof, at the same price ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#aggregation-on-testnet)).

### 7.4 Bots

The game is deterministic and the simulation is tiny. Once the run nonce is revealed, a bot can search for strong inputs *within* the commit deadline, which only stops slow search. ethblockdigger reached the same conclusion: nothing cryptographic stops a competent real-time bot.

**Copied and precomputed inputs** *(D14)*. If the seed chose only the boss's start cell and direction, a level would be one of at most 4 × 3,249 games: 900 on the open-field level. Committed journals are public, and so are the 16 levels. A bot could then reuse another run's events on a matching game, under its own header, or precompute strong inputs for every game before the season, and commit as soon as it reveals. Binding journals to their run stops the reuse of journal bytes, not of their events. So under D14, the level seed keeps driving the boss through the level, and no two runs share a game: it keys the boss's deflections ([§4.6](#46-boss), R4.6-6 to R4.6-12). Two runs with the same boss start and direction part after a median of 12 boss moves.

Nothing tells a bot from a person: after the reveal the seed fixes every boss move, and minions follow fixed rules, so no level is harder for a capable bot than for a person. M4.13's search bot cleared every level of its 200 runs ([`docs/ECONOMY.md`](docs/ECONOMY.md#5-bot-advantage-m413)), and the reward research of 2026-11-25 saw it clear 12 games of 12 with one life fewer than the levels give. Its journals look like a good player's: a per-wallet ceiling on tickets would flag 97% to 100% of the skilled scripted players (the same research, on scripted proxies, not people). Wallets are free, so no detection by wallet can be enforced. The levers are therefore economic and social:

- an entry fee per run;
- a payout in which no game earns more than its fee, the bot-neutral pot *(D10, [§8.4](#84-season-scoring))*: a bot that plays every game perfectly gets back at most its fee, and loses its gas, about 3% of the fee at the references of [§8.4](#84-season-scoring);
- forgiving paid levels *(D17)*, on which people reach nearly what a bot reaches;
- a review of the paid levels between seasons, by a person, from the replays of every committed journal *(D21)*;
- public journals that anyone can replay and inspect;
- fresh entropy per level, the designed upgrade, so a bot cannot plan beyond the level it is playing.

**The house bot** *(D22)*. The operator's own bot plays only in unpaid seasons, from a published address. Testnet seasons, whose fees are test ETH, count as unpaid: the tester key's daily bot run plays in them ([`docs/SEASON_RUNBOOK.md`](docs/SEASON_RUNBOOK.md)). In a season paid in ETH, a perfect bot of the house would get its fee back below an average ticket of 1 − r while the rake of its games returned to the treasury: about 0.001 to 0.004 USD a game taken from people at the references of [§8.4](#84-season-scoring) (estimate). Its absence is a promise, not a mechanism: a published address only shows the bot the house admits to.

**Bots remain the main product risk of the paid modes.** Under the bot-neutral pot they cannot profit, but they can still grief: a bot that accepts no profit moves part of people's prizes to the treasury, at the cost of its gas ([§8.4](#84-season-scoring)).

### 7.5 Later version: proving service

Planned on 2026-10-28 for a version after v1, and not scheduled ([§9](#9-roadmap)). In v1, whoever settles a run produces its proof. On Stylus there is no proof. On zk, the operator rebuilds each committed run's file from chain data (owner, 2026-11-08, "Rebuild from chain (Recommended)"): the six journals of its `commitRun` calldata *(P5)*, the run nonce of its reveal, and its drawn levels, whose ids its season holds. With the season's weights, it replays the runs offline with the core, then proves and settles every scoring run ([§7.3](#73-verification-cost)), on its own machines or through a hosted prover network on its own capped account ([`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) M4.8, M5.5). Players do nothing after committing, and any player can still prove and settle their own run until the season's end plus grace ([§7.2](#72-run-flow)). In the later version, a third-party proving service replaces the operator's proving. The player, or the dApp, sends the run file (run id, run nonce, level bytes, journals) to the service's API, and the service returns the proof and settles the run. Prover marketplaces such as Succinct's prover network and RISC Zero's Boundless already sell proofs this way. The browser never proves anything: proving needs gigabytes of memory, and ideally a GPU.

**The service is an untrusted prover, not an oracle.** An oracle's answer is believed; a proof is checked by the contract. So:

- **No new trust.** A proof only attests the outcome the journals actually produce, so a compromised service cannot mint prizes. The worst it can do is refuse or delay. The contracts never accept the service's signature or word in place of a proof: that is the oracle design ethblockdigger rejected, where one compromised key could pay out.
- **The payout goes to the run's player, whoever submits.** As in v1's settlement ([§7.2](#72-run-flow)), anyone may submit and the credit goes to the run's player: each outcome carries the run nonce and its journal hash, which settlement checks against the run's stored nonce and commitment. The service can therefore settle a run without being able to redirect the money. The same journal bytes fail in another run, because journals are bound to their run's nonce ([§6.4](#64-seeds-and-commitments)).
- **Gasless claims need a new `Season`.** v1's claim pays only its caller and takes no fee. For the service to claim on a player's behalf and keep a relay fee, a new `Season` generation adds a claim that pays the player's share minus a fee the player signed (EIP-712), and a relay-fee cap among the parameters each season commits at open. Without the player's signature, anyone could claim for any player and take the fee.
- **Someone pays for proving:** the player up front, the payout (through that signed claim), or the protocol (from the rake). Verify by exception still applies: only runs that money depends on need a proof ([§7.3](#73-verification-cost)).
- **The commit never waits for the service.** The dApp commits the run itself, as in v1 ([§7.2](#72-run-flow)), and the service only receives the run after the commit. Proving can happen any time before the season's end plus its settlement grace: days after the commit, for a run played early in the season.
- **Proving stays permissionless.** If the service refuses, the player, a second provider or the operator can produce the same proof.
- **Effect on the backend.** v1 can already use zk without running prover infrastructure, through the operator's hosted-prover account. The service takes the operator out of the loop: players no longer depend on the operator to prove and settle their scoring runs, and proving is paid per run *(D2)*. The deciding number is the proving price per verified run, which M1 and M4 measure, against the payout it unlocks, which the testnet season shows (M5).

**Unchanged:** determinism, the journal format, the one core, and the bot risk ([§7.4](#74-bots)). A proof shows that a score is reachable, not that a human played.

## 8. Game modes and economy

Amounts are in native ETH *(D12)*, and the contracts hold them in wei: 0.000176 ETH = `176_000_000_000_000` wei. Each season commits its fee when it opens ([§8.4](#84-season-scoring)), so the fee follows the ETH price from one season to the next: about 0.30 USD a run, 0.05 USD a game.

### 8.1 Training: free

All 16 levels, and the current season's 16 paid copies *(D17)*, in the browser. Scores stay local, in the browser, and no wallet is needed. Training uses the current season's rules: the 16 levels score with the calibration's weights, and the paid copies earn the ticket that a paid game earns on them ([§8.4](#84-season-scoring)), so practice for Challenge carries over. The owner approved offering the paid copies in Training on 2026-12-01 (plan M5.34).

### 8.2 Challenge: paid runs

Challenge runs are played in the browser, which holds the wallet. A run is six games, one per drawn level, and its fee is the season's `runFee`: about 0.30 USD of ETH at the open, so a game costs about 0.05 USD *(D12)*.

- **Paid levels** *(D17)*. A Challenge season draws from 16 paid levels: copies of the 16 levels, each with 3 more lives and a target of 5,000 bp, tuned toward a measured people's average ticket of 0.80 to 0.85 ([§8.4](#84-season-scoring)). The 16 levels stay as they are for Training and records. The level tool builds the copies from the levels' sources into `levels/paid/`, whose ids [`levels/README.md`](levels/README.md) lists. On rules version 5 the scripted players' average ticket on them is 0.90 to 0.98, above that target; people's is measured on testnet-1 (M5.16, [`reports/paid-levels-2026-11-28.md`](reports/paid-levels-2026-11-28.md)).
- **Draw.** Six different levels out of the 16, drawn from the run nonce after payment by a forward partial Fisher–Yates shuffle. Only the core computes it:
  1. The deck is [0, 1, …, 15].
  2. For i = 0 to 5: j = i + (h mod (16 − i)), where h is `keccak256("jiro.draw" ‖ runNonce ‖ i)` read as a 256-bit big-endian unsigned integer, with `i` packed as one byte, so i ≤ j ≤ 15. Swap deck[i] and deck[j].
  3. The run's levels are deck[0] to deck[5]: the **draw slots**, indices into the season's 16 levels. The level at `levelIndex` k plays slot deck[k].

  With the worked-example `runNonce` of [§6.4](#64-seeds-and-commitments):

  ```text
  draw j: 1, 1, 10, 14, 12, 10
  draw slots: 1, 0, 10, 14, 12, 2
  ```

- **Draw check** *(P17)*. The contracts never compute the draw. The core returns each level's draw slot in its Outcome ([§7.3](#73-verification-cost)), and settlement checks that the season's level in that slot is the level that was played ([§7.2](#72-run-flow)). A Solidity copy of the draw would be a second implementation of a core procedure.
- **Score.** The run score is the sum of the six level scores ([§8.4](#84-season-scoring)). It is a record; no money depends on it.
- **Payout** *(D10)*. Every paid game earns a **ticket**, the share of its level's target it reached, capped at 1, and 0 when the lives ran out. At the close, the season's pot, its fees minus a rake of 20 % *(D19)*, is shared among all its paid games by the bot-neutral pot ([§8.4](#84-season-scoring)): the higher a game's ticket, the larger its prize, and no game earns more than its fee. Every game of every run counts. Prizes depend on no ranking: there is no best run and no qualification. The Season's Ranking page orders players by projected prize, for display only.
- **Sybils.** Fees are paid at run start, so every game costs money. A game's prize depends only on its own ticket and the season's average ticket, so a run earns the same from any wallet, and splitting runs over many wallets earns nothing more. The payout needs no wallet told apart from another.
- **Several runs at once.** A player may buy several runs, reveal them all, and play only the one with the best draw. Each attempt is paid, and the games of the runs left unplayed count with a ticket of 0, which earns less than its fee. This is a paid re-roll, accepted like any other extra run; on paid levels that people mostly clear *(D17)*, a better draw is worth little.

### 8.3 Superchallenge: deferred

Player-minted maps with bounties are deferred. The draft's design, its problems and a redesign proposal are kept in [`TODO.md`](TODO.md).

### 8.4 Season scoring

A season fixes its parameters when it opens, and shares its pot among its paid games when it closes. To keep that fair:

- **Fixed for the season.** The season's parameters are published, versioned and committed onchain when the season opens, and never changed mid-season. Scores and tickets are only comparable within a season.
- **Computed, never claimed.** The core computes level scores, and `Challenge` computes tickets from the core's Outcomes; the client never claims either. `level_score = claim_bp × weight_bp / 10_000`, rounded down, and 0 when the lives ran out ([§4.10](#410-end-of-level)). `weight_bp` is the level's weight in basis points, a season parameter. A run's score is the sum of its six level scores: a record, on which no money depends.
- **Tickets** *(D10)*. A game's ticket is w = min(claim, target) / target, or 0 when the lives ran out (`endReason` 3): the share of the level's target that the game reached, capped at 1. A game that ends by clearing, at the time limit or at the work budget keeps the ticket of its claim. Onchain, a ticket is in basis points: `ticket_bp = min(claimBp, target) × 10_000 / target`, rounded down, where `target` is the `u16` at offset 470 of the level bytes ([§5](#5-levels)), which settlement submits and checks against the level id. A cleared game's ticket is 10,000. The weight does not enter the ticket.
- **Weights** *(D18)*. Under the v1 payout, every weight is 10,000 bp, so a level score equals its claim. Weights were meant to normalize difficulty, so that the random draw would not decide a ranking that no longer exists. Paying more for a win on a hard level would pay bots most, since a bot wins hard levels as surely as easy ones: on the 16 levels, tickets weighted by the weights of `calibration-1.json` would raise the reference mix's bot edge ρ (below) from 1.405 to 1.615 (scripted proxies, rules version 2).
- **Level review between seasons** *(D21)*. Between two seasons, a person reviews the paid levels from the replays of every committed journal of the season, unsettled runs included, which costs nothing: per level, the share of people's games that ran out of lives and the people's average ticket. A level that people fail is replaced at the next open by another level, never removed, so a season always draws from 16 levels; at most one new level comes each season. No rule acts by itself and nothing changes during a season: bots raise every level's statistics alike, and an automatic rule can be steered by throwing games on purpose ([`docs/ECONOMY.md`](docs/ECONOMY.md)). [`docs/SEASON_RUNBOOK.md`](docs/SEASON_RUNBOOK.md) gives the review's steps.
- **Testnet seasons** are named `testnet-N`, and their journals never feed mainnet weights. Before the v1 payout they took their weights from playtest-bot data: `jiro-tools calibrate` writes those weights to a calibration file, `seasons/calibration-1.json` for rules version 2 and `seasons/calibration-2.json` for rules version 3, regenerated in place for rules versions 4, 5 and 6 and for the twin-boss levels 10, 13, 15 and 16 (plan M5.19), on which the one-boss levels play as on rules version 3, from the reference mix of [§5](#5-levels): each level's weight is P × 10,000 / max(m, floor), rounded down, where m is the mix's median effective claim on the level and the floor is the one of `levels/targets.json`, so that a median run scores P points on every level, or P − 1 by rounding. P is the largest multiple of 1,000 points that keeps every weight within a `uint16`. A season file takes the rules version, the level ids and the weights of a calibration file, names it in its `calibration` key, and owns every other parameter. Its `referee` is null until `season.mjs open` writes the referee the season opened with; the season number `open` assigns is recorded in `deployments/<network>.json`. `seasons/testnet-0.json` is the 1-day rehearsal season that the first Arbitrum Sepolia deployment opens ([`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)). `seasons/testnet-1.json` is the 72-hour season of testers *(D12)*; [`docs/SEASON_RUNBOOK.md`](docs/SEASON_RUNBOOK.md) derives its slack and grace and gives its schedule. Under the v1 payout, a season takes equal weights *(D18)* and the paid levels *(D17)*, and owns its rules version and level ids: its season file names no calibration (`calibration` null), and `season.mjs` then checks that every weight is 10,000. `testnet-1.json` draws the paid copies on rules version 6 (plan M5.24), with a fee of 0.000176 ETH and a 20 % rake.

**The v1 payout: the bot-neutral pot** *(D10)*. Chosen by the owner on 2026-11-27, it replaces the best run per player and its qualification. M5.15 implements it in `Season` and `Challenge`, from generation 3 of the contracts; generations 1 and 2 pay each qualified player's best run pro rata by score, as D10 first decided, and no season of testers opens on them. Let f be the fee per game, `runFee` / 6, and r the rake, `rakeBp` / 10,000. A season's games G are its paid games, 6 per run bought, whatever happens to the run afterwards. Its tickets W are the sum of the tickets of its on-time settled runs: a run that is unsettled, lapsed or late counts in G with tickets of 0. The season's average ticket is w̄ = W / G. At the close, each paid game earns

```text
prize = f × [(1 − r) + s × (w − w̄)],  where s = (1 − r) / w̄ if w̄ ≥ 1 − r, and s = r / (1 − w̄) otherwise
```

s is the smaller of (1 − r) / w̄ and r / (1 − w̄); the two are equal at w̄ = 1 − r, and the cases avoid dividing by zero.

- **At w̄ ≥ 1 − r,** 0.8 at a 20 % rake, the prize is (1 − r) × f × w / w̄: the plain pot, shared by tickets.
- **Below 1 − r,** the prize runs in a straight line from L = f × (1 − r − w̄) / (1 − w̄) for a lost game, of ticket 0, to f for a perfect game, of ticket 1. A perfect game gets its fee back, and what the plain pot would have paid it above that is shared equally by every game.
- **Always,** the prizes add up to the pot, (1 − r) × f × G, so the average prize is (1 − r) × f. No game earns more than its fee, none earns less than 0, and with r above 0 a higher ticket always earns more.

Worked examples, at r = 20 % and f = 0.05 USD. The plain pot is D10's earlier pro-rata share, applied to tickets:

| A season's tickets | w̄ | s | Prize per game, bot-neutral pot | Prize per game, plain pot |
|---|---|---|---|---|
| 1, 1, 1, 1, 0.5 | 0.9 | 0.889 | 0.889 f four times, 0.444 f | the same |
| 1, 1, 0, 0, 0 | 0.4 | 0.333 | f twice, 0.667 f three times | 2 f twice, 0 three times |
| 1, then nine games of 0 | 0.1 | 0.222 | f, then 0.778 f nine times | 8 f, then 0 nine times |
| all 0 | 0 | 0.2 | 0.8 f each | nothing to share: the pot would roll over |

**Per player.** A player's prize is the sum of the prizes of their games. With g the player's paid games and W_p the sum of their tickets:

```text
w̄ ≥ 1 − r:  prize_p = playersPot × W_p / W
w̄ < 1 − r:  prize_p = f × [g × (1 − r − w̄) + r × W_p] / (1 − w̄)
```

In integers, with tickets in basis points (W and W_p sums of `ticket_bp`), R = `rakeBp` and `fees` the season's run fees: the first case holds when W ≥ (10,000 − R) × G, and pays `playersPot × W_p / W`; the second pays

```text
fees × [10_000 × g × ((10_000 − R) × G − W) + R × G × W_p] / (10_000 × G × (10_000 × G − W))
```

each rounded down once. Before rounding, the second case adds up to `fees × (10_000 − R) / 10_000` over all players, at most `playersPot`, so the rounding dust left in `Season` is at most one wei per player. M5.15 may reorder the arithmetic to avoid overflow, never to round up. Settling an on-time run never lowers its player's prize, and the order of settlements does not matter: the close reads only the sums.

**Why this payout.** No onchain check tells a bot from a person ([§7.4](#74-bots)), so a bot earns at least what the best person earns. The payout therefore keeps a perfect game from earning more than its fee, rather than trying to keep bots out.

- **The bot edge.** ρ is a perfect bot's average ticket divided by people's. People's tickets are almost all 0 or 1, so ρ ≈ 1 / (1 − d), where d is the share of people's games that run out of lives. Under the plain pot, a perfect game earns (1 − r) / w̄ fees, so the harder the levels, the more a bot earns: it profits once ρ exceeds (1 + c / f) / (1 − r), where c is its gas per game, about 1.29 at a 20 % rake (estimate, at the references below). Under the bot-neutral pot it gets back at most its fee and loses c, at any difficulty and any share of bots. ρ becomes a design target instead of a bot limit: skill pays most near w̄ = 1 − r, where s reaches 1, and the paid levels are tuned toward a people's average ticket of 0.80 to 0.85 *(D17)*.
- **What the research measured,** on scripted players standing in for people, not on people, under rules version 2 (the reward research of 2026-11-25). On the 16 levels, ρ is 1.405 for the reference mix, and 2.089 with 40 % novices. On the paid copies it is 1.007, 1.105 with 20 % novices and 1.223 with 40 %. On rules version 5, with the twin-boss levels, M5.16 measured it again: 1.020, 1.063 and 1.111 on the paid copies, and 1.525, 1.727 and 1.991 on the 16 levels ([`reports/paid-levels-2026-11-28.md`](reports/paid-levels-2026-11-28.md)). Under the plain pot on the 16 levels, bots join until people get back 0.73, 0.61 or 0.49 of their fees, with 0, 20 % or 40 % novices; under the bot-neutral pot, people get back 0.80 on every level set and population tried, and no bot joins.
- **The price.** No one profits on average, person or bot: the average prize is (1 − r) × f. Below w̄ = 1 − r, a game never played still gets back L. A bot that accepts no profit can grief: with 10 % or 30 % of the games played by such bots, people get back 0.778 or 0.714 of their fees instead of 0.80 (proxies).

**The house condition** *(D20)*. The pot pays out exactly (1 − r) of the fees at any win rate and any share of bots, so prizes never cost the house. Only its own spending can: proving and settling runs, and the gas to open and close seasons. The house cannot lose on play while its spending on each run stays at or below that run's rake, r × `runFee`: 0.06 USD on a 0.30 USD run at 20 %.

- **The cost cap.** The operator spends at most 80 % of a run's rake on proving and settling it, retries and fees included: 0.048 USD on a 0.30 USD run at 20 %, counted in ETH at the open's price. A costlier run settles when someone posts a bounty for it. M5.13 designs the bounty, and the cap and the bounty are enforced from M5.13, before mainnet. The house then keeps at least a fifth of the rake, before fixed costs.
- **On testnet-1,** the operator settles every scoring run, whatever it costs.
- **No gas refund** *(D23)*. Settlement gas is not refunded from the pot in v1: a refund would cost people about 6 points of their return, from 80 % to 74 % (estimate).

**Costs at the references:** ETH at 1,700 USD and an Arbitrum base fee of 0.02 gwei, before the L1 data fee. The gas is measured on Arbitrum Sepolia ([`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)), and the GPU time by M5.9 ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#proving-on-a-gpu)); the dollar figures are estimates at the references.

| Cost | Gas or time | USD |
|---|---|---|
| A run fee of 0.000176 ETH | | 0.30, so f is 0.05 |
| The player's `startRun`, `revealRun` and a typical `commitRun` | 131,898 + 63,284 + 96,523 = 291,705 gas | 0.0099 a run: c is 3.3 % of f |
| A `commitRun` of six full journals | 864,001 gas; 1,940,060 under EIP-7623's calldata floor | 0.029; 0.066 |
| Proving a run on a rented RTX 4090 at 0.89 USD an hour | 7.3 s + 2.15 s per segment of 2^20 cycles: 35 s for testnet-0's run 1, 5.3 min at 150 million proving cycles | 0.01 to 0.08 |
| `settleRun`, verification included | 530,256 gas for testnet-0's run 1; about 1,000,000 for a whole bot run | 0.018 to 0.034 |
| The house's cost of a scoring run, proving and settling | | about 0.03 to 0.11, against a cap of 0.048 |

At these references, the cap holds the scripted players' cheaper runs but not all of them: their average runs cost the house about 0.03 to 0.07 USD (estimate, from cycles fitted on their ticks; [`docs/ECONOMY.md`](docs/ECONOMY.md#2-costs) derives them). On the paid copies under rules version 5, the scripted players' average runs take 37 to 43 million proving cycles, measured, and cost the house about 0.039 to 0.058 USD ([`reports/paid-levels-2026-11-28.md`](reports/paid-levels-2026-11-28.md)); rules version 6 leaves the reference mix's runs as they were, 36.3 million on average over 20 runs, and the hedger's take 36.7 million ([`reports/rules-v6-2026-11-29.md`](reports/rules-v6-2026-11-29.md)). A proving session's 2,099 s of set-up adds about 0.017 USD a run when it proves 30. The costliest legal run of rules version 2, about 2.9 billion proving cycles, would cost about 1.5 USD (an extrapolation): M5.11 designs a cap on proving cycles.

**Season parameters.** `Season.open`, which only the operator may call, commits them, and nothing changes them afterwards. The operator is an address set in `Season`'s constructor. Each `Season` contract numbers its seasons from 1 (`uint256`), in the order `open` runs; season-file names such as `testnet-N` are labels, not these numbers. The season files under `seasons/` own the values; the proposals below are defaults.

| Parameter | Solidity type | Rule |
|---|---|---|
| `referee` | `IReferee` | the referee every run of the season settles through ([§7.3](#73-verification-cost)). `open` reverts unless `referee.rulesVersion()` equals `rulesVersion`, and records the referee's codehash, so players can check it against the reproducible build. |
| `rulesVersion` | `uint16` | the `RULES_VERSION` the season accepts ([§6.3](#63-journal-bytes-v1)) |
| `levelIds` | `bytes32[16]` | the 16 level ids, in draw-slot order ([§8.2](#82-challenge-paid-runs)): non-zero and all different. Each must be a valid level ([§5](#5-levels)). `open` cannot check that, so the operator checks it with the level tool before opening: a run that draws an invalid level could never settle. |
| `weightsBp` | `uint16[16]` | each slot's weight, at least 1. 10,000 in every slot under the v1 payout *(D18)*. |
| `runFee` | `uint256` | the run fee in wei, above 0. Proposed: about 0.30 USD of ETH at the open's price *(D12)*: 0.000176 ETH, `176_000_000_000_000` wei, at 1,700 USD. No upper bound: the exact-fee rule shows a wrong fee to every player before they pay. |
| `rakeBp` | `uint16` | at most 2,000 (20 %). Proposed: 2,000 *(D19)*. |
| `length` | `uint64` | seconds, from 1 s to 90 days (7,776,000 s). 72 h (259,200 s) on testnet, from `testnet-1`, with 24 h between seasons; 1 day for the `testnet-0` rehearsal *(D12)*. |
| `grace` | `uint64` | the settlement period after the end, in seconds, from 1 s to 30 days (2,592,000 s). Proposed: 24 h, which holds a day of runs at the cap ([`reports/cycle-cap-2026-11-27.md`](reports/cycle-cap-2026-11-27.md)). A grace shorter than the reveal window plus 1,080 s plus `commitSlack` strands runs bought just before the end; only test seasons on a local node use one. |
| `commitSlack` | `uint64` | seconds, from 1 to 3,600. Proposed: 120 s, which is 60 s of transaction latency plus 6 × 10 s of level transitions. |

The upper bounds catch a typo in a season that nothing can pause or edit. Generations 1 and 2 of the contracts also take `minClears`, D10's qualification before the v1 payout; generation 3 has none.

**Sequencing.**
- **Open.** `open(params)` takes the parameters above and returns the new season's number. A season starts when `open` runs, at `start = block.timestamp`, and ends at `end = start + length`. `open(s + 1)` requires `block.timestamp ≥ end(s)`, so a season overlaps only the grace periods of earlier seasons.
- **Runs.** Season s accepts runs while `start ≤ block.timestamp < end`. A run belongs to the season of its `startRun`: its fee joins that season's pot, and it settles through that season's referee, until `end + grace` inclusive ([§7.2](#72-run-flow)). `startRun` adds the run's 6 games to its player's games and to the season's. A new rules version or a new backend therefore means a new season, and the runs of the previous season keep settling under their own rules.
- **Tickets** *(D10)*. Settling an on-time run adds its six tickets to its player's tickets and to the season's; a late run adds none, and its games, counted at `startRun`, stay in G and in its player's g. Anyone may settle any committed run, in any order: the close reads only the sums, and settling a run never lowers its player's prize.
- **Close.** `closeSeason()` is callable by anyone once `block.timestamp > end + grace`, so it never overlaps settlement. Seasons close in order. Closing computes:
  - `rake = fees × rakeBp / 10_000`, rounded down, over the season's own run fees, credited to the treasury;
  - `playersPot = fees − rake`, with no rollover: a season whose tickets are all 0 pays each game (1 − r) × f back, and no outside money, such as a sponsor's or an earlier season's, joins the pot, since any money above the fees would pay a perfect game more than its fee.

  Players need the close before they can claim, which gives them a reason to call it, and the operator's scheduled season workflow calls it too.
- **Claims.** `claim(s)` pays the caller the prize of its games, `prize_p` above, rounded down, once. `prizeOf(s, player)` reads the same prize from the sums as they stand, before the close as after it. A player with no paid game in the season has nothing to claim, and `claim` reverts. The rounding dust stays in the contract. Shares don't expire in v1.
- **Treasury.** `Season`'s constructor takes an immutable treasury address. `withdrawRake()`, which anyone may call, zeroes the rake credited so far, then sends it to the treasury. A treasury that rejects ETH therefore never blocks a close or a claim.
- **Custody.** `Season` holds all the ETH: `startRun` forwards each fee to it. Only `claim` and `withdrawRake` send ETH out of `Season`, both after their state changes (checks-effects-interactions). The solvency invariant: the balance covers the fees of the seasons not yet closed, the rake not yet withdrawn, and the unclaimed players' pots of closed seasons. Generations 1 and 2 also hold a rollover, D10's players' pot of a season with no qualified points.

## 9. Roadmap

This roadmap puts the core and its test vectors first: they are the contract every other target is checked against.

[`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) breaks these milestones into work items, one pull request each, with their dependencies, acceptance checks and the steps that need the owner.

| Milestone | Deliverable | Draft phases | Done when |
|---|---|---|---|
| **M0** Rules freeze | Close the open decisions. Freeze the tick order, journal v1, level format and validity thresholds, seed and draw procedures, state hash and commit slack. | none | No open decision blocks M1 |
| **M1** Core | Rust core: grid, player, boss, minions, capture, scoring, codec, seeds; golden vectors; property tests; a hands-on tooling trial of two or three zkVMs, and cycle counts per level in the one chosen | 3, 4, 5, and the codec half of 6 | Tests pass; vectors committed; zkVM chosen; cycle counts recorded |
| **M2** Browser | wasm build, canvas renderer, keyboard controls, replay viewer, level editor; the 16 levels, calibrated with bots; served at [jiro-ikusu.win](https://jiro-ikusu.win) | browser version, 16 levels | All 16 levels playable; bot clear rates on target |
| **M3** Phone version | The game on phones *(D16)*: touch controls, a phone layout and an installable app; Challenge runs in wallet browsers ([`docs/PHONE.md`](docs/PHONE.md)) | none | Training plays by touch and installs on iOS and Android; Challenge runs played by touch on phones commit on time on testnet |
| **M4** Referee and contracts | Stylus gas per level on a local node, then backend choice *(D2)*; the verifier interface; pay, reveal, commit and settle; Challenge contracts on Arbitrum Sepolia | the ABI half of 6, and 7 | A run settled end to end on testnet. A level verifies within 1M gas on Stylus, or the zk fallback's costs are measured. |
| **M5** dApp and season 1 | Wallet, Challenge UX in the browser, a testnet season | none | A full season closes and pays out on testnet |
| **M6** Superchallenge | Deferred, see [`TODO.md`](TODO.md) | none | Not scheduled |
| **Later** Proving service | A third-party service proves and settles runs through an API, with gasless claims ([§7.5](#75-later-version-proving-service)) | none | Not scheduled |

## 10. Reuse from ethblockdigger

[ethblockdigger](https://github.com/detychey/ethblockdigger) already solves most of this project's onchain problems. The draft names three things to reuse: $1 map mints, $0.01 plays, and the season and payout concepts. There is more:

| ethblockdigger component | Source | Use in Jiro-ikusu |
|---|---|---|
| Pay-then-reveal entropy | `contracts/src/ArbBlockhashEntropy.sol`, `contracts/src/interfaces/IEntropySource.sol` | Run nonces and map seeds |
| `Vault`: USDC ledger, solvency invariant, the start → reveal → commit → settle flow | `contracts/src/Vault.sol` | Challenge runs, paid in native ETH instead of USDC. ethblockdigger ties runs to the map owner and pays out the map's backing; Jiro runs are bought by any player and record a score. |
| `Season`: rake capped at 20%, empty-season rollover, pro-rata claims | `contracts/src/Season.sol` | Challenge seasons. Its points still come from an oracle-posted Merkle root. ethblockdigger plans to accrue points onchain instead; Jiro needs that from the start (each player's tickets, [§8.4](#84-season-scoring)). |
| `MapNFT` with an onchain-rendered `tokenURI` | `contracts/src/MapNFT.sol`, `referee/map-renderer` | Superchallenge maps, if that mode comes back ([`TODO.md`](TODO.md)) |
| Referee crate: `no_std` Rust core, Stylus `verify(bytes)`, pinned wasm build | `referee/core`, `referee/stylus`, `referee/build-wasm.sh` | Template for the Jiro core and referee |
| Determinism rules, strict input-log codec, conformance fixtures | `docs/DETERMINISM.md`, `src/sim/logCodec.ts`, `referee/core/src/codec.rs`, `src/sim/fixtures/replay` | Journal v1 and `vectors/` |
| Replay viewer ("the onchain bytes *are* the match") | `src/ui/ReplayPage.tsx`, `src/game/replayPlayer.ts` | Watching and auditing any settled run |
| Scripted playtest bots and balancing harness | `scripts/playtest.ts`, `src/sim/policies`, `balancing.md` | Level calibration and season 1 weights |
| Contract test harness (solc from npm, ethereumjs, vitest) and deployment tooling | `scripts/contracts/`, `docs/DEPLOYMENT.md` | Tests and deployments |
| Threat table and design-decision log | `docs/TOKENOMICS.md` §6.3, `docs/DESIGN_CHOICES.md` | Template for Jiro's own economy document |

Before reusing, note:

- **Prices and currency differ.** ethblockdigger charges 0.02 USDC per run, against the draft's $0.10 Challenge run and $0.01 Superchallenge run. Jiro charges a run fee in native ETH, about 0.30 USD, set at each season's open *(D12)*, so `Vault`'s SafeERC20 transfers become a `msg.value` check at run start and pull-based payouts.
- **Not audited, not live.** ethblockdigger's testnet deployment is superseded and waiting for a full redeploy, which needs Stylus activations ([§7.3](#73-verification-cost)). Its own docs require a professional audit before mainnet.
- **Known residuals come along.** For example, a player can compute their run nonce up to 256 Arbitrum blocks before the reveal starts the commit deadline: about a minute at 0.25 s per block (ethblockdigger `TOKENOMICS.md` §6.2).
- **Chain coupling.** `ArbBlockhashEntropy` relies on Arbitrum's ArbSys precompile; `block.prevrandao` is a constant on Arbitrum. Moving off Arbitrum needs a new entropy source.

## 11. Reference implementations

The draft lists four references, plus a general pointer to the many Xonix and Qix clones in JavaScript on GitHub, which vary too much to assess as a group. It asks to study three mechanics in them: grid representation, iterative flood fill and integer enemy reflection. All four references exist, but they don't all show what the draft says:

| Reference | What it is | Adopt | Avoid |
|---|---|---|---|
| [yanbrod/volfied_clone](https://github.com/yanbrod/volfied_clone) | TypeScript and Canvas | Flat `Uint8Array` grid, `y * w + x`, 4-pixel cells, border pre-claimed. Iterative fill with an explicit stack, seeded from every enemy, cells marked when pushed, one sweep afterwards. | Enemies don't reflect: a blocked enemy picks a random new direction with `Math.random()`, and 10% of moves are random anyway. Enemies ignore the trail, which is kept as a separate list of pixel positions. Updates are timed by `requestAnimationFrame`. |
| [Przemekkkth/Xonix_Qt-Cpp](https://github.com/Przemekkkth/Xonix_Qt-Cpp) | C++ and Qt, `int grid[25][40]` | One-axis-at-a-time reflection: move, test, and undo with `dx = -dx` on a hit. One sweep after the fill (−1 becomes 0, everything else becomes 1). | The flood fill (`Game::drop`) is **recursive**: the stack overflow the draft warns about, in the very C++ reference it cites. Velocities are pixel-scale values from `rand()` and can be zero. Timing uses a float accumulator. |
| [aferust/drawee](https://github.com/aferust/drawee) | D, SDL and OpenGL | Nothing for the rules | No grid at all: the field is a polygon. A capture splices the polygon along the cut and keeps the larger piece, by float area; point-in-polygon tests then remove the enemies left outside. Enemies are bodies in the Chipmunk physics engine, with float velocities. |
| [Qixie](https://milasoft64.itch.io/qixie) by milasoft64 | 6502 assembly, Commodore PET | Fill the enemy's side with an invisible marker, then swap it back: the same idea as `BOSS_ZONE`. Size the explicit stack for the worst case: theirs overflowed the 6502's 256-byte stack after 128 cells, and moving it to a 16-bit stack in zero page fixed it. | (none) |

Corrections to the draft:

- The C++ clone uses a recursive fill, not a queue.
- Qixie runs on the Commodore PET; it is based on a C64 Qix. Its devlog describes a stack that was too small, not "linear sweeps and buffer swapping".
- drawee works with polygons, not "raw pixel/grid buffers".

What Jiro takes from them, by mechanic:

- **Grid:** volfied_clone's flat byte array, with the trail stored in the grid (state 2) instead of a list. "Does the boss touch the trail?" then costs one lookup per cell of the boss's leading edge instead of a scan of the whole trail.
- **Flood fill:** volfied_clone's explicit stack and multi-seed start, Xonix's single sweep, and Qixie's lesson: size the explicit stack for the worst case before the hardware finds it for you ([§4.8](#48-capture)).
- **Enemy reflection:** Xonix's one-axis-at-a-time inversion, on cells and with fixed ±1 velocities ([§4.6](#46-boss)).
- **Avoid in all of them:** frame-timed updates (`requestAnimationFrame`, or a `QTimer` with a float accumulator), platform `rand()`, and float physics.

## 12. Agent skills

### Project skills

Four of the draft's five system prompts, revised, live in [`.claude/skills/`](.claude/skills/) as Claude Code skills; the fifth, for embedded C++, has no target here. They point to this README for the rules instead of restating them, so each rule has exactly one home.

| Skill | Draft prompt | Main changes |
|---|---|---|
| [`deterministic-core`](.claude/skills/deterministic-core/SKILL.md) | Deterministic Engine Architect | Adds what breaks determinism besides floats: tick order, iteration order, hidden inputs, panics, and rule changes without a version bump. |
| [`onchain-referee`](.claude/skills/onchain-referee/SKILL.md) | EVM / Solidity Gas Optimizer | Drops the Solidity replay: verification runs the one core, on Stylus or behind a zk proof, with the draft's 1M gas as a per-level gate on Stylus. Never trusts a client seed or score, and binds journals to their run so their bytes can't be reused. |
| [`journal-codec`](.claude/skills/journal-codec/SKILL.md) | Cryptographic State Mapper | One codec for all targets, with strict decoding. keccak256 serves for seed derivation and commitments only, not as a per-tick PRNG. |
| [`parity-testing`](.claude/skills/parity-testing/SKILL.md) | State-Machine Debugger | Per-tick state-hash traces instead of a final hash only. Adds shared golden vectors, property tests, differential fuzzing and bot playtests. |

### ethskills

The `ship` guide and 19 topic skills live in `.claude/skills/<name>/`, copied byte for byte from ethskills.com on 2026-10-31 and pinned by `scripts/ethskills.sha256`; [`skills-import.md`](skills-import.md) records each one's source, fetch date and checksum. The ethskills root index, from ethblockdigger, lives in [`.claude/skills/ethskills/`](.claude/skills/ethskills/SKILL.md). `feedback` is not imported: it posts project notes to ethskills.com, which `CLAUDE.md` forbids.

By milestone:

- **M4:** `security`, `testing`, `gas`, `l2s`, `addresses`, `standards`.
- **M5:** `wallets`, `frontend-ux`, `frontend-playbook`.
- **Reviews:** `qa`, `audit`.

Treat their advice as input, not as rules for this project. For example, `ship` recommends deploying on Ethereum mainnet unless an L2's particular strength fits the app. For Jiro, that strength is Arbitrum, where ethblockdigger's contracts and entropy source already run.

## 13. Open decisions

| ID | Decision | Recommendation |
|---|---|---|
| D1 | Language of the core, and the platform | **Decided:** one Rust core for every target. **Platform: the browser** (owner, 2026-11-10); on phones, the same web client *(D16)*, scheduled as M3 on 2026-11-11 ([§9](#9-roadmap)). |
| D2 | Verification backend | **Agreed on 2026-10-28:** Stylus referee first and zkVM proofs as the fallback, verifying a run only when money depends on it ([§7.3](#73-verification-cost)). The zkVM framework is chosen for its tooling first, then for cost. **Part 1, the zkVM framework: Decided:** RISC Zero (owner, 2026-11-02; [plan](IMPLEMENTATION_PLAN.md) M1.12), version 3.1.0 (`risc0-build` 3.0.7) since [plan](IMPLEMENTATION_PLAN.md) M5.10, which replaced 3.0.6 after RISC Zero's Groth16 advisory of 2026-11-11 and the stop of its 3.0 verifier on 2026-11-19, guests built for RV32IM. RISC Zero and SP1 both pass the four tooling checks, so cycles and price decided ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#m112-the-choice)). Cycles are within 5% of each other: the heaviest level, `10-worst`, takes 29.6 million user cycles (30.9 million proving cycles) on RISC Zero and 31.2 million on SP1; a six-level run, 130.7 million (136.6 million proving) against 136.9 million. M1.17 priced a proof of that run at about 0.000011 ETH ($0.024) at the averages of RISC Zero's Boundless market, taking them for aggregated proofs; M4.8 found them to be raw Groth16 seals (1,370 of 1,376 fulfilled requests in a week), at a median of 0.0000184 ETH ($0.042) per run proof, 37% of the run fee ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#prover-network-price)). SP1's network asks 0.433 PROVE ($0.090) for a Groth16 proof. RISC Zero also wrapped a proof for onchain verification in the agents' container and on a 2-vCPU runner, where SP1 ran out of memory. **Part 2, the backend: Decided:** zk for testnet (owner, 2026-11-02, "Approve D2 = zk (Recommended)"; [plan](IMPLEMENTATION_PLAN.md) M4.9). Stylus activations stay paused on Arbitrum Sepolia and Arbitrum One (`activationGas` 2^64 − 1 at blocks 325,258,195 and 520,513,231 on 2026-11-02), and the Stylus gas gate failed: 11.6 million gas on `10-worst`, against 1 million. So testnet seasons settle through `ZkReferee`, with one Groth16 proof per verified run and no aggregation (owner, 2026-11-02, "No aggregation (Recommended)"): 227,591 gas to verify and 0.0000184 ETH to prove, or with settlement about 0.0000345 ETH per verified run at Arbitrum One's fees of 2026-11-02, 69% of its fee ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#d2-the-backend)). The Stylus gas optimization waits for activations to reopen. Switching backends later means opening a new season with the other referee ([§8.4](#84-season-scoring)). |
| D3 | Player movement on claimed cells | **Decided:** rail only, as in *Qix* and *Volfied*, which keeps minions dangerous. |
| D4 | Trail rules | **Decided:** the own trail blocks movement (*Qix*) rather than killing (*Xonix*); no fuse in v1. |
| D5 | Level defaults, and running out of lives | **Decided:** 3 lives, 2,700 ticks and a 75% target, adjustable per level. Running out of lives scores zero. Until rules version 6 this gave Commit its purpose; without it, the zero stays (owner, 2026-11-29: "Remove X and keep the zero"). |
| D6 | Shield (B) | **Removed** in rules version 3 (owner, 2026-11-27: "let's remove the shield and simplify the game play, less button to press is better"; [plan](IMPLEMENTATION_PLAN.md) M5.12). **Replaced:** one charge per level, which B held spent on a hit, B also slowing the player to one cell every second tick (M0). |
| D7 | Minion patrol rule, and minions stranded by a capture | **Decided:** approved in M1.14 on 2026-10-29, under the owner's standing instruction of that day to proceed, and built in M1.15 (`RULES_VERSION` 2). The right-hand rule, with an orientation step that faces open field on the right or behind the right ([§4.7](#47-minions)). The patrol then traces the field's boundary and covers the rail (PIN-14); once two bosses are separated under the floor of rules version 5, it traces the boundary of the one region it faces ([§4.8](#48-capture), plan M5.20). M1.7 measured the earlier orientation step, which trapped a minion on about 1.2 % of boards (131 of 10,000; 1,213 of 100,000); this rule traps none on the same boards. Stranded minions are destroyed, and respawn when their countdown of R, which counts the tick of destruction, reaches zero: at tick t + R − 1 ([§4.7](#47-minions), PIN-17). |
| D8 | Key mapping | **Decided:** Key0–3 = A, B, X, Y. Y stays unused: a pause button would give human players free thinking time in paid modes. A and B are unused since rules version 3, which made the fast cut always on while cutting and removed the shield *(D6)*; the commit (X), kept then (owner, 2026-11-27, "fast cut always on, keep X, bundle with the cap"; [plan](IMPLEMENTATION_PLAN.md) M5.12), is unused since rules version 6 (owner, 2026-11-29: "Remove X and keep the zero"; [plan](IMPLEMENTATION_PLAN.md) M5.24), so only the directions are controls. Players can rebind the keyboard keys ([§2](#2-platform)). |
| D9 | Boss size, and twin bosses | **Decided:** a square body of B × B cells, closer to *Volfied*, with B set per level ([§4.6](#46-boss)): B = 2 to 8, default 5. **Twin bosses** (owner, 2026-11-27; [plan](IMPLEMENTATION_PLAN.md) M5.18, rules version 4): a level may have a second boss, in level bytes v2 ([§5](#5-levels)). The two bounce off each other as if they hit a wall ("just make them rebound as if they hit a wall"). Rules version 4 cleared the level on any capture that separated them, its claim raised to at least the target. **Separation clears only once you've claimed enough** (owner, 2026-11-27; [plan](IMPLEMENTATION_PLAN.md) M5.20, rules version 5), superseding rules version 4's dividing wall: separated bosses clear the level, its claim raised to at least the target, only at a capture that leaves `claim_bp` at half the target or more, and under that floor both bosses' regions stay open. A blind straight opening cut split the bosses on 22 % to 57 % of seeds on every layout M5.19 measured, so separation must be a finisher, not an opener ([§4.6](#46-boss), [§4.8](#48-capture)). Levels 10, 13, 15 and 16 get twin bosses in M5.19. |
| D10 | Challenge payout | **Decided** (owner, 2026-11-27, "Let's follow all your recommendations for the 9 items"; [plan](IMPLEMENTATION_PLAN.md) M5.14): the v1 payout. Every paid game earns a ticket, w = min(claim, target) / target, or 0 when the lives ran out, and the season's pot is shared among all its paid games by the bot-neutral pot: prize = f × [(1 − r) + s × (w − w̄)], with s = min((1 − r) / w̄, r / (1 − w̄)) ([§8.4](#84-season-scoring)). No game earns more than its fee, so a bot gains nothing by playing perfectly. Every scoring run is settled ([§7.3](#73-verification-cost)), and nothing rolls over. M5.15 implements it, from generation 3. **Replaced:** the best settled run per season, paid pro rata by score among qualified players (owner, 2026-10-28), with ties to fewer ticks and qualification by `minClears` (M0.7). Under it, harder levels paid a bot more, and one wallet per run made every run count anyway. |
| D11 | Superchallenge design | **Deferred** with the mode, see [`TODO.md`](TODO.md) |
| D12 | Chain, currency, season length | **Decided:** native ETH on Arbitrum One (Arbitrum Sepolia for testnet), reusing what is reusable from ethblockdigger's contracts; a Challenge run costs 0.00005 ETH ([§8](#8-game-modes-and-economy)), **replaced** (owner, 2026-11-27) by a fee in ETH of about 0.30 USD a run, 0.05 USD a game, set at each open from the ETH price; 14-day seasons on testnet (apart from a 1-day rehearsal season), likely on mainnet too, **replaced** on testnet (owner, 2026-11-29: "regarding adjusting and iterating after test 1, We should have 72h long testnet seasons and 24h breaks between seasons on testnet while we adjust and take the feedback we ve received") by 72-hour seasons from `testnet-1` on, each followed by a 24 h break, its settlement grace, before the next opens, while the levels and parameters are adjusted from testers' feedback. The mainnet season length is open again. |
| D13 | Names | **Decided:** Jiro-ikusu (ジロイクス, see [`name.md`](name.md)). Keep *Volfied* and *Qix*, which are Taito titles, out of product and contract names: the draft's `VolfiedVerifier` becomes `Referee`. Crates: `jiro-core`, `jiro-shell`, `jiro-tools`, `jiro-wasm`, `jiro-referee-stylus`. Contracts: `IReferee`, `Referee`, `ZkReferee`, `Challenge`, `Season`. |
| D14 | Seed space | **Decided** (owner, 2026-10-29): the level seed keeps driving the boss through the level, so that no two runs share a game and inputs can be neither copied from another run nor precomputed ([§7.4](#74-bots)). [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) M1.18 wrote the rule, seeded deflections ([§4.6](#46-boss), R4.6-6 to R4.6-12; [§6.4](#64-seeds-and-commitments)): a stateless draw from level seed bytes 5 to 8 and the tick turns the boss a quarter turn on 1 move in 32. A second boss *(D9)* has its own start and key from seed bytes it alone uses (§6.4), and two runs still part: the divergence argument holds for two bodies that deflect each other (R4.6-16). |
| D15 | Device scope | **Withdrawn** (owner, 2026-11-10): the game plays in the browser, and a phone version comes later *(D1)*. |
| D16 | Phone version: platform, order and scope | **Decided** (owner, 2026-11-11, when scheduling M3): on phones, the game is the same web client on the same wasm core, touch-first and installable for Training. Challenge is played in a wallet app's own browser; a connector for other browsers comes only if Challenge outside wallet browsers is wanted later. The service worker, for offline Training, comes last and is optional. No store build exists while paid runs exist, and there is no native client. [`docs/PHONE.md`](docs/PHONE.md) specifies it, and records the owner's answers to its decisions. |
| D17 | Paid levels | **Decided** (owner, 2026-11-27): Challenge seasons draw from copies of the 16 levels with 3 more lives and a target of 5,000 bp, tuned toward a measured people's average ticket of 0.80 to 0.85; the 16 levels stay as they are for Training and records ([§8.2](#82-challenge-paid-runs)). On them the bot edge ρ of the scripted players is 1.007 to 1.223, against 1.405 to 2.089 on the 16 levels (rules version 2), and 1.020 to 1.111 against 1.525 to 1.991 on rules version 5, with the twin-boss levels (M5.16, which builds the copies into `levels/paid/`). |
| D18 | Weights | **Decided** (owner, 2026-11-27): equal, 10,000 bp in every slot. Tickets ignore weights, and weights that normalize difficulty would pay bots most ([§8.4](#84-season-scoring)). |
| D19 | Rake | **Decided** (owner, 2026-11-27): 20 %, `rakeBp` 2,000, the cap of [§8.4](#84-season-scoring). |
| D20 | Who pays for proving and settling | **Decided** (owner, 2026-11-27): the operator spends at most 80 % of each run's rake on proving and settling it, retries and fees included; a costlier run is proven when someone posts a bounty, which M5.13 designs and enforces before mainnet. On testnet-1 the operator settles every scoring run whatever it costs. The house's spending on a run stays at or below that run's rake, so the house cannot lose on play ([§8.4](#84-season-scoring)). |
| D21 | Retiring levels | **Decided** (owner, 2026-11-27): between seasons, a person decides from the replays of every committed journal; a level is replaced, never removed, and at most one new level comes each season ([§8.4](#84-season-scoring)). No automatic rule: bots move every level's statistics alike, and throwing games steers any rule that acts alone. |
| D22 | House bot | **Decided** (owner, 2026-11-27): only in unpaid seasons, from a published address ([§7.4](#74-bots)). |
| D23 | Gas refund from the pot | **Decided** (owner, 2026-11-27): none in v1; settlement gas is the settler's, and the operator's comes out of the rake *(D20)*. A refund would cost people about 6 points of their return (estimate). |
| D24 | Season history reads | **Decided** (owner, 2026-11-30, the day testnet-1 opened: "yes, go ahead with the indexer, I guess this will be useful for the posttestnet version too", and "redirect the RPC work to a Cloudflare-hosted copy of the season's history (an indexer), with the chain kept as the referee"; [plan](IMPLEMENTATION_PLAN.md) M5.28). The season's history, its `Season` and `Challenge` events and the commit transactions that carry the journals, is read from a season index on Cloudflare, a Worker that copies it into D1, instead of scanning the chain's logs on every page load and every settlement pass. **Replaced:** plan M5.3's leaderboard without an indexer. The index is a cache, never the referee: the season page checks its totals of games and tickets against `Season` and falls back to the chain scan on any mismatch or a stale index; prizes and claims are read from the contracts; a journal from the index counts only if it matches the run's onchain commitment; and the operator's final settlement pass scans the chain ([`docs/INDEXER.md`](docs/INDEXER.md)). It is the base of the mainnet read side. |

M0.7 also closed five contract decisions of the plan ([`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) §11):

- **P4,** the verifier interface ([§7.3](#73-verification-cost));
- **P5,** the journals published in the commit's calldata ([§7.2](#72-run-flow));
- **P6,** the commit slack as a season parameter, `commitSlack` ([§8.4](#84-season-scoring)), whose testnet value comes later;
- **P16,** one settlement transaction per run, with a per-level fallback ([§7.3](#73-verification-cost));
- **P17,** the draw check by slot, with the draw computed only by the core ([§8.2](#82-challenge-paid-runs)).

## Repository files

- [`skills-import.md`](skills-import.md): the ethskills import, with each skill's source, fetch date and checksum.
- [`TODO.md`](TODO.md): deferred work, starting with Superchallenge mode.
- [`name.md`](name.md): the name in Japanese and Chinese.
- [`docs/STYLE_GUIDE.md`](docs/STYLE_GUIDE.md): the style guide, with the name in three scripts, colors, type, logo, banner and icons, and the rules for using them.
- [`brand/`](brand/): the identity's text sources and `build.mjs`, which builds the logo, banner and icons into `web/public/`.
- [`docs/verification-review/`](docs/verification-review/README.md): the review of 2026-11-10 of how level completion is verified, with the proof-bounty design it proposes and its working notes. It records proposals and the owner's decisions; it sets no rule.
- [`docs/TESTNET-1-REPORT.md`](docs/TESTNET-1-REPORT.md): testnet-1's report: its runs, their settlement and cost, the paid levels' statistics from people's games, the incidents and the claims.
- [`docs/POSTMORTEM.md`](docs/POSTMORTEM.md): the project's post-mortem, from the first commit to testnet-1's close: each pull request and the design choice it made, the choices that shaped the game, and the first live playtest.
- [`docs/refactor-review/`](docs/refactor-review/README.md): the code refactoring and optimisation review of 2026-12-02, with the measurements of verification cost it rests on, its findings and its working notes. It records proposals; it sets no rule.
- [`docs/keeper-design/`](docs/keeper-design/README.md): the design of 2026-12-04 for contract generation 5, in which a keeper reveals each run and sends the commit the player signs, so that the purchase is the player's only transaction. It records proposals and the decisions left to the owner; it sets no rule.
- [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md): the work breakdown of milestones M0 to M5.
- [`docs/PHONE.md`](docs/PHONE.md): the phone version's specification (M3, D16), whose work items are in the plan's §8.
- [`docs/INDEXER.md`](docs/INDEXER.md): the season index (D24), a Cloudflare copy of the season's history, and why it is a cache, never the referee.
- [`CLAUDE.md`](CLAUDE.md): the project instructions every agent session loads.
- [`.claude/AGENTS_COMETH.md`](.claude/AGENTS_COMETH.md): Cometh's code philosophy, imported by `CLAUDE.md`.
- [`LICENSE`](LICENSE): MIT.
