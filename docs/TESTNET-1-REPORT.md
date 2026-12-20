# testnet-1 report

The report of testnet-1, season 1 of generation 4 on Arbitrum Sepolia (rules version 6, the zk referee), as plan M5.6 asks. It opened on 2026-11-30 at 18:01:40 UTC, ended on 2026-12-03 at 18:01:40 UTC, and closed on 2026-12-04 at 18:04:10 UTC, after its 24 h of settlement. The season file is [`seasons/testnet-1.json`](../seasons/testnet-1.json); the run files, proofs, proving logs and settlement records are on branch `ops/testnet-1-runs`, under `seasons/testnet-1/runs/` (`gpu-session.md`, `settlements.md`). This report owns none of the season's parameters.

**Status: closed and paid out.** Every committed journal was replayed, every scoring run settled, the rake went to the treasury, and every prize was claimed on 2026-12-20 (§8).

## 1. Summary

- **25 runs bought, 22 committed, 21 settled.** Three runs lapsed before their reveal and one committed late, all four through a wallet failing to send a transaction (§5). Every committed journal replays, and no settlement was rejected.
- **Every game played was cleared.** All 132 replayed games, 114 by people and 18 by the house bot, end Cleared, and the people's on-time games average a ticket of 1.00. The paid levels are tuned toward a people's average ticket of 0.80 to 0.85 (README §13 D17): on these numbers they are too easy for the people who played. Only two wallets played besides the bot, so this informs the level review (§4) without deciding it.
- **Settling costs more than the rake.** A run's rake is 0.0000352 ETH. Its settlement gas was 0.0000196 to 0.0000382 ETH, and its proving about 0.054 USD on a rented GPU. The operator paid every scoring run, as planned for testnet-1 (owner, 2026-11-27); README §8.4's cap of 80 % of the rake would not have covered them (§3).
- **The wallet was the weak link.** Every incident of the season was a player's wallet failing to send a reveal or a commit on time. The client now names and works around each failure, and the next contract generation removes those two transactions from the player's wallet (owner decisions of 2026-12-01, §6).

## 2. Runs

`web/scripts/season-report.mjs` reads every run of the season from chain data and replays every committed journal with the core, settled or not, as `settle.mjs` rebuilds them:

```
node web/scripts/season-report.mjs --network arbitrum-sepolia --season testnet-1 --bot 0x534379c3CB4119601811eCFE89DDd50bb4dF11B6 --out testnet-1.json --rpc https://arbitrum-sepolia-rpc.publicnode.com
```

| | Runs | Committed | On time | Games replayed |
|---|---:|---:|---:|---:|
| People: `0xAC9b…875e` | 8 | 6 | 6 | 36 |
| People: `0xeA25…0512` | 14 | 13 | 12 | 78 |
| The house bot, `0x5343…11B6` (the tester key, README §7.4, D22) | 3 | 3 | 3 | 18 |
| **All** | **25** | **22** | **21** | **132** |

Both people's wallets are the owner's. Each run below: its ticks over its six levels; its commit margin, the deadline less the commit's timestamp (README §7.2: the reveal, plus ceil(Σ ticks / 15) s, plus the 120 s of `commitSlack`); its proof's segments and proving time on an RTX 4090; and its `settleRun` gas from the receipt, of which `gasUsedForL1` pays for posting its calldata to Ethereum.

| Run | Player | Status | Ticks | Commit margin | Segments | Proving s | Settlement gas | of which L1 | ETH |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | …875e | lapsed before its reveal | | | | | | | |
| 2 | …875e | settled | 678 | 98 s | 15 | 40.8 | 1,027,209 | 550,334 | 0.00002057 |
| 3 | …875e | settled | 815 | 97 s | 18 | 45.8 | 1,031,289 | 553,359 | 0.00002063 |
| 4 | …875e | lapsed before its reveal | | | | | | | |
| 5 | …875e | settled | 467 | 100 s | 11 | 31.9 | 1,022,169 | 545,218 | 0.00002047 |
| 6 | …875e | settled | 764 | 95 s | 19 | 58.3 | 1,074,780 | 594,555 | 0.00002151 |
| 7 | …875e | settled | 474 | 99 s | 13 | 38.8 | 980,998 | 504,747 | 0.00001963 |
| 8 | bot | settled | 1,779 | 239 s | 34 | 105.5 | 1,163,154 | 677,409 | 0.00002326 |
| 9 | …0512 | late, tickets 0 | 775 | −345 s | | | | | |
| 10 | …0512 | settled | 667 | 74 s | 14 | 38.0 | 1,000,166 | 523,159 | 0.00002002 |
| 11 | …0512 | settled | 479 | 76 s | 14 | 39.4 | 985,048 | 508,900 | 0.00001971 |
| 12 | …0512 | lapsed before its reveal | | | | | | | |
| 13 | …0512 | settled | 923 | 70 s | 19 | 48.4 | 1,065,357 | 585,520 | 0.00002141 |
| 14 | …875e | settled | 594 | 92 s | 13 | 35.6 | 1,012,731 | 535,820 | 0.00002032 |
| 15 | …0512 | settled | 593 | 95 s | 16 | 43.1 | 1,030,531 | 552,378 | 0.00002067 |
| 16 | …0512 | settled | 225 | 90 s | 11 | 30.5 | 983,666 | 491,248 | 0.00001967 |
| 17 | …0512 | settled | 760 | 97 s | 18 | 47.3 | 1,073,445 | 593,939 | 0.00002148 |
| 18 | …0512 | settled | 638 | 98 s | 15 | 40.0 | 1,048,587 | 568,280 | 0.00002097 |
| 19 | bot | settled | 1,639 | 229 s | 36 | 52.4 | 1,909,299 | 1,424,423 | 0.00003819 |
| 20 | …0512 | settled | 462 | 97 s | 11 | 18.2 | 1,571,403 | 1,094,552 | 0.00003159 |
| 21 | …0512 | settled | 737 | 99 s | 17 | 26.5 | 1,703,440 | 1,224,090 | 0.00003422 |
| 22 | …0512 | settled | 438 | 96 s | 14 | 22.0 | 1,549,865 | 1,074,074 | 0.00003104 |
| 23 | …0512 | settled | 491 | 95 s | 11 | 17.4 | 1,583,237 | 1,104,454 | 0.00003166 |
| 24 | …0512 | settled | 687 | 97 s | 13 | 20.6 | 1,623,965 | 1,146,340 | 0.00003251 |
| 25 | bot | settled | 1,539 | 222 s | 38 | 55.5 | 1,817,615 | 1,333,204 | 0.00003635 |

- **Deadline margins.** People's on-time runs committed 70 to 100 s before their deadline, so their play and commit took 45 to 112 s after the reveal; the bot, which plays in no real time, committed about a second after its reveal. One run missed: run 9, by 345 s (§5).
- **Rejected settlements:** none. The core replays every committed journal, and Challenge accepted every Outcome it was given.
- **Suspicious patterns:** none. The only players were the owner's two wallets and the bot, and no level was lost, let alone lost on purpose.

## 3. Settlement and its cost

The operator settled every scoring run from chain data with `web/scripts/settle.mjs`, in two sessions on a rented GPU (`gpu-session.md`):

| Session | Runs | Pod | Proving | GPU cost | Settlement gas | ETH |
|---|---:|---|---|---:|---:|---:|
| 1, mid-season, 2026-12-01 | 14 | RTX 4090, 53 min | 659 s | about 0.75 USD | 14,499,130, of which 54 % L1 | 0.000290 |
| 2, after the end, 2026-12-03 | 7 | RTX 4090, 72 min | 217 s | about 1.05 USD | 11,758,824, of which 71 % L1 | 0.000236 |

- **Proving.** Every proof was made under generation 4's image id, checked before the first proof, and verified locally; 11 to 38 segments a run, 17 to 106 s on the card. A session's cost is mostly its set-up and build, 21 to 38 minutes: session 1 cost about 0.054 USD a run, session 2 about 0.15.
- **Gas.** A settlement took 0.98 to 1.16 million gas on 2026-12-01 and 1.55 to 1.91 million on 2026-12-03, at the same 0.02 gwei of L2 base fee. The difference is L1: Arbitrum Sepolia priced posting calldata higher on the second day, and each settlement posts its six levels and journals, about 7 KB.
- **Against the rake.** A run's rake is 20 % of 0.000176 ETH, 0.0000352 ETH, and README §8.4 caps the operator's spending at 80 % of it, 0.0000282 ETH. Settlement gas alone was 56 % to 109 % of the rake, before proving. On testnet-1 the operator settled every scoring run whatever it cost (owner, 2026-11-27); on mainnet's references the cap would leave runs unsettled. Plan item M5.13 designs the saving: settling with level ids and journal hashes only, which removes most of the calldata, and aggregating proofs.
- **The season's money.** 25 fees of 0.000176 ETH, 0.0044 ETH; the rake, 0.00088 ETH, went to the treasury on the close ([`0xf839d341…`](https://sepolia.arbiscan.io/tx/0xf839d341831785ae70ef4933592d2891320e45529f33b022a39557133b9b0af7)); the players' pot is 0.00352 ETH. The season's average ticket is 126 / 150 = 0.84, at least 0.8, so each game's prize is its share of the pot by its ticket (README §8.4).

## 4. The paid levels

Per paid level, from people's games only, as [`SEASON_RUNBOOK.md`](SEASON_RUNBOOK.md) §7 asks: the games, the share that ran out of lives, d, and the people's average ticket. Run 9's six games, committed late, count with tickets of 0; the three runs never revealed had no games.

| Level | People's games | Out of lives, d | People's average ticket |
|---|---:|---:|---:|
| 01-open | 11 | 0.00 | 0.91 |
| 02-sentry | 10 | 0.00 | 1.00 |
| 03-heavy | 5 | 0.00 | 1.00 |
| 04-pair | 7 | 0.00 | 1.00 |
| 05-comb | 2 | 0.00 | 1.00 |
| 06-serpent | 6 | 0.00 | 0.83 |
| 07-rush | 11 | 0.00 | 0.91 |
| 08-storm | 3 | 0.00 | 1.00 |
| 09-cross | 8 | 0.00 | 0.88 |
| 10-maze | 9 | 0.00 | 0.89 |
| 11-labyrinth | 4 | 0.00 | 1.00 |
| 12-ring | 4 | 0.00 | 1.00 |
| 13-trio | 10 | 0.00 | 0.90 |
| 14-titan | 7 | 0.00 | 1.00 |
| 15-swarm | 7 | 0.00 | 1.00 |
| 16-doom | 10 | 0.00 | 1.00 |

Every level below 1.00 is so only through run 9. Without it, every people's game reached its target: d is 0 on every level, and no level stands out from the others, which is what the runbook's review compares. People's games took 101 ticks on average, under 7 s of play a level, and the bot's 275. What this suggests, for the owner to decide in the break (README §8.4, D21):

- **The levels are easier than the band of 0.80 to 0.85 that D17 aims for**, for these players. One player in two wallets is too few to tune a level on: the runbook puts a level's precision at ±0.11 to ±0.15 with 30 to 50 testers.
- **No level is a candidate for replacement** by the runbook's test, since no level has a d above 0.

## 5. Incidents

Every incident came from a player's wallet failing to send a transaction in time. None came from the contracts, the core, the referee or the operator.

| Runs | What happened | Fixed by |
|---|---|---|
| 1 and 4 (…875e, Rabby) | Lapsed before their reveal: the wallet's RPC, added by hand on a dRPC free plan, timed out on the reveal, and the page took its failure for the chain's answer | #129 and #130: the page reads, estimates and follows receipts through its own RPC, and the wallet only signs and sends; #131 (M5.31): retries of the page's RPC, and purchase recovery |
| 9 (…0512, MetaMask) | Committed 345 s late: MetaMask's node refused commits sent with a gas limit equal to the estimate, since the L1 part of the gas moved before the player confirmed | #132: every gas limit is the estimate plus half |
| 12 (…0512, MetaMask) | Lapsed before its reveal: MetaMask's own node failed the sends, which the page reported as the network failing | #138 (M5.37): wallet send failures are named, and the reveal and the commit re-prompt by themselves |
| 13 to 17 (…0512, MetaMask) | Many retries before each reveal and commit: MetaMask priced each transaction at exactly Arbitrum Sepolia's floor of 0.02 gwei, and its node refused it whenever the base fee was a little above (`max fee per gas less than block base fee`) | #139: the page sends the fee fields, twice the latest base fee and no tip. Run 18, the first after it, went through at the first prompt (owner) |

The page's own RPC also moved: a backup RPC behind the public one (#133, M5.36), and a season index on Cloudflare for the season's history, with the chain as the referee (M5.28, README §13 D24).

## 6. What changes for testnet-2

- **The owner's decisions of 2026-12-01, for the next contract generation.** A keeper reveals each run as soon as its entropy block exists (decision 9), and the player signs the commit as a message (EIP-712, no transaction), which the keeper sends. The player's only wallet transaction is then the purchase, and every incident of §5 would have been avoided. Its design and plan items follow in their own pull request.
- **The level review** of §4, by the owner.
- **The settlement's cost** of §3, by M5.13.

## 7. Tester feedback

The feedback form's messages reach the owner's inbox, which this report does not read, and the owner added no summary of them. What the owner reported during the season, by message, led to:

- the wallet fixes of §5;
- the UX review of 2026-12-01 and its changes: the landing page with its two paths (#137), the Season's Ranking page (#134), the play cues (#136), the replay and editor links (#135), the "Get ready" countdown and the question before a late commit (#137);
- the Challenge page's default landing, the Alchemy faucet as the only faucet listed, and the Buy button under "How a run works" (#141).

## 8. Claims

Every player claimed on 2026-12-20: the owner from both wallets, and the operator for the house bot, from the tester key (`season.mjs claim`). Each claim paid exactly what `Season.prizeOf` gives, and `isSolvent` held after each, read at the claim's block. No game was paid more than its fee: the highest prize a game, the bot's, is 0.0000279 ETH against a fee of 0.0000293 ETH a game.

| Player | Games | Tickets | Prize | Claim | Season's balance after | `isSolvent` after |
|---|---:|---:|---:|---|---:|---|
| `0xeA25…0512` | 84 | 72 | 0.002011428571428571 ETH | [`0xc0470a12…4867ae`](https://sepolia.arbiscan.io/tx/0xc0470a127f966b75e5b706943a60508585dd3de169d8d9d8d807c7b98a4867ae), block 339,317,256 | 0.001508571428571429 ETH | true |
| `0xAC9b…875e` | 48 | 36 | 0.001005714285714285 ETH | [`0x3b3c233f…b2b904`](https://sepolia.arbiscan.io/tx/0x3b3c233f61d0a44f3e741c02e6fa58b5630aff8357fdc2977d62342e98b2b904), block 339,317,749 | 0.000502857142857144 ETH | true |
| `0x5343…11B6`, the bot | 18 | 18 | 0.000502857142857142 ETH | [`0x571b47b9…6e27e7`](https://sepolia.arbiscan.io/tx/0x571b47b99cec21311a3c3a295f935b8054f000dc26a1a8d2c0fce082996e27e7), block 339,318,159 | 2 wei | true |

The pot of 0.00352 ETH less the three prizes leaves 2 wei of rounding dust, under one wei per claimant, which stays in `Season`. The bot's prize returned to the tester key, as README §7.4 has it for a house bot in an unpaid season.

**A person played:** every run of `0xeA25…0512` and `0xAC9b…875e`, among them run 18, settled, was played by the owner in the browser.
