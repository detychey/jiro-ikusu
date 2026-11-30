# Season index

The season index is a copy of the season's history, kept on Cloudflare so that the season page and the operator's settlement do not scan Arbitrum's logs on every load (plan M5.28; README §13 D24). The owner decided it on 2026-11-30, the day testnet-1 opened: "redirect the RPC work to a Cloudflare-hosted copy of the season's history (an indexer), with the chain kept as the referee". It replaces plan M5.3's "a leaderboard without an indexer" for history reads, and it is the base of the mainnet read side.

## What it is

- **A cache of events.** A Cloudflare Worker, `jiro-ikusu-index` ([`web/indexer/`](../web/indexer/)), stores the `Season` and `Challenge` events of every generation of the network's deployment record, and the input of every transaction that committed a run, in a D1 database. Its API, under `https://jiro-ikusu.win/api/index/`, gives a season's totals and players, a player's runs and their state, a run with its commit transaction, a season's committed runs, and the last block indexed.
- **Public and read-only.** Anyone may read it, from any origin; nothing writes to it but its own cron step.
- **Rebuildable.** Everything in it comes from the chain. Deleting it loses nothing: the next steps index the chain again from the start block ([`DEPLOYMENT.md` §11](DEPLOYMENT.md#11-the-season-index)).

## What it is not

- **Not the referee.** No payout, settlement or claim depends on it. `Season` and `Challenge` decide every outcome, and the clients check what the index gives against them:
  - the season page takes its players from the index only when the index's head is at most 300 s behind the chain (`MAX_INDEX_LAG_SECONDS`) and its totals of games and tickets equal `Season`'s at the index's head block. Every player's tally and prize is read from `Season`. On a mismatch, an error, or a stale or unreachable index, the page scans the chain's logs as before and says why under the players' table;
  - claims, prizes, the pot and the season's phase are read from the contracts, never from the index;
  - a journal from the index is used only if the six of a run hash to the commitment `Challenge` stored for it, the check every journal already passes (README §7.2, P5). A wrong or missing commit in the index sends the reader to the chain for that run;
  - `settle.mjs` reads the index only with `--from-index`, and the last pass before the settlement ends runs without it ([`SEASON_RUNBOOK.md` §3](SEASON_RUNBOOK.md#3-settlement)).
- **Not the current state.** Balances, tallies, prizes and settlement status are contract calls.
- **Not trusted for completeness.** It can lag or miss a log, which the totals check catches on the season page. It cannot forge a journal, since the commitment binds it.

## How it follows the chain

- **Cron.** Every minute, the cron's shortest period. A step reads the stored cursor, the last block whose logs are all stored, and indexes from the next block to the head minus `CONFIRMATIONS`, in `eth_getLogs` calls of `CHUNK_BLOCKS` blocks over every indexed address at once, at most `MAX_CHUNKS_PER_STEP` of them. A backfill catches up over several steps: 100,000 blocks a minute at the values of [`wrangler.toml`](../web/indexer/wrangler.toml), so Arbitrum Sepolia's history since testnet-0's open, about 6.3 million blocks, in about an hour. A step makes at most 10 `eth_getLogs` calls, one batch of `eth_getTransactionByHash` per 20 commits, and three other calls: under the Workers Free plan's 50 subrequests while a step meets fewer than about 700 commits.
- **Confirmations: 64 blocks,** about 23 s at Arbitrum Sepolia's 2.8 blocks a second (294,638 blocks between generations 3 and 4's `bindChallenge`, 28.8 hours apart). Arbitrum's sequencer orders transactions once; an L2 reorg happens only if a sequenced batch never reaches L1, which has been an incident, not routine. 64 blocks keep the index out of a short reorg's reach, at a cost the season page does not see beside the cron's minute, and the hash check below handles a deeper one.
- **Reorgs.** Before each step, it reads the cursor's block from the RPC. If its hash changed, a reorg reached the index: the step deletes everything stored above the cursor minus `CONFIRMATIONS`, moves the cursor there, and stops; the next step checks that block's hash again, so the rewind repeats until it reaches a block both forks share.
- **Idempotent writes.** A log is keyed by `(txHash, logIndex)` and a commit transaction by its hash, and both are inserted or ignored. A step's rows and its cursor go in one D1 batch, one transaction, so the cursor never passes a block whose logs are not stored, and a failed step is simply run again.
- **The RPC.** Arbitrum's public RPC, `https://sepolia-rollup.arbitrum.io/rpc`, which serves `eth_getLogs` over 10,000 blocks; Alchemy's free tier takes 10. The Worker holds no secret.
- **The start block.** The earliest season's open: the block `season.mjs open` records in the deployment record's `openBlocks` (plan M5.27), which the Worker bundles. A season opened before `openBlocks` existed has none, and `START_BLOCK` stands in for it: 327,552,759, the block of testnet-0's `SeasonOpened`, the earliest season of Arbitrum Sepolia. No indexed event of a season comes before its open. A season that opens after the cursor needs nothing; a record that gains an open block older than the cursor's start needs a rebuild.

## The events

`RunStarted`, `RunRevealed`, `RunCommitted`, `RunSettled` and `RunLate` from each `Challenge`; `SeasonOpened`, `TicketsAdded`, `SeasonClosed` and `Claimed` from each `Season`; and the earlier `RunSettled`, without tickets, and `SeasonClosed`, with `rolledOver`, of generations 1 and 2. Generation 1 and 2's `BestRunRecorded` is not indexed: no reader needs it.

## The schema

[`web/indexer/migrations/`](../web/indexer/migrations/), applied by `wrangler d1 migrations apply` before each deploy: `events`, one row per log with its decoded arguments as JSON and its run, season and player as columns; `commit_transactions`, the input of each commit; `cursor`, one row; and `step_status`, one row, the last cron step's outcome.

## The API

| Path under `/api/index/` | Answer |
|---|---|
| `head` | the last block indexed, its hash and time, and when the step that stored it ran |
| `seasons/<Season>/<number>` | the season's open and close, its runs and tickets in all, and each player's runs, tickets and claim, in the order of their first run |
| `players/<Challenge>/<player>` | the player's runs, each with its state: started, revealed, committed, settled or late |
| `runs/<Challenge>/<runId>` | the run and its state, with its commit transaction's hash, recipient and input |
| `commits/<Challenge>/<season>` | the season's committed runs, each with its commit transaction |

Every answer carries the head it was read at. Answers are JSON, `Access-Control-Allow-Origin: *`, and `Cache-Control: public, max-age=15`; errors are `no-store`. Big numbers, such as wei, are decimal strings; addresses are lowercase.

## Other networks

The network is `wrangler.toml`'s vars: `NETWORK`, which names the deployment record the Worker bundles and whose `openBlocks` give the start, `RPC_URL`, `START_BLOCK` for seasons without an open block, `CONFIRMATIONS`, `CHUNK_BLOCKS` and `MAX_CHUNKS_PER_STEP`. A mainnet gets its own `[env.<name>]` with these vars, its own D1 database and route, its record added to `RECORDS` in [`config.ts`](../web/indexer/config.ts), and its `seasonIndexUrl` in [`networks.ts`](../web/src/chain/networks.ts). Its confirmations should be measured against Arbitrum One's reorg history before it opens.
