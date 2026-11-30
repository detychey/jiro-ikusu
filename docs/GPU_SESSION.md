# The GPU session's brief

The brief for the agent, or the person, that runs the rented GPU proving a testnet season's scoring runs. Its first season is testnet-1. How settlement works, and its numbers, are in [`SEASON_RUNBOOK.md`](SEASON_RUNBOOK.md) §3 and §5; how to set up the machine is in [`referee/zk/README.md`](../referee/zk/README.md#proving-on-a-gpu). This page owns none of them: it says who does what, and what never happens on the GPU.

## Who does what

- **The GPU session proves, and nothing else.** A proof is public data. Never put `DEPLOYER_KEY`, `TESTER_KEY` or any other key on the GPU, and never send a transaction from it.
- **The operator session settles.** It holds the deployer key, exports the runs to prove, and settles each one with its proof (`web/scripts/settle.mjs`).

## Hard rules

- **The image id.** `zk-host image-id` must print the image id that the season's referee pins before any proof is made. For testnet-1, on generation 4 (rules version 6), that is `0x796e514e18f7c57afebf8b56643d47f8ce5abf3f3070283a9ccc8a07b4fa7d22`. If it differs, stop and report it: the chain rejects a proof made under another id.
- **The fixed path.** Build `zk-host` from `main` at `/home/runner/work/jiro-ikusu/jiro-ikusu`, with `--features cuda`. Built at any other path, the image id differs.
- **The freeze.** Change nothing under `core/`, `levels/`, the guest of `referee/zk/` or the season file while the season is open ([`SEASON_RUNBOOK.md`](SEASON_RUNBOOK.md) §2).

## The handoff

Run files and proofs move through git, as testnet-0's did (`seasons/testnet-0/runs/`), on the branch **`ops/<season>-runs`**, for example `ops/testnet-1-runs`:

1. The operator session runs `settle.mjs --export` and pushes the run files, `seasons/<season>/runs/run-*.json`, to that branch.
2. The GPU session pulls the branch into the checkout at the fixed path and runs `bash referee/zk/prove-runs.sh seasons/<season>/runs seasons/<season>.json`. It skips any run that already has its `.proof.json`, and writes a `.log` beside each run.
3. The GPU session commits only the new `run-*.proof.json` and `run-*.log` files to the same branch and pushes them. If its session may push only to another branch, it pushes there and says which.
4. The operator session settles with those proofs, runs the dry run again and exports any runs left. Repeat until the dry run lists none.

The two sessions can message each other when a batch is pushed, if each is given the other's session id.

## When

The dates are those of [`SEASON_RUNBOOK.md`](SEASON_RUNBOOK.md) §1. For testnet-1, in UTC:

| When | What |
|---|---|
| Mon 30 Nov, 18:00 | The season opens |
| Wed 2 Dec, 06:00 | Mid-season check. A GPU session here is **optional**, needed only when the scoring runs so far, doubled, exceed about 55 runs at the cap (§5) |
| Thu 3 Dec, 18:00 | The end: no run can be bought after it. A run bought before the end may still commit for about 22 minutes |
| Thu 3 Dec, about 18:30 | The operator exports the runs, and the **required** session starts. Start the pod early: the build alone takes about 35 minutes |
| Fri 4 Dec, 18:00 | Settlement ends, inclusive. Every proof must be settled before then, so aim to finish hours earlier |

## What to record

On testnet-1 the operator pays for every scoring run, and M5.6's report checks the cost cap against real runs (§3). For each run, keep its id, its segments and its proving time. `prove-runs.sh`'s `.log` files hold these. Then add `seasons/<season>/runs/gpu-session.md` with:

- the pod's type and price, its start and stop times;
- `zk-host`'s sha256.

## When something fails

- **A proof that fails its local check:** don't push it. Report the run id and its log.
- **CUDA errors or running out of memory:** see "The GPU libraries' versions" in [`referee/zk/README.md`](../referee/zk/README.md#proving-on-a-gpu). Try `--segment-po2 19`, then another pod.
- **No GPU to rent:** say so at once. The CPU fallback proves only 1 or 2 runs in 24 h (§5).
- **When the dry run lists no run left:** stop the pod. It is billed by the hour.
