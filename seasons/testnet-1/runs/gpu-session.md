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
