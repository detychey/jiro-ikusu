# Rules version 6 without the commit: tickets on the paid copies, and the 16 levels (plan M5.24)

Measured on 2026-11-29 for the owner's decision on the difficulty targets, as data for the retune between seasons. Rules version 6 is this PR's head; rules version 5 is `main` at `6efba72`, before it. Both use the release `jiro-tools` (Rust 1.98.0) with seed 1 and 1,000 Training runs per policy and level, unless the table says otherwise. The paid copies of `levels/paid/` (3 more lives, a target of 5,000 bp) have the same bytes under both rules versions.

A game's ticket is min(claim, target) / target, and 0 when the lives run out (README §8.4). The median ticket is min(median effective claim / 5,000, 1), from the playtest's quartiles. The mean ticket is the edge report's w̄ for a mix of that policy alone (`playtest --edge` run from a directory whose `levels/targets.json` names it).

## Summary

- **The reference mix's tickets on the paid copies barely move.** Bold never pressed X, so it plays exactly as on rules version 5: its mean ticket is 0.970, it runs out of lives in 2.9 % of games, and every level's median ticket is 1. The rules version 5 mix, bold and committer, averaged 0.980 with 1.4 % of games out of lives. People's average ticket w̄ therefore falls by about 0.01, and the bot edge ρ rises from 1.020 to 1.030.
- **Without X, the committer becomes the hedger.** It plays carefully at its last life and runs out of lives in 2.0 % of games, against 0.0 % for the committer that banked with X. It also clears more: 92.7 % on level 16, against 83.1 %.
- **Lives run out most on the twin-boss copies and the late levels:** 9.6 % of bold's games on 16, 8.0 % on 15, 6.7 % on 13 and 5.4 % on 10. Bold ran out of lives on the same games under rules version 5. The committer's X used to bank those games instead.
- **On the 16 levels**, the reference mix (bold since rules version 6) clears at the reset targets, and its median effective claim is 0 on levels 09 to 16.

## Paid copies, by level

Each cell: the games that ran out of lives (ticket 0) / the clear rate / the median ticket / the mean ticket.

| # | Level | v6 bold: lives out / clear / median / mean ticket | v5 bold: lives out / clear / median / mean ticket | v6 hedger: lives out / clear / median / mean ticket | v5 committer: lives out / clear / median / mean ticket |
|---|---|---|---|---|---|
| 01 | open | 0.1 % / 99.9 % / 1.000 / 0.999 | 0.1 % / 99.9 % / 1.000 / 0.999 | 0.0 % / 100.0 % / 1.000 / 1.000 | 0.0 % / 99.6 % / 1.000 / 0.999 |
| 02 | sentry | 0.3 % / 99.7 % / 1.000 / 0.997 | 0.3 % / 99.7 % / 1.000 / 0.997 | 0.1 % / 99.9 % / 1.000 / 0.999 | 0.0 % / 99.3 % / 1.000 / 0.997 |
| 03 | heavy | 0.0 % / 100.0 % / 1.000 / 1.000 | 0.0 % / 100.0 % / 1.000 / 1.000 | 0.0 % / 100.0 % / 1.000 / 1.000 | 0.0 % / 99.8 % / 1.000 / 0.999 |
| 04 | pair | 0.2 % / 99.8 % / 1.000 / 0.998 | 0.2 % / 99.8 % / 1.000 / 0.998 | 0.3 % / 99.7 % / 1.000 / 0.997 | 0.0 % / 99.3 % / 1.000 / 0.999 |
| 05 | comb | 2.1 % / 97.9 % / 1.000 / 0.979 | 2.1 % / 97.9 % / 1.000 / 0.979 | 1.5 % / 98.5 % / 1.000 / 0.985 | 0.0 % / 96.3 % / 1.000 / 0.988 |
| 06 | serpent | 2.2 % / 97.8 % / 1.000 / 0.978 | 2.2 % / 97.8 % / 1.000 / 0.978 | 1.4 % / 98.6 % / 1.000 / 0.986 | 0.0 % / 96.7 % / 1.000 / 0.995 |
| 07 | rush | 0.6 % / 99.4 % / 1.000 / 0.994 | 0.6 % / 99.4 % / 1.000 / 0.994 | 0.2 % / 99.8 % / 1.000 / 0.998 | 0.0 % / 98.5 % / 1.000 / 0.997 |
| 08 | storm | 0.4 % / 99.6 % / 1.000 / 0.996 | 0.4 % / 99.6 % / 1.000 / 0.996 | 0.2 % / 99.8 % / 1.000 / 0.998 | 0.0 % / 98.9 % / 1.000 / 0.997 |
| 09 | cross | 3.1 % / 96.9 % / 1.000 / 0.969 | 3.1 % / 96.9 % / 1.000 / 0.969 | 2.0 % / 98.0 % / 1.000 / 0.980 | 0.0 % / 94.7 % / 1.000 / 0.989 |
| 10 | maze | 5.4 % / 94.6 % / 1.000 / 0.946 | 5.4 % / 94.6 % / 1.000 / 0.946 | 3.3 % / 96.7 % / 1.000 / 0.967 | 0.0 % / 91.1 % / 1.000 / 0.986 |
| 11 | labyrinth | 2.3 % / 97.7 % / 1.000 / 0.977 | 2.3 % / 97.7 % / 1.000 / 0.977 | 2.1 % / 97.9 % / 1.000 / 0.979 | 0.0 % / 96.3 % / 1.000 / 0.997 |
| 12 | ring | 2.5 % / 97.5 % / 1.000 / 0.975 | 2.5 % / 97.5 % / 1.000 / 0.975 | 1.2 % / 98.8 % / 1.000 / 0.988 | 0.0 % / 95.3 % / 1.000 / 0.988 |
| 13 | trio | 6.7 % / 93.3 % / 1.000 / 0.933 | 6.7 % / 93.3 % / 1.000 / 0.933 | 5.6 % / 94.4 % / 1.000 / 0.944 | 0.0 % / 87.8 % / 1.000 / 0.972 |
| 14 | titan | 3.5 % / 96.5 % / 1.000 / 0.965 | 3.5 % / 96.5 % / 1.000 / 0.965 | 1.9 % / 98.1 % / 1.000 / 0.981 | 0.0 % / 94.1 % / 1.000 / 0.988 |
| 15 | swarm | 8.0 % / 92.0 % / 1.000 / 0.920 | 8.0 % / 92.0 % / 1.000 / 0.920 | 5.0 % / 95.0 % / 1.000 / 0.950 | 0.0 % / 86.1 % / 1.000 / 0.974 |
| 16 | doom | 9.6 % / 90.4 % / 1.000 / 0.904 | 9.6 % / 90.4 % / 1.000 / 0.904 | 7.3 % / 92.7 % / 1.000 / 0.927 | 0.0 % / 83.1 % / 1.000 / 0.963 |


The populations, over the 16 copies:

| People | Rules version | w̄ | ρ | Lives out |
|---|---|---:|---:|---:|
| the reference mix: bold | 6 | 0.970 | 1.030 | 2.9 % |
| the reference mix: bold and committer | 5 | 0.980 | 1.020 | 1.4 % |
| hedger alone | 6 | 0.979 | 1.020 | 2.0 % |
| committer alone | 5 | 0.989 | 1.010 | 0.0 % |

**The search bot** (plan M4.13), 3 runs of seed 1 per paid copy and rules version, 48 games each, at its default compute budget: it cleared all 48 games under both rules versions, so no game ran out of lives, and the median and mean tickets are 1.000 on every copy. It never pressed X under rules version 5 either: it pressed X only when it found no safe line at its last life, which no game reached.

| Rules version | Games | Lives out | Clear | Median ticket | Mean ticket |
|---|---:|---:|---:|---:|---:|
| 6 | 48 | 0 | 48 | 1.000 | 1.000 |
| 5 | 48 | 0 | 48 | 1.000 | 1.000 |

## The 16 levels: the reference mix against its targets

The v6 bands are the reset targets of `levels/targets.json` (owner, 2026-11-29: "Keep the zero, and reset the difficulty targets to version 6's measurements"), ±5 points. The v5 bands are those before. The floor of 500 bp no longer bounds the median effective claim (README §5, P11).

| # | Level | v6 mix (bold): clear | v6 band | v6 median effective claim | v5 mix (bold, committer): clear | v5 band | v5 median effective claim |
|---|---|---|---|---|---|---|---|
| 01 | open | 94.5 % | 89 to 99 % | 7832 bp | 91.6 % | 87 to 97 % | 7818 bp |
| 02 | sentry | 88.0 % | 83 to 93 % | 7776 bp | 82.8 % | 78 to 88 % | 7749 bp |
| 03 | heavy | 84.9 % | 80 to 90 % | 7642 bp | 78.9 % | 74 to 84 % | 7627 bp |
| 04 | pair | 83.0 % | 78 to 88 % | 7687 bp | 75.4 % | 70 to 80 % | 7648 bp |
| 05 | comb | 72.8 % | 68 to 78 % | 7579 bp | 64.9 % | 60 to 70 % | 7553 bp |
| 06 | serpent | 71.1 % | 66 to 76 % | 7591 bp | 63.0 % | 58 to 68 % | 7560 bp |
| 07 | rush | 56.3 % | 51 to 61 % | 8014 bp | 48.0 % | 43 to 53 % | 7737 bp |
| 08 | storm | 52.7 % | 48 to 58 % | 8005 bp | 43.0 % | 38 to 48 % | 7315 bp |
| 09 | cross | 49.2 % | 44 to 54 % | 0 bp | 39.8 % | 35 to 45 % | 6592 bp |
| 10 | maze | 38.8 % | 34 to 44 % | 0 bp | 29.9 % | 23 to 33 % | 4495 bp |
| 11 | labyrinth | 36.0 % | 31 to 41 % | 0 bp | 26.0 % | 21 to 31 % | 4626 bp |
| 12 | ring | 33.5 % | 29 to 39 % | 0 bp | 25.9 % | 21 to 31 % | 3928 bp |
| 13 | trio | 30.9 % | 26 to 36 % | 0 bp | 22.8 % | 19 to 29 % | 3340 bp |
| 14 | titan | 22.1 % | 17 to 27 % | 0 bp | 16.5 % | 12 to 22 % | 3269 bp |
| 15 | swarm | 19.5 % | 15 to 25 % | 0 bp | 14.0 % | 8 to 18 % | 2975 bp |
| 16 | doom | 14.8 % | 10 to 20 % | 0 bp | 10.4 % | 6 to 16 % | 2682 bp |
