# Jiro-ikusu: keeper design for contract generation 5

As of 4 December 2026, at commit `e584ed1`, the day testnet-1's settlement ended. This is a design. It sets no rule: README stays the specification until the owner approves this design and the implementation items of the plan (M5.38 to M5.42, section 13) edit it.

## 1. Summary

A Challenge run needs three wallet transactions today: `startRun`, `revealRun` and `commitRun` (README §7.2). On testnet-1 the second and third were the weak point. This design makes the purchase the player's only transaction, for testnet-2, on a new contract generation, generation 5.

- **A keeper reveals each run as soon as its entropy block exists** (the owner's decision 9 of 2026-12-01). `revealRun` becomes callable by anyone. The entropy is fixed by its block, so whoever reveals derives the same run nonce; the caller decides only when the deadline clock starts, and the keeper starts it as early as the contract allows.
- **The player signs the commit as a message, and the keeper sends it** (the owner's extension of decision 9). A new `commitRunSigned(runId, journals, signature)` accepts the player's EIP-712 signature of `Commit(uint256 runId, bytes32 commitment)`, where `commitment` is the run commitment that `commitRun` already records (README §6.4). Anyone may send it; it cannot commit other journals than the ones the player signed.
- **The player's own paths stay as fallbacks.** The player's page reveals the run itself if the keeper has not done so within half the read window, and sends the direct `commitRun` if the keeper's commit has not landed 30 s after the signature.
- **The deadline does not move.** It is still measured from `revealedAt` to `committedAt`, whoever sends either transaction. A late keeper makes a run late; the fallbacks and the 120 s slack bound that risk.
- **The keeper holds no privilege in the contracts.** With both calls open to anyone, its key only pays gas. A leaked key loses the keeper's balance, never a player's funds or a run's journals.
- **Where it runs is an owner decision.** Recommended: a Cloudflare Worker with one Durable Object, whose alarms fire at millisecond precision. Cloudflare's cron, once a minute, does not fit a read window of 64 to 91 s (section 5.2).
- **The house pays the gas.** About 174,000 gas a run for a typical reveal and commit, about 0.006 USD at README §8.4's references, a tenth of the run's rake (estimate). The player's gas falls from 3.3 % of the fee per game to 1.5 %.
- **Decision 13, a stop that keeps the claim, is not part of this design.** The owner dropped it because it re-opens X, the commit key removed in rules version 6.

Section 12 lists the owner's decisions, each with a recommendation. Section 13 proposes five work items.

**Evidence labels.** Each figure is labelled **repo** (recorded in the repository's code or documents, at the section cited), **docs** (Cloudflare's documentation, read on 2026-12-04) or **estimate** (derived from the figures above, not measured). Nothing was measured for this design, and nothing was deployed.

## 2. Why: testnet-1's wallets

testnet-1, season 1 of generation 4 at rules version 6 with the zk referee, opened on 2026-11-30 and its settlement ended on 2026-12-04 ([`DEPLOYMENT.md` §12](../DEPLOYMENT.md#12-testnet-1s-open)). Its incidents came from the players' wallets, not from the contracts or the core (repo):

- **Reveals that never left the wallet.** `revealRun` must land within `READ_WINDOW` = 256 blocks of the entropy block, which comes 40 blocks after the purchase ([`ArbBlockhashEntropy.sol`](../../contracts/src/ArbBlockhashEntropy.sol); README §7.2). Wallets' own RPCs failed to send it, and runs lapsed with their fee in the pot. Plan M5.31 retried the page's reads; M5.37 re-prompts the wallet when its node fails to send.
- **A late commit.** Run 9's commit came 345 s late after the wallet's node refused the transaction, its gas limit set too tight for Arbitrum's L1 component ([`web/src/chain/contracts.ts`](../../web/src/chain/contracts.ts), `gasLimitOf`).
- **MetaMask refusing sends** at a max fee of exactly Arbitrum's floor (`feesOf`), fixed client-side with the rest in pull requests #129 to #132, #138 and #139.

Each fix made the page more patient with the wallet. None removes the wallet from the two steps with a deadline. A message signature does: signing is local to the wallet, needs no RPC and no gas, and cannot be refused by a node.

## 3. What changes, at a glance

| Step | Today (generations 1 to 4) | Generation 5 |
|---|---|---|
| Pay | The player's `startRun` | Unchanged: the player's only transaction |
| Reveal | The player's `revealRun`, `onlyPlayer` | Anyone's `revealRun`; the keeper sends it as soon as the entropy block exists. The player's page sends it if the keeper has not within half the window |
| Play | Six levels | Unchanged |
| Commit | The player's `commitRun(runId, journals)`, `onlyPlayer` | The player signs `Commit(runId, commitment)`; anyone's `commitRunSigned(runId, journals, signature)`, which the keeper sends. The player's `commitRun` stays as the fallback |
| Deadline | `committedAt ≤ revealedAt + (Σ ticksUsed + 14) / 15 + commitSlack` | Unchanged |
| Settle | Anyone; the operator settles every scoring run | Unchanged |

`Season`, `ZkReferee`, `ArbBlockhashEntropy`, the core and every byte format are unchanged. A new `Challenge` still makes a new generation of all four contracts ([`DEPLOYMENT.md` §4](../DEPLOYMENT.md#4-redeploy-and-generations)).

## 4. Contract changes

### 4.1 `revealRun`: anyone may call it

Two shapes were considered.

| | Permissionless (recommended) | Keeper-gated: the player or one keeper address |
|---|---|---|
| Code | Remove `onlyPlayer` from `revealRun` | A keeper address in `Challenge`, immutable or set by the operator |
| Key rotation | None: any address can reveal | An immutable keeper needs a new generation to rotate a lost or leaked key; a settable one adds an admin role to contracts that have none today |
| Liveness | Anyone can stand in: a second keeper, the operator's machine, the player's page, another player | Only the player and the one keeper |
| Griefing | Anyone can start a run's clock early. The keeper does exactly that, so a third party can do no worse than the design does on purpose | None beyond the keeper's own behaviour |
| Nonce preview (`docs/ECONOMY.md` §3) | Narrows the residual: the player can no longer hold the reveal back to compute the nonce from the entropy block for up to 256 blocks before the clock starts, since anyone may reveal at once | The same, while the keeper is up |

**Why the gate is not needed.** README §7.2 kept the reveal for the player because "the reveal starts the deadline clock". The entropy is `keccak256(arbBlockHash(target) ‖ Challenge ‖ entropyId)`, fixed by the target block; `revealRun` reads it and records `revealedAt = block.timestamp`. So a reveal by anyone gives the same run nonce, hence the same six levels, and can only move `revealedAt` earlier within the read window. An earlier clock start costs a player who is present nothing: the page starts the "Get ready" countdown when it sees `RunRevealed` (section 9). It costs an absent player their run, as a lapsed reveal does today, and in both cases the six games count with a ticket of 0 (README §8.4).

**Recommendation:** permissionless. The change is one modifier, and the keeper needs no role.

### 4.2 The signed commit

A new function beside `commitRun`:

```solidity
function commitRunSigned(uint256 runId, bytes[6] calldata journals, bytes calldata signature) external;
```

It runs `commitRun`'s checks in the same order (`NotRevealed`, `AlreadyCommitted`, `CommitTooLate`), computes the commitment from the journals with `RunDerivations.runCommitment`, then reverts with a new `BadCommitSignature(runId)` unless `signature` is the run's player's over the digest below. It then records `commitment` and `committedAt` and emits `RunCommitted` exactly as `commitRun` does, through one private function that both share. It never parses the journals: they are in the call's data to publish them (P5), now as the keeper's transaction input.

**The typed data** (EIP-712), with `Challenge` inheriting OpenZeppelin's `EIP712` (v5.7.0, already a submodule; [`foundry.lock`](../../contracts/foundry.lock)):

```text
domain:  EIP712Domain(string name, string version, uint256 chainId, address verifyingContract)
         name "Jiro-ikusu", version "1", chainId = block.chainid, verifyingContract = the Challenge address
type:    Commit(uint256 runId, bytes32 commitment)
digest:  keccak256(0x1901 ‖ domainSeparator ‖ keccak256(abi.encode(COMMIT_TYPEHASH, runId, commitment)))
COMMIT_TYPEHASH = keccak256("Commit(uint256 runId,bytes32 commitment)")
```

`Challenge` also exposes `eip712Domain()` (ERC-5267, from OpenZeppelin), from which the client reads the domain instead of hard-coding it, and a view `commitDigestOf(runId, commitment)` for the client's tests and the keeper's checks.

**The journals are hashed as the commitment already hashes them.** `commitment` is README §6.4's run commitment, `keccak256(keccak256(journal₀) ‖ … ‖ keccak256(journal₅))`, which `RunDerivations.runCommitment` computes and settlement checks. The client computes it with the same derivation it already uses to check a commit (`web/src/chain/calldata.ts`); the keeper computes it from the journals it relays. Nothing new is hashed, so no vector moves and no byte format changes.

**An equivalent shape, not recommended.** `Commit(uint256 runId, bytes32[6] journalHashes)` gives the same digest: EIP-712 encodes a fixed array of `bytes32` as the keccak256 of its concatenated elements, which is the commitment. A wallet would then show six hashes instead of one. Both are opaque to a person, and wallets' support for fixed-size arrays in `eth_signTypedData_v4` is less tested than for scalars, so the one-hash shape is recommended.

### 4.3 The direct commit stays

`commitRun(runId, bytes[6] journals)` stays `onlyPlayer` and unchanged, selector included. It is the fallback when the keeper is down, late or refuses a commit (section 5.5), and the only path for a player who does not want to sign. Readers that find commits by `commitRun`'s selector keep working for generations 1 to 4 and for direct commits on generation 5 (section 10).

### 4.4 Replay protection and who can sign

- **One commit per run** already: `AlreadyCommitted`. A signature can be used at most once, whoever sends it.
- **Bound to the run, the chain and the contract.** The struct carries `runId`, which `Challenge` numbers once across all seasons; the domain carries `chainId` and the `Challenge` address, so a signature never commits on another chain, another generation or a fork with another chain id. OpenZeppelin's `EIP712` rebuilds its separator if `block.chainid` changes.
- **No nonce, no expiry in the message.** The run is the nonce. The expiry is `commitRun`'s existing bound, `revealedAt + 1,080 + commitSlack`, which `commitRunSigned` applies too.
- **Bound to the journals.** The signature covers the commitment, which the contract computes from the journals in the call. A relayer that changes a byte of a journal changes the commitment, and the signature fails.
- **Several signatures for one run.** A player who signs two different commits lets whoever sends first decide which lands. That gives the player nothing they cannot do today, choosing which journals to commit before committing.
- **Malleability.** OpenZeppelin's `ECDSA` rejects high-s signatures; with one commit per run a second form of the same signature could do nothing anyway.
- **Smart-account players.** README §7.2 already accepts a contract as the player (M5.3's loader finds an embedded `commitRun`; `MockForwarder` stands for one in the tests). With OpenZeppelin's `SignatureChecker.isValidSignatureNow(player, digest, signature)`, an EOA signs with ECDSA, and a deployed contract account (Safe, an ERC-4337 account, an EIP-7702 delegated EOA) through ERC-1271. A counterfactual account (ERC-6492) does not arise: the account called `startRun`, so it is deployed. The ERC-1271 path makes a `staticcall` into the player's contract; a contract that burns gas or reverts there makes only its own signed commit fail, and the keeper simulates every commit with `eth_call` before sending it, so it pays nothing for one. **Recommended:** `SignatureChecker`, for one extra library call. ECDSA alone would send every smart-account player to the direct path.

### 4.5 The deadline, and a late keeper

The deadline is unchanged: `committedAt ≤ revealedAt + (Σ ticksUsed + 14) / 15 + commitSlack`, checked at settlement, with `commitRun`'s bound at commit (README §7.2). Both ends are `block.timestamp` of the transactions that land, whoever sends them.

- **A keeper that reveals late** only starts the clock later; the player loses nothing. A keeper that never reveals leaves the run to the player's page, which reveals it from half the window on (section 9). If the page is closed too, the run lapses as today.
- **A keeper that commits late** makes the run late: its six games then count with a ticket of 0. This is the one place where the keeper's failure costs a player. The bound is the page's: 30 s after it hands over the signature without seeing `committedAt`, it asks the wallet for the direct `commitRun` (section 9).
- **The slack.** `commitSlack` (120 s on testnet-1) covers the level transitions, the "Get ready" countdown, a reload and the transaction latency ([`SEASON_RUNBOOK.md` §4](../SEASON_RUNBOOK.md#4-commit-slack-120-s)): about 17.5 s of measured overhead plus the wallet's confirmation. The signed path replaces the wallet's send with a signature and the keeper's send, about 0.5 s to a block on Arbitrum Sepolia (repo, [`DEPLOYMENT.md` §3](../DEPLOYMENT.md#timing)). A fallback after 30 s still leaves about 70 s for the wallet's own commit (estimate). **Recommended:** keep 120 s for testnet-2, and measure the keeper's latency there.

### 4.6 What stays

- **`Season`, `ZkReferee`, `ArbBlockhashEntropy`:** no change. `ZkReferee` pins the image id of the core it was deployed with; if the core changes in the same break (the scanline fill of [`docs/refactor-review/`](../refactor-review/README.md), its item B1), generation 5 should pin that one new image id rather than deploy twice (K9).
- **Events:** `RunRevealed` and `RunCommitted` keep their signatures, so the season index decodes them as before. The sender is the transaction's `from`, which the index already stores with each commit's input.
- **No re-anchor.** A lapsed reveal still forfeits the run.

### 4.7 Gas

| Call | Gas | Label |
|---|---:|---|
| `revealRun`, by anyone | 63,294 on the fork; 59,396 on Arbitrum Sepolia | repo ([`DEPLOYMENT.md` §3, §10](../DEPLOYMENT.md#gas-per-transaction)) |
| `commitRun`, the fixture's six journals (1,323 bytes) | 102,574 on the fork | repo |
| `commitRunSigned`, the same journals | about 110,000: `commitRun`'s, plus a 65-byte signature and its offset in calldata, `ecrecover` (3,000) and the typed-data hashing | estimate |
| `commitRunSigned`, six full journals (6 × 8,171 bytes) | about 872,000; about 1,950,000 under EIP-7623's calldata floor, which ArbOS did not apply on Arbitrum Sepolia | estimate, from 864,001 and 1,940,060 (repo) |

M5.39 measures these in Foundry's gas tests and M5.42 on the fork.

## 5. The keeper

### 5.1 What it does

1. **Learns of each run.** The page tells it right after the purchase is seen (`POST /api/keeper/runs`, the run id); a scan of `RunStarted` logs near the head catches the runs no page announced.
2. **Reveals each run** as soon as its entropy block exists: `entropy.isRevealable(Challenge, entropyIdOf(runId))`, then `revealRun(runId)`, simulated first. A run revealed by someone else, or lapsed, leaves its list.
3. **Relays signed commits.** The page sends `{runId, journals, signature}` once the run ends. The keeper checks, then sends `commitRunSigned` at once (section 5.5).
4. **Does nothing else.** It does not settle runs, which stays the operator's GPU session ([`SEASON_RUNBOOK.md` §3](../SEASON_RUNBOOK.md#3-settlement)), and it holds no journals beyond the call that sends them.

Both calls are open to anyone, so the keeper is a convenience with no standing in the contracts. Its source is in the repository, and anyone can run a second one; the operator can run it on its own machine as a backup during a season.

### 5.2 Timing against the read window

The entropy block is 40 blocks after the purchase, and its hash is readable for the next 256 blocks. Arbitrum makes blocks only for transactions, so their rate varies (repo: README §7.2 says 0.25 s a block; [`INDEXER.md`](../INDEXER.md) measured 2.8 blocks a second over 28.8 hours; the owner's account of testnet-1 cites about 3.5):

| Blocks a second | Entropy block after the purchase | Read window | Window closes after the purchase |
|---:|---:|---:|---:|
| 4.0 | 10 s | 64 s | 74 s |
| 3.5 | 11 s | 73 s | 85 s |
| 2.8 | 14 s | 91 s | 106 s |

(estimate, from the block counts)

- **A cron step once a minute does not fit.** Cloudflare's Cron Triggers run at most once a minute (docs). A run bought just before a tick whose target block does not exist yet waits for the next tick: its first attempt comes up to about 70 to 74 s after the purchase, at or past the window's close at 4 blocks a second, with no second attempt. The season index's cron also trails the head by 64 confirmations, about 23 s ([`INDEXER.md`](../INDEXER.md)), so the keeper must read the head itself.
- **A Durable Object alarm fits.** `setAlarm` takes a time in milliseconds, usually fires within a few milliseconds of it, and can be delayed by up to a minute during a failover (docs). One Durable Object holds the pending runs and sets its alarm at the expected time of the next entropy block, then every second while a reveal is pending: the first attempt comes 1 to 2 s after the block, with about 30 retries left in the window. Without a pending run it wakes every 10 s to scan the head for `RunStarted` logs.
- **The page as the trigger.** The page's request after the purchase wakes the Durable Object at once; it then needs no poll to learn of the run. The page alone cannot be the keeper: a closed tab would leave the run to lapse, as today.
- **`waitUntil` in a plain Worker** extends a request by at most 30 s after the response (docs), less than the entropy wait plus a retry or two; it is no substitute for the alarm.
- **The page's fallback.** If `revealedAt` is still 0 at 128 blocks past the target, half the window, the page asks the wallet for `revealRun` as today, with M5.37's re-prompts, leaving 128 blocks, 32 to 46 s.

**Budget.** On the Workers Free plan, a SQLite-backed Durable Object gets 100,000 requests and 100,000 rows written a day, each `setAlarm` billed as a row written (docs). A wake every 10 s is 8,640 a day; a 1-s cadence only while a reveal is pending adds about 60 wakes a run (estimate). The Free plan's CPU limit of 10 ms per invocation (docs) may bind on signing and ABI-encoding 50 KB of journals; network waits do not count. M5.40 measures it, and the Paid plan, 5 USD a month, lifts it if needed (K6).

### 5.3 Where it runs (owner decision)

| | A Cloudflare Worker with a Durable Object (recommended) | The operator's machine |
|---|---|---|
| Timing | Alarms at millisecond precision (section 5.2) | Any loop; a Node process |
| Uptime | Cloudflare's, with retries on alarm failure (docs) | The machine's: sleep, network, reboots. The operator's machine also rents GPUs for settlement and is not a server today |
| Key | A Worker secret, `KEEPER_KEY` (section 5.4) | A file or an environment variable on the machine |
| Ops already there | The site, the season index and the feedback Worker deploy from `main` with `wrangler` ([`DEPLOYMENT.md` §11](../DEPLOYMENT.md#11-the-season-index)); the index's RPC failover (M5.36) is reusable | The scripts' RPC and keys (`DEPLOYMENT.md` §1) |
| Cost | Free plan, or 5 USD a month (section 5.2) | The machine's |

**Recommendation:** the Worker and its Durable Object, a Worker of its own, `jiro-ikusu-keeper`, on `jiro-ikusu.win/api/keeper/*`, so that its secret and its failures stay apart from the index's; with the same module runnable under Node (`scripts/contracts/keeper.mjs`), which the local-chain end-to-end tests use and the operator can run as a backup. One Durable Object per network serializes every send, so the key's nonce has one writer.

### 5.4 Its key

- **What it can do.** Pay gas for `revealRun` and `commitRunSigned`, which anyone may call. It is not `Season`'s operator, holds no role in `Challenge`, and cannot move ETH out of `Season`: only `claim`, to the caller's own prize, and `withdrawRake`, to the immutable treasury, send ETH (README §8.4). It cannot commit other journals than a player signed.
- **The worst case.** The key leaks: an attacker spends the keeper's balance. Or the keeper stops: reveals and commits are not sent, and the page's fallbacks take over. No player's funds or journals are at risk either way.
- **Custody.** A dedicated key, never the deployer's, the operator's or the tester's; on testnet, generated for the keeper alone. Set as the Worker secret `KEEPER_KEY` in the Cloudflare dashboard, never in `wrangler.toml` or GitHub, as `INDEX_TOKEN` is ([`DEPLOYMENT.md` §11](../DEPLOYMENT.md#11-the-season-index)). Anyone who can deploy the Worker can read it, which is the trust already placed in whoever merges to `main`. Without the secret the keeper idles and answers so.
- **Funding and cap.** The operator tops it up by hand; nothing refills it automatically, so a bug or a leak spends at most its balance. On testnet, 0.005 ETH covers about 1,400 typical runs at 0.02 gwei before the L1 fee (estimate, section 6). A daily check in `season-ops.yml` (`season.mjs status`) fails below a floor, such as a day of runs at the season's expected rate. Its address is published in `DEPLOYMENT.md`, so that its transactions can be told apart.
- **Mainnet.** A hot key with real ETH, still capped to a day or two of gas; custody joins the pre-mainnet prerequisites of [`ECONOMY.md` §4](../ECONOMY.md#4-pre-mainnet-prerequisites-not-scheduled).

### 5.5 Its API and abuse

| Request | Checks | Then |
|---|---|---|
| `POST /api/keeper/runs` `{challenge, runId}` | The Challenge is the newest generation's; the run exists, is not revealed and has not lapsed | Adds the run to the pending reveals; answers at once |
| `POST /api/keeper/commits` `{challenge, runId, journals, signature}` | The run is revealed and not committed, and within `commitRun`'s bound; each journal is at most 8,171 bytes, the largest valid journal (71 + 3 × 2,700; README §6.3), and decodes as journal v1; `eth_call` of `commitRunSigned` succeeds, which checks the signature | Sends it, and answers the transaction hash |
| `GET /api/keeper/health` | | The head it reads, its balance, the pending runs and its last error |

- **Cost bound.** Every send is simulated first, so an invalid request costs the keeper an RPC call, never gas. A valid commit costs at most a full commit's gas (section 4.7), and only once per run. Reveals cost about 63,000 gas once per run, whether or not anyone asked.
- **Access.** As the index's (plan M5.30): same-origin requests from the site, a per-address rate limit with a Workers rate-limiting binding, and the zone's WAF rule as a backstop. A refused or failed request leaves the player's page its fallback.
- **The keeper cannot censor a player for long.** If it refuses or withholds a commit, the page sends the direct `commitRun` after 30 s; if it does not reveal, the page does from half the window.

## 6. Gas, who pays, and the economy

At README §8.4's references, ETH at 1,700 USD and 0.02 gwei, before the L1 data fee (estimate, from section 4.7):

| Who | Today | Generation 5 |
|---|---|---|
| The player | `startRun` + `revealRun` + a typical `commitRun`: 291,705 gas, 0.0099 USD a run; c, the gas per game, is 3.3 % of f (repo, README §8.4) | `startRun`: 131,898 gas, 0.0045 USD a run; c is 1.5 % of f |
| The keeper | none | `revealRun` + a typical `commitRunSigned`: about 174,000 gas, 0.0059 USD a run: 9.9 % of a run's rake (0.06 USD), 12 % of the operator's cap (0.048 USD) |
| The keeper, six full journals | none | about 935,000 gas, 0.032 USD; about 2.0 million under EIP-7623's floor, 0.068 USD, above the rake |

**Who pays (owner decision).** The options:

1. **The house, from the rake** (recommended for testnet-2). No contract change; on testnet the gas is test ETH. The house condition of README §8.4 (D20) then counts the keeper's gas with proving and settling: the operator's spending per run, keeper included, stays at or below 80 % of the run's rake. At the references the keeper takes about an eighth of that cap, and runs whose proving and settling already sit near the cap (0.039 to 0.058 USD for the scripted players' average runs on the paid copies; repo, README §8.4) go over it more often.
2. **A keeper fee in the season's parameters,** carved from the run fee and paid to the keeper's address. It needs a new `Season` field, range and payout path, and a keeper address in `Season`, which section 4.1 avoids.
3. **The player, through a higher run fee.** Equivalent to option 2 for the player, with the money in the pot instead of with the keeper.

**Recommendation:** option 1 for testnet-2, recording the keeper's gas per run there; decide the mainnet answer with plan M5.13's settlement-cost design, which already weighs the cap.

**Effects on the economy** ([`ECONOMY.md`](../ECONOMY.md)):

- **Bots** gain the keeper as people do. Under the bot-neutral pot a perfect bot still gets back at most its fee; it now loses about 1.5 % of it in gas instead of 3.3 %, and a griefing bot pays half as much gas to move people's prizes to the treasury.
- **Abandoned purchases.** Every purchased run gets revealed, so the house pays about 63,000 gas, 0.002 USD, on runs nobody plays (estimate). Their games count with a ticket of 0 as before.
- **The threat table** (`ECONOMY.md` §3) changes in three rows: nonce preview narrows (section 4.1); censorship or latency near the deadline adds the keeper and its fallbacks; and a new row, the keeper's key and liveness (section 5.4).

## 7. README text, proposed

M5.38 makes these edits once the owner approves this design. Each quote replaces the text named; its section references become links in README, as README's own are.

**§7.2, step 2**, from "Once that block exists" to the end of its first bullet:

> 2. **Reveal.** Once that block exists, usually 10 to 20 seconds later, anyone may call `revealRun(runId)`; the operator's keeper does as soon as the block exists (`docs/keeper-design/`). It derives the run nonce from the block's hash (§6.4) and records `revealedAt = block.timestamp`. The hash did not exist when the player paid, so nobody can preview the levels and pay only for easy ones.
>    - **Anyone reveals; only the player commits.** The entropy is fixed by its block, so whoever reveals derives the same run nonce: a reveal decides only when the deadline clock starts, and an early one only shortens the time in which the nonce can be read before the clock starts. The player's page reveals the run itself if it is not revealed 128 blocks after the entropy block. The single commit fixes the run's journals, so it needs the player: their transaction or their signature.

**§7.2, step 3**, its first paragraph:

> 3. **Play and commit.** The player plays the six drawn levels (§8.2). The run is then committed once, after the reveal, with the journals in `levelIndex` order, in one of two ways:
>    - **Signed.** The player signs, with no transaction, the EIP-712 message `Commit(uint256 runId, bytes32 commitment)` in the domain named `Jiro-ikusu`, version `1`, with the chain's id and the `Challenge` address, where `commitment` is the run commitment of the six journals (§6.4). Anyone may then call `commitRunSigned(runId, bytes[6] journals, bytes signature)`, and the keeper does. It reverts unless the signature is the run's player's: an ECDSA signature by its address, or one its contract accepts under ERC-1271.
>    - **Direct.** The player calls `commitRun(runId, bytes[6] journals)`. The player's page does so if the signed commit has not landed 30 s after the player signed.
>
>    Either way the contract computes the run commitment from the journals, and records it with `committedAt = block.timestamp`. It never parses the journals: they are in the call to publish them *(P5)*. Anyone can replay a committed run from the call's data, read from the transaction, or from its trace if a smart-account wallet made the call. The commitment proves that this data is what was committed.

**§7.2, step 3, Deadline**, one sentence added after "`commitSlack` is a season parameter …":

> `committedAt` is when the commit lands, whoever sends it: a keeper's late commit makes the run late.

**§7.4**, in the second lever: "and loses its gas, about 3% of the fee" becomes "and loses its gas, about 1.5% of the fee".

**§8.4, the costs table**, the row "The player's `startRun`, `revealRun` and a typical `commitRun`" becomes two rows:

> | The player's `startRun` | 131,898 gas | 0.0045 a run: c is 1.5 % of f |
> | The keeper's `revealRun` and a typical `commitRunSigned`, paid by the house | about 63,000 + 110,000 gas | about 0.006 a run (estimate) |

and the house condition's cost cap reads "on revealing and committing it for the player, proving and settling it".

**§13**, a new row:

> | D25 | Who reveals and commits | **Decided** (owner, 2026-12-01, decision 9 and its extension; design approved on …): from generation 5, anyone may reveal a run, and the operator's keeper does as soon as its entropy block exists; the player signs the commit as an EIP-712 message, which anyone may send, and the keeper does. The player's only transaction is the purchase; the player's reveal and direct commit stay as fallbacks (§7.2, `docs/keeper-design/`). The house pays the keeper's gas from the rake on testnet. |

## 8. Generation 5: deploy gates and fork rehearsal

Generation 5 follows [`DEPLOYMENT.md` §2 and §4](../DEPLOYMENT.md#4-redeploy-and-generations), as generations 2 to 4 did: a new `Challenge` is a new generation of all four contracts, written at the front of `deployments/arbitrum-sepolia.json`, earlier generations unchanged.

**The fork rehearsal** (`scripts/contracts/fork-rehearsal.mjs`, extended by M5.39 and run by M5.42 against anvil forking Arbitrum Sepolia, with the season file testnet-2 will open with):

1. the preflight reads `ready: yes`, and the level tool passes the season's 16 paid levels;
2. the season opens;
3. run 1: the tester buys; a third address, the rehearsal's keeper, reveals; the tester signs `Commit` with ethers' `signTypedData` against the domain read from `eip712Domain()`; the keeper sends `commitRunSigned`; the run settles through the forked stop as its native replay says;
4. run 2: a signature by another key reverts with `BadCommitSignature`, a changed journal byte reverts with it too, and the tester's direct `commitRun` then commits;
5. the keeper module, run under Node against anvil, reveals a run once its entropy block exists and relays a signed commit;
6. the six-journal full commit goes in through `commitRunSigned`;
7. the closing preflight's solvency row and `isSolvent()` are true.

It records the gas of `revealRun` by a non-player, `commitRunSigned` (fixture and full) and the deployments.

**The deploy gates**, all before round F9's approval:

- `contracts`, `rust`, `web`, `e2e`, `e2e-zk` and `zk-prove` green on the PR's head, `contracts/abi/` regenerated;
- the fork rehearsal above passed at a recent block;
- `preflight.mjs --network arbitrum-sepolia --backend zk` reads `ready: yes`, with the RISC Zero stop not paused;
- if the core changed in the break, the four proof fixtures proven again on its image id, as M5.25 did; otherwise `ZkReferee` deploys with generation 4's image id;
- the keeper Worker (M5.40) deployed, its secret set and its address funded (round G9), and `/api/keeper/health` reading the head.

**After the deployment:** Sourcify `exact_match` for the four sources; `isSolvent()` true; `verify-proof.mjs --fixture challengeRun` accepted; `season.mjs status` passing, with the keeper's balance row; a run bought and played on the preview with the keeper revealing and committing it, its gas recorded; then testnet-2 opens on generation 5 by `season.mjs open`.

## 9. The client

`web/src/run/flow.ts` and `web/src/chain/contracts.ts`, on generation 5 and later (generation 4's flow stays for its runs):

- **After the purchase,** the page tells the keeper the run id, then polls `runs(runId).revealedAt` as it polls the entropy state today. When it turns non-zero, the page stores the reveal (`storeReveal`) and starts "Get ready". "Step 2 of 3 · Confirm the reveal" disappears from the usual path.
- **The reveal fallback.** At 128 blocks past the entropy block with no reveal, the page asks the wallet for `revealRun` with M5.37's re-prompts, as today, until the window closes.
- **The commit.** At the run's end the page computes the commitment from the six journals, reads the domain from `eip712Domain()`, and asks the wallet to sign (`signer.signTypedData`), after `requireNetwork`: MetaMask refuses typed data whose domain chain id is not the wallet's active chain (to verify in M5.41). It then posts the journals and the signature to the keeper and polls `committedAt`. "Step 2 of 2 · Sign your six games (no gas)".
- **The commit fallback.** If `committedAt` is still 0 thirty seconds after the signature, or the keeper refused the request, or did not answer, the page sends the direct `commitRun` with M5.37's re-prompts, as today, until the on-time deadline. A rejected signature prompt goes to the direct commit at once.
- **Funding** (`web/src/chain/funding.ts`): a run needs the fee and `startRun`'s gas only.
- **The thresholds** (128 blocks, 30 s) are client policies: they decide whether a run is on time when the keeper fails, so they freeze with the hidden-page policy while a season's runs can still be committed on time ([`SEASON_RUNBOOK.md` §2](../SEASON_RUNBOOK.md#2-freeze-rule)).

## 10. The season index and other readers

- **The keeper does not use the index for timing.** The index trails the head by 64 blocks and steps once a minute (section 5.2).
- **The index needs no schema change.** It stores `RunRevealed` and `RunCommitted`, whose signatures stay, and each commit transaction's input, whoever sent it.
- **Readers that decode commits** must also decode `commitRunSigned`: `calldata.ts`'s `commitRunCalls`, which finds a call by selector and run id, and through it the replay viewer, Season's Ranking (`ranking.ts`) and `settle.mjs`. The journals are its second argument, as in `commitRun`; the signature is ignored, and the commitment check stays the authority.
- **The index as a record.** For testnet-2's report, the keeper's latency per run, the reveal's block against the entropy block and the commit's time against the signature, can be read from the index and the keeper's logs.

## 11. Risks and open questions

| Risk or question | Effect | Mitigation or next step |
|---|---|---|
| The keeper is down or slow | Reveals and commits fall back to the wallet, with testnet-1's failure modes | The page's fallbacks at half the window and 30 s; the open-source keeper on the operator's machine as a second; `/api/keeper/health` in the daily check |
| A late keeper commit | The run is late: tickets 0 | The 30 s fallback; the slack; the keeper's latency measured on testnet-2 |
| The clock starts without the player | A player who paid and left gets a late run instead of a lapsed one: the same tickets, 0 | None needed; the page says the clock starts at the reveal |
| The keeper's key leaks | Its balance is spent | A dedicated key, a capped balance, manual top-ups, the daily balance check |
| The Free plan's 10 ms CPU limit | Signing or encoding may be cut off | Measured in M5.40; the Paid plan if needed (K6) |
| Durable Object alarms delayed up to a minute in a failover (docs) | A reveal may slip toward the window's end | The page's reveal fallback; the Node keeper as a second |
| Wallet support for `eth_signTypedData_v4` in wallet browsers on phones (docs/PHONE.md, M3.18) | A wallet that cannot sign uses the direct path | The direct `commitRun` stays; M5.41's Playwright stub and a manual run in MetaMask |
| A full-journal commit costs the house more than the run's rake | The house condition breaks on such runs | Counted under D20; option 2 or 3 of section 6 for mainnet |
| The keeper's gas on Arbitrum One, L1 data fee included | Unknown until measured; Arbitrum Sepolia's L1 share rose to 33 % of the deployment's gas on 2026-11-29 (repo, `DEPLOYMENT.md` §10) | Recorded per run on testnet-2; priced for mainnet with M5.13 |
| Should the keeper also settle? | It could send `settleRun` with the operator's proofs | Out of scope: settlement waits for a GPU session, not a deadline |

## 12. Decisions for the owner

The owner decided on 2026-12-01 that a keeper reveals each run (decision 9) and that the player signs the commit for the keeper to send. Decision 13 was dropped. These are the decisions the design leaves, numbered K1 to K10 so as not to be confused with the owner's numbered decisions of 2026-12-01:

| # | Decision | Recommendation | Why |
|---|---|---|---|
| K1 | `revealRun`: permissionless, or the player and one keeper address | Permissionless | The entropy is fixed by the block, a reveal can only start the clock earlier, which the keeper does on purpose, and no keeper address means no rotation by redeploy and no admin role (section 4.1) |
| K2 | `commitRunSigned`: anyone may send it, or the keeper only | Anyone | The signature binds the journals; the keeper then needs no role, and a second keeper or the operator can stand in (section 5.1) |
| K3 | Signatures: ECDSA and ERC-1271 (`SignatureChecker`), or ECDSA only | ECDSA and ERC-1271 | README §7.2 accepts smart-account players; the cost is one library call, and the keeper simulates before sending (section 4.4) |
| K4 | The typed data: `Commit(uint256 runId, bytes32 commitment)`, or the six journal hashes | The commitment | Same digest, scalar fields that every wallet signs (section 4.2) |
| K5 | Where the keeper runs | A Cloudflare Worker with one Durable Object, its module also runnable under Node as a backup on the operator's machine | Cron's minute does not fit the read window; alarms do; the operator's machine is not a server (sections 5.2, 5.3) |
| K6 | The Workers plan | Stay on Free unless M5.40 measures the 10 ms CPU limit binding; then the Paid plan, 5 USD a month | The keeper's work is mostly waiting on the RPC (section 5.2) |
| K7 | The keeper's key and cap | A dedicated testnet key as the Worker secret `KEEPER_KEY`, at most 0.005 ETH, topped up by hand, its balance checked daily, its address published | It can only spend its own balance (section 5.4) |
| K8 | Who pays the keeper's gas | The house, from the rake, on testnet-2, counted under D20's cap; the mainnet answer with M5.13 | No `Season` change now; about a tenth of the rake (section 6) |
| K9 | One generation 5 for the keeper and any core change of the break | Yes, if both are ready; otherwise the keeper alone, with generation 4's image id | A generation pins one image id; two generations in one break double the deployment and its rehearsal (section 4.6) |
| K10 | The fallback thresholds and the slack | The page reveals from 128 blocks past the entropy block, commits directly 30 s after the signature; `commitSlack` stays 120 s | Each leaves the wallet at least half its window today (sections 4.5, 5.2) |

## 13. Proposed work

Five items in milestone M5 of the plan, one pull request each, all waiting for the owner's approval of this design (round G8):

1. **M5.38, README and docs:** section 7's text, D25, `ECONOMY.md`'s threats and costs, the runbook's freeze and keeper check, `TESTNET.md`'s run steps.
2. **M5.39, the contracts:** permissionless `revealRun`, `commitRunSigned` with EIP-712 and `SignatureChecker`, tests, `contracts/abi/`, the fork rehearsal's new steps.
3. **M5.40, the keeper:** the Worker and its Durable Object, the Node runner, the API, the deploy.
4. **M5.41, the client:** the signed commit, the keeper's reveal, the fallbacks, the readers of `commitRunSigned`.
5. **M5.42, generation 5 on Arbitrum Sepolia:** the rehearsal, the gates and the deployment, with the keeper live (rounds F9 and G9).

M5.39 precedes M5.40 and M5.41; M5.42 needs M5.39 and M5.40; M5.41 merges once M5.42 has recorded generation 5, before testnet-2 opens.
