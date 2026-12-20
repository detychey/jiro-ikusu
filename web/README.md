# web

The browser game (README §3, plan M2.1): the core compiled to wasm (`web/wasm`, plan M1.11),
driven by a plain-canvas TypeScript shell.

## Stack (plan P8)

Vite and TypeScript with a plain canvas, vitest and ESLint, no UI framework. Versions are pinned
in `package.json`, with `package-lock.json`. TypeScript stays on 6.0, the newest release that
typescript-eslint supports. M2.2 adds one Playwright smoke test, and M5.1 adds ethers v6, the
version `scripts/contracts/` pins, for the Challenge page alone. M5.2 adds fake-indexeddb, a
development dependency only: the tests and the Challenge end-to-end run put the run store on
IndexedDB in memory, as Node has no IndexedDB.

## Run it

```bash
bash web/wasm/build-wasm.sh          # target/wasm32-unknown-unknown/release/jiro_wasm.wasm
npm --prefix web ci
npm --prefix web run dev             # http://localhost:5173
npm --prefix web run build           # web/dist, a static site
npm --prefix web run build -- --mode preview-pages   # with the preview pages, below
npm --prefix web run e2e -- --project=chromium --project=chromium-phone   # on web/dist
```

Training, `training.html`, takes optional query parameters:

- `level`: a level name from the picker, `paid/` before the name for a Challenge level (`paid/10-maze`);
- `nonce`: a 32-byte run nonce in hex (by default each Training run draws a random one);
- `autoplay`: start at once, without pressing Play or waiting for the first direction;
- `hex`: a level's bytes in hex, played as "Edited level" (the level editor's Play button sets it), with a "Back to the editor" link to `editor.html#hex=…`, the same level.

The canvas exposes `data-state-hash`, `data-ticks-used` and, once the level has ended,
`data-end-reason`, for the smoke test.

## Pages and style

The pages wear the visual identity of [`docs/STYLE_GUIDE.md`](../docs/STYLE_GUIDE.md), written
by hand into each page and `src/style.css`, which holds the guide's tokens and components (§8);
`brand/src/palette.txt` owns their colors. Each page opens with the header bar: the wordmark,
linked to the root, and the nav of the seven pages, the page's own link marked current. The page's
intro follows, a region labeled by its `h1`; on Training that `h1` is the banner, its text the
name in three scripts. The field is sized to the viewport, so the banner never costs it a scale
step, and Play scrolls the field to the top. Each page's head carries the guide's meta tags, Open
Graph and Twitter card included, the link to `public/site.webmanifest`, and the preload of Jiro
Pixel 12, the UI's pixel face, which `public/fonts/` serves with its license (`brand/README.md`
builds it). The build uses relative URLs (`base: "./"`), so it serves at the root in tests and
previews, and under `/archive/` on jiro-ikusu.win, where `scripts/deploy/deploy.sh` places it
below `scripts/deploy/root/`, the post-mortem's page. That folder's `_redirects` sends the game's
old URLs, and those of the `/wipui` preview, to the archive (Cloudflare Pages).
`test/pages.test.ts` checks the pages' header bar, head tags and banner, and the smoke test that
the root loads its font and that Play scrolls the field to the top.

The root, `index.html`, is the Challenge page, and Training is `training.html` (plan M5.22): the
site lands on Challenge with no redirect, and Training keeps its own description and makes no
network call. `public/challenge.html`, the Challenge page's old URL, is a page with no style that
replaces itself with the root, keeping the query (`?network=`) and the hash, or, with no script,
refreshes to `/`. `e2e/landing.spec.ts` checks the root's links to Training and About and the
forward from the old URL.

## Training

The game page is Training, `training.html` (README §8.1): free, with no wallet, and no network call once the
engine and the levels have loaded. Each attempt draws a random run nonce, as README §6.3 allows
in Training. The picker lists the 16 Training levels, then their paid copies, the "Challenge
levels (50 % target, +3 lives)" that the season draws (plan M5.34), then the other levels: the
open field, walls and minions, and the editor's level; a level file goes under "More". A level
from any source, a file or the editor included, is scored when it is one of the 32, and plays
unscored otherwise.

The page shows the chosen level's starting field and its card (target, lives, time, bosses,
minions and best), and marks the cleared levels in the picker. On the first visit a "How to play"
card covers the field until it is dismissed, remembered in localStorage; the Controls panel opens
it again. Play loads the level and waits for the first direction, a bound key or the stick,
before tick 0; during a level it reads Restart. The HUD shows the cues of
`docs/STYLE_GUIDE.md` §8, and the end screen the title, the claim and the time, the score or the
ticket, the next level to play or Try again, and under Details the state hash and the journal.

An attempt on one of the 16 levels scores as a season scores it (README §8.4): the core replays
the attempt's journal with the level's weight from `seasons/calibration-2.json` and gives its
`level_score`. The page refuses to start when its 16 levels are not that file's, under the
engine's rules version. Each level's best score stays in localStorage, under the rules version,
the level id and the weight it was made with, so a best counts only under the scoring it was
made with. Each new score is compared with the bests stored by every tab, not only this one's.
Without storage the page still plays, and keeps the bests for the page only. An attempt on a
Challenge level earns the ticket of README §8.4, which settlement would pay: the core replays it
with the weight of `seasons/testnet-1.json`, the season's file, and the page keeps the best ticket
apart from any level score. After each attempt the end screen offers the journal, which the replay
viewer replays.

## Replay viewer

`replay.html` (plan M2.3) watches and audits a journal: load a journal, from a file such as
Training's download or from hex, or a game vector with its `.trace` file, under "Advanced". A
journal alone is enough for a level the site ships: its header names the level by id (README §6.3),
which the viewer finds among Training's levels. One of the 16 replays with the weight Training
scores it with, a test level at 10,000 bp, its claim as its score. For another level, give it from
a file or from hex; a weight given replaces the level's. Choosing one source clears the others, so
the page never replays an input left over from earlier. The core replays them as the referee does
and gives the Outcome; a journal the core rejects shows its error code.

Once a recording loads, the sources collapse to one line ("Run 2 · level 1 of 6 · Change") and
a transport bar sits under the field (plan M5.35): Play and Pause, Step back and Step, speeds of
0.5× to 8×, and a slider labelled in seconds and ticks. Keys: Space plays or pauses, ← and → step a
tick, a second with Shift, and Home and End go to the ends. A step back or a seek plays the journal
again from tick 0, which takes a few milliseconds. The HUD shows the claim, the lives and the time,
with Training's capture effects, which start again from the tick a seek lands on; the Outcome
opens under "Result" at the end, or on demand; and "State hash and inputs" gives each tick's state
hash and inputs, and a vector's trace compared tick for tick, with the first tick that differs.

A committed Challenge run loads by its run id (plan M5.3): the viewer reads the run's journals
from its commit transaction (README §7.2, P5) through the public RPC of the network
`?network=<name>` names, Arbitrum Sepolia by default, with no wallet (`src/chain/calldata.ts`).
The transaction is the one whose `RunCommitted` log names the run, among the blocks of its
`committedAt`. A direct call's input is the `commitRun` call; a smart-account wallet embeds the
call in its own, where the viewer finds it by its selector and run id; otherwise it looks in the
transaction's `debug_traceTransaction` trace, or says the run needs an RPC that serves traces.
The journals are kept only if their run commitment is the one `Challenge` stored. The run's
levels come from its draw, and its weights from its season; the viewer replays the level chosen,
from its six level buttons, which load directly, or from a link: `replay.html?run=2&level=1`
loads at once, and the address follows the level shown. A panel says what the referee saw: the six
journals hash to the run's commitment on `Challenge`, the commit transaction on the explorer, and
the level's name and draw slot, the rules version and the game's ticket (README §8.4).

## Level editor

`editor.html` (plan M2.5) edits a level: paint obstacles, place up to 3 minion spawns, which take
their slots in row-major order as a level source gives them (README §5), and set the boss body
size, its spawn rectangle and the other fields. An imported level gets its spawns numbered the
same way, and the page says so when that changes its bytes; a level with two minions on one
cell, which no source writes, is not imported. The editor has no format of its own: jiro-wasm's
`decode_level` and `encode_level` run the core's level codec on the editor's model, so a level
drawn here has the same bytes and `level_id` as its source compiled by the level tool. After
every change the core validates the bytes and shows the first rule they break, with its code.
It imports and exports `.bin` files and hex, and Play opens the game on the edited level.

Plan M5.35: a broken rule is said plainly, with what fixes it ("The field is cut in two: open a gap
in the wall."), the core's code in its title, and its culprit marked on the field: the regions a
wall cuts off shaded in white, or a boss's spawn area, a minion spawn or the player's start
ringed in it. A first minion gets a move period of 2 and a respawn delay of 60, those of 05
Comb, and the last one removed sets both back to 0, as rules 30 and 31 ask. The level lives in the
page's address, `editor.html#hex=…`, after every change, so that a reload, or Back from Training
after Play, finds it again. Edits undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y), a stroke or a
drag at a time; "Start from" loads one of the 16 levels; "Move a boss's spawn area" drags it on the
field, its body kept off the border; New, Start from and an import ask first once the level is
edited. A legend names the field's colors, and on a touch screen the page says it is best on a
desktop.

## Challenge

`index.html`, the root (plans M5.1, M5.2, M5.7 and M5.22), is where Challenge runs (README §8.2) are played.
It is also the site's landing page (plan M5.32): with no wallet, it reads the newest season through
the page's own RPC and shows it in a card, "Season 1 · open · 2 d 22 h left · a run: 0.000176 test
ETH plus gas, 6 levels · the pot so far: …", draws a paid level's starting field on the canvas,
and, on a testnet, a band under the header says that its ETH has no value. It looks for a wallet,
`window.ethereum` or one that answers EIP-6963's request within 300 ms (`detectWallet`,
`src/pages/landing.ts`): without one, its actions are "Play Training free" and "Get a wallet
(MetaMask) ↗", with no error; with one, Connect. A wallet the page was connected to before
reconnects without a prompt (`sharedConnection`, `eth_accounts`), and, before any wallet answers,
the page shows the unfinished runs this browser holds, as "Run 12 is in progress (level 2 of 6).
Its clock is running."

The page connects the player's injected wallet (EIP-1193), and when the
wallet is on another network it offers a switch, adding the network to the wallet if the wallet
does not know it. On the right network it shows the account's ETH balance and, on Arbitrum
Sepolia, a link to Arbitrum's list of faucets. Test ETH has no market price, so no fiat value is
shown.

When the balance cannot pay one run (plan M5.26), the page shows a funding panel under the wallet:
the amount a run needs, the run fee of the newest season (or, before the first opens, of the season
file that awaits its open) plus the gas of its three transactions at the network's `eth_gasPrice`,
and the faucets of `src/chain/faucets.ts`, each with what it requires and gives, then a link to ask
the team. The gas is `RUN_GAS` (`src/chain/funding.ts`): generation 3's `startRun` of a contract's
first run, 211,038, `revealRun`, 63,294, and `commitRun` of six full journals, 1,940,060, plus their
calldata at 33 L1 gas a byte (docs/DEPLOYMENT.md §9), 3,853,700 gas, priced at twice the gas price.
"I've got funds", and a change of account or network, check the balance again. A network with no
faucets, a mainnet or the local chain, never shows the panel. `e2e/funding.spec.ts` connects a
stubbed wallet at 0 ETH and with enough for a run. The footer lists the contract addresses of the deployment, linked to the explorer, and
the git sha the site was built from.

Once the wallet is on the right network, the page shows the newest season: its run fee, its
players' pot so far (the fees less the rake), its games and average ticket, and its parameters.
Before the first season opens, or once the newest has ended, it says so, as "Season 1 ended on Thu
3 Dec, 18:01 UTC. No season accepts runs now.", with Buy disabled; a failure to read the season is
shown under it, and neither stops the runs from resuming (plan M5.31). It
refuses to buy a run unless the engine's rules version is the season's `rulesVersion` and the 16
shipped levels are the season's `levelIds`, slot by slot (`src/run/season.ts`); a run bought
anyway would never settle. Buy pays into the season shown: if another season, or another fee,
accepts runs by then, the page shows it and asks to buy again. Buy reads "Buy a run · 0.000176
ETH", or, disabled while the wallet cannot pay a run, "Buy a run (needs ≈ 0.0003301 test ETH)",
and "How a run works" under it names the three confirmations, the six levels and the keys. Then a
run goes, without a pause, from `startRun` with that season's number and fee, through the wait for
its entropy block, polling `isRevealable` every second, to `revealRun` at once, a 3-s "Get ready"
on the field (decision 11: it uses 3 s of the commit slack), the six drawn levels in mode 1 with a
3 s transition between them, and one `commitRun` with the six journals as soon as the sixth level
ends (README §7.2).

During a purchase and a run (plan M5.32), the page shows only the run panel and the field, the
panel beside the field on a desktop and above it on a phone, scrolled to the top at each level's
start: the step ("Step 2 of 3 · Confirm the reveal (gas only)…", "Level 3 of 6 · 12 · Ring", `levelTitle`), the
run clock, the HUD and "End the run early". The run clock (`RunClockLine`, `src/pages/runView.ts`)
counts down every second on the page's clock, which the run flow sets on chain time
(`RunClock`, `src/run/flow.ts`): to the entropy block ("Drawing your levels: ~12 s"), to the end of
its read window, at the block time it measured ("Confirm the reveal within 0:52"), to the run's
on-time deadline as if committed now ("Time to spare 1:44"), and to its deadline at the commit
("Confirm the commit within 1:52"); past an on-time deadline it reads "Late: this run earns no
tickets", and it turns red under 30 s. A level's end shows on the field, Training's end overlay:
its title, its claim and ticket ("Claim 40.0 % of 50 % · ticket 0.80", or "Your last life was
lost, so this level scores 0."), and a countdown naming the next level, "Level 3 of 6 · 12 · Ring ·
3 · 2 · 1". Before committing a run already late, the page asks whether to commit it anyway, to
publish its games, or skip it. The results list each level, "Level 1 · 03 · Heavy", with "Cleared ·
52.3 % of 50 % · ticket 1.00" and a link to its replay, then the run's tickets, "Tickets 4.62 of
6", or 0 when committed late, when the season settles and pays, and the score, small. A failed step
says what happened and what to do in the run panel, with one action, "Reveal run 2 now" or "Commit
run 4 now", and the raw error under "Technical details"; the page never prompts again by itself for
a step the player cancelled, and asks before buying another run while one can still be saved.

"End the run early" closes the level in play and every unplayed level: no input
ends a level since rules version 6, so each plays on with no control held until it ends, and
usually runs out of lives (README §7.2). So its first click only asks for a second, within 4 s,
its label saying so while the game runs on: "Click again to end run 7: the level in play and the
levels left play on without you and usually score 0" (`SecondClick` in `src/pages/guards.ts`). A
hidden tab gets a warning, in its title and on the page, as browsers throttle the timers of hidden
tabs.

Challenge has no touch input yet (M3.18 is set aside). On a device whose pointers are all coarse,
`(pointer: coarse)` without `(any-pointer: fine)`, as a phone in a wallet's browser, the page
shows in place of Buy that Challenge runs need a keyboard for now, with a link to Training, which
has touch controls, and "I have a keyboard connected", after which a key bound to a control brings
Buy back (`KeyboardGate` in `src/pages/guards.ts`). `e2e/challenge.spec.ts` checks it in
`chromium-phone`, and Buy elsewhere, on the stubbed chain of `e2e/chain-stub.ts`.

The page reads the chain through the network's public RPC, each request given 8 s and a receipt
polled every second (`readOnlyProvider`, `src/chain/networks.ts`), and the wallet only signs and
sends (`playerRunner`, `src/chain/contracts.ts`): it is sent each transaction with its gas limit,
estimated on the page's RPC plus half (`gasLimitOf`: on Arbitrum the calldata's Ethereum cost follows
Ethereum's gas price, and Arbitrum charges only the gas used), answers its hash, and the page follows the transaction on its own
RPC, which `wait()` reads too. Every read and gas estimate of the run flow is retried through the
RPC's failures (`isRpcFailure` in `src/chain/retry.ts`: a call or estimate with no revert data,
which is what ethers makes of any JSON-RPC error there, a server error, a timeout, an error ethers
cannot place, a network error but for a change of network, and a fetch with no answer), after 0.5,
1 and 2 s, then every 4 s, until the step's deadline: the reveal window for the reveal, `commitRun`'s
bound for the play and the commit, and 60 s where nothing onchain bounds the step; meanwhile the
run's status reads "The network is not answering, retrying…". A revert, the chain's answer, is
never retried, nor a prompt the player rejected. Before each prompt, the purchase, the reveal and
the commit, the page asks the wallet its `eth_chainId` and sends nothing to a wallet on another
chain: it says "Switch to Arbitrum Sepolia to commit run 7" and shows the wallet panel's switch.
An error the wallet throws while it sends, when it is its own node failing to answer (MetaMask's
-32603 "Internal JSON-RPC error", or its node's timeout, which ethers makes an `UNKNOWN_ERROR` as it
would the page's RPC failing), becomes a `WalletSendFailure` (`walletSendFailureOf` in
`src/chain/retry.ts`), which the reads never retry and which is never a rejection (4001) nor a
transaction the page's RPC has not shown (`TransactionUnseen`) (plan M5.37). After one at the
reveal or the commit, the page says "Your wallet could not send the reveal (its network did not
answer). Asking your wallet again…" and opens the prompt again after 1, 2, then 3 s
(`sendWithReprompts`), while the reveal window lasts, or the commit's on-time deadline, or
`commitRun`'s bound for a run already late; before each, it reads the run onchain, and goes on
without a prompt if an earlier send landed after all. Once they run out it says "Your wallet's
network kept failing to send the reveal. In your wallet, set Arbitrum Sepolia's RPC to
https://arbitrum-sepolia-rpc.publicnode.com, then try again within the time shown." (the
network's backup RPC, or else its public RPC: `walletRpcOf` in `src/run/failure.ts`), with "Reveal
run N now" as before. A payment is never prompted again: the page looks for it as below, and says
that the wallet's network failed to send it when it finds none. A failed step says plainly what happened and what to do next, with the raw error under a closed
"Technical details" (`src/run/failure.ts`, `showError` in `src/page.ts`).

Every step is written to IndexedDB first (`src/run/store.ts`), and the level in play, its events
and its tick count, every second, at its start and at its end. A purchase is stored just before
the wallet's payment prompt, with the latest block and, once the page's RPC shows it, its
transaction, in a database of its own, `jiro-ikusu-purchases`, so that the runs' database keeps
its version. If the prompt or what follows fails, but for the player's rejection, the page says
"Checking whether your payment went through…" and looks for the player's `RunStarted` in that
season from that block (`eventLogs`, in calls of `logChunkBlocksOf` blocks): it adopts the run,
"Payment found: run 7 is yours.", and goes on to its reveal, or, once 64 blocks have passed without
it, says "No payment found: nothing was paid.". When the wallet connects, Buy reads "Checking for
unfinished runs…" and stays disabled while the page checks the purchases a reload left pending,
stores forfeited, and names, the account's runs of the newest run's season that were bought but
not revealed before their read window lapsed ("Run 7 was bought but not revealed within about a
minute: it is forfeited, and its fee stays in the pot."), reading the season's runs 20 at a time,
and resumes every run of the account that it holds and that is neither committed nor
forfeited, oldest first, with the account's unrevealed runs whose entropy block is still
readable that the chain holds and the store lacks, as after a reload while `startRun` confirmed.
The season's end stops none of this: a run bought before it can still be revealed and committed
(README §7.2). It reads the chain for a reveal or a commit whose receipt the reload lost, closes
the interrupted level as README §7.2 specifies, by replaying the stored events through tick c − 1
and appending mask 0 at tick c unless the level ended by then or no control was held, and resumes
at the next level. The chain's latest block, not the page's clock, decides that `commitRun`'s bound has
passed; a commit onchain of other journals forfeits the run in this browser. One run plays at a
time in a tab, and a Web Lock per run keeps a second tab from playing it: that tab says the run
is open in another tab. After the commit the page shows the six Outcomes, as the core replays
them with the season's weights, and offers the run file of `docs/VERIFICATION.md`. The season page settles
the player's scoring runs, below.

The page plays on Arbitrum Sepolia, or on the network `?network=<name>` names: `local` is the
anvil chain of `scripts/contracts/localnet.mjs --up`, on port 8545, where nothing advances
MockArbSys's block number: advance it past the run's entropy block with `cast send <ArbSys>
"setBlockNumber(uint256)" <n> --unlocked --from <account 0>`. It reads the newest
generation of `deployments/<network>.json` (deployments/README.md), as the repository held it
when the site was built; without that record it says so and does not connect.

Training, the replay viewer and the level editor stay wallet-free (README §8.1): a test follows
their imports and fails if Training or the editor reach `src/chain/` or ethers, or if the replay
viewer, which reads the chain through a public RPC, reaches the wallet.

## Season

`season.html` (plans M5.3, M5.15) shows a season (README §8.4), the newest by default or the one
`?season=<n>` names, on the network `?network=<name>` names: its parameters and players' pot, its
end with a countdown, then the countdown to the end of its settlement, and its players with their
games, tickets and prizes. Reads go through the network's public RPC, so the page needs no wallet to show
the season; closing, claiming and settling go through the player's wallet, switched to the
network if needed.

- **Players,** from the season index first (`src/chain/seasonIndex.ts`, plan M5.28,
  [`docs/INDEXER.md`](../docs/INDEXER.md)): the Worker of `indexer/` keeps the season's events in
  D1, and the page takes each player's runs and claims from `/api/index/seasons/<Season>/<n>` when
  the index trails the chain by at most 300 s and its six games per run and its tickets equal
  `Season`'s at the index's head block; each player's games, tickets and prize still come from
  `Season`. Otherwise, or on a network without an index, it reads the chain as before
  (`src/chain/players.ts`): `Challenge`'s `RunStarted`, for the players and the runs each bought,
  and `Season`'s `Claimed`, read with `eth_getLogs` in chunks of 10,000 blocks from the season's
  first block: the block of its open where the deployment record holds it (`openBlocks`, plan
  M5.27), otherwise found by binary search on block timestamps (`src/chain/logs.ts`), checked the
  same way, or the page says the RPC left out logs. The line under the table says which source it
  used, and why it passed over the index. The index answers only same-origin requests from
  `https://jiro-ikusu.win` and the operator's token, rate-limited per address (`indexer/access.ts`,
  plan M5.30): a preview or a local build gets 403, or no answer, and reads the chain. There is no
  ranking: players are listed by prize.
- **Prizes and claims:** each player's prize of the bot-neutral pot, `Season.prizeOf`, which is
  what `claim` pays once the season has closed, and before that what it would pay if the season
  closed now.
- **Close:** once the settlement of the oldest season not yet closed has ended (end + grace), the
  page offers `closeSeason`, which anyone may call.
- **Settlement** (`src/pages/settle.ts`): the player's scoring runs of the season among the
  committed runs this browser holds, replayed by the core: on time by the contract's deadline,
  with a ticket above 0 (`src/run/score.ts`), cheapest first, by ticks. The deployment's backend
  decides who settles them. On Stylus, and on the local chain's MockReferee, the page does, each
  run in turn: one `settleRun`, or `settleLevel` for each level not yet
  settled when `settleRun` does not fit in one transaction (its gas estimate fails without revert
  data, as it does above Arbitrum's 32M of L2 gas per transaction), with its progress, up to three tries when
  the network fails, and reverts decoded. On zk the operator settles every scoring run from
  chain data (README §7.5, D2), as a proof takes hours and gigabytes that a browser does not have:
  the page says the player has nothing to send, shows the cutoff, the season's end plus grace from
  `Season.settlementEndOf`, and offers the run files to a player who proves their own, since
  `Challenge` takes a settlement from anyone.
- **The operator's settlement** (`src/chain/operator.ts`, `scripts/settle.mjs`, plan M5.5): every
  committed run of the season, rebuilt from its commit transaction as the replay viewer loads it,
  replayed with the season's weights, and every on-time scoring run, cheapest first, among the
  runs whose Outcomes `Challenge` accepts. `scripts/settle.mjs` settles each with one `settleRun`, signed by the operator's key, after checking it is still unsettled;
  on zk, outside the local chain, it first proves the run with `zk-host`, keeping the run file and
  its proof under `seasons/<label>/runs/`. `--export` writes the run files for a GPU machine that
  holds no key, and a run whose proof is there settles with no `zk-host`. `docs/SEASON_RUNBOOK.md`
  says when it runs.

## About

`about.html` (plan M5.21) explains the game and the rules a season pays by, in plain words for
players: the game, Training and Challenge, a Challenge run with its tickets, the v1 payout,
settlement and fairness, the zk proof and the season schedule (README §2, §4 to §8). The prose
states only numbers that `test/about.test.ts` checks against their owners: `core/src/consts.rs`,
the level bytes of `levels/` and `levels/paid/`, the contracts' constants and the README's
estimates. What a season sets is read on the page's network instead, through its public RPC: the
newest season's terms, or, before the first season opens, those of the season file that awaits its
open, the one of the network whose `referee` is still null (README §8.4), with what follows from
them, such as the fee per game f and the average prize (1 − r) × f, to 4 significant digits,
marked ≈ when rounded (`formatEthApprox` in `src/chain/wallet.ts`). On zk, the page also reads the
season's `ZkReferee`: the image id, rules version and verifier it pins, linked to the explorer and
Sourcify. `e2e/about.spec.ts` follows the nav's About link from Training and checks both reads
against a stubbed RPC.

## Feedback

`feedback.html` (plan M5.23) is a short form, linked from every page's header bar: a message, an
optional contact, and the page, season and run it is about. Challenge and Season point the header's
Feedback link at it with their season and run (`linkFeedback` in `src/page.ts`); otherwise the page
takes the referring page of the site. It checks the fields as the server does, with
`feedback/form.ts`, then posts them as JSON to `/api/feedback`.

That path is the route of the feedback Worker in `feedback/`, a Cloudflare Worker in front of the
Pages site on `jiro-ikusu.win` alone (Pages Functions cannot bind `send_email`). It takes a POST
from the site's own origin, at most 3 a minute per client address (the `RATE_LIMIT` binding,
approximate and per location), refuses a filled honeypot, unknown fields, control characters,
HTML and fields over their limits, and mails the feedback as plain text, with fixed headers, from
`feedback@jiro-ikusu.win` through Email Routing's `send_email` binding. The inbox is the Worker's
`FEEDBACK_TO` secret, which the owner sets in the Cloudflare dashboard: it is in no file, and no
answer names it. On the Workers Free plan the binding sends only to verified destination addresses,
at no cost. `scripts/deploy/deploy.sh` deploys the Worker on pushes to `main`; previews have no
Worker, so their form says the service runs on `jiro-ikusu.win` only. `test/feedback.test.ts`
covers the checks and the handler, and `e2e/feedback.spec.ts` the form, with the route stubbed.

## Preview pages

Two pages are built only for a pull request's preview (plan M3.12, `docs/PHONE.md` §9.3), by
`vite build --mode preview-pages`, which `pages.yml` runs on `pull_request`: `vite.config.ts` then
adds them to the inputs and ships the files of `vectors/format`, `vectors/game` and
`vectors/levels`, the kinds `src/vectors.mjs` lists, at `dist/vectors/`, listed by
`dist/vectors/index.json`. Production, and any other build, carries neither page nor any vector
file. Vite takes any mode without complaint, so `scripts/preview-files.mjs` checks what a build
holds: `pages.yml` fails a pull request's build without the pages and any other build with them,
and CI's web job checks its production build. The header bar does not link them: open `/vectors`
and `/probe` on the preview.

- **Vectors** (`vectors.html`) replays every vector the build ships through the wasm engine in the
  page, with the checks of `test/vectors.mjs`: both import `src/vectors.mjs`, plain JavaScript
  that Node runs as it is. A game vector's trace is compared through its keccak256, the vector's
  `traceKeccak`, and its `.trace` file is read only on a mismatch, to name the first tick that
  differs. The page shows, per kind, the vectors replayed and the mismatches, and lists each
  mismatch; a file it cannot read is one, and an `index.json` that lists another kind stops it.
- **Probe** (`probe.html`) measures what the phone version needs: a log of `visibilitychange`,
  `pagehide`, `pageshow`, `freeze`, `resume`, `blur`, `focus`, frame gaps above 1 s on either
  clock, and touches that start within 64 px of a side edge, for Android's back gesture, with both
  `performance.now()` and `Date.now()`, kept in IndexedDB, so the next load shows a kill or an app
  update. Each entry is also copied to localStorage at once, and the next load adds the entries
  IndexedDB lacks, as a page that goes away may not finish writing its last events there. Then the
  clock probe, which plays the open field's 2,700 ticks through `createLoop` with no
  control held, holding a screen wake lock, and at every frame, before `pump()`, counts the ticks
  due less the ticks run (A3 of `docs/PHONE.md` §10); the features of §9.3; and all of it as JSON,
  with a Copy button. Its viewport has `viewport-fit=cover`, under which iOS reports the safe-area
  insets.

The two pages link each other, and `src/probe.webmanifest`, a standalone app that opens `/probe`,
so that both can be opened from the Home Screen or as a WebAPK, the installed contexts of
`docs/PHONE.md` §9.5.

Playwright runs in three projects: `chromium`, desktop, the only one the smoke test runs in;
`chromium-phone`, a Pixel 7 with touch; and `webkit-iphone`, an iPhone 15 in WebKit, which only CI
installs. The vectors and probe specs run in all three, and skip on a build without the preview
pages. The touch spec runs in the two phone projects only, on every build, so `pages.yml` installs
WebKit on every run.

## Chain

`src/chain/` is the web app's link to the contracts. Its typed bindings, `src/chain/bindings/`,
are generated from the ABIs of `contracts/abi/` (plan M4.3), and CI checks them for drift:

```bash
node web/scripts/bindings.mjs        # after scripts/contracts/abi.sh changed contracts/abi/
```

The pages read a network through its public RPC, and Arbitrum Sepolia also through a backup,
PublicNode's `https://arbitrum-sepolia-rpc.publicnode.com` (plan M5.36; chain id, CORS for any
origin, batches and `eth_getLogs` over 10,000 blocks checked on 2026-12-01). `readOnlyProvider`
in `src/chain/networks.ts` returns a `FailoverProvider`, a `JsonRpcProvider` whose `_send` fails
over request by request, so every caller, `send` included, is unchanged. A request that fails on
the public RPC as the retries count it (`isRpcFailure`: no answer, a timeout or an HTTP error,
429 at once rather than after ethers' throttle), and the calls of an ethers batch that it answers
with a node's failure (`isNodeFailureAnswer` in `indexer/rpc.ts`, which the season index's Worker
shares: -32005, or -32603 naming a timeout or a rate) or not at all, go to the backup with the same payload; the other calls of the
batch keep the public RPC's answers. A revert, an error with revert data, is the chain's answer and
never fails over. After a failure the backup goes first for 60 s (`BACKUP_PREFERRED_MS`), then the
public RPC again. The backup is never in `rpcUrls`, which `wallet_addEthereumChain` sends a wallet.

`web/scripts/chain-smoke.mjs` runs the module on a local chain: it loads `src/chain/` through
Vite, connects a wallet backed by one of the node's unlocked accounts, finds the season accepting
runs, and calls `startRun` for it with its number and fee:

```bash
node scripts/contracts/localnet.mjs --up
node web/scripts/chain-smoke.mjs --rpc http://127.0.0.1:8545
```

`web/scripts/challenge-e2e.mjs` runs a Challenge run end to end on a local chain (plan M5.2), on a
fake clock that the wallet stamps on each transaction, the wallet only signing and sending as on the
page, with the inputs of `jiro-tools playtest`'s bots fed as keys, and reloads that rebuild the
page's objects on the same store and look for lost runs as Connect does. It checks that
the commitment is the core's `run_commitment` of the stored journals, that the commit's calldata
carries them, that each journal is its bot's or the closed one of README §7.2, that the run file
reproduces the six Outcomes, and that `settleRun`, against MockReferee set to them, finds the run
on time. `--reload-during-buy` reloads once the wallet sent `startRun`, before the page sees its
hash, and after the reload the page finds the payment; `--stale-season` lets the season end and
the next open after the page showed it, which `buyRun` refuses, and a `startRun` for it sent anyway
reverts; `--reload-after-season-end` buys a run a minute before its season's end and reloads it in
its second level after the end, when the page says the season ended and must still resume the run,
commit it on time and see it settle (plan M5.31). `--players <n>` plays a run from each of n
accounts, from account 2 on.

`--settle` (plans M5.3, M5.15) settles each player's scoring run through `src/pages/settle.ts` instead, the
second player's level by level, with `settleRun` held to a gas cap of 1: on the mock backend the
player settles it, and on the zk backend (`localnet.mjs --up --backend zk`, with `--backend zk`
here) the e2e checks the cutoff shown and that the exported run file reloads to the six Outcomes,
then `scripts/settle.mjs` settles every scoring run as the operator, from chain data: the runs
it settles must be the players' scoring runs, and each run file it rebuilds the one the dApp wrote. Each settled run then replays from its commit calldata to the
Outcomes the referee returned at its settlement's block. A run that MockForwarder, standing in for
a smart account, buys, reveals and commits loads from the call embedded in its transaction and
from the transaction's trace, and replays to the Outcomes of the journals it committed. Each
player's games, tickets and prize shown must equal `Season.tallyOf` and `Season.prizeOf`; then the
season's settlement ends, account 9 closes it, and each player's prize shown must equal what
`claim` pays. The season is then closed, so start a
new chain for further runs:

```bash
cargo build -p jiro-tools --locked                    # the bots, target/debug/jiro-tools (--tools)
node scripts/contracts/localnet.mjs --up
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --reload-at 3
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --reload-after-end out-of-lives
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --reload-after-end cleared
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --reload-during-buy
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --stale-season   # it opens a season
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --reload-after-season-end   # last: it ends a season

node scripts/contracts/localnet.mjs --up                                       # a fresh chain
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --players 2 --settle
node scripts/contracts/localnet.mjs --up --backend zk                          # after stopping it
node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --players 2 --settle --backend zk
```

## Controls

The defaults are the arrow keys for the four directions (README §2). Since rules version 3 there
is no A or B: the fast cut is always on while cutting, and the shield is removed. Since rules
version 6 there is no X, the commit. Where the browser reports the keyboard layout (the Keyboard
API, in Chromium browsers), the panel names each key as the keyboard prints it. Elsewhere it names
a letter or digit key by its QWERTY place, marks the names as QWERTY and says so, and names a key
the player presses as it printed. The Controls panel rebinds each control to any key and refuses a key
already bound to another control. Bindings are stored in the browser's localStorage when it is available. The journal
records controls, not keys, so a binding never changes a game's outcome (D8).

Each tick samples the controls once (README §6.1). A key pressed and released between two
samples still counts in the next one, so a quick tap is never lost. The keys and the touch
controls are input sources, `sample()` and `clear()`, and the tick samples their OR, each source
once: `session.ts` and `run/play.ts` take one source.

## Touch controls

On touchscreens, `(pointer: coarse)`, Training shows the touch controls of `docs/PHONE.md` §3 in
its play view (§4, plan M5.34): before Play the picker and Play come first, with no field, HUD or
stick; in play the compact HUD, the field in whole cells and the controls bar, whose whole width
takes the first touch, fill the screen. Challenge gets them in M3.18 (OD7). `src/touch.ts`
holds `TouchControls`, the touch input source: the floating stick, with the dead zone, the
conditional diagonal band and the follow radius, set by `docs/PHONE.md` §3.4; X, its COMMIT button
and `xHold` are gone since rules version 6 (plan M5.24). Taps shorter than a tick count once, as keys
do, and a cancelled pointer counts nothing. A press drops a pad's face, never
the pad, whose box takes the pointers. The layer is `aria-hidden`, out of the tab order, with
`touch-action: none`. The Controls panel turns it on, off or mirrored, stored per browser, and on
coarse pointers explains it in place of the keys, keeping the bindings table for a keyboard. Tests: `test/touch.test.ts`, on
synthetic pointer events (`test/fingers.ts`); `test/touch-journal.test.ts`, `open-field-capture`'s
journal and final hash by touch; and `e2e/touch.spec.ts`, in
the phone projects only.

## Layout

| File | Role |
|---|---|
| `src/core.ts` | Typed loader of the `jiro-wasm` exports |
| `src/loop.ts` | The 15 Hz tick clock: tick k is due at t0 + k × 1000 / 15 ms; late ticks run as soon as possible, none is skipped or run twice |
| `src/input.ts` | Controls, bindings, the held keys, and the input source that ORs several |
| `src/touch.ts` | The touch controls: the stick and X, their releases, the setting, and the page's wiring |
| `src/storage.ts` | Values kept in localStorage as JSON, with a fallback when storage is missing or refuses |
| `src/session.ts` | One level in play, in Training or Challenge mode: core, clock and input source on the single input path |
| `src/shipped.ts` | The levels the site ships: the 16 of `levels/*.bin`, by name in index order, with their calibration weights, their paid copies, Training's two test levels, and a level's title ("10 · Maze") |
| `src/render.ts` | The 240 × 240 field at an integer scale, redrawing only the changed cells |
| `src/pages/training.ts` | The game page, Training: level picker with the Challenge levels, starting field and level card, "How to play", start prompt, HUD, end screen, score or ticket and local bests, journal download, bindings and touch panel |
| `src/pages/replay.ts` | The replay viewer: the view of a replayed journal, the trace comparison, the transport bar and its keys, run links and the page |
| `src/pages/editor.ts` | The level editor: painting, fields, live validation said plainly with its culprit, undo and redo, the level in the URL, import, export and Play |
| `src/level.ts` | The editor's model of a level, its cells and fields, which the core encodes and decodes |
| `src/page.ts` | What the pages share: elements by id, loading the engine, the field's size, the HUD, error messages with their technical details, claims in percent |
| `src/journal.ts` | The level id a journal's header names, and the events of a journal the core has accepted |
| `src/pages/season.ts` | The season page: parameters, pot, countdown, players with their tickets and prizes, close, claim |
| `src/pages/settle.ts` | The player's scoring runs, and their settlement: in the browser, or by the operator on zk |
| `src/pages/challenge.ts` | The Challenge page: wallet, network switch, balance and faucet link, season view, Buy and the scan on Connect, the reconnect on load, the run with its field, run clock and results, run file, footer |
| `src/pages/runView.ts` | The Challenge page's run view: the run clock, the field's overlay and countdowns, the question in the run panel, the results |
| `src/pages/landing.ts` | The Challenge page as the landing page: the wallet it detects, the season card, the field before a run |
| `src/pages/guards.ts` | The Challenge page's guards: Buy on a touch-only device, and the second click that ends a run early |
| `src/pages/funding.ts` | The Challenge page's funding panel, shown when the wallet cannot pay a run |
| `src/run/season.ts` | The season check before `startRun`, and the season view's entries |
| `src/run/flow.ts` | A run from `startRun` to `commitRun`, resumable from the run store, its reads retried and the wallet's network checked before each prompt; the run clock of each step, the "Get ready" countdown and the question before a late commit; a lost payment found onchain, and the runs whose reveal lapsed unseen |
| `src/run/failure.ts` | What a failed step tells the player: a plain message, by the contract's revert where it gave one, the raw error as its cause |
| `src/run/text.ts` | How the Challenge page says a run's clock, durations, levels, claims and tickets |
| `src/run/play.ts` | The six levels back to back, written to the store every second, closing a level by README §7.2, and the countdown's margin |
| `src/run/deadline.ts` | The commit deadline, with the contract's formula |
| `src/run/store.ts` | The runs, and the purchases whose run the page has not seen, in IndexedDB |
| `src/run/runfile.ts` | The run file v1 of `docs/VERIFICATION.md`: writing, reading and replaying it |
| `src/run/score.ts` | A run's score, ticks, clears and tickets, whether it scores, and the cheapest-first order of settlement |
| `src/chain/networks.ts` | The networks the app plays on, with what a wallet needs to add them, the page's network, and a read-only provider that fails over to the backup RPC |
| `src/chain/deployments.ts` | The newest generation of a deployment record, and the records the site was built with |
| `src/chain/wallet.ts` | The injected wallet: connecting, the network check before each prompt and the switch, the signer, ETH amounts |
| `src/chain/contracts.ts` | The contracts through the bindings: the newest season and whether it accepts runs, the player's runner, `startRun`, the entropy block's state, `revealRun`, `commitRun`, `closeSeason`, `claim`, decoded errors |
| `src/chain/retry.ts` | Which errors are the RPC failing, and reads retried through them until a deadline; a wallet's node failing to send, and its prompt opened again (M5.37) |
| `src/chain/logs.ts` | `eth_getLogs` in chunks of blocks, and the first block at a timestamp |
| `src/chain/players.ts` | A season's players from its events, with their games, tickets, prizes and claims |
| `src/chain/calldata.ts` | A committed run's journals from its commit transaction, and its run file |
| `src/chain/operator.ts` | The runs the operator settles: each player's best on-time run of a season, from chain data |
| `src/chain/footer.ts` | The footer's contract addresses and build sha |
| `src/chain/faucets.ts` | Arbitrum Sepolia's faucets, with what each requires and gives, and where to ask the team |
| `src/chain/funding.ts` | The gas and cost of one run, whether a balance pays it, and the funding panel's text |
| `src/chain/bindings/` | Generated by `scripts/bindings.mjs` from `contracts/abi/`: never edit by hand |
| `src/pages/vectors.ts` | The vectors page, in previews only: every vector the build ships, replayed, its trace compared through `traceKeccak` |
| `src/pages/probe.ts` | The probe page, in previews only: the lifecycle log in IndexedDB, the clock probe and the feature report |
| `src/vectors.mjs` | The vectors' kinds, and their checks through jiro-wasm, plain JavaScript shared by `test/vectors.mjs`, the vectors page, the build and `scripts/preview-files.mjs` |
| `src/probe.webmanifest` | The preview pages' web app manifest, to install them |
| `src/errors.ts` | The core's error codes by name, with their meaning, and the causes an error wraps |
| `src/style.css` | The pages' stylesheet: the tokens and components of the style guide's §8, and the Jiro Pixel 12 font |
| `public/fonts/` | Jiro Pixel 12, the subset of Fusion Pixel that `brand/README.md` builds, with its license |
| `public/site.webmanifest` | The web app manifest: the name, the colors and the icons |
| `../scripts/deploy/root/` | The site's root page, the post-mortem's, and its Cloudflare Pages redirects: the game's old URLs and the `/wipui` preview's to `/archive/` |
| `public/challenge.html` | The Challenge page's old URL, forwarded to the root with its query |
| `test/*.test.ts` | vitest: the clock, the bindings, the touch controls, play by keys and by touch, Training, replay and the level editor through the wasm build, the error names, the chain module on a mock EIP-1193 wallet, and the wallet-free pages' imports; the draw and run commitment, the deadline fixtures, the season check, the run's levels with reloads, what a reload resumes, the run store and its lock, the run file, and the gate that plays one run at a time in a tab; the players and chunked logs, the season page's phases, close and pot, tickets, the scoring runs and their settlement, the runs the operator settles, and a committed run's journals from calldata or a trace; the cost of a run and the funding panel; the RPC failures and the retries, the backup RPC's failover, single and batched, a lost payment found or not, the runs whose reveal lapsed unseen, the wallet's network before each prompt, a run resumed after its season's end, and the Challenge page's guards; the pages' header bar, head tags and banner; the vectors page's replay, and the probe's clock probe, frame gaps and edge distances |
| `test/challenge.ts` | Plays a revealed run's levels without a chain, on a fake clock, with scripted keys and reloads |
| `test/drive.ts` | Plays a level through the page's session on a fake clock, with the controls of a journal or a script, or any input source |
| `test/fingers.ts` | Synthetic pointer events on the touch controls |
| `test/vectors.mjs` | The wasm parity runner of M1.11 (plain Node), with the checks of `src/vectors.mjs` |
| `test/difffuzz.mjs` | The wasm side of M1.13's differential fuzzing: M1.10's random cases against native's Outcomes and trace digests (Node, with `ethers` for keccak256) |
| `test/wasm.mjs` | The jiro-wasm loader of the two Node runners |
| `e2e/replay.spec.ts`, `e2e/editor.spec.ts` | Playwright: a link to a committed run's level, on a public RPC stubbed from `e2e/fixtures/run-2-arbitrum-sepolia.json` (run 2's reads, recorded read-only on 2026-12-01), the loading message, the referee's panel at the page's width, the transport's keys; the editor's level through a reload and Back from Training, its plain message, undo and redo, and a first minion |
| `scripts/bindings.mjs` | Generates `src/chain/bindings/` from `contracts/abi/` |
| `scripts/preview-files.mjs` | Checks that `dist/` has the preview pages (`present`), or none of them and no vector file (`absent`) |
| `scripts/chain-smoke.mjs` | `startRun` through `src/chain/` on a local chain |
| `scripts/settle.mjs` | The operator's settlement of a season's scoring runs, proven with `zk-host` on zk (`--dry-run` lists them, `--export` writes their run files, `--from-index` takes the commit transactions from the season index, with the operator's token in `JIRO_INDEX_TOKEN`) |
| `scripts/challenge-e2e.mjs` | Challenge runs from purchase to commit through `src/run/` on a local chain, with reloads, after the season's end too, and with `--settle` their settlement, replay from calldata, players' prizes, close and claims |
