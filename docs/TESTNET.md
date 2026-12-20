# Testing Jiro-ikusu on Arbitrum Sepolia

Testnet season 1 runs for 72 hours on Arbitrum Sepolia, from 30 November 2026 at 18:00 UTC to 3 December at 18:00 UTC, with test ETH only. Testnet seasons follow one another with a 24-hour break between them, while we adjust the game from your feedback. You play Challenge runs in the browser at [jiro-ikusu.win](https://jiro-ikusu.win/archive/); every run that scores is settled for you, and the season's pot is shared among all its games, each by its ticket. [`SEASON_RUNBOOK.md`](SEASON_RUNBOOK.md) gives the season's dates and how it is operated.

## 1. Before you play

- **A desktop browser with a keyboard,** and a browser wallet such as MetaMask. The Challenge page adds Arbitrum Sepolia to the wallet and switches to it.
- **Test ETH on Arbitrum Sepolia.** A run costs 0.000176 ETH, about 0.30 USD at the season's opening price of 1,700 USD an ETH, plus a little gas for its three transactions: 0.002 ETH covers about ten runs. When your wallet holds less than one run needs, the Challenge page shows how much, and these options (the faucet's requirements as its page stated them on 2026-11-29):

  | Option | What it requires | What it gives |
  |---|---|---|
  | [Alchemy Arbitrum Sepolia faucet](https://www.alchemy.com/faucets/arbitrum-sepolia) | At least 0.001 ETH and some past transactions on Ethereum mainnet, at the same address | 0.1 ETH every 24 hours |
  | [Ask us](https://jiro-ikusu.win/archive/feedback) | The Feedback page's private form: send your address | Enough for a few runs |

  The other faucets were down on 2026-11-30 (owner); if you have no mainnet history, ask us.
- **Practice first** in [Training](https://jiro-ikusu.win/archive/training): it is free, needs no wallet, and plays the 16 levels. Challenge plays their paid copies, which are easier: 3 more lives and a target of 50 % (§3).

## 2. Controls

| Key | Control |
|---|---|
| Arrow keys | Move: on the border, or into the field to cut; a cut runs two cells per tick |

There is no other control: no key ends a level early (rules version 6). Every direction can be rebound in the Controls panel, and the choice is kept in your browser.

## 3. Rules that matter for a run

- **You capture the field** by cutting from the border and back. A Challenge level is cleared at its target claim, 50 % of the field, and gives you 3 more lives than the same level in Training, whose targets are 70 % to 81.5 %. On the four levels with two bosses, a capture that separates them also clears the level once you hold half the target, 25 % of the field. A level lasts at most 3 minutes.
- **Running out of lives scores 0 for the level.** A level ends when it is cleared, at its time limit, or when the last life is lost; there is no key to bank a claim, so every cut until the end risks the claim you hold.
- **A run is six levels,** drawn from the 16 paid levels by the chain after you pay, and played back to back. Each level is one paid game.
- **Every game earns a ticket:** your claim over the level's target, capped at 1, or 0 when you ran out of lives. A cleared level is a full ticket.
- **The house bot plays too.** One bot run a day comes from `0x534379c3CB4119601811eCFE89DDd50bb4dF11B6`, the operator's tester key (README §7.4, D22). Its games share the pot like yours, and the season's report counts people's games apart from the bot's.
- **Every game of every run counts.** At the end of the season, the pot, the fees less the 20 % rake, is shared among all the season's games: the higher a game's ticket, the larger its prize, and no game earns more than its fee (README §8.4). While the season's average ticket is at least 0.8, a game's prize is its share of the pot by its ticket; below 0.8, a perfect game gets its fee back, about 0.05 USD of test ETH, and a game of ticket 0 still gets part of its fee back. A run you bought but never played or committed counts with tickets of 0. Prizes depend on no ranking: there is no best run. The Season's Ranking page orders players by projected prize, for display only (README §8.2).

## 4. A Challenge run, step by step

The Challenge page is the [home page](https://jiro-ikusu.win/archive/). Without a wallet it shows the season and offers Training; with one, connect it. A wallet you connected before reconnects by itself when you come back. During a run, the page shows only the run panel, beside the field, and the field; a line under the step, the run clock, always shows the time left for what comes next.

1. **Buy.** Press "Buy a run · 0.000176 ETH", then "Step 1 of 3 · Confirm the payment in your wallet": confirm `startRun` and its fee. If your wallet cannot pay a run, the button says how much test ETH one needs. If the wallet reports an error once you have confirmed, the page checks the chain for your payment, and says "Payment found" and goes on with the run, or that nothing was paid. On a phone or a tablet with no keyboard, the page offers Training in place of Buy: Challenge needs a keyboard for now.
2. **Reveal.** "Waiting for the draw (10–20 s)…", while the run clock counts down to the run's entropy block. Then "Step 2 of 3 · Confirm the reveal (gas only)": confirm `revealRun` before the run clock ("Confirm the reveal within 0:52") runs out, or the run and its fee are lost. If you cancel it, the page waits for you: press "Reveal run N now" in time.
3. **Get ready, then play** the six levels. A 3-s countdown on the field comes first; it uses 3 s of the run's 120 s of slack. The run's clock runs from the reveal: the run must commit within its playing time plus 120 s, which covers the countdown, the level transitions, a reload and the transactions, and the run clock shows what is left as "Time to spare". Each level's end shows on the field, with its claim and ticket, and a countdown to the next level. "End the run early" takes a second click within 4 s: the level in play and the levels left then play on without you, and usually score 0.
4. **Commit.** After level 6, "Step 3 of 3 · Confirm the commit": confirm `commitRun` before the run clock runs out. If the run is already late, the page asks first: a late run's games earn a ticket of 0, so you may commit it anyway, which publishes them and costs gas, or skip it. The results then list each level's claim and ticket, the run's tickets out of 6, and when the season settles and pays.
5. **Nothing else to do.** The operator settles every run with a ticket above 0 from the chain's data, so you send nothing. If you want to prove and settle a run yourself, download its run file from the [season page](https://jiro-ikusu.win/archive/season.html) and settle it before the season's settlement ends.
6. **Claim.** Once the season has closed, one day after its end, connect to the season page and claim the prize of your games: every player who bought a run has one.

## 5. Feedback

Two channels, both read by the team:

- **The [Feedback page](https://jiro-ikusu.win/archive/feedback.html)**, linked from every page's header: a short private form, mailed to the team. From the Challenge and Season pages, it attaches the page, season and run you were on, without showing them. Leave a contact if you want an answer.
- **An issue on [GitHub](https://github.com/detychey/jiro-ikusu/issues)**, in public. For a problem with a run, attach its run file from the season page, or the journal you downloaded from Training, and say what you saw.

Anyone can replay a committed run from the chain, so a run id is enough to start.

## 6. Known gaps

- **Test ETH only.** Nothing here has value, and the contracts are not audited.
- **The levels can be known up to 256 blocks before the reveal.** The run nonce comes from a block hash, readable as soon as that block exists, so a script can see the six levels about a minute before the clock starts. It cannot change them: a run whose reveal lapses is lost.
- **A lapsed reveal forfeits the run,** and its fee stays in the pot.
- **A reload closes the level in play.** It plays on without you, standing still, until it ends: at its time limit with your claim, or with zero if the minions take your last life first, which they usually do. The run resumes at the next level, and the time away uses up the 120 s of commit slack.
- **After the season's end,** no run can be bought, but a run bought before it can still be revealed and committed: connect, and the page resumes it.
- **Desktop and keyboard only.** There are no touch controls yet.
- **Your wallet's network can fail to send.** If the page says "Your wallet could not send the reveal (its network did not answer)", it asks your wallet again by itself a few times; confirm each prompt. If it then says that your wallet's network kept failing, open your wallet's network settings, set Arbitrum Sepolia's RPC to `https://arbitrum-sepolia-rpc.publicnode.com`, and press "Reveal run N now" or "Commit run N now" within the time shown.
