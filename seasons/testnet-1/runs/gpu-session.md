# testnet-1: GPU sessions

## Session 1, the rehearsal of 2026-12-01

- **Pod:** RunPod secure cloud, one NVIDIA GeForce RTX 4090, 0.89 USD an hour, pod `o0a27z8e4h3ex0`, image `runpod/pytorch:2.1.0-cu1281-torch280-ubuntu2404`. No key on it.
- **Started:** 2026-12-01 22:08 UTC. **Terminated:** 23:01 UTC. 53 minutes, about 0.75 USD.
- **Checkout:** branch `ops/testnet-1-runs` at `7a47998`, which is `main` at `d259a1d` plus the run files, at `/home/runner/work/jiro-ikusu/jiro-ikusu`.
- **Set-up:** 173 s. **Build** with `--features cuda`: 2,280 s.
- **`zk-host`:** sha256 `3fb666cb4d6fc0c4dc06b905504b03bf3cc6e194769c531de33917f4eb63c520`; `zk-host image-id` printed `0x796e514e18f7c57afebf8b56643d47f8ce5abf3f3070283a9ccc8a07b4fa7d22`, generation 4's, before any proof.
- **Proofs:** 14 runs in 659 s with `referee/zk/prove-runs.sh`, each `verified: yes`. `verify-proof.mjs` accepts runs 5, 8 and 16 through the season's referee (`eth_call`).
- **The run files** were exported by this session with `settle.mjs --export`, at the owner's request, with no key in its environment.

| Run | Segments | Proving s |
|---:|---:|---:|
| 2 | 15 | 40.8 |
| 3 | 18 | 45.8 |
| 5 | 11 | 31.9 |
| 6 | 19 | 58.3 |
| 7 | 13 | 38.8 |
| 8 | 34 | 105.5 |
| 10 | 14 | 38.0 |
| 11 | 14 | 39.4 |
| 13 | 19 | 48.4 |
| 14 | 13 | 35.6 |
| 15 | 16 | 43.1 |
| 16 | 11 | 30.5 |
| 17 | 18 | 47.3 |
| 18 | 15 | 40.0 |

## Session 2, after the season's end, 2026-12-03

- **Pod:** RunPod secure cloud, one NVIDIA GeForce RTX 4090, 0.89 USD an hour, pod `gm7sxkbzbndnw6`, the same image. No key on it.
- **Started:** 2026-12-03 17:31 UTC, ahead of the export. **Terminated:** 18:43 UTC. 72 minutes, about 1.05 USD.
- **Checkout:** `main` at the fixed path, with the run files of `ops/testnet-1-runs` at `2422a21`.
- **Set-up:** about 190 s. **Build** with `--features cuda`: 1,091 s, done at 17:52 UTC.
- **`zk-host`:** sha256 `998b85c8ef7cbef5d6c9f3c8758de193d37e01fc0ad1a65f9861b26553071190`; `zk-host image-id` printed `0x796e514e18f7c57afebf8b56643d47f8ce5abf3f3070283a9ccc8a07b4fa7d22` before any proof.
- **Proofs:** the 7 runs exported at 18:31 UTC, proven from 18:38 in 217 s, each `verified: yes`. The 14 runs of session 1 already had their proofs and were skipped.

| Run | Segments | Proving s |
|---:|---:|---:|
| 19 | 36 | 52.4 |
| 20 | 11 | 18.2 |
| 21 | 17 | 26.5 |
| 22 | 14 | 22.0 |
| 23 | 11 | 17.4 |
| 24 | 13 | 20.6 |
| 25 | 38 | 55.5 |

`verify-proof.mjs` accepts each of the 7 through the season's referee (`eth_call`). `settle.mjs --dry-run` at 18:43 UTC listed runs 19 to 25 and no other, after the last moment a run could commit: no run was left to prove, so the pod was terminated.
