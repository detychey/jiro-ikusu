# Jiro-ikusu implementation plan

**Status: adopted on 2026-10-27. On 2026-10-28 the owner answered every open decision (README §13), and on 2026-10-29 D14, which M0.7's review raised. M0's rules freeze closed with M0.7: M0.1-M0.7 have all merged. M2, the browser, closed with M2.10 on 2026-10-31, and M1, the core, with M1.13 on 2026-11-02. M4, the referees and the contracts, closed with M4.14 on 2026-11-09: a run settled end to end on Arbitrum Sepolia. On 2026-11-10 the owner made the browser the game's platform, with a phone version later (README §13 D1). On 2026-11-11 the owner scheduled M3, that phone version, as the same web client made touch-first (README §13 D16); its first item is M3.11. On 2026-11-27 the owner put the phone version's remaining items (M3.14-M3.23) aside to reach testnet-1 faster, and chose the v1 payout for it (M5.14-M5.17). On 2026-11-30, the day testnet-1 opened, the owner chose a season index on Cloudflare for the season's history, with the chain as the referee (README §13 D24, M5.28), reversing M5.3's leaderboard without an indexer. M5 closed with M5.6 on 2026-12-20: testnet-1 opened, settled, closed and paid out (`docs/TESTNET-1-REPORT.md`).** This file is `IMPLEMENTATION_PLAN.md`, at the repository root. The PR that adds it also lists it in the README's "Repository files" and links it from README §9. It covers README §9 milestones M0 to M5. M6 (Superchallenge) is deferred ([`TODO.md`](TODO.md)).

[`README.md`](README.md) is the normative specification, and this plan turns it into 100 work items. Six are conditional (M1.14, M1.15, M3.21, M3.22, M4.10, M4.15) and three are optional (M3.20, M3.23, M4.13). A coding agent completes and checks each item as one pull request in the cloud container, and the user reviews and merges it. If this plan and the README disagree, the README wins. An item that needs a README change makes that change in its own PR and says so in the PR body.

The order:

1. **Gates before code** (M0.1-M0.4): a pinned toolchain, a session bootstrap, and CI checks that catch nondeterminism.
2. **Rules freeze** (M0.5-M0.7): every open decision except D2 and D7, and every "frozen in M0" placeholder, written into the README as exact, tagged text. D14, raised in M0.7's review, gets its exact rule in M1.18.
3. **The core** (M1): one rule area per PR, then golden vectors with per-tick traces that every later target must reproduce.
4. **Parallel tracks.** The contracts follow M0 (M4.3), and the level tool follows the format vectors (M2.4). Bots and levels follow replay (M1.8). Stylus gas and the zk trials follow the gameplay vectors (M1.9), and the zk proving pipeline follows the zk choice (M1.12). The browser follows the wasm build (M1.11). Measurements feed back into the work; they never block rule work.
5. **dApp and a testnet season** (M5).
6. **Phone version** (M3), from M3.11: the same web client made touch-first, on its own chain off M5's critical path (§12); phone Challenge after testnet-1 (P23).

Item count: M0 7, M1 18, M2 11, M3 13, M4 16, M5 35. Review findings split out of M4.12 add items from M4.17 on.

## Contents

1. [How to use this plan](#1-how-to-use-this-plan)
2. [Execution environment and what needs the user](#2-execution-environment-and-what-needs-the-user)
3. [Repository layout and toolchain](#3-repository-layout-and-toolchain)
4. [Milestone overview](#4-milestone-overview)
5. [M0 Rules freeze](#5-m0-rules-freeze)
6. [M1 Core](#6-m1-core)
7. [M2 Browser, levels and bots](#7-m2-browser-levels-and-bots)
8. [M3 Phone version](#8-m3-phone-version)
9. [M4 Referee and contracts](#9-m4-referee-and-contracts)
10. [M5 dApp and testnet season](#10-m5-dapp-and-testnet-season)
11. [Decision schedule](#11-decision-schedule)
12. [Dependency graph and critical path](#12-dependency-graph-and-critical-path)
13. [Human-in-the-loop checklist](#13-human-in-the-loop-checklist)
14. [Risk register](#14-risk-register)
15. [Open questions](#15-open-questions)
16. [Deferred work](#16-deferred-work)

## 1. How to use this plan

### 1.1 One work item, one PR

- **Ids.** Items are numbered `M<milestone>.<n>`. Ids are stable and never reused. A new item, whether split from an existing one or added as a follow-up, takes the next free number in its milestone. So numbers do not always follow dependency order; the "Depends on" column does.
  - Reserved: M4.15 for the Stylus gas optimization that M4.9 files if the gas gate fails (§4); M4.17 and up for review findings that M4.12 splits out.
- **Conditional items** (M1.14, M1.15, M3.21, M3.22, M4.10, M4.15) are built only if a measurement or a decision calls for them. The PR that rules one out marks it "not built" (or "deferred") in this file. M3.20, M3.23 and M4.13 are optional.
- **Depends on** means merged, unless the item is stacked on an open dependency (§1.2).
- **PR titles** start with the id, for example `M1.3 Level format v1, validity, rail and claim`.
- **Agents never push to `main` and never merge** their own PRs.
- **Sizes** count changed lines, excluding generated files (`vectors/`, `levels/*.bin`, `contracts/abi/`, lockfiles, `reports/`):

  | Size | Changed lines | Critical-path weight (§12) |
  |---|---|---|
  | S | up to 300 | 1 |
  | M | up to 1,000 | 2 |
  | L | up to 2,000, and finishable in one session | 3 |

- **Scope.** A PR contains only its item's deliverables. If an item outgrows L, or this plan is wrong, the PR updates this file, splits the item and explains why.

Each work item block has these fields:

| Field | Meaning |
|---|---|
| Goal | The one outcome the PR delivers |
| Deliverables | Files and changes the PR contains |
| Done when | Objective acceptance criteria; all must hold before merge. A line marked **(user)** can only be satisfied by the user (§1.2, step 7). |
| Verify with | Commands or checks that show each criterion |
| Skills | Skills to load before starting; "tier" names the extra `bootstrap.sh` tier to run |
| README | Sections the item implements or edits |
| Needs user | What only the user can do; "none" means agent-only |

### 1.2 Pick up, claim, resume, finish

1. **Find an eligible item.** List open and merged PRs with the GitHub tools. An item is eligible when:
   - each "Depends on" item is merged, or is open with every done-when line ticked except its (user) lines (then stack on it, step 3);
   - no open PR title starts with the item's id.
2. **Claim it.** Branch `m<milestone>-<n>-<slug>`, for example `m1-3-level-format`. If the session prescribes a branch name, use that one and keep the id in the PR title. Push the first commit and open a draft PR at once, titled with the id, with the body from the template. The draft PR is the claim.
3. **Stack on an open dependency** when needed: branch from the dependency's branch, set the PR base to it, and start the body with "Stacked on #N". When the base merges, retarget the PR to `main` (GitHub does this itself if head branches are deleted on merge) and rebase if needed. After any change to a base PR, rebase the PRs stacked on it.
4. **Resume.** Check out the draft PR's branch, read the PR's comments (the user's answers and reports arrive there), and continue from its unticked lines. The PR body is the state: a line is ticked only with its evidence.
5. **Checkpoint.** Push before a session ends. Items that span sessions list their checkpoints in the PR body. Time-bound checkpoints (M5.6) also get a reminder scheduled with `send_later`.
6. **Finish.** Every done-when line except the (user) lines is ticked with evidence, CI is green, and the user's step is written in the PR body as an instruction. Then mark the PR ready for review. Before the session ends, call `subscribe_pr_activity` on the PR, so the user's reply wakes a session; if that is not possible, the PR body tells the user to start a session with `resume M<x>`.
7. **Close the (user) lines.** The user answers in a PR comment, as text or as JSON in a fenced code block, or adds files to the PR branch with GitHub's "Upload files". The agent's tools read comment text but not files attached to comments, so anything the agent must commit or check comes as pasted text or as a file on the branch. The resuming agent commits the evidence (a report, a PASS list), ticks the (user) line, and says so in a comment. The user merges only after that.

### 1.3 Conventions for agents

- **Session start.** From M0.2 on, a SessionStart hook runs `scripts/bootstrap.sh core` in cloud sessions whose working directory is this repository. Claude Code reads project hooks only from the working directory's `.claude/settings.json`, so a session started with several repositories runs `bash scripts/bootstrap.sh core` itself first. An item that names another tier (`web`, `contracts`, `zk`) runs `bash scripts/bootstrap.sh <tier>` first.
- **Skills.** Load the skills an item lists before writing code. The project skills are:
  - [`deterministic-core`](.claude/skills/deterministic-core/SKILL.md)
  - [`journal-codec`](.claude/skills/journal-codec/SKILL.md)
  - [`parity-testing`](.claude/skills/parity-testing/SKILL.md)
  - [`onchain-referee`](.claude/skills/onchain-referee/SKILL.md)

  The ethskills are the `ethskills` index (M0.1), the `ship` guide and 19 topic skills (M0.3); `why` loads under the name `why-ethereum`. They are input, not project rules (README §12). Use the committed copies only. Never fetch from or send anything to ethskills.com, including the `feedback` POST and the "send a note via feedback" lines some of them contain, unless the user asks for it in the current session.
- **README first.** Read the README sections an item lists. The README is the rulebook; skills and this plan point to it.
- **ethblockdigger** supplies the ported files and patterns.
  - Commands in this plan expect a checkout at `../ethblockdigger`. If it is missing, attach it with `add_repo` and clone it.
  - Links point to `https://github.com/detychey/ethblockdigger/blob/main/`.
- **Changing a rule, a format, a level or a season parameter** follows the sync table that M0.1 puts in `CLAUDE.md`.
- **Measurements** (gas, cycles, timings, sizes) are committed to `docs/` or `reports/`, with the commit sha and tool versions. A number that exists only in a chat is lost.
  - Timing criteria in this plan are measured in the container: release build, 4 CPUs, with the command shown in the PR.
  - CI jobs have a `timeout-minutes` budget instead.
- **CI profile (P14).** M0.4 builds one of two profiles, chosen from the round A1 answer. The repository has used the public one since 2026-11-10 (round F3):
  - **public** (a public repository, or a plan with enough minutes): heavy workflows (`nightly`, `stylus-gas`, `zk-prove`, `e2e`) run on every `pull_request` that touches their paths, and scheduled runs are daily.
  - **private** (metered minutes, the expected case, §2): `ci.yml` groups its checks into at most five jobs (§3.4). Heavy workflows run only on `workflow_dispatch` or when the `ci:heavy` label is added to a PR (`pull_request` of type `labeled`). Scheduled runs are weekly.

  "This PR's `<workflow>` run" means a run on the PR's head: path-triggered in the public profile, label-triggered in the private one. To rerun a label-triggered workflow, remove the label and add it again.
- **Minutes budget.** `docs/TOOLING.md` records the billed minutes per run of each workflow, from the job timings that `actions_list` returns, and a monthly budget. Before triggering a heavy run, the agent sums this month's billed minutes the same way. If the run would exceed the budget, it skips the run and says so in the PR. The public profile has no budget: public repositories are not billed for standard runners.
- **Workflows.** Every workflow file follows these rules.
  - `ci.yml` runs on every `pull_request` with no branch filter, so stacked PRs run too, on pushes to `main`, and on `workflow_dispatch`. Only `ci.yml` jobs may be required checks. A job that depends on paths always starts, and skips its steps through a pinned path-filter step (dorny/paths-filter), so it always reports a status. On `workflow_dispatch`, every step runs.
  - Every other workflow (`nightly`, `pages`, `stylus-gas`, `zk-prove`, `e2e`, `season-ops`) declares a `pull_request` trigger for its profile: a `paths` filter that includes the workflow file itself and the directories it covers, or the `ci:heavy` label. It also declares `workflow_dispatch`, and `schedule` or pushes to `main` where needed. These workflows are never required checks.
  - **Evidence for a new workflow** is its `pull_request` run on the PR that adds it. GitHub runs `schedule` only on the default branch, and `workflow_dispatch` only for workflow files already on the default branch, so neither can prove the PR that adds the workflow. Later items may dispatch it on their own branch (`actions_run_trigger` with `ref`).
  - **Heavy runs** use a reduced case count on `pull_request` and the full count on `schedule`. A scheduled `nightly.yml` run skips its work when `main` has no commit since the previous scheduled run. No other workflow skips scheduled work.
  - **Concurrency.** Every workflow sets a `concurrency` group per workflow and ref. Pull-request runs cancel in progress. Runs that deploy or send transactions never do: `season-ops.yml`, and `pages.yml` on pushes to `main`, set `cancel-in-progress: false`.
  - **Caching and limits.** Every workflow caches Rust builds (Swatinem/rust-cache) and installed binaries (actions/cache), and gives every job a `timeout-minutes`.
  - **Results the agent needs** (gas tables, cycle tables, proof fixtures, preview URLs) are printed to the job log between `=== BEGIN <name> ===` and `=== END <name> ===`, and read with `get_job_logs` (`tail_lines`). Job summaries and artifacts are secondary outputs.
- **Downloads.**
  - Pin every installer to an explicit version, for example `foundryup --install <version>` or `sp1up --version <version>`. A pinned installer fetches release assets from `github.com/<owner>/<repo>/releases/download/...`, which the proxy serves.
  - `api.github.com`, release-note pages, and the pages of repositories not attached to the session are refused (403). `raw.githubusercontent.com` and `git clone` work. `add_repo` cannot open third-party repositories; use it only for git clones. Versions are read from the installed tools, never from release notes.
  - When an installer insists on the API, `scripts/bootstrap.sh` downloads the pinned asset by its direct URL and checks its sha256. This is the documented install path, not a workaround.
- **Secrets.** Keys and tokens are never committed and never printed. Every key is testnet-only, except the prover-network credential, which may hold mainnet funds: the main prover networks bill on mainnet chains (M1.16 and M1.17 record which chain, token and minimum deposit). That credential lives in its own account, funded up to a spend cap the user sets.

  | Secret | Store | Used by | Set in round (§13) | First item |
  |---|---|---|---|---|
  | `CLOUDFLARE_API_TOKEN` (Cloudflare Pages Edit on the account, DNS Edit on the `jiro-ikusu.win` zone; from M5.23 also Workers Scripts Edit on the account and Workers Routes Edit on the zone), `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions repository secrets | `pages.yml` | A1 | M2.2 |
  | `INDEX_TOKEN`, the operator's token for the season index | A secret of the `jiro-ikusu-index` Worker, set in the Cloudflare dashboard; the same value as `JIRO_INDEX_TOKEN` on the operator's machine; never in GitHub | `web/indexer/`; `web/scripts/settle.mjs --from-index` | G7 | M5.30 |
  | `FEEDBACK_TO`, the feedback inbox | A secret of the `jiro-ikusu-feedback` Worker, set in the Cloudflare dashboard; never in GitHub | `web/feedback/` | M5.23 | M5.23 |
  | `DEPLOYER_KEY` | Cloud-environment variable; on the operator's proving machine for M5.6 | `scripts/contracts/deploy.mjs` in the container; `season.mjs open`; `web/scripts/settle.mjs` | F2 | M4.14 |
  | `TESTER_KEY` | Cloud-environment variable; also an Actions secret for `season-ops.yml` | e2e on Sepolia; `season.mjs` close, withdraw and claim; bot runs | F2 | M4.14, M5.8 |
  | Prover-network credential (name set by the framework) | Cloud-environment variable; also an Actions secret if a workflow proves | `prove`, `settle.mjs` | B3 or F0; G2 for the Actions secret | M4.8, M4.10 |

  - Cloud-environment variables reach only sessions started after they are set, and the environment's setup script cannot read them. An item that needs one continues in a fresh session.
  - `stylus-gas.yml` and `e2e.yml` use nitro-devnode's public prefunded development key, which is not a secret.
- **Fail loud.** If a "done when" line cannot be verified, the PR says so and leaves it unticked.

### 1.4 How acceptance is checked

- **The PR body** follows the template from M0.1: the item id, the item's "Needs user" text, and the "done when" checklist. Each ticked line carries its evidence: the command and the tail of its output, or a CI run link.
- **CI must be green.**
- **Gates are shown to fail.** Where an item says to show a gate failing, the agent pushes a scratch commit that breaks the gate, links the failing run, and reverts the commit before review. A gate that is a local script may show its failing output in the PR instead, but each new CI gate fails once in CI.
- **(user) lines** cover gating play tests and repository answers. Play steps run on the PR's own build: the PR's preview URL (M2.2 gives every PR one).
- **Impression plays** (M2.2, M2.10) are not done-when lines and don't gate the merge. Their feedback becomes a follow-up item if it calls for a change.
- **Milestone-closing PRs** (M0.7, M1.13, M2.10, M3.19, M4.14, M5.6) update the README status line and the status line of this file.

### 1.5 How the user reviews

- **Read the PR body top first:** what the item needs from you, then the decisions it makes and its README diff.
- **Your steps.** A PR marked ready may still have (user) lines open. Answer in a comment, or upload files to its branch; merge once the agent has ticked the line.
- **Stacked PRs** are merged bottom-up, with merge commits as the repository does today, not squash merges, so stacked branches retarget cleanly.
- **Decision items.** Merging is the approval. To change a decision, leave a review comment; the agent edits the PR before merge.
- **Owner rounds** (§13) list the decisions, tests and settings in dependency order, and mark the ones on the critical path. Routine review and merge of agent-only items is not listed there.
- **Review load.** Most items are S or M. The docs-only freeze PRs (M0.5-M0.7) deserve the most careful reading: everything later is built on them.

## 2. Execution environment and what needs the user

The agent works in an ephemeral cloud container. These facts were checked on 2026-10-27; M0.2 and M0.4 re-check them and record the results in `docs/TOOLING.md`.

| Area | State | Consequence for the plan |
|---|---|---|
| Rust | 1.97.0 stable via rustup. Targets `wasm32-unknown-unknown` and `riscv32im-unknown-none-elf` install fine. The system `llvm-nm` is LLVM 18. | M0.2 installs ethblockdigger's 1.98.0 pin and rustup's `llvm-tools`, which matches rustc's LLVM |
| Other runtimes | Node 22, npm 10, Python 3.13, CMake 3.28, jq; apt is reachable | npm-hosted tools (solc, binaryen, Playwright, wrangler) are preferred; system packages come from apt |
| Compute | 4 CPUs, 15 GB RAM, no swap, about 30 GB free disk, no GPU | zk proving runs on CPU only. The onchain-verifiable wrapping step of SP1 and RISC Zero runs in Docker by default and may need more RAM than this (M1.16, M1.17, M4.8 measure). |
| Docker | CLI present, no daemon running; untested whether `dockerd` can be started | nitro-devnode runs on GitHub Actions runners (M4.2, M4.16); a local daemon is the secondary route |
| Not installed | Foundry (`forge`, `cast`), solc, wasm-pack | M0.2 probes them. The wasm build avoids wasm-pack. |
| GitHub downloads | `api.github.com`, release-note pages, and the pages of repositories not attached to the session return 403. Release assets under `github.com/<owner>/<repo>/releases/download/` are served (206 for the Foundry tarball and for SP1's `cargo_prove`), and so is `raw.githubusercontent.com`. | Pinned installers and direct asset URLs (§1.3). M0.2 records, per tool, which URLs it fetches and whether they are API or asset URLs. |
| GitHub repository | `detychey` is an organization, and all its repositories are private, `jiro-ikusu` and `ethblockdigger` included. On GitHub Free, an organization gets 2,000 Actions minutes a month for private repositories, shared by all of them, and each job is billed rounded up to the minute; ethblockdigger's referee job took about 4 minutes. Private-repository runners have 2 vCPUs and about 7 GB RAM; public-repository runners have 4 vCPUs and 16 GB. | The private CI profile (§1.3, M0.4) and a minutes budget. Round A1 asks for an Actions spending limit, a paid plan, or a public repository (§15, question 15). On the free plan, branch protection and GitHub Pages are unavailable for private repositories. |
| GitHub tools | MCP tools: open PRs, add labels, trigger and read workflows (`actions_run_trigger`, `actions_list`, `get_job_logs`), subscribe to PR activity (`subscribe_pr_activity`) | Whether artifacts can be fetched into the container is untested; M0.4 checks. Until then, results travel through log markers (§1.3). The user's replies wake a subscribed session (§1.2). |
| Sessions | Ephemeral | A tiered bootstrap and a hook (M0.2), draft-PR claims (§1.2). Everything worth keeping is committed. |

Only the user can:

- approve decisions, by merging;
- answer the repository questions: license, visibility, Actions plan or spending limit, preview privacy;
- change repository settings: enable Actions, set required checks where the plan allows;
- set Actions secrets and cloud-environment variables;
- satisfy (user) lines: play-test in the browser, and paste the results;
- create and fund testnet keys, and fund their own browser wallet;
- open a prover-network account and approve its spend cap, if one is needed;
- approve the scheduled season operations;
- recruit testers.

§13 groups these into owner rounds.

## 3. Repository layout and toolchain

### 3.1 Layout

```text
core/                jiro-core: no_std, no alloc. Rules, codec, seeds, state hash, Recorder
shell/               jiro-shell: no_std, not consensus. Dirty-cell diff for the web app;
                     never hashed
tools/               jiro-tools: native CLI (vectors, replay, level, playtest, calibrate,
                     difffuzz)
tools/xcheck/        Node + ethers: worked examples and keccak/deadline fixtures
web/                 Vite + TypeScript app. web/wasm is jiro-wasm (cdylib)
referee/stylus/      jiro-referee-stylus
referee/zk/          guest and host of the chosen zkVM, own workspace
contracts/           Solidity sources, tests, abi/ (generated)
levels/              src/*.txt sources, NN-name.bin, targets.json, README.md (generated)
vectors/             format/, game/, levels/, derivations.json, COVERAGE.md, README.md
seasons/             calibration-1.json (M2.9), testnet-0.json (M4.14), testnet-1.json (M5.5)
scripts/             bootstrap, CI checks, float-probe/ (own workspace),
                     contracts/ (Node package: deploy, preflight, e2e, localnet, stylus-gas,
                     activation, season operations, fork rehearsal, Sourcify verification;
                     nitro/ holds the vendored dev-node script)
docs/                TOOLING, VERIFICATION, ECONOMY, DEPLOYMENT, SEASON_RUNBOOK,
                     TESTNET, TESTNET-1-REPORT
reports/             playtest, calibration and bot reports
deployments/         one record per network, with a list of contract generations
.github/workflows/   ci, nightly, pages, stylus-gas, zk-prove, e2e, season-ops
```

`tools/` and `shell/` are not in README §3's table yet; M0.4 adds them (P3).

**Cargo workspaces.**

- The root workspace holds `core`, `shell`, `tools`, `web/wasm` and `referee/stylus`.
- `referee/zk/` and `scripts/float-probe/` are separate workspaces, because they have their own targets, profiles or toolchains. So is the zk guest, if the framework builds it on its own.
- Cargo ignores the root profiles inside a separate workspace, so each workspace root repeats the profiles of §3.3. `scripts/check-profiles.sh` (M0.4) enforces this.

### 3.2 Pins

| Tool | Pin | Set in |
|---|---|---|
| Rust | 1.98.0, as ethblockdigger's [`referee/rust-toolchain.toml`](https://github.com/detychey/ethblockdigger/blob/main/referee/rust-toolchain.toml); otherwise the newest version that installs (P1) | `rust-toolchain.toml`, CI |
| Rust targets | `wasm32-unknown-unknown`, `riscv32im-unknown-none-elf`, and `riscv64imac-unknown-none-elf` as a 64-bit width check | `rust-toolchain.toml` |
| Rust components | clippy, rustfmt, llvm-tools | `rust-toolchain.toml` |
| Core MSRV | `rust-version` = the oldest rustc among the zkVM toolchains recorded by M0.2 (`rustc +succinct --version`, `rustc +risc0 --version`), if older than the pin | `core/Cargo.toml` (M1.1), targets job |
| tiny-keccak | 2, `keccak` feature; the core's only direct dependency | `core/Cargo.toml` |
| stylus-sdk | 0.10.8, as ethblockdigger | `referee/stylus/Cargo.toml` |
| cargo-stylus | 0.10.10, as ethblockdigger's preflight | `scripts/bootstrap.sh`, workflows |
| wasm-opt | npm `binaryen@120.0.0` | `referee/build-wasm.sh` |
| Node, npm | 22, 10 | CI, `web/`, `tools/xcheck/`, `scripts/contracts/` |
| ethers | 6, exact version in each lockfile | `tools/xcheck/`, `web/`, `scripts/contracts/` |
| solc | 0.8.28 with ethblockdigger's `evmVersion` (shanghai) | `contracts/` |
| OpenZeppelin | 5, exact version | `contracts/` |
| Contract toolchain | Foundry at an exact version, or ethblockdigger's harness, chosen by the M0.2 probe (P2) | `contracts/`, `scripts/bootstrap.sh` |
| Foundry in workflows | `foundry-rs/foundry-toolchain` at an exact version, whatever P2 decides, because nitro-devnode's script calls `cast` | `stylus-gas.yml`, `e2e.yml` |
| Playwright, wrangler | versions recorded by M0.2 | `scripts/bootstrap.sh`, lockfiles |
| nitro-devnode | `run-dev-node.sh` vendored from OffchainLabs/nitro-devnode at a fixed commit sha, and `NITRO_NODE_VERSION` set explicitly (M4.2) | `scripts/contracts/nitro/`, `stylus-gas.yml`, `e2e.yml` |
| GitHub Actions | each third-party action at an exact version | workflows |
| zkVM toolchain | RISC Zero (M1.12): `risc0-zkvm` `=3.1.0` and `risc0-build` `=3.0.7` (M5.10; `=3.0.6` before), Rust toolchain `r0.1.97.0` (`rustc 1.97.0-dev`) | `referee/zk/`, `scripts/bootstrap.sh` (`zk` tier) |

### 3.3 Cargo profiles and core lints

```toml
[profile.dev]
overflow-checks = true
[profile.test]
overflow-checks = true
[profile.bench]
overflow-checks = true
[profile.release]
overflow-checks = true
lto = true
codegen-units = 1
panic = "abort"
strip = true
[profile.stylus]
inherits = "release"
opt-level = "z"
```

- README §3 requires `overflow-checks = true` in every build profile, so that all builds behave the same. Every workspace root of §3.1 carries these lines.
- `release` keeps opt-level 3 for native tools, bots and `--release` test suites, so time gates measure fast code. `referee/build-wasm.sh` builds with `--profile stylus`, the size settings of ethblockdigger's [`referee/Cargo.toml`](https://github.com/detychey/ethblockdigger/blob/main/referee/Cargo.toml).

`jiro-core` and `jiro-shell` start with:

```rust
#![no_std]
#![forbid(unsafe_code)]
#![cfg_attr(not(test), deny(clippy::float_arithmetic, clippy::unwrap_used,
    clippy::expect_used, clippy::panic, clippy::arithmetic_side_effects,
    clippy::indexing_slicing))]
```

- Grid access goes through a bounded cell-index type and `get`, so stepping code cannot index out of bounds: y × 60 + x from two `u8` coordinates can reach 15,555.
- With `forbid(unsafe_code)` the core cannot own a mutable static. Its large buffers (grid, capture stack, journal) are fixed-size fields of the structs that use them (`Game`, `Recorder`), or are passed in as `&mut`. The targets place those structs in their own memory, with whatever minimal `unsafe` or cell type their platform needs: `jiro-wasm` in statics.
- `jiro-wasm` is `no_std` only on wasm32: `#![cfg_attr(target_arch = "wasm32", no_std)]` with `#[cfg(target_arch = "wasm32")] #[panic_handler]`. Host builds of the workspace (clippy, build, test) then use std.

### 3.4 CI jobs

The workflow rules of §1.3 apply to every row. In the private profile, `ci.yml` groups its rows into the four jobs named in the last column; each row becomes a step group of that job, behind the same path filter. "Job" in the items below means the row.

| Job | Workflow and trigger | Added by | Checks | Private profile |
|---|---|---|---|---|
| rust | `ci.yml` | M0.4 | `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test --locked` (debug) | rust |
| rust-release | `ci.yml` | M0.4 | `cargo test --workspace --release --locked`. Heavy tests carry `#[cfg_attr(debug_assertions, ignore)]`, so only this job runs them. | rust |
| targets | `ci.yml` | M0.4; MSRV build from M1.1 | `jiro-core` release builds for the three targets; an MSRV build | rust |
| determinism | `ci.yml` | M0.4 | No float tokens in source. No soft-float references in the project-crate members of the float probe, built for `riscv32im-unknown-none-elf`. No `usize` in state, hashing or codec signatures. `overflow-checks = true` in every profile of every workspace root. CI toolchain equal to `rust-toolchain.toml`. Every rule unit of README §4 tagged (`check-rule-tags.sh`, M0.5). | rust |
| vectors-drift | `ci.yml` | M1.2, M1.4; version gate from M1.9 | Regenerate `vectors/`, then `scripts/check-drift.sh vectors/`; `scripts/check-rules-version.sh` | rust |
| wasm-parity | `ci.yml` | M1.11 | Every vector through `jiro-wasm` under Node; wasm size and sha256 | rust |
| zk-exec | `ci.yml` (job-level path filter); full set in `nightly.yml` | M1.12 | Executor outcomes and trace digests equal native on a vector subset; a dev-mode round trip | zk-exec: its own job, for its own build cache and time limit, since a cold build of the host takes about an hour (M1.12) |
| difffuzz | `ci.yml` (fixed seed); `nightly.yml` (rotating seed) | M1.13 | Native, wasm and the zk executor agree on random cases | rust |
| stylus | `ci.yml` | M4.1 | Generate the 200 fixed difffuzz cases, then TestVM replay of the vectors and the cases; size gate; sha256 | rust |
| web | `ci.yml` | M2.1 | `npm ci`, typecheck, lint, vitest, build | web |
| levels-drift | `ci.yml` | M2.4 | Rebuild `levels/` and `levels/README.md`, then `scripts/check-drift.sh levels/` | rust |
| contracts | `ci.yml` | M4.3 | Contract tests; regenerate `contracts/abi/`, then `scripts/check-drift.sh contracts/abi/` | contracts |
| nightly | `nightly.yml`: `pull_request` at reduced counts, `schedule` at full counts | M1.10; extended by M1.12, M1.13, M2.9 | Long property runs, 100,000 random journals, the minion coverage long run, difffuzz, the zk-exec full set, `calibrate --check` | heavy |
| pages | `pages.yml`: `pull_request` and pushes to `main` | M2.2 | Build, Playwright smoke test, Cloudflare Pages deploy: one preview per PR, production on `main` | own workflow |
| stylus-gas | `stylus-gas.yml`: `pull_request` on `core/`, `referee/`, `vectors/`, its script and itself | M4.2; gate set from M4.9; `cargo stylus verify` dispatch from M4.14 | The deployed wasm on nitro-devnode: outcomes equal native on the vectors and the 200 fixed cases, gas per vector | heavy |
| zk-prove | `zk-prove.yml`: `pull_request` on itself and the host's prove module; `workflow_dispatch` | M4.8 | A real proof, the wrapping step, timings, the proof fixture | heavy |
| e2e | `e2e.yml`: `pull_request` on `contracts/`, `scripts/contracts/`, `referee/` and itself | M4.16 | Contract end-to-end run on nitro-devnode with the real referee | heavy |
| season-ops | `season-ops.yml`: daily `schedule`, `workflow_dispatch`, `pull_request` on itself and `season.mjs` | M5.8, M5.5 | Season status and solvency, close and rake withdrawal (M5.8); the tester's daily bot run (M5.5) | own workflow |

## 4. Milestone overview

Each milestone's README §9 "done when" closes when these items merge:

| Milestone | README §9 done when | Closed by |
|---|---|---|
| M0 Rules freeze | No open decision blocks M1 | M0.2, M0.5, M0.6, M0.7 |
| M1 Core | Tests pass; vectors committed; zkVM chosen; cycle counts recorded | M1.9, M1.10, M1.12, M1.13 |
| M2 Browser | All 16 levels playable; bot clear rates on target | M2.9, M2.10 |
| M3 Phone version | Training plays by touch and installs on iOS and Android; Challenge runs played by touch on phones commit on time on testnet | M3.19 |
| M4 Referee and contracts | A run settled end to end on testnet. A level verifies within 1M gas on Stylus, or the zk fallback's costs are measured. | M4.14, with the gas gate below measured in M4.9 |
| M5 dApp and season 1 | A full season closes and pays out on testnet | M5.6 |

**The M4 gas gate**, defined once here:

- **Gate set:** for each of the 16 levels, `vectors/levels/NN-worst.json` (the longest bot journal) and `vectors/levels/NN-synthetic.json` (a synthetic worst case on that level), both produced by M2.9.
- **Metric:** `eth_estimateGas` of one `verify` call on nitro-devnode, the metric of ethblockdigger's B2 measurements.
- **Gate:** the maximum over the gate set is at most 1,000,000.
- Other vectors, `worst-case` and the full journal included, are reported but do not gate. Numbers measured before M2.9 (M4.2) are provisional.

## 5. M0 Rules freeze

| ID | Title | Depends on | Size | Needs user |
|---|---|---|---|---|
| M0.1 | Agent workspace files and license | none | S | Answer the repository questions; confirm the Cometh rules |
| M0.2 | Environment probe, toolchain pins, tiered bootstrap | M0.1 | M | Review the hook and bootstrap |
| M0.3 | Import the ethskills `ship` guide and topic skills | M0.1 | S | Read the imported text; approve dropping `feedback` |
| M0.4 | Cargo workspace, CI gates, README §3 layout | M0.2, M0.5 | M | Required checks, if the plan allows |
| M0.5 | Rules freeze A: rule decisions, pinned details, rule tags | M0.1 | M | Approve the pinned details and the crate and contract names |
| M0.6 | Rules freeze B: byte formats, procedures, worked examples | M0.5 | M | Approve the formats |
| M0.7 | Rules freeze C: run, settlement and season; close D10 | M0.2, M0.6 | M | Choose settlement, publication and the draw check; approve the D10 qualification |

#### M0.1 Agent workspace files and license

- **Goal:** every agent session loads the same project rules, the reference in `GUIDELINES.md` to `.claude/AGENTS_COMETH.md` resolves, and the repository has a license.
- **Deliverables:**
  - `CLAUDE.md`. It imports `@.claude/AGENTS_COMETH.md` and `@GUIDELINES.md`, and states:
    - `README.md` is the normative specification, and `IMPLEMENTATION_PLAN.md` is the work breakdown. Follow its §1 to pick up, claim and finish items.
    - Use the committed ethskills copies under `.claude/skills/`. Never fetch from or send anything to ethskills.com, including the `feedback` skill's POST and the "send a note via feedback" lines of other ethskills, unless the user asks for it in the current session.
    - Milestone-closing PRs update the README status line and the plan's status line.
    - The sync table below, modeled on the file list of ethblockdigger's [`CLAUDE.md`](https://github.com/detychey/ethblockdigger/blob/main/CLAUDE.md) `balancing.md` rule.

      **Behavior change** means a change that alters the outcome, error code or trace of a committed vector, or that implements an edit to README §4-§6 rule text made after that rule was first implemented. Implementing a frozen rule for the first time is not a behavior change: `RULES_VERSION` stays, and vectors are added, not modified. M1.9's version gate checks this.

      | A change to | Also, in the same PR |
      |---|---|
      | `core/src/**` that changes behavior | Bump `RULES_VERSION`. Update README §4-§6. Regenerate `vectors/` and explain the moved outcomes. Once M2.6 has merged, rerun the playtest, regenerate its report and rebuild `levels/README.md`, whose measured clear rates come from it. Once M2.9 has merged, rerun `calibrate --check`: regenerate the calibration file in place until a season that references it has opened, and write a new calibration file for a new season after that. |
      | a byte format | Bump the format's version; regenerate `vectors/format/` |
      | `core/src/consts.rs` | README §2, §4 and §5 |
      | `levels/src/**` | Rebuild `levels/*.bin` and `levels/README.md`. Once M2.6 has merged, the playtest report, then `levels/README.md` again, whose measured clear rates come from it. Once M2.9 has merged, the calibration rule above. |
      | `seasons/*.json` | README §8.4 and `docs/ECONOMY.md` |
      | `contracts/src/**` | Regenerate `contracts/abi/` (from M4.3); the threat table of `docs/ECONOMY.md`, if a mitigation moved |

      Owners of numbers: README §4 and §5 own the rule numbers and defaults; `levels/README.md`, generated from `levels/src/`, owns the per-level knobs; `seasons/*.json` own the season parameters; `docs/ECONOMY.md` derives from them and owns none.
  - `.claude/AGENTS_COMETH.md`, copied byte for byte from ethblockdigger's [`AGENTS_COMETH.md`](https://github.com/detychey/ethblockdigger/blob/main/.claude/AGENTS_COMETH.md).
  - `.claude/skills/ethskills/SKILL.md`, copied byte for byte from ethblockdigger's [`.claude/skills/ship/SKILL.md`](https://github.com/detychey/ethblockdigger/blob/main/.claude/skills/ship/SKILL.md). That file is the ethskills root index (`name: ethskills`), not the `ship` guide, so it gets the directory of its declared name. M0.3 imports the real guide.
  - `LICENSE`, per the owner's answer in this PR (§15, question 14).
  - `.gitignore`: `target/`, `node_modules/`, `dist/`.
  - `.github/pull_request_template.md`:
    - the item id, what the item needs from the user, and the done-when checklist with evidence, (user) lines marked;
    - a determinism checklist: Rules touched? `RULES_VERSION` or format version bumped (yes; no, with the reason; or "N/A, first implementation")? README §4-§6 updated? `vectors/` regenerated? `levels/README.md` regenerated? Calibration rerun?
  - The README "Repository files" list, updated with `CLAUDE.md`, `LICENSE` and `.claude/AGENTS_COMETH.md`.
  - The PR body asks the repository questions of §15 (16, 18, 19). M0.1 records the license; M0.2 records the rest.
- **Done when:**
  - both copies are byte-identical to ethblockdigger's;
  - `CLAUDE.md` contains the two imports, the rules, the behavior-change definition and the sync table;
  - (user) the owner has named the license in a PR comment;
  - `LICENSE` matches that answer.
- **Verify with:**
  - `cmp .claude/AGENTS_COMETH.md ../ethblockdigger/.claude/AGENTS_COMETH.md`
  - `cmp .claude/skills/ethskills/SKILL.md ../ethblockdigger/.claude/skills/ship/SKILL.md`
  - `grep -c '^@' CLAUDE.md` prints 2; `grep -c 'send anything to ethskills.com' CLAUDE.md` prints 1.
  - `test -f LICENSE && test -f .github/pull_request_template.md && test -f IMPLEMENTATION_PLAN.md`
- **Skills:** none. **README:** §12, Repository files. **Needs user:** confirm that Cometh's code philosophy applies (merge = yes); name the license; answer the visibility, Actions-plan and preview questions (round A1).

#### M0.2 Environment probe, toolchain pins, tiered bootstrap

- **Goal:** know what the container can install and run before any item depends on it, commit the results, and make every session start ready.
- **Probes.** Each one becomes a row of `docs/TOOLING.md`: tool, exact version, install command, the URLs it fetches (API or release asset), PASS or FAIL, error text, fallback, affected items. A tool is marked FAIL only after both the pinned-version installer and the direct asset URL were tried.
  - rustup:
    - Rust 1.98.0;
    - the targets of §3.2. `riscv64imac-unknown-none-elf` is the 64-bit width check, because `riscv64im-unknown-none-elf` is tier 3 and builds only with build-std;
    - the components clippy, rustfmt and llvm-tools.
  - `cargo install --locked`: cargo-stylus 0.10.10.
  - npm:
    - `binaryen@120.0.0`;
    - `solc@0.8.28`;
    - `@playwright/test` and its chromium download.
  - Foundry: `foundryup --install <version>`, then `forge --version`, `cast --version` and `anvil --version`.
  - Docker: start `dockerd`, then `docker run hello-world`. If Docker Hub refuses anonymous pulls, try a registry mirror and record which one.
  - zkVM toolchains, SP1 and RISC Zero: the pinned installer, then only the framework's Rust toolchain at a pinned version (`cargo prove install-toolchain`, `rzup install rust <version>`, or their direct asset URLs). Record `rustc +succinct --version` and `rustc +risc0 --version`. Release-note pages are refused, so these commands are the only source of the versions. The full install is the job of M1.16 and M1.17, which confirm the values.
  - slither via pip, for M4.12.
  - The repository answers from M0.1's review: visibility, Actions plan, spending limit, minutes quota. They select the CI profile (§1.3).
- **Deliverables:**
  - `docs/TOOLING.md`, which also records P1 (Rust pin), P2 (contract toolchain) and P14 (visibility, Actions budget, CI profile);
  - `rust-toolchain.toml`: channel, targets, components;
  - `scripts/bootstrap.sh <tier>`, idempotent, with the tiers `core` (default), `web` and `contracts`; M1.12 adds `zk`. Each tier installs the PASS tools it needs, through pinned versions and sha256-checked direct downloads, and prints `nothing to install` when it is already complete.
  - `.claude/settings.json`: only a SessionStart hook that runs `scripts/bootstrap.sh core` in cloud sessions (see the `session-start-hook` skill), with no permission changes. The hook applies to sessions started after this PR merges.
  - if P2 is the harness: this plan's M4 test file names and verify commands, rewritten for it (for example `contracts/test/season.test.ts` and `npx vitest run contracts/test/season.test.ts`);
- **Done when:**
  - every probe has a `TOOLING.md` row, and every FAIL row names a fallback;
  - `bootstrap.sh core` exits 0 twice in a row, and the second run prints `nothing to install`;
  - every other tier exits 0;
  - `rustc --version` inside the repository prints the pin;
  - the zkVM toolchains' rustc versions are recorded;
  - P1, P2 and P14 are recorded, with the CI profile;
  - no product code is committed.
- **Verify with:**
  - `bash scripts/bootstrap.sh core && bash scripts/bootstrap.sh core | tail -1 | grep -qx 'nothing to install'`
  - `for t in web contracts; do bash scripts/bootstrap.sh "$t" || exit 1; done`
  - `rustc --version` and `rustup target list --installed`
  - `cargo stylus --version`; `forge --version` (recorded either way)
- **Skills:** `session-start-hook`. **README:** §3, §7.3. **Needs user:** review `.claude/settings.json` and `scripts/bootstrap.sh`, which run in every later session (round A2).

#### M0.3 Import the ethskills `ship` guide and topic skills

- **Goal:** the `ship` guide and 19 of the 20 topic skills listed in [`skills-import.md`](skills-import.md) become reviewed, pinned agent instructions. `feedback` is not imported.
- **Deliverables:**
  - `.claude/skills/ship/SKILL.md`, verbatim from https://ethskills.com/ship/SKILL.md;
  - `.claude/skills/<name>/SKILL.md`, verbatim, for:
    - why, protocol, gas, wallets, l2s;
    - standards, tools, building-blocks, orchestration, addresses;
    - concepts, security, audit, noir, testing;
    - indexing, frontend-ux, frontend-playbook, qa.
  - `scripts/ethskills.sha256`;
  - `skills-import.md`, with fetch-date and sha256 columns, the `ship` row, a note that the index lives at `.claude/skills/ethskills/`, a note that `why` declares `name: why-ethereum`, and `feedback` marked "not imported" with the reason;
  - the ethskills paragraph of README §12, matching that layout.

  **Why `feedback` is dropped.** As fetched on 2026-10-27, it has no `name` field (it uses `title: Feedback`), and it asks the agent to POST project notes to `https://ethskills.com/api/feedback`, which the `CLAUDE.md` rule forbids. The agent confirms both on fetch; if the file has changed, the PR says so and asks the user.

  The agent reads every file fully before committing it. The PR body lists each statement that conflicts with the README or with `CLAUDE.md`, or states that there are none. Known examples:
  - `ship` defaults to Ethereum mainnet, against D12;
  - the `ethskills` index tells the agent to fetch skills by URL;
  - `ship` and `addresses` end with "send a one-line note via feedback".

  The README and `CLAUDE.md` stay authoritative (README §12).
- **Done when:**
  - there are 26 `SKILL.md` files: 5 project skills, the `ethskills` index, `ship` and 19 topic skills;
  - each starts with front matter that has `name` and `description`;
  - the checksums verify;
  - the conflicts are listed;
  - `skills-import.md` marks `feedback` as not imported, with the reason.
- **Verify with:**
  - `ls .claude/skills/*/SKILL.md | wc -l` prints 26.
  - `for f in .claude/skills/*/SKILL.md; do head -1 "$f" | grep -qx -- '---' && grep -q '^name: ' "$f" && grep -q '^description: ' "$f" || echo "$f"; done` prints nothing.
  - `sha256sum -c scripts/ethskills.sha256`
  - `grep -c '^name: why-ethereum' .claude/skills/why/SKILL.md` prints 1; `test ! -e .claude/skills/feedback`
- **Skills:** `ethskills`. **README:** §12. **Needs user:** read the imported text before merging, since it will steer future sessions, and approve dropping `feedback` from the list (round A5).

#### M0.4 Cargo workspace, CI gates and README §3 layout

- **Goal:** every later PR passes the same determinism gates from its first commit.
- **Deliverables:**
  - The root workspace:
    - `Cargo.toml` and `Cargo.lock`;
    - the profiles of §3.3;
    - members `core`, `shell` and `tools`, named per D13 (M0.5). `referee/zk` and `scripts/float-probe` are excluded.
  - Skeleton crates, all empty: `core/` (`jiro-core`) and `shell/` (`jiro-shell`) as libraries with the lints of §3.3, `tools/` (`jiro-tools`) as a binary.
  - `scripts/float-probe/`: its own workspace with the §3.3 profiles plus `lto = false` in its release profile. It is a `no_std` staticlib with a panic handler, whose exported functions call `jiro-core`'s public API. M1.8 makes it call `replay`.
  - `scripts/check-no-float.sh`. It fails on:
    - `f32` or `f64` tokens in `core/src` and `shell/src`;
    - soft-float references in the float probe built for `riscv32im-unknown-none-elf`. The script runs rustup's llvm-nm (`$(rustc --print sysroot)/lib/rustlib/x86_64-unknown-linux-gnu/bin/llvm-nm -A`) on `libfloat_probe.a`, and keeps only the archive members of the probe's own dependency tree outside the sysroot. That list comes from `cargo tree -e normal --prefix none` on the probe, with `-` mapped to `_`; today it is `float_probe`, `jiro_core`, `tiny_keccak` and `crunchy`, and a new dependency is scanned automatically. It ignores `core-*`, `compiler_builtins-*` and the compiler-rt members (`<16 hex digits>-*.o`), which always carry soft-float references. It fails on any undefined soft-float symbol in the kept members: `__aeabi_f*`, `__aeabi_d*`, the `__aeabi_*2f`/`*2d` conversions, the `__*sf*`/`__*df*` family (`__addsf3`, `__muldf3`, `__floatsidf` and the rest), and the `fmax*`/`fmin*`/`fmod*` calls that `max`, `min` and `%` lower to.
    - `CHECK_TOKENS=0` disables the token check, to show the symbol check alone.

    With `lto = false`, each crate keeps its own archive member, and the script builds the probe with `-C link-dead-code`, so every non-generic function of `jiro-core` lands in the `jiro_core` member even if nothing calls it, and the symbol check catches dead float code too. A generic function is scanned once something instantiates it (M1.8's `replay`).
  - `scripts/check-no-usize.sh`: fails on a `usize` field in any struct or enum of `core/src`, and on `usize` in any function signature of the hash, journal, keccak, level and seed modules. Index arithmetic inside function bodies stays allowed.
  - `scripts/check-profiles.sh`: finds every Cargo workspace root with `cargo locate-project --workspace` run next to each `Cargo.toml`. It fails unless each root sets `overflow-checks = true` under dev, test, bench and release, and no profile sets it to false.
  - `scripts/check-drift.sh <paths>`: `git diff --exit-code` on the paths, then `test -z "$(git status --porcelain <paths>)"`, so untracked generated files fail too.
  - `.github/workflows/ci.yml`, following §1.3 in the profile that P14 selected: the rust, rust-release, targets and determinism rows of §3.4, as separate jobs (public) or as the merged `rust` job (private). The determinism checks include `scripts/check-rule-tags.sh` (M0.5). A step fails if the CI toolchain differs from `rust-toolchain.toml`, and another prints the runner's `nproc` and `free -g`. The determinism checks upload a tiny artifact, to test fetching artifacts into the container.
  - If the private profile is selected: the `ci:heavy` label, created when the agent first adds it to a PR. If the tools cannot create it, the PR asks the user to (round A3).
  - `docs/TOOLING.md` additions: runner size; the billed minutes of the first `ci.yml` runs, per job; the monthly budget (§1.3); whether `get_job_logs` and artifact downloads work from the container.
  - README §3 table: rows for `tools/` and `shell/` (P3).
- **Done when:**
  - CI is green;
  - the clean tree passes `check-no-float.sh` on both targets, with the kept members listed in the output (output in the PR);
  - a scratch commit adds an `#[inline(never)] pub fn` with an `f32` loop to `jiro-core`, called by nothing. Clippy and `check-no-float.sh` fail on it in CI (run link in the PR), and `CHECK_TOKENS=0 bash scripts/check-no-float.sh` fails on the symbol alone (output in the PR). The commit is then reverted.
  - a scratch profile without `overflow-checks` fails `check-profiles.sh` (output in the PR);
  - `jiro-core` builds for the four targets without `alloc`;
  - README §3 lists `tools/` and `shell/`;
  - the `TOOLING.md` additions are recorded.
- **Verify with:**
  - `cargo fmt --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked`
  - `cargo test --workspace --release --locked`
  - `for t in wasm32-unknown-unknown riscv32im-unknown-none-elf riscv64imac-unknown-none-elf; do cargo build -p jiro-core --release --locked --target $t || exit 1; done`
  - `bash scripts/check-no-float.sh && bash scripts/check-no-usize.sh && bash scripts/check-profiles.sh && bash scripts/check-rule-tags.sh`
- **Skills:** `deterministic-core`. **README:** §3. **Needs user:** enable Actions if needed; if the plan allows it, make the `ci.yml` jobs required checks on `main` (round A3).

#### M0.5 Rules freeze A: rule decisions, pinned details, rule tags

- **Goal:** pin every §4 detail an implementer would otherwise have to guess for the rule decisions M1 needs, and give every rule a stable tag that tests can find.
- **Decisions.** The owner answered them on 2026-10-28, and README §13 records the answers. This item pins their details, and proposes what the answers left open:
  - D3: rail only.
  - D4: the own trail blocks; no fuse.
  - D5: 3 lives, 2,700 ticks and a 7,500 bp target, adjustable per level; running out of lives scores zero.
  - D6: one shield charge per level.
  - D8: Key0-3 = A, B, X, Y. Y and the joystick press are unused and not journaled. In the browser, the keys are configurable (M2.1).
  - D9: a square B × B boss body, B set per level, B = 2 to 8, default 5 (README §4.6).
  - D13: the name is Jiro-ikusu (owner). Proposed for approval here, names with no Taito titles in them:
    - crates `jiro-core`, `jiro-shell`, `jiro-tools`, `jiro-wasm`, `jiro-referee-stylus`;
    - contracts `IReferee`, `Referee`, `ZkReferee`, `Challenge`, `Season`.
  - D7 stays provisional until M1.7 measures it.
- **Tags.**
  - **Rule units.** In README §4.1-§4.10, every unit that states a rule gets a tag `[R4.<n>-<k>]`, for example `[R4.5-3]`. A unit is a bullet or sub-bullet, a numbered step, a table row other than a header row, a paragraph, or a fenced code block; a code block carries its tag in a comment line inside the block. So the rail definition of §4.2, the entity table of §4.3, tick steps 1-7 of §4.4, the boss pseudocode of §4.6, capture steps 1-3 of §4.8, the resolution steps of §4.9, and the rows of the §4.10 table and its ticks-used paragraph are all tagged.
  - **Exemptions.** A unit that only gives a rationale, history or an example (for example "Why this procedure" and its bullets, or the "Why the patrol covers the rail" note of §4.7) ends with the marker `<!-- rationale -->`.
  - **Other tags.** Every pinned detail below gets `[PIN-nn]`. Every coverage bullet of the `parity-testing` skill gets `[COV-nn]`.
  - Each tag appears exactly once, where its rule is written; M1.9's coverage index finds them by regex.
  - **`scripts/check-rule-tags.sh`** prints every unit from README §4.1 to the end of §4 that carries neither a tag nor the marker: each non-blank line outside code blocks that is not a heading, a table header row or a separator row, and each code block without a tag. It also prints every repeated, malformed or misplaced tag, and fails loudly if it finds no §4.1. Empty output and exit 0 mean every rule is tagged. M0.4 runs it in CI.
- **Pinned details** (proposals). Each is written once, in the §4 subsection it belongs to:
  1. `[PIN-01]` Initial player state: cell (30, 59), lives from the level, 1 shield charge, invulnerability 0, previous direction none, not cutting, cut start (30, 59), `press_tick` 0.
  2. `[PIN-02]` Invulnerability: a life lost at tick h protects ticks h+1 to h+30 inclusive; a hit absorbed by invulnerability or by the shield starts nothing. Starting a cut ends it at step 3 of that tick, before that tick's collisions.
  3. `[PIN-03]` `press_tick` is 0 when an event at tick 0 holds B.
  4. `[PIN-04]` Fast cut: if sub-step 1 is blocked by the own trail, hits the boss's body, or closes the cut, there is no sub-step 2.
  5. `[PIN-05]` A blocked move keeps the resolved direction.
  6. `[PIN-06]` Minion orientation: for a tested heading h, "on its right" is the 4-neighbor a quarter turn clockwise from h (E for N, S for E, W for S, N for W), and "behind its right" is the diagonal neighbor one step to that side and one step back (SE for N, SW for E, NW for S, NE for W). M1.14 replaced the first proposal, which tested a rail cell "ahead".
  7. `[PIN-07]` X held at tick 0: the level is committed with claim 0, and ticks used is 1.
  8. `[PIN-08]` Ticks used is t + 1 when the level ends during tick t, whatever the step.
  9. `[PIN-09]` A clear at step 3 ends the level before that tick's hits are resolved.
  10. `[PIN-10]` The level is cleared when `claim_bp` ≥ the target.
  11. `[PIN-11]` A minion that respawns at step 5 onto the player's cell hits the player (the share rule of PIN-15).
  12. `[PIN-12]` v1 decoders reject mode 2 until Superchallenge returns.
  13. `[PIN-13]` `RULES_VERSION` = 1 (§6.3). It is bumped on every behavior change: a change that alters the outcome, error code or trace of a committed vector, or that implements an edit to §4-§6 rule text made after the rule was first implemented. Implementing a frozen rule for the first time is not a behavior change.
  14. `[PIN-14]` The D7 coverage property, written only in §4.7; the `parity-testing` skill links to it.
      - Let C be the 4-connected component of rail cells that contains the minion's cell. Its target cells are all the cells of C, the border corners and other cells that touch open field only diagonally included.
      - After its spawn and after each capture, while the rail stays unchanged, a minion is **trapped** if its (cell, heading) state repeats before it has visited every cell of C.
      - There are at most 4 × |C| states, so this is the same as coverage being incomplete after 4 × |C| moves.
  15. `[PIN-15]` The minion hit predicate (§4.9).
      - Let P0 be the player's cell at the start of step 3, and P1 … Pn the cells it actually entered at step 3, with n = 0, 1 or 2.
      - For each minion present after step 5, let a be its cell at the start of step 5 and b its cell at the end of step 5. a = b if it did not move; a = b = its respawn cell if it respawned this tick. A destroyed minion has no cell and cannot hit.
      - The minion hits the player if any of these holds:
        - **share:** b = Pn;
        - **swap:** a = Pk and b = Pk−1, for some k in 1 … n;
        - **pass:** b = Pk for some k in 1 … n − 1, the intermediate fast-cut cell.
      - When n ≥ 1, a minion that moves into P0 from any cell other than P1 does not hit.
  16. `[PIN-16]` At level start and at every respawn, a minion's heading is set to N just before its orientation step; a destroyed minion keeps no heading. Every minion runs the orientation step at level start.
  17. `[PIN-17]` Minion lifecycle:
      - At a capture (step 3), each live minion whose cell is no longer a rail cell is destroyed, with its countdown set to R. Every other live minion runs the orientation step.
      - At step 5, minions are processed in index order:
        - a destroyed minion's countdown drops by one, from the tick of its destruction on, as README §4.7 reads. At zero, the minion respawns, oriented, and does not move on that tick. A minion destroyed at tick t therefore respawns at step 5 of tick t + R − 1.
        - a live minion moves when `tick % period == 0`.
      - A respawn cell always exists: the boss's body is always on `EMPTY` cells, so the rail is never empty.
  18. `[PIN-18]` A minion with no direction leading to a rail cell, for example on a one-cell obstacle, stays in place and keeps its heading.
- **Deliverables:**
  - README edits to §4.1-§4.10, §6.3 and §13, with the tags and markers;
  - the `parity-testing` skill: `[COV-nn]` tags on its coverage bullets, and its minion property line replaced by a link to README §4.7 (PIN-14), which keeps the whole-component target;
  - `scripts/check-rule-tags.sh`.
- **Done when:**
  - D3, D4, D5, D6, D8, D9 and D13 read Decided, and D7 reads provisional;
  - every tag is unique, and there are 18 pinned details;
  - `check-rule-tags.sh` prints nothing, and prints the offending line when a tag is removed (output in the PR);
  - the PR body maps each `[PIN-nn]` and `[COV-nn]` tag to the name of the vector or test that will check it. M1.9's `vectors/COVERAGE.md` uses those names.
- **Verify with:**
  - `grep -E '^\| D(3|4|5|6|8|9|13) \|' README.md | grep -vc Decided` prints 0.
  - `grep -E '^\| D7 \|' README.md | grep -c provisional` prints 1.
  - `grep -oE '\[(R4\.[0-9]+-[0-9]+|PIN-[0-9]+)\]' README.md | sort | uniq -d` prints nothing.
  - `grep -oE '\[PIN-[0-9]+\]' README.md | sort -u | wc -l` prints 18.
  - `grep -oE '\[COV-[0-9]+\]' .claude/skills/parity-testing/SKILL.md | sort | uniq -d` prints nothing.
  - `bash scripts/check-rule-tags.sh | wc -l` prints 0.
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §4, §6.3, §13. **Needs user:** approve the pinned details and the crate and contract names (merge = approval; round A2).

#### M0.6 Rules freeze B: byte formats, procedures and worked examples

- **Goal:** replace the "frozen in M0" placeholders of README §5, §6.3, §6.4 and §8.2 with byte-exact definitions. Each gets a worked hex example, computed by a committed script.
- **Proposals:**
  - **Level bytes v1:** 472 bytes, big-endian, trailing bytes rejected. `level_id` = keccak256 of the 472 bytes. Every rule in the last column has its own error code.

    | Offset | Field | Type | Rule |
    |---|---|---|---|
    | 0 | version | u8 | 1 |
    | 1 | obstacle bitmap | 450 bytes | cell i is bit 7 − i % 8 of byte i / 8; border bits must be 0 |
    | 451 | boss body size B | u8 | 2-8 (D9; the level tool defaults to 5) |
    | 452 | boss spawn rectangle | u8 x0, y0, x1, y1 | top-left cells of the body, inclusive; x0 ≤ x1, y0 ≤ y1, x0 ≥ 1, y0 ≥ 1, x1 ≤ 59 − B, y1 ≤ 59 − B (B is checked first, so 59 − B cannot underflow), so every body position stays inside the border |
    | 456 | boss period | u8 | at least 1 |
    | 457 | minion count | u8 | 0-3 |
    | 458 | minion spawns | 3 × (u8 x, u8 y) | used slots: coordinates < 60; unused slots must be zero |
    | 464 | minion period | u8 | at least 1 if the count is above 0; 0 if the count is 0 |
    | 465 | respawn delay R | u16 | at least 1 if the count is above 0; 0 if the count is 0 |
    | 467 | time limit | u16 | 1-2,700 |
    | 469 | lives | u8 | at least 1 |
    | 470 | target | u16 bp | 1-10,000 |

    The zero rules keep the bytes canonical, so one level has one id.
  - **Validity:** the range rules in table order, then the §5 conditions in README order, each with its own error code. The minimum open area is 1,682 cells, half of the 3,364-cell interior.
  - **Journal v1 rules split.** `levelIndex` must be below 6. The decoder rejects what the bytes alone show: an unknown version, `rulesVersion` or mode, reserved bit 7, ticks that don't increase, an event that doesn't change the mask, a tick ≥ 2,700, `levelIndex` ≥ 6, truncation, trailing bytes. Replay, which knows the level, rejects events at or after the level's time limit and events after the level ended. README §6.3 and the `journal-codec` skill are amended to say so.
  - **Boss start:**
    - The candidates are the cells of the spawn rectangle in row-major order, each a top-left position of the body. By validity, the body placed at any of them covers only `EMPTY` cells at level start.
    - index = the big-endian u32 of seed bytes 0-3, modulo the candidate count, which validity keeps at least 1.
    - vx = +1 if bit 0 of seed byte 4 is set, otherwise −1; vy is the same, from bit 1.
    - The modulo bias, below 2^−20, is documented.
  - **Draw (§8.2),** a forward partial Fisher-Yates:
    - The deck is [0, 1, …, 15].
    - For i = 0 to 5: j = i + (uint256(keccak256("jiro.draw" ‖ runNonce ‖ u8 i)) mod (16 − i)). Swap deck[i] and deck[j].
    - The run's levels are deck[0] to deck[5]: the draw slots, indices into the season's 16 levels.

    That is six keccak calls, computed only by the core (M0.7, P17).
  - **State hash v1:**
    - u8 version;
    - u16 tick;
    - u8 current input mask;
    - the grid at 2 bits per cell, 900 bytes: cell i takes the two bits starting at bit 7 − 2 × (i % 4) of byte i / 4;
    - the player, the boss and three minion slots, in the §4.3 field order at fixed widths. Each minion slot has a presence byte, and absent slots are zeroed.
    - counters: captured cells, claimable cells, next event index.

    The total length is stated. The hash is recorded after each processed tick, including the ending tick.
  - **Vector files** (a new README §6.6). One JSON file per vector, with a `kind` key:
    - `journal`: input hex; the expected re-encoded hex, or the expected error code.
    - `level`: input hex; the expected `level_id` and re-encoded hex, or the expected error code.
    - `game`: `name`, `covers` (README sections and tags), `rulesVersion`, `level` (hex), `runNonce`, `levelIndex`, `mode`, `weightBp`, `journal` (hex), the expected outcome or error code, the `.trace` file name and its keccak256 digest. M0.7 adds the outcome keys.

    Derivation fixtures (seeds, boss starts, draws, commitments, run nonces; later deadline cases) live in `vectors/derivations.json` (M1.2). A `.trace` file holds 32 bytes per processed tick.
  - **Diagnosis.** A runner reports the first differing tick. A target that can expose its state (native, wasm, the emulator) also prints its state-hash preimage at that tick. `jiro-tools replay --dump-tick <t> --diff <hex>` decodes that preimage, compares it with native's, and names the differing fields.
- **Worked examples**, computed by `tools/xcheck/worked-examples.mjs` with ethers' keccak, committed with `tools/xcheck/{package.json, package-lock.json}` so anyone can rerun them:
  - the open-field level's bytes and `level_id`, and one validity failure, which become format vectors in M1.4;
  - a boss start and a draw, which become entries of `vectors/derivations.json` in M1.2;
  - the state hash after tick 0 of `open-field-empty` (the open-field level, a fixed nonce, an empty journal), which becomes `vectors/game/open-field-empty.json` in M1.8.
- **Done when:**
  - the level table states every offset and every range rule, and the 472-byte total, with the sum shown in the PR;
  - the boss start and the draw can be executed from the text alone;
  - the state hash lists every field with its width and order, and states its total length;
  - the vector schema lists every key, except the outcome keys of M0.7;
  - README §6.3 and the `journal-codec` skill split the decoder's rejections from replay's;
  - the script reproduces every worked example printed in the README;
  - only the §7.2 slack placeholder remains, for M0.7.
- **Verify with:**
  - `grep -nE 'frozen (and versioned )?in M0' README.md` lists only the §7.2 line.
  - `grep -n '^### 6.6' README.md`
  - `npm --prefix tools/xcheck ci && node tools/xcheck/worked-examples.mjs --check README.md` exits 0: every hex it prints appears in the README.
- **Skills:** `journal-codec`, `deterministic-core`, `parity-testing`. **README:** §5, §6.3, §6.4, §6.6, §8.2. **Needs user:** approve the rectangular spawn area, the range rules, the 1,682-cell threshold, the journal rule split and the draw (round A3).

#### M0.7 Rules freeze C: run, settlement and season; close D10

- **Goal:** freeze what the contracts need, close D10, and finish M0.
- **Result:** README §6.4, §7.2, §7.3, §8.2 and §8.4 hold the frozen text. Where it differs from the proposals below, the README wins, and the M0.7 PR lists each difference and its reason.
- **Proposals:**
  - **Verifier interface (P4).** `IReferee` has three functions, behind which either backend sits:
    - `verifyRun(bytes[6] levels, bytes[6] journals, uint16[6] weightsBp, bytes proof) returns (Outcome[6])`, the main path;
    - `verify(bytes level, bytes journal, uint16 weightBp, bytes proof) returns (Outcome)`, the per-level fallback;
    - `rulesVersion() returns (uint16)`.

    Outcome is `(bytes32 journalHash, bytes32 levelId, bytes32 runNonce, uint8 levelIndex, uint8 drawSlot, uint8 mode, uint16 rulesVersion, uint8 endReason, uint16 claimBp, uint16 ticksUsed, uint32 levelScore)`, where `drawSlot` = draw(runNonce)[levelIndex], computed by the core.

    Why each input:
    - the level bytes, because the journal carries only `levelId`;
    - the weight, because the core computes the score (§8.4);
    - the decoded header fields and the draw slot in the outcome, so the contracts never parse journal bytes or recompute the draw (`journal-codec` skill);
    - `proof`, which is empty on Stylus.

    This replaces `verify(journal) → outcome` in README §3 and §7.3 point 3, and in the `onchain-referee` skill. The PR body calls the change out.
  - **Settlement shape (P16)**, put to the user in round A4:
    - **(a), recommended: per run.** `settleRun(runId, bytes[6] levels, bytes[6] journals, bytes proof)` calls `verifyRun` once. On Stylus, the referee replays the six levels in one transaction: six replays of at most 1M gas each fit well within Arbitrum's 32M gas limit per transaction. On zk, one guest execution replays all six levels and commits six Outcomes, so each verified run gets one proof, as README §7.3 point 4 says. `settleLevel(runId, i, journalHashes[6], level, journal, proof)` stays as the fallback for a run that does not fit one transaction (`onchain-referee` skill). Season aggregation, the rest of point 4, is measured in M4.8 and decided with D2 in M4.9. README §7.3 point 4 stays as written.
    - **(b) per level only:** six proofs per run on zk. README §7.3 point 4 and the `onchain-referee` skill are amended to "one proof per level on testnet; per-run proofs and season aggregation before mainnet", listed in the PR body as a README change. If the user picks (b), this PR rewrites M4.7, M4.8, M4.10 and M4.16.
  - **Draw check (P17).** The contracts never compute the draw. Before calling the referee, the contract takes each level's weight from the season by `levelId = keccak256(level bytes)`, and reverts if the level is not in the season. After the call, it checks `seasonLevelIds[outcome.drawSlot] == outcome.levelId`. The alternative, a Solidity copy of the draw, is a second implementation of a core procedure (`journal-codec` skill); M4.4 builds it only if the user prefers it.
  - **Run nonce:** keccak256("jiro.run" ‖ entropy ‖ uint256 runId), computed only by the contract. The core takes `runNonce` as an input and never derives it.
  - **Deadline:** committedAt ≤ revealedAt + ceil(Σ ticksUsed / 15) + commitSlack. It is checked once all six levels are verified.
    - commitSlack is a season parameter (P6). The proposal is 120 s: 60 s for transaction latency plus 6 × 10 s for level transitions.
    - M5.5 sets the testnet value from measurements.
  - **Closing a level early.** The client closes a level's journal with an X event: at tick 0 for an unplayed or abandoned level, and at the last tick it knows of for a level interrupted by a disconnect or a page reload (M5.2, M5.4). Either way the journal is valid, the level is committed with its claim, and its ticks used follow the time actually spent.
  - **Settlement:**
    - a run counts only once all six levels are settled;
    - anyone may submit;
    - the credit goes to the run's player;
    - the level bytes and the journals are submitted, plus a proof on zk. The weights come from the season. The seed and the score are never submitted. README §6.4's last bullet ("Only the journal bytes are submitted") and §7.2 step 4 ("The journal bytes are submitted") are rewritten to say this.
  - **Season parameters and sequencing:**
    - committed at season open, immutable afterwards: `rulesVersion`, `referee` (address), the 16 level ids, 16 weights in bp, the run fee in wei (50_000_000_000_000 for the 0.00005 ETH of D12), the rake (at most 2,000 bp), start, length, settlement grace, commitSlack;
    - `Season` takes an immutable `treasury` address in its constructor. At close, the rake is credited to the treasury, and a permissionless `withdrawRake()` sends it there, so a treasury that rejects ETH never blocks close or claims. ethblockdigger pays it to `vault.creator()`; Jiro has no creator.
    - `open` requires `referee.rulesVersion() == rulesVersion`. `ZkReferee` pins its image id or program key immutably, so the referee address also fixes the zk program.
    - `open(s + 1)` requires `block.timestamp ≥ end(s)`, so seasons overlap only during season s's grace period. `startRun` reverts when no season is open.
    - a run belongs to the season of its `startRun`, settles through that season's referee, and can settle until season end plus grace (proposed: 48 h). A new rules version or a new backend therefore means a new season; runs of the previous season keep settling under their own rules.
    - after the season end plus grace, `closeSeason` is permissionless. Qualified players need it called before they can claim, which gives them the reason to call it. An empty season's rollover goes to the season open at its close, or, if none is open, to the next season opened.
  - **Journal publication (P5)**, put to the user in round A4:
    - **(a), recommended, keeps README §7.3 point 2, §7.4 and §8.4 as written:** `commitRun(runId, bytes[6] journals)` carries the six journals as calldata. The contract computes the run commitment from them (README §6.4), stores only the commitment and never parses the journals. Anyone can check them against the commitment offchain at no gas cost, and replay them. M4.6 measures the commit's gas with a typical and a full blob.
    - **(b) an offchain public store:** at commit, the dApp uploads the six journals, for example to a Cloudflare R2 bucket behind a Worker, keyed by run id; readers check them against the commitment. No gas, but new infrastructure, and an operator who can drop files.
    - **(c) settled runs only:** journals become public through settlement calldata; README §7.3, §7.4 and §8.4 are amended (the inspect lever covers settled runs, and later seasons' weights come from settled journals plus bot data).

    If the user picks (b) or (c), this PR rewrites M4.6, M5.2 and M5.3.
  - **Testnet seasons** are named `testnet-N`. A sentence in §8.4 says that their journals don't feed mainnet weights, and that the first mainnet season uses bot data.
  - **D10:**
    - players are ranked by their best settled run of the season, with ties going to fewer ticks;
    - the payout is pro-rata by best-run score, among players whose best run cleared at least one level.
  - **D12,** decided by the owner on 2026-10-28, which this item pins:
    - native ETH, on Arbitrum Sepolia for M4 and M5 and Arbitrum One later, reusing what is reusable from ethblockdigger's contracts;
    - a Challenge run fee of 0.00005 ETH, committed with each season, so a later season can reprice it;
    - 14-day seasons on testnet, apart from M4.14's 1-day `testnet-0` rehearsal; likely 14 days on mainnet too;
    - `startRun` is `payable` and requires `msg.value` to equal the season's fee, with no approve step. Payouts stay pull-based, as ethblockdigger's claims already are, and the rake is credited to the treasury and sent by a permissionless `withdrawRake()`, so `closeSeason` never sends ETH. Every function that sends ETH follows checks-effects-interactions.
- **Deliverables:**
  - README edits to §3, §6.4, §6.6 (the outcome keys of the `game` vector schema), §7.2, §7.3, §8.2, §8.4 and §13, and to §7.4 only if P5 = (c);
  - the interface line of the `onchain-referee` skill, and its settlement line if P16 = (b);
  - a skeleton of `docs/ECONOMY.md`:
    - the money flow of a run, the rake going to the treasury;
    - cost cells marked TBD, each naming the item that fills it (M4.2, M4.6, M4.7, M4.8, M4.9);
    - a threat table whose rows name their mitigation and the item that measures it, including journal publication per P5, and "a consensus bug in a live season's referee", marked as an accepted residual on testnet;
    - a "Pre-mainnet prerequisites (not scheduled)" list: the audit; a legal read of the paid pot, with geo-gating as its fallback; custody of the operator key behind `Season.open` and of the treasury address, for example a multisig; a procedure for a consensus bug found mid-season, since a season's referee is immutable and has no pause.
- **Done when:**
  - the D10 row states the qualification and no longer reads proposed;
  - the interface, the settlement shape, the draw check, the run nonce, the deadline, the season parameters and the sequencing rules are written with Solidity types and rounding;
  - the P5, P16 and P17 choices are recorded in the README;
  - no "frozen in M0" placeholder is left, and neither old submission sentence remains;
  - every §13 row except D2, D7 and D11 reads Decided, which is README §9's M0 done-when;
  - every TBD in `ECONOMY.md` names an item.
- **Verify with:**
  - `! grep -nE 'frozen (and versioned )?in M0' README.md`
  - `! grep -nE 'Only the journal bytes are submitted|The journal bytes are submitted' README.md`
  - `grep -E '^\| D[0-9]+ \|' README.md | grep -vE '^\| D(2|7|11) \|' | grep -vc Decided` prints 0, and `grep -E '^\| D[0-9]+ \|' README.md | grep -vE '^\| D(2|7|11) \|' | grep -ciE 'proposed|still open'` prints 0.
  - `grep -n 'jiro.run\|commitSlack\|rulesVersion()\|verifyRun\|drawSlot\|treasury' README.md`
  - `grep TBD docs/ECONOMY.md | grep -vcE 'M[0-9]+\.[0-9]+'` prints 0.
- **Skills:** `onchain-referee`, `journal-codec`. **README:** §3, §6.4, §6.6, §7.2, §7.3, §7.4, §8.2, §8.4, §13. **Needs user:** choose the settlement shape (P16), the journal publication (P5) and the draw check (P17); approve the D10 qualification, the interface, the season-bound referee and treasury, the sequencing and the 120 s slack proposal (round A4).

## 6. M1 Core

| ID | Title | Depends on | Size | Needs user |
|---|---|---|---|---|
| M1.1 | Core foundations and journal codec v1 | M0.4, M0.6 | M | none |
| M1.2 | Derivations and ethers fixtures | M1.1 | S | none |
| M1.3 | Level format v1, validity, rail and claim | M1.1 | M | none |
| M1.4 | Vector generator, format vectors, drift gate | M1.2, M1.3 | M | none |
| M1.18 | D14 seeded boss randomness: specification | M0.7 | S | Approve the rule |
| M1.5 | Capture and boss | M1.2, M1.3, M1.18 | M | none |
| M1.6 | Player movement, cuts, fast cut and slow shield | M1.5 | M | none |
| M1.7 | Minions and the D7 measurement | M1.5 | M | Review the trap measurement |
| M1.14 | D7 replacement rule: specification (only if M1.7 finds traps) | M1.7 | S | Approve the replacement or a bounded trap rate |
| M1.8 | Tick loop, hits, end of level, state hash, replay, Recorder | M0.7, M1.4, M1.6, M1.7, M1.15 if built | L | none |
| M1.15 | D7 replacement rule: implementation (only if M1.14 changes the rule) | M1.14 | M | none |
| M1.9 | Gameplay golden vectors, coverage index, version gate | M1.4, M1.8, M1.15 if built | L | none |
| M1.10 | Property suite, case generator, no-panic fuzzing, nightly workflow | M1.8, M1.15 if built | M | none |
| M1.11 | wasm engine and Node parity runner | M1.9 | M | none |
| M1.16 | zkVM trial: SP1 | M0.2, M1.9 | M | none |
| M1.17 | zkVM trial: RISC Zero | M0.2, M1.9 | M | none |
| M1.12 | zkVM choice (D2, part 1) | M1.10, M1.16, M1.17 | M | Approve the framework; a prover route if wrapping failed |
| M1.13 | Differential fuzzing across native, wasm and the zk executor | M1.10, M1.11, M1.12 | S | none |

#### M1.1 Core foundations and journal codec v1

- **Goal:** the core's types and the strict journal v1 codec, with no heap and no decoded copy of the journal.
- **First step:** dispatch `ci.yml` on this branch once with `actions_run_trigger` (`ref` = the branch), read it with `get_job_logs`, and record in `docs/TOOLING.md` whether dispatch on a branch works.
- **Deliverables:**
  - `core/Cargo.toml`: the only direct dependency is tiny-keccak 2 with the `keccak` feature. `rust-version` is set from M0.2's zkVM toolchain record, and the targets job gains an MSRV build of `jiro-core`.
  - `core/src/{lib,types,consts,error,keccak,journal}.rs`:
    - **Types:** the cell states 0-3; `Pos { x: u8, y: u8 }`; `Dir`; `InputMask` with the bits of §6.1; a bounded cell index.
    - **Constants:** `W` = 60, `CELLS` = 3,600, `CAPTURE_STACK` = 3,364, `MAX_TICKS` = `MAX_EVENTS` = 2,700, `TICK_HZ` = 15, `RULES_VERSION` = 1, `HEADER_LEN` = 71, `MAX_JOURNAL_LEN` = 71 + 8,100.
    - **Errors:** one `Error` enum, with a stable u8 code per rejection.
    - **Journal:**
      - `decode(&[u8])` validates the bytes in place and returns a view: the header and an iterator over the 3-byte events of the borrowed bytes. Nothing is copied.
      - encode into a caller-provided buffer;
      - `journal_hash`;
      - `run_commitment(&[[u8; 32]; 6])`.
  - `core/tests/journal_codec.rs`.

  The decoder rejects what the bytes alone show (M0.6):
  - an unknown version, `rulesVersion` or mode, mode 2 included;
  - reserved bit 7 set;
  - ticks that don't increase;
  - an event that doesn't change the mask, including a first event with mask 0;
  - a tick ≥ 2,700;
  - an `eventCount` above 2,700;
  - a `levelIndex` of 6 or more;
  - truncated input;
  - trailing bytes.

  Events at or after the level's time limit, or after the level ended, are rejected by replay (M1.8), which knows the level.
- **Done when:**
  - each rejection rule has its own test, asserting its error code;
  - encode(decode(x)) == x holds on 10,000 random valid journals from an in-repo seeded xorshift generator, which adds no dependency;
  - a test asserts that the event area is 8,100 bytes (README §2) and `MAX_JOURNAL_LEN` is `HEADER_LEN` + 8,100;
  - keccak256 of empty input equals `c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470`;
  - error codes are unique;
  - tiny-keccak is the only direct dependency;
  - the dispatch check is recorded.
- **Verify with:**
  - `cargo test -p jiro-core --test journal_codec --locked`
  - `cargo test -p jiro-core --test journal_codec --locked -- --list | grep -c ': test$'` prints at least 13.
  - `cargo tree -p jiro-core -e normal --depth 1 --prefix none | wc -l` prints 2.
- **Skills:** `deterministic-core`, `journal-codec`, `parity-testing`. **README:** §2, §4.1, §6.1-§6.4. **Needs user:** none.

#### M1.2 Derivations and ethers fixtures

- **Goal:** the seed, boss-start and draw procedures of M0.6 in the core, checked against an independent implementation.
- **Deliverables:**
  - `core/src/seed.rs`:
    - `level_seed` = keccak256("jiro.level" ‖ runNonce ‖ u8 levelIndex);
    - `boss_start(rect, seed)`;
    - `draw(runNonce) -> [u8; 6]`, which reduces the 256-bit hash mod (16 − i) with Horner's rule over its 32 bytes, so no bignum is needed.
  - `core/tests/derivations.rs`.
  - `tools/xcheck/derivations.mjs`, in the package of M0.6: ethers v6 `solidityPackedKeccak256` and BigInt.
  - `vectors/derivations.json`:
    - level seeds;
    - the level ids of fixed level bytes;
    - boss starts, including the M0.6 worked example;
    - draws for 100 nonces, including the M0.6 worked example;
    - run commitments.

    M4.4 adds run nonces and M4.7 deadline cases to the same file, through the same script.
  - The first part of the vectors-drift CI job.
- **Done when:**
  - the core equals the fixture for every entry;
  - over 100,000 random nonces, every draw returns 6 distinct indices below 16;
  - regenerating the fixture leaves no drift;
  - the M0.6 boss-start and draw examples match.
- **Verify with:**
  - `cargo test -p jiro-core --test derivations --locked`
  - `npm --prefix tools/xcheck ci && node tools/xcheck/derivations.mjs --write && bash scripts/check-drift.sh vectors/derivations.json`
- **Skills:** `journal-codec`, `parity-testing`. **README:** §4.6, §6.4, §8.2. **Needs user:** none.

#### M1.3 Level format v1, validity, rail and claim

- **Goal:** decode and validate levels, and build the level-start grid.
- **Deliverables:**
  - `core/src/level.rs`: decode, encode, `level_id`, and validity in the M0.6 order. The region search is iterative, on a fixed-size stack passed in as `&mut [u16; 3_364]`. `Game::new` (M1.8) passes its own capture stack; other callers (the level tool, `validate_level` in `jiro-wasm`) pass their own.
  - `core/src/grid.rs`:
    - the level-start grid, with the border and the obstacles `CLAIMED`;
    - the rail predicate over 8 neighbors, with `TRAIL` counted as open;
    - the claimable cells;
    - `claim_bp = captured × 10,000 / claimable` in u32, with a single floor division.
  - `core/tests/level.rs`. Test levels are built in code, not stored as files.
- **Done when:**
  - each range rule and each validity rule has a test asserting its code. Among them: a boss body size of 1 or 9; boss period 0; minion period or R nonzero with 0 minions, or 0 with minions; x0 > x1; y0 > y1; a spawn rectangle that lets the body reach the border (x1 = 60 − B); x1 = 255 with B = 8; a body position covering an obstacle; a minion spawn coordinate of 60; a nonzero unused minion slot.
  - encode(decode(x)) == x for every built test level;
  - on the empty level, there are 3,364 claimable cells and all four border corners are rail cells;
  - claim_bp is 10,000 for 3,364 of 3,364 cells and 2 for 1 of 3,364.
- **Verify with:** `cargo test -p jiro-core --test level --locked`
- **Skills:** `deterministic-core`, `journal-codec`. **README:** §4.1, §4.2, §5. **Needs user:** none.

#### M1.4 Vector generator, format vectors and drift gate

- **Goal:** the `vectors/` pipeline, with drift detection in CI, in place before any gameplay code.
- **Deliverables:**
  - The `vectors` subcommand of `jiro-tools`.
  - `tools/src/scenarios/`: scenario functions. Each one asserts what it exercises, so a scenario that stops testing its rule fails generation.
  - `vectors/format/journal-*.json` (kind `journal`): valid journals, and one malformed journal per decoder rejection rule.
  - `vectors/format/level-*.json` (kind `level`): valid levels, one invalid level per range and validity rule, and the M0.6 level-bytes and validity examples.
  - `vectors/README.md`.
  - `core/tests/vectors.rs`. It checks every vector, prints the first differing field, and asserts encode(decode(x)) == x for every valid journal and level in `vectors/`.
  - The vectors-drift job: regenerate, then `scripts/check-drift.sh vectors/`. This is the fixture pattern of ethblockdigger's [`ci.yml`](https://github.com/detychey/ethblockdigger/blob/main/.github/workflows/ci.yml).

  The boss-start and draw examples are checked through `vectors/derivations.json` (M1.2), the state-hash example in M1.8, and the gameplay vectors in M1.9.
- **Done when:**
  - two generations are byte-identical;
  - a hand-edited vector fails CI. The run link goes in the PR, and the edit is reverted.
  - every malformed vector is rejected with its recorded code;
  - the round trip holds for every valid journal and level vector;
  - the M0.6 level-bytes and validity examples exist as vectors.
- **Verify with:**
  - `cargo run -p jiro-tools --locked -- vectors && bash scripts/check-drift.sh vectors/`
  - `cargo test -p jiro-core --test vectors --locked`
- **Skills:** `parity-testing`, `journal-codec`. **README:** §6, §9 M1. **Needs user:** none.

#### M1.18 D14 seeded boss randomness: specification

- **Goal:** the exact rule by which the level seed keeps driving the boss through the level (D14), so that no two runs share a game, written into the README and approved before M1.5 builds the boss.
- **Deliverables:**
  - README §4.6 and §6.4, with tags:
    - an integer PRNG with explicit 32-bit wrapping (the `journal-codec` skill), seeded from the level seed;
    - when it is drawn, for example at each bounce, and how its output changes the boss's move;
    - its state.

    The rule keeps §4.6's guarantees: the boss moves one axis at a time, and its body only ever covers `EMPTY` cells.
  - if the rule adds boss state, such as the PRNG's state, which enters the state hash because README §6.4 hashes the whole state: its width, the §4.3 Boss row, the §6.4 state-hash layout and its total length, and the M0.6 worked examples recomputed with `tools/xcheck/worked-examples.mjs`.
  - the PR body: the results of a throwaway prototype (not committed), showing that:
    - over 5,000 random boards × 2,700 ticks, for each B from 2 to 8, the body never covers a cell that isn't `EMPTY`;
    - two seeds with the same boss start and direction diverge within N ticks, with N stated in the rule text for M1.5's test.

  The rule only adds to §4.6 and §6.4. R4.6-5 and the §6.4 boss start (the candidate index from seed bytes 0-3, the direction from byte 4) stay as M0.6 froze them, because M1.2 may already implement them. The added rule is first implemented by M1.5, so it bumps no `RULES_VERSION`.
- **Done when:**
  - the rule can be implemented from the text alone;
  - the prototype results are in the PR, and the PR states whether the state-hash layout changed;
  - the M0.6 boss-start worked examples are unchanged;
  - `worked-examples.mjs --check README.md` exits 0;
  - `check-rule-tags.sh` prints nothing.
- **Verify with:** `npm --prefix tools/xcheck ci && node tools/xcheck/worked-examples.mjs --check README.md`; `bash scripts/check-rule-tags.sh | wc -l` prints 0.
- **Skills:** `deterministic-core`, `journal-codec`. **README:** §4.3, §4.6, §6.4, §13 D14. **Needs user:** approve the rule (round B0).

#### M1.5 Capture and boss

- **Goal:** README §4.8 capture and §4.6 boss movement, with the capture shown not to depend on fill order.
- **Deliverables:**
  - `core/src/capture.rs`:
    - cells are marked `BOSS_ZONE` when pushed;
    - a fixed-size `[u16; 3_364]` stack, owned by the game state and not on the call stack;
    - one pass over the grid, which returns the capture size.
  - `core/src/boss.rs`:
    - the §4.6 pseudocode for a B × B body, testing the whole leading edge on each axis, with a global move phase;
    - a bump into `TRAIL` anywhere on the leading edge sets the tick's hit flag;
    - the start position (the body's top-left cell) and the direction come from M1.2;
    - the seeded randomness of D14, as M1.18 wrote it.
  - `core/tests/{capture_order,boss}.rs`, with queue and scanline fills that exist in test code only.
- **Done when:**
  - unit tests cover an edge rectangle, an L-shaped cut, a cut enclosing an obstacle, a pocket next to an obstacle, and a cut splitting the field with the boss on either side;
  - the stack, queue and scanline fills give identical grids and capture sizes on 5,000 random grids;
  - the stack depth never exceeds 3,364;
  - boss tests cover the outside corner, a corridor exactly as wide as the body, `TRAIL` bumps on x and on y at either end and in the middle of the leading edge, and bodies with B = 2 and B = 8;
  - after a capture, every cell of the body is still `EMPTY`, and a pocket narrower than the body that connects to the boss's region stays open;
  - over 5,000 random boards × 2,700 ticks, for each body size from 2 to 8, no cell of the body is ever on `CLAIMED` or `TRAIL`, and vx and vy stay ±1, with the D14 randomness enabled;
  - D14: on the same random boards, with the same boss start and direction, two level seeds whose bytes 5 to 8 are drawn at random and differ give boss trajectories that diverge within N = 400 boss moves (README R4.6-12), at boss move periods 1 to 6.
- **Verify with:** `cargo test -p jiro-core --release --locked --test capture_order --test boss`
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §4.6, §4.8, §6.4. **Needs user:** none.

#### M1.6 Player movement, cuts, fast cut and slow shield

- **Goal:** README §4.5, with the details pinned in M0.5.
- **Deliverables:** `core/src/player.rs` and its unit tests, covering:
  - direction resolution: keep the previous direction while it is held, otherwise take up, down, left, right in that order;
  - rail-to-rail movement (D3);
  - leaving the rail, which records the cut start and lays `TRAIL`;
  - the off-rail rule;
  - the own trail blocking a move (D4);
  - a step onto any cell of the boss's body, which is a hit and doesn't move the player;
  - closing a cut onto `CLAIMED`, which captures and ends movement for the tick;
  - fast cut: two sub-steps when the player is cutting at the start of the tick and A is held, and no second sub-step after a blocked, hitting or closing first one (PIN-04);
  - the slow-shield phase from `press_tick`, with B winning over A;
  - the cells P0 … Pn of the tick, kept for the hit predicate (PIN-15).
- **Done when:** each §4.5 rule tag and each §4.5 pinned detail (PIN-01, PIN-03, PIN-04, PIN-05) has its own named test, at least 12 in all; PIN-02 (§4.9) is tested in M1.8. These include:
  - a fast cut closing on its first sub-step;
  - two held directions keeping the previous one;
  - a player stranded off the rail by their own capture, walking over `CLAIMED` cells back to the rail.
- **Verify with:**
  - `cargo test -p jiro-core --locked player`
  - `cargo test -p jiro-core --locked player -- --list | grep -c ': test$'` prints at least 12.
- **Skills:** `deterministic-core`. **README:** §4.3, §4.5, §4.8. **Needs user:** none.

#### M1.7 Minions and the D7 measurement

- **Goal:** README §4.7 minions with the right-hand rule, and a committed measurement of its trap rate under the coverage property. This item measures and stops; it does not design a replacement.
- **Deliverables:**
  - `core/src/minion.rs`:
    - the right-hand rule;
    - the orientation step at level start, at respawn and after every capture, with the reference cells and initial heading pinned in M0.5 (PIN-06, PIN-16);
    - the lifecycle of PIN-17: destruction at the capture, the countdown, respawn at the spawn cell or at the first rail cell in row-major order, and no move on the respawn tick;
    - the move period, in index order;
    - a minion with no rail direction staying in place (PIN-18).
  - `core/tests/minion_coverage.rs`: the PIN-14 property on random boards with obstacle blobs and captures applied mid-patrol. It reports the trap count and the failing seeds. Two constants are committed in the test, each asserted by its own test:
    - `EXPECTED_TRAPS_10K`, for 10,000 fixed-seed boards, run in the rust-release job;
    - `EXPECTED_TRAPS_100K`, for 100,000 boards, under `#[ignore]`, run in the nightly run and once locally in this PR.
  - README §4.7: the measured rates replace the uncommitted simulation numbers of the "known gap" paragraph; the §13 D7 row.

  If both counts are 0, D7 reads Decided and this PR marks M1.14 and M1.15 "not built". Otherwise D7 stays provisional, the constants hold the measured counts, and M1.14 starts.
- **Done when:**
  - both trap counts are committed, and the rust-release run takes under 120 s in the container;
  - the 100,000-board release run has been done locally, with its command, output and trap count in the PR;
  - minions are on rail cells after every move;
  - each §4.7 rule tag and PIN-06, PIN-16, PIN-17 and PIN-18 has a named unit test, both respawn locations included;
  - the D7 row states the measured rates and either reads Decided or names M1.14.
- **Verify with:**
  - `cargo test -p jiro-core --release --locked --test minion_coverage -- --nocapture`
  - `cargo test -p jiro-core --release --locked --test minion_coverage -- --include-ignored --nocapture`
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §4.3, §4.7, §13 D7. **Needs user:** review the measurement (merge; round B1).

#### M1.14 D7 replacement rule: specification (only if M1.7 finds traps)

- **Goal:** an exact replacement patrol rule in README §4.7, or an accepted bounded trap rate, approved by the user before any code depends on it.
- **Deliverables:**
  - README §4.7: the replacement written exactly, with its tags. The default candidate is contour tracing of the field boundary.
  - the pinned details it changes, if any;
  - if the rule adds minion state: the §4.3 entity table, the §6.4 state-hash layout and its version, its total length, and the M0.6 worked example recomputed with `tools/xcheck/worked-examples.mjs`;
  - the PR body: the trap count of a throwaway prototype (not committed) on M1.7's 10,000 seeds, and on the seeds that failed in M1.7.

  **Exit.** If no rule reaches 0 traps, the PR lists the failing seeds and asks the user to choose: another rule, or an accepted bounded trap rate. If the user accepts a rate, for the current rule or for a replacement, README §4.7 and the D7 row state the rule, the measured rates and the reason. M1.15 is then built only if the rule changes, with the accepted counts as its constants.
- **Done when:**
  - the rule can be implemented from the text alone;
  - the prototype shows 0 traps on those seeds, or the accepted rate is written into README §4.7 and the D7 row;
  - the PR states whether the state-hash layout changed;
  - `check-rule-tags.sh` prints nothing.
- **Verify with:** `grep -oE '\[(R4\.[0-9]+-[0-9]+|PIN-[0-9]+)\]' README.md | sort | uniq -d` prints nothing; `bash scripts/check-rule-tags.sh | wc -l` prints 0.
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §4.3, §4.7, §6.4, §13 D7. **Needs user:** approve the replacement, or accept a bounded trap rate (round B2).

#### M1.8 Tick loop, hits, end of level, state hash, replay and Recorder

- **Goal:** a complete level simulation, and the replay API that every target calls.
- **Deliverables:** `core/src/{game,hits,hash,replay,recorder}.rs` and their tests:
  - **Game.** `Game::new(level, runNonce, levelIndex)` and `step(mask) -> Result<Option<EndReason>, Error>`. Each step runs §4.4 steps 1-7 and stops at the first end condition. The mode has no effect on play, so replay takes it from the journal header for the Outcome; `step` returns an error only for a broken internal invariant (code 15, README §6.3).
  - **Hits.** Three sources (README R4.9-2 to R4.9-4: the boss's bump into `TRAIL`, a step onto the boss's body, and a minion meeting the player by PIN-15's share, swap or pass case), one flag per tick. Resolution at step 6, in this order:
    1. if the player is invulnerable, nothing happens;
    2. otherwise, if B is held and a shield charge is left, the charge is spent;
    3. otherwise, a life is lost: the trail is erased, the player returns to the cut start, and invulnerability starts (PIN-02).
  - **Level score.** `level_score` = claim_bp × weight_bp / 10,000 with floor division, and 0 when the lives ran out.
  - **State hash v1** (M0.6). It is computed only when a trace is requested, never inside `step`. A function exposes its preimage for diagnosis.
  - **Replay.** `replay(level_bytes, journal_bytes, weight_bp) -> Result<Outcome, Error>`:
    - checks keccak256 of the level bytes against the header's `levelId`;
    - iterates the journal bytes in place;
    - rejects events at ticks ≥ T, and events after the level ended;
    - returns the Outcome of README §7.3, `drawSlot` included.
  - **Recorder,** the single input path for every target: a raw mask is journaled as an event if it changed, then the game steps with the journaled mask. Its buffer of `MAX_JOURNAL_LEN` bytes is a field of the `Recorder`.
  - `vectors/game/open-field-empty.json` and its trace, produced by the M1.4 generator: the M0.6 state-hash worked example. On a mismatch, the agent fixes whichever side contradicts the README text, the core or `tools/xcheck/worked-examples.mjs`, and says why in the PR.
  - The float probe of M0.4, changed to call `replay`.

  M1.8 uses the minion rule of M1.15 when M1.15 is built, and otherwise that of M1.7. As built, M1.14 and M1.15 came right after M1.7, so M1.8 was written against M1.14's rule.
- **Done when** these tests pass:
  - Hits and lives:
    - one test per hit source;
    - for PIN-15: a share on the player's final cell, a swap on the rail, a swap at a fast-cut close after the capture, a pass through the intermediate fast-cut cell, and no hit for a minion moving into the cell the player left;
    - a minion respawning onto the player's cell hits (PIN-11);
    - three hits in one tick cost one life;
    - a hit with B held and a charge left spends only the charge;
    - a hit while invulnerable does nothing;
    - tick h+30 is protected and tick h+31 is not;
    - starting a cut ends invulnerability;
    - the player respawns at the cut start after the bottom border was captured.
  - End of level:
    - X at tick 0 gives claim 0 and ticks used 1;
    - X during a cut erases the trail, captures nothing, and leaves the claim unchanged;
    - a clear and the loss of the last life on the same tick end the level as Cleared;
    - an event at T−1 is accepted, and one at T is rejected;
    - an event after a commit is rejected;
    - an empty journal runs T ticks and ends on time.
  - State and recording:
    - tick 0 of `open-field-empty` hashes to the M0.6 worked example;
    - the Recorder's journal bytes replay to the same per-tick trace as the live run;
    - `drawSlot` equals `draw(runNonce)[levelIndex]`.

  The clippy gates and `check-no-float.sh` (now covering `replay`) also pass.
- **Verify with:**
  - `cargo test -p jiro-core --locked`
  - `cargo clippy -p jiro-core --all-targets --locked -- -D warnings && bash scripts/check-no-float.sh`
- **Skills:** `deterministic-core`, `journal-codec`, `parity-testing`. **README:** §4.4, §4.9, §4.10, §6.2, §6.4, §7.3, §8.4. **Needs user:** none.

#### M1.15 D7 replacement rule: implementation (only if M1.14 changes the rule)

- **Goal:** the rule of M1.14 in the core, with the trap counts M1.14 set.
- **Deliverables:**
  - `core/src/minion.rs` changed to M1.14's rule;
  - `EXPECTED_TRAPS_10K` and `EXPECTED_TRAPS_100K` set to 0, or to the counts M1.14 accepted;
  - `RULES_VERSION` bumped: M1.14 edited rule text after M1.7 implemented it, so this is a behavior change;
  - if M1.14 changed the state-hash layout: the hash code, its version and `open-field-empty`;
  - `vectors/` regenerated;
  - the D7 row reading Decided.
- **Done when:**
  - the trap counts equal the committed constants on the 10,000 boards in CI and on the 100,000 boards in a local release run (output in the PR);
  - the M1.7 unit tests still pass, or are updated per M1.14's text;
  - M1.8's minion hit tests (PIN-11, PIN-15) still pass, or are updated per M1.14's text, when M1.8 is built first; built after M1.15, as it was, M1.8 writes them against M1.14's rule;
  - the drift gate is green after regeneration.
- **Verify with:** the two commands of M1.7, `cargo test -p jiro-core --locked`, and `cargo run -p jiro-tools --locked -- vectors && bash scripts/check-drift.sh vectors/`.
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §4.7, §13 D7. **Needs user:** none.

#### M1.9 Gameplay golden vectors, coverage index and version gate

- **Goal:** committed, drift-checked golden vectors with per-tick traces, pinning every tagged rule, and a CI gate that ties moved outcomes to a version bump.
- **Deliverables:**
  - Gameplay scenarios in `tools/src/scenarios/`.
  - `vectors/game/*.json` and `*.trace` (kind `game`). Named vectors that later items use: `open-field-empty` (M1.8), `open-field-capture` (a scripted game with captures on the open-field level), and `worst-case`.
  - The `replay` subcommand of `jiro-tools`: `replay --vector <file>`, or `--level <file> --journal <file>`, prints the outcome and the final hash. With `--vector`, `--journal <file>` replaces the vector's journal. `--dump-tick <t>` prints the state-hash preimage at tick t, and `--diff <hex>` names the fields that differ from another target's preimage.
  - `vectors/COVERAGE.md`: maps every `[R4.*]` and `[PIN-*]` tag of README.md and every `[COV-*]` tag of the `parity-testing` skill to vector names, or to `test:<function>` for a core unit test.
  - `core/tests/coverage_index.rs`. It extracts the tags by regex from README.md and the skill, and fails on a tag with no mapping, on a mapping to a missing vector file or to a test function not found under `core/`, and on an unknown tag in `COVERAGE.md`.
  - `core/tests/vectors.rs`, extended: the round trip on the journal and level of every game vector.
  - `scripts/check-rules-version.sh`, in the vectors-drift job. With `base=$(git merge-base origin/main HEAD)`:
    - if `git diff --diff-filter=MD --name-only $base -- vectors/game vectors/levels` is non-empty, `RULES_VERSION` in `core/src/consts.rs` must differ from its value at `$base`, and every game vector's `rulesVersion` must equal the new value;
    - a modified file under `vectors/format` requires a bump of a format version (journal, level, state hash) or of `RULES_VERSION`;
    - added vector files don't trigger it, and nor does a file under `vectors/levels` whose vector's inputs (its JSON without `outcome`, `trace` and `traceKeccak`) changed: a retuned level or weight makes a new vector (M5.19);
    - `--reverse` fails if any vector file is modified or any version changed (M4.15).

  The scenarios include:
  - every `[COV-*]` bullet;
  - Commit during a cut: the trail is erased and nothing is captured;
  - a full 2,700-event journal;
  - at least 8 long random games: some with direction and X bits only, then some with all bits;
  - `worst-case`, a synthetic worst case for Stylus gas and zk cycles: 2,700 ticks, a B = 8 boss with period 1, 3 minions, obstacles, frequent captures, an event every tick.
- **Done when:**
  - there are at least 30 gameplay vectors;
  - the coverage-index test passes;
  - the drift gate is green;
  - a scratch commit that changes a rule and regenerates `vectors/` without a bump fails `check-rules-version.sh` in CI (run link in the PR), and is reverted;
  - `du -sm vectors` is below 10;
  - after a deliberate local rule change, the vector test reports the first differing tick, and `replay --dump-tick --diff` names the differing field (output in the PR).
- **Verify with:**
  - `cargo run -p jiro-tools --release --locked -- vectors && bash scripts/check-drift.sh vectors/ && bash scripts/check-rules-version.sh`
  - `cargo test -p jiro-core --locked --test vectors --test coverage_index`
- **Skills:** `parity-testing`, `deterministic-core`. **README:** §4, §6.3, §6.6, §9 M1. **Needs user:** none.

#### M1.10 Property suite, case generator, no-panic fuzzing and nightly workflow

- **Goal:** the `parity-testing` properties checked over random games, evidence that stepping cannot panic, and one random-case generator that every target's differential test reads.
- **Deliverables:**
  - The `difffuzz` subcommand of `jiro-tools`: writes N random cases from a seed, each with a valid level (B drawn from 2 to 8), a nonce, a journal, and the native outcome and trace digest. Fixed seed 1 with 200 cases is the shared fixed set.
  - `core/tests/properties.rs`, seeded by the in-repo generator, with the case count read from `JIRO_CASES`. Properties:
    - `claim_bp` never decreases within a level;
    - no cell of the boss's body is ever `CLAIMED` or `TRAIL`;
    - minions stay on rail cells;
    - replay never panics on arbitrary bytes: it returns an `Error` or an `Outcome`;
    - two replays of the same input are identical.
  - `.github/workflows/nightly.yml`, following §1.3:
    - `pull_request` on `core/`, `tools/`, `vectors/` and itself (or the `ci:heavy` label), at 2,000 cases;
    - `schedule` at full counts: 100,000 cases per property, 100,000 random journals through replay in a release build, and the 100,000-board minion coverage run asserting `EXPECTED_TRAPS_100K`;
    - `workflow_dispatch` with a case-count input.
- **Done when:**
  - 2,000 cases per property pass in the rust-release job, in under 5 minutes in the container;
  - this PR's `nightly.yml` run is green;
  - a local release run at full counts passes, with its command and timing in the PR.
- **Verify with:**
  - `cargo test -p jiro-core --release --locked --test properties`
  - `JIRO_CASES=100000 cargo test -p jiro-core --release --locked --test properties`
  - `cargo run -p jiro-tools --release --locked -- difffuzz --seed 1 --cases 200 --out target/difffuzz`
- **Skills:** `parity-testing`, `deterministic-core`. **README:** §4, §6.3. **Needs user:** none.

#### M1.11 wasm engine and Node parity runner

- **Goal:** the browser build of the core, checked tick for tick against the vectors before any UI exists.
- **Deliverables:**
  - `web/wasm` (`jiro-wasm`): a cdylib with `#![cfg_attr(target_arch = "wasm32", no_std)]` and `#[cfg(target_arch = "wasm32")] #[panic_handler]`, so host builds of the workspace keep std (§3.3). It exports a raw `extern "C"` interface over one static Game and Recorder (P7), with no wasm-bindgen or wasm-pack:
    - `load_level`, `start`, `tick(raw_mask)`;
    - `grid_ptr`, entity getters, `state_hash`, `state_preimage`;
    - `journal_ptr` and `journal_len`;
    - `replay`, `validate_level`.

    `tick` goes through the Recorder, and there is no direct `step` export, so the single input path holds by construction. Builds use the `CARGO_HOME` path remap of ethblockdigger's [`build-wasm.sh`](https://github.com/detychey/ethblockdigger/blob/main/referee/build-wasm.sh).
  - `web/test/vectors.mjs`: plain Node, no dependencies. It replays every vector, reports the first differing tick, and prints the wasm state preimage at that tick for `replay --diff`.
  - The wasm-parity CI job, which prints the wasm size and sha256.
- **Done when:**
  - every vector matches tick for tick. Native x86_64 is 64-bit and wasm32 is 32-bit, so this catches `usize`-width bugs.
  - every malformed vector is rejected through `replay`;
  - two clean builds give the same sha256;
  - a corrupted trace byte makes the runner exit non-zero and name the tick (output in the PR);
  - with `jiro-wasm` in the workspace, host `cargo clippy --workspace --all-targets`, `cargo build --workspace` and `cargo test --workspace` pass.
- **Verify with:**
  - `cargo build -p jiro-wasm --release --locked --target wasm32-unknown-unknown && node web/test/vectors.mjs vectors/`
  - `cargo clippy --workspace --all-targets --locked -- -D warnings && cargo build --workspace --locked && cargo test --workspace --locked`
- **Skills:** `parity-testing`, `deterministic-core`. **README:** §3, §6.2, §9 M1. **Needs user:** none.

#### M1.16 zkVM trial: SP1

- **Goal:** SP1 measured against README §7.3's four tooling checks, plus cycles and price, with its code kept on a branch for M1.12. The trial fits one session.
- **Steps:**
  - install a pinned version, through the pinned installer or direct asset URLs (§1.3), and confirm the toolchain rustc version that M0.2 recorded;
  - write a thin guest that reads the level, the journal and the weight, calls `jiro_core::replay` and commits the Outcome. A test-only mode also commits the trace digest of the `game` vector schema.
  - run the executor on every vector, with cycle counts;
  - run a dev-mode or mock round trip in a test;
  - prove one small vector on the CPU, recording wall time and peak RAM;
  - try the onchain-verifiable wrapping step of one small vector, in the container and in an Actions job, recording peak RAM, whether it needs Docker, and the result;
  - find the verifier contract on Arbitrum One and Sepolia, and run the framework's own Foundry mock-verifier test. If `forge` is missing, run it in an Actions job with the foundry-toolchain action.
  - The guest's manifest carries the §3.3 profiles if the framework builds it on its own.
- **Deliverables:**
  - the framework's row in `docs/VERIFICATION.md`, creating the file if it does not exist:
    - version, install command and URLs fetched, the toolchain's rustc version;
    - each of the four checks as PASS or FAIL, with the command that showed it;
    - cycles per vector, CPU proving time and RAM, the wrapping result;
    - the hosted prover network: its public price (per cycle or per proof, with source and date), the chain and token it bills in, the minimum deposit, and the expected cost of one level proof and of one six-level run proof;
    - the kept branch.
  - the guest and host, pushed to the kept branch `zk-trial-sp1`, not merged. A push-triggered workflow on that branch may run the Actions steps.
- **Done when:**
  - the row is complete;
  - the executor reproduces every vector outcome and trace digest, or the failure is recorded;
  - the kept branch exists and is named in the row.
- **Verify with:** `grep -n 'zk-trial-sp1' docs/VERIFICATION.md`, plus the commands recorded in the row.
- **Skills:** `onchain-referee`, `parity-testing`, `deterministic-core`. **README:** §7.3. **Needs user:** none.

#### M1.17 zkVM trial: RISC Zero

- **Goal:** RISC Zero measured the same way as M1.16, in its own session.
- **Steps and deliverables:** those of M1.16, for RISC Zero: its row in `docs/VERIFICATION.md`, prover network included, and its guest and host on the kept branch `zk-trial-risc0`.
- **Done when:** the three conditions of M1.16 hold for RISC Zero.
- **Verify with:** `grep -n 'zk-trial-risc0' docs/VERIFICATION.md`, plus the commands recorded in the row.
- **Skills:** `onchain-referee`, `parity-testing`, `deterministic-core`. **README:** §7.3. **Needs user:** none.

#### M1.12 zkVM choice (D2, part 1)

- **Goal:** choose the zkVM by README §7.3's four tooling checks, then by measured cycles and price, and merge only the winner.
- **Deliverables:**
  - `referee/zk/`: the winner's guest and host, merged from its kept branch, as their own workspace. Its root manifest, and the guest's manifest if built separately, carry the §3.3 profiles. A nightly toolchain is allowed there only if the guest target needs build-std. Build for RV64IM if the winner supports it, otherwise for riscv32im, which README §7.3 allows.
  - The `zk` tier of `scripts/bootstrap.sh`, and its `TOOLING.md` row.
  - The zk-exec job in `ci.yml`, with a job-level path filter on `core/`, `referee/zk/` and `vectors/`. It runs the format vectors and 4 game vectors through the executor, compares outcomes and trace digests, and runs one dev-mode round trip. `nightly.yml` gains the full vector set.
  - `docs/VERIFICATION.md`: the comparison of the frameworks that pass, on cycles and price.
  - README §13 D2: the chosen framework (part 1).
  - The target line of the `deterministic-core` skill, updated to the chosen RISC-V width. Its `usize` rationale stays: native builds are 64-bit either way.

  **Exit:** if no framework passes the four checks, this PR records the FAIL rows and asks the user to choose: a third framework from the EF zkVM standards group (preferably one that targets RV64IM), a hosted prover, or Stylus only.
- **Done when:**
  - D2 part 1 reads Decided, citing both cycles and price;
  - the chosen executor reproduces every vector outcome and trace digest;
  - cycles are recorded per vector, including the full journal and `worst-case`, with the framework version and the commit sha;
  - this PR's zk-exec job is green;
  - `check-profiles.sh` passes with `referee/zk/` included.
- **Verify with:**
  - `bash scripts/bootstrap.sh zk && cargo run --release --manifest-path referee/zk/Cargo.toml -p zk-host -- execute vectors/`
  - `bash scripts/check-profiles.sh`
- **Skills:** `onchain-referee`, `parity-testing`, `deterministic-core`. **README:** §7.3, §13 D2. **Needs user:** approve the framework choice. If wrapping failed both in the container and on Actions, choose a route for real proofs: approve a prover network with a spend cap and set its credential (it bills on a mainnet chain, §1.3), or choose a public repository (larger runners), a machine of yours with Docker and 32 GB, or a settlement on the local node for M4 (§15, question 7). Round B3.

#### M1.13 Differential fuzzing across native, wasm and the zk executor

- **Goal:** random games agree across the native build, wasm and the zk executor.
- **Deliverables:**
  - `web/test/difffuzz.mjs`, and a `difffuzz` mode of the zk host, both reading M1.10's cases.
  - A mismatch writes its case under `target/difffuzz/` and exits non-zero; the PR that fixes it adds the case to `vectors/`.
  - Runs:
    - the difffuzz job in `ci.yml`: the 200 fixed cases through wasm, 20 of them also through the executor;
    - `nightly.yml`: a rotating seed, 10,000 wasm cases and 200 executor cases.
- **Done when:**
  - the fixed cases agree;
  - an injected mismatch exits non-zero and prints the case path (output in the PR);
  - this PR's `nightly.yml` run is green.

  With M1.9, M1.10 and M1.12, this closes README §9's M1, so this PR updates the status lines.
- **Verify with:** `cargo run -p jiro-tools --release --locked -- difffuzz --seed 1 --cases 200 --out target/difffuzz && node web/test/difffuzz.mjs target/difffuzz`
- **Skills:** `parity-testing`. **README:** §3, §9 M1. **Needs user:** none.

## 7. M2 Browser, levels and bots

| ID | Title | Depends on | Size | Needs user |
|---|---|---|---|---|
| M2.1 | Browser game shell | M1.11 | M | none |
| M2.2 | Per-PR preview deploy and browser smoke test | M2.1 | S | Cloudflare secrets (round A1); optional first play |
| M2.3 | Replay viewer | M2.1 | M | none |
| M2.4 | Level sources, level tool, levels table and L01 | M1.4 | M | Approve the README §5 amendment |
| M2.5 | Level editor | M2.1, M2.4 | M | none |
| M2.6 | Playtest bots, target curve and floor | M1.8, M2.4, M1.15 if built | M | Approve the target curve and the floor |
| M2.7 | Levels 1-8 | M2.6, M2.11 | M | Approve the layouts |
| M2.8 | Levels 9-16 | M2.7 | M | Approve the layouts |
| M2.9 | Play test, calibration gate, weights, gate-set journals; level freeze | M1.10, M2.2, M2.8 | M | Play the 16 levels on the PR preview |
| M2.10 | Browser Training mode | M2.1, M2.3, M2.5, M2.9 | S | Optional check on the PR preview |
| M2.11 | Bold playtest bot in the reference mix | M2.6 | S | Approve the bold bot, the mix and the retuned L01 |

#### M2.1 Browser game shell

- **Goal:** a playable browser build on the single input path, with a tick clock that doesn't drift.
- **Deliverables:**
  - **Package.** `web/`: Vite and TypeScript, with vitest and ESLint, pinned versions and a lockfile. The stack (P8) is recorded in `web/README.md`.
  - **DirtyCells,** in `jiro-shell`: the diff of the core grid against a shadow grid. It is not consensus and never hashed, and it is exported through `jiro-wasm`.
  - **`web/src/core.ts`:** the typed loader.
  - **`web/src/loop.ts`:**
    - tick k is due at t0 + k × 66.667 ms on the `performance.now()` clock;
    - each due tick samples the keys once and calls `tick(mask)` once;
    - a late tick runs as soon as possible, so lateness doesn't accumulate against the duration-based commit deadline;
    - no tick is ever skipped or stepped twice.
  - **`web/src/input.ts`:** by default, the arrows for the four directions and the keys A, B and X for the game's buttons of the same names. A settings panel rebinds each control to any key (D8). The bindings are stored in localStorage, wrapped in try/catch so the page works without storage, and the defaults are documented in `web/README.md`. Input produces controls, never keys, so the journal doesn't depend on the bindings.
  - **`web/src/render.ts`:** a 240 × 240 logical canvas at an integer scale, with pixelated rendering, the §4.1 colors, dirty-cell redraw, and entities drawn on top.
  - **Screens:**
    - a HUD outside the field: claim %, lives, shield, ticks left;
    - an end screen showing the outcome and the final state hash prefix;
    - a journal download (`.jrn`);
    - a level picker: every `levels/*.bin` bundled at build time, the open-field level of `vectors/`, or a level file.
  - **The web CI job:** build the wasm, then `npm ci`, typecheck, lint, vitest, build.
- **Done when:**
  - with a fake clock and the key schedule of `open-field-capture`, a vitest produces that vector's journal bytes and final hash;
  - a fake-clock test with a simulated 500 ms stall shows that, once the loop runs again:
    - floor((t − t0) / 66.667) + 1 ticks have run by time t;
    - each tick ran exactly once, in order, with its own input sample;
  - a vitest rebinds every control to other keys and produces the same journal bytes for the same control sequence; a binding conflict (one key on two controls) is refused with a message;
  - a vitest plays a scripted run on the open-field level with `open-field-empty`'s nonce, writes its journal to `web/test/out/scripted.jrn` and its end-screen hash to `web/test/out/scripted.hash`, and native replay of that journal prints the same hash.
- **Verify with:**
  - `npm --prefix web ci && npm --prefix web run typecheck && npm --prefix web run lint && npm --prefix web test && npm --prefix web run build`
  - `cargo run -p jiro-tools --locked -- replay --vector vectors/game/open-field-empty.json --journal web/test/out/scripted.jrn | grep -qF "$(cat web/test/out/scripted.hash)"`
- **Skills:** `deterministic-core`, `parity-testing`; tier `web`. **README:** §2, §4.1, §4.4, §6.1, §6.2, §11. **Needs user:** none.

#### M2.2 Per-PR preview deploy and browser smoke test

- **Goal:** every PR, and every merged build, can be played from its own URL, with no local toolchain.
- **Deliverables:**
  - `.github/workflows/pages.yml` (P9). On `pull_request` (paths `web/`, `core/`, `shell/`, `levels/`, `vectors/` and itself) and on pushes to `main`, it:
    1. builds the wasm and `web/`, and runs the smoke test;
    2. creates the Cloudflare Pages project `jiro-ikusu` if `wrangler pages project list` doesn't show it;
    3. deploys with wrangler, as ethblockdigger's [`deploy.yml`](https://github.com/detychey/ethblockdigger/blob/main/.github/workflows/deploy.yml) does: branch `pr-<number>` for a PR, production for `main`. Production is served at `https://jiro-ikusu.win`, the project's custom domain: each run adds the domain and its DNS record through the Cloudflare API if the project doesn't list it yet;
    4. prints the deployment URL between log markers, and posts it as a PR comment.

    Its concurrency cancels in-progress pull-request runs only; production deploys on `main` are never cancelled (§1.3).
  - `web/e2e/smoke.spec.ts`, a Playwright test:
    - opens the built site on the open-field level;
    - presses keys on a schedule;
    - reads the state hash exposed in a data attribute;
    - compares it with a vector.
  - A README link to the production site, `https://jiro-ikusu.win`.

  GitHub Pages is not used: it cannot serve one preview per PR, and it needs a paid plan for a private repository.
- **Done when:**
  - the smoke test is green in CI;
  - this PR's build is served at its own preview URL, which is in the PR;
  - the Pages project lists `jiro-ikusu.win` as an active custom domain.
- **Verify with:**
  - `get_job_logs` for this PR's `pages.yml` run, reading the URL between its markers;
  - `curl -s -o /dev/null -w '%{http_code}' <that URL>` prints 200;
  - the custom-domain check, printed between the log markers of the same run.
- **Skills:** none; tier `web`. **README:** §8.1. **Needs user:** the Cloudflare secrets as Actions repository secrets (round A1). Optional, not gating: play the open-field level on this PR's preview, and comment on feel, controls and rendering (round D1).

#### M2.3 Replay viewer

- **Goal:** watch and audit any journal. As in ethblockdigger's [`ReplayPage.tsx`](https://github.com/detychey/ethblockdigger/blob/main/src/ui/ReplayPage.tsx), the bytes are the match.
- **Deliverables:** `web/src/pages/replay.ts` and `web/test/replay.test.ts`:
  - load a level and a journal from a file, from hex, or from a vector;
  - play, pause, step, and scrub, which re-simulates from tick 0;
  - show the tick, the per-tick state hash, the held inputs, and the outcome computed by the core;
  - a trace-compare mode that marks the first tick differing from a vector's trace;
  - decoder errors shown by their code.

  Committed runs load from chain calldata in M5.3.
- **Done when:**
  - for every vector, the viewer model's final hash and outcome equal the vector's;
  - seeking to tick t gives the same hash as stepping to t;
  - a corrupted trace reports its first mismatch;
  - a malformed journal shows its error code.
- **Verify with:** `npm --prefix web test -- replay`
- **Skills:** `parity-testing`; tier `web`. **README:** §7.3, §10. **Needs user:** none.

#### M2.4 Level sources, level tool, levels table and L01

- **Goal:** a level authoring path an agent can drive and a reviewer can read in diffs, compiled by the core's single level codec.
- **Deliverables:**
  - `levels/src/NN-name.txt`, one per level:
    - a 60 × 60 ASCII field: `#` for obstacles, `.` for open cells, `m` for minion spawns;
    - a key=value header: boss body size, boss spawn rectangle, boss and minion periods, R, time limit, lives, target.
  - `jiro-tools level build|validate|id|render`.
  - `levels/NN-name.bin`, the canonical bytes; `level_id` = keccak256 of the file.
  - `levels/README.md`, generated: index, name, `level_id`, knobs, ASCII preview. The target and measured clear-rate columns are filled by M2.6 and M2.9.
  - The levels-drift CI job.
  - L01: `levels/src/01-open.txt`, with no obstacles, a default-size boss and a centered spawn rectangle, 0 minions and default rules.
  - README §5, amended (P10): the 16 levels are authored as ASCII sources or in the editor, and both produce the same level bytes.

  The `CLAUDE.md` sync table (M0.1) already covers `levels/src/`.
- **Done when:**
  - a rebuild leaves no drift;
  - each validity error is reported with its file and line;
  - render(build(src)) == src for every source;
  - L01 is valid, and its id in `levels/README.md` equals keccak256 of its `.bin` file.
- **Verify with:** `cargo run -p jiro-tools --locked -- level build levels/src levels && bash scripts/check-drift.sh levels/`
- **Skills:** `journal-codec`. **README:** §5. **Needs user:** approve the README §5 amendment (merge; round D2).

#### M2.5 Level editor

- **Goal:** README §5's browser editor, producing the same level bytes.
- **Deliverables:** `web/src/pages/editor.ts` and `web/test/editor.test.ts`:
  - paint obstacles;
  - set the boss body size and spawn rectangle, and up to 3 minion spawns;
  - edit the numeric fields;
  - validate live through `validate_level`, showing the error code and a message;
  - import and export `.bin` and hex;
  - show the `level_id`;
  - a Play button that opens the game on the edited level.

  The editor has no format of its own.
- **Done when:**
  - import then export is byte-identical for every `levels/*.bin`;
  - 20 random valid levels round-trip from model to bytes and back;
  - each validity violation shows its own message;
  - the `level_id` shown equals `jiro-tools level id`.
- **Verify with:** `npm --prefix web test -- editor`
- **Skills:** `journal-codec`; tier `web`. **README:** §5. **Needs user:** none.

#### M2.6 Playtest bots, target curve and floor

- **Goal:** scripted playtest bots that cannot score differently from the referee, the target clear-rate curve, and the claim floor the weights rely on.
- **Deliverables:**
  - `tools/src/bots/`, modeled on ethblockdigger's [`scripts/playtest.ts`](https://github.com/detychey/ethblockdigger/blob/main/scripts/playtest.ts) and its `src/sim/policies`. The policies:
    - EdgeNibbler: small cuts from the rail;
    - Greedy: the largest rectangle away from the boss and the minions;
    - Committer: Greedy's cuts, and banks the claim with X once a lost life leaves it at its last one. A claim threshold below the level's target would bank before most clears: at 6,000 bp, Committer banked 95.0 % of 1,000 L01 runs at seed 1, so no mix of the four policies holding it could reach 90 % at level 1 (M2.6's measurement);
    - RandomWalk: the baseline.

    M2.11 added a fifth policy, Bold (Greedy with a thinner boss margin), moved Committer onto Bold's cuts, and made Bold and Committer the reference mix.
  - `jiro-tools playtest`:
    - bots emit one raw mask per tick through the core Recorder, and `replay()` scores them;
    - runs are deterministic per integer seed, parallel across seeds with `std::thread`;
    - `--only <range>` restricts the levels, for example `1-8`;
    - `--policy <name>` runs one policy instead of the reference mix;
    - `--check levels/targets.json` exits non-zero and names each level outside its band, or whose median effective claim is at or below the floor;
    - `--nonce <hex> --level-index <i>` plays one level of a given run, for M4.16.
  - **Effective claim:** a run's `claim_bp`, or 0 when its lives ran out, which is what it scores (D5). Every claim statistic of the reports and of M2.9 uses it.
  - `reports/playtest-<levels-hash>.{md,json}`: clear rate, median and quartile effective claim, death rate, ticks used, commit rate.
  - `levels/targets.json` (P11): a non-increasing target clear rate per level for a named reference policy mix, and the claim floor. The proposal goes from at least 90 % at level 1 to about 15 % at level 16, within ±5 percentage points over 1,000 seeds, with a floor of 500 bp. The reference mix's median effective claim must stay above the floor on every level, which M2.7 and M2.8 check.
- **Done when:**
  - two runs with the same seed produce byte-identical reports;
  - every bot journal decodes strictly and replays to its reported outcome;
  - 1,000 nonces on L01 finish in under 60 s in the container;
  - `--check` passes on L01, and fails on a deliberately out-of-band target, naming the level (output in the PR);
  - `levels/README.md` shows the targets.
- **Verify with:**
  - `cargo run -p jiro-tools --release --locked -- playtest --levels levels/ --runs 1000 --seed 1 --out target/pt1`, then again with `--out target/pt2`, then `diff -r target/pt1 target/pt2`.
  - `cargo run -p jiro-tools --release --locked -- playtest --levels levels/ --only 1 --runs 1000 --seed 1 --check levels/targets.json`
- **Skills:** `parity-testing`. **README:** §5, §8.4, §10. **Needs user:** approve the target curve and the floor (merge; round D3).

#### M2.7 Levels 1-8

- **Goal:** the first half of the difficulty ramp, with every level on target.
- **Deliverables:** `levels/src/01..08-*.txt` (01 is L01) and their `.bin` files; the regenerated `levels/README.md`; the playtest report. The ramp uses the §5 knobs:
  - the boss period goes from 3 down to 1, and the boss body size varies (a larger body reaches more of the trail);
  - minions go from 0 to 2, with slow periods first, then faster ones;
  - corridor-making obstacles start around level 5. Under the reference mix of M2.11, corridors raise the clear rate (`reports/bold-sweep.md`), so a corridor level needs a faster or larger boss, or more minions, to stay in its band;
  - lives, 5 on L01, ease the steps between the other knobs;
  - the target varies late in the ramp. The time limit stays at 2,700 ticks: the owner chose the bold bot of M2.11 over short limits.
- **Done when:**
  - all 8 levels are valid, with distinct ids;
  - each level's reference clear rate over 1,000 seeds is within its band, and its median effective claim is above the floor;
  - the drift gates are green.
- **Verify with:** `cargo run -p jiro-tools --release --locked -- playtest --levels levels/ --only 1-8 --runs 1000 --seed 1 --check levels/targets.json`
- **Skills:** `parity-testing`, `deterministic-core`. **README:** §5. **Needs user:** approve the layouts from the ASCII previews in `levels/README.md` and the bot numbers. The levels can also be played on this PR's preview, through the level picker. (Round D4.)

#### M2.8 Levels 9-16

- **Goal:** the second half of the ramp, on target, including the hardest corridor layouts and the 3-minion levels.
- **Deliverables:** `levels/src/09..16-*.txt` and their `.bin` files; the regenerated `levels/README.md`; the playtest report.
- **Done when:**
  - all 8 levels are valid, with distinct ids across all 16;
  - each level is within its band, with its median effective claim above the floor;
  - the drift gates are green.
- **Verify with:** `cargo run -p jiro-tools --release --locked -- playtest --levels levels/ --only 9-16 --runs 1000 --seed 1 --check levels/targets.json`
- **Skills:** `parity-testing`, `deterministic-core`. **README:** §5. **Needs user:** approve the layouts (round D5).

#### M2.9 Play test, calibration gate, weights, gate-set journals; level freeze

- **Goal:** README §9's M2 "bot clear rates on target", after the user has played all 16 levels; the calibration that seeds the testnet seasons' weights; the per-level journals of the M4 gas gate (§4); and the point where the levels freeze.
- **Deliverables:**
  - The user's play test of the 16 levels on this PR's preview. Fixes from it go into this PR and rerun the playtest. A fix too large for this PR becomes a new numbered M2 item that this PR then depends on. The agent copies the user's comment into `reports/playtest-human-1.md`.
  - `jiro-tools calibrate --check`: all policies × 16 levels × 1,000 seeds. It asserts every band, and fails on any weight that hits the floor or the u16 clamp, listing the levels concerned.
  - `seasons/calibration-1.json`, written only by `calibrate`: the `rulesVersion`, the 16 level ids in index order, 16 weights, P and the floor. Season files (M4.14, M5.5) reference it and own every other parameter.
    - The weights follow §8.4: the reference mix's median effective claim on each level is worth P points.
    - weight_bp = P × 10,000 / max(median_effective_claim_bp, floor). P is chosen so that no weight is clamped.
    - If no P keeps every weight unclamped, the formula switches to the mean effective claim, and README §8.4 records the change and the reason.
  - `vectors/levels/NN-worst.json` and `.trace`: each level's longest bot journal. `vectors/levels/NN-synthetic.json` and `.trace`: the `worst-case` scenario's policy (an event every tick, as many captures as it finds, never committing) applied to each level. Together they are the M4 gate set. Every target, the Stylus gas workflow and the zk executor replay them.
  - The measured clear rates, in `levels/README.md`.
  - `reports/calibration-1.md`.
  - `nightly.yml`: a `calibrate --check` drift step, on `schedule` only.

  **Freeze.** Merging this PR freezes the levels and `calibration-1.json`, which M4.9, M4.14 and M5.5 use. After that, a level change or a `RULES_VERSION` bump follows the `CLAUDE.md` calibration rule, and its PR lists the measurements it invalidates.
- **Done when:**
  - (user) the user's play-test result is in a PR comment: one line per level, OK or what feels wrong;
  - `calibrate --check` exits 0, in under 15 minutes in the container;
  - `seasons/`, `levels/` and `vectors/` regenerate with no drift, and `check-rules-version.sh` passes;
  - median effective claim × weight is equal across levels within integer rounding, with no level at the floor or the clamp;
  - the 32 gate-set vectors exist.
- **Verify with:** `cargo run -p jiro-tools --release --locked -- calibrate --check --out seasons/calibration-1.json && bash scripts/check-drift.sh seasons/ levels/ vectors/ && ls vectors/levels/*-worst.json vectors/levels/*-synthetic.json | wc -l` prints 32.
- **Skills:** `parity-testing`. **README:** §5, §8.4, §9 M2. **Needs user:** play the 16 levels on this PR's preview, and comment on each level (round D6).

#### M2.10 Browser Training mode

- **Goal:** README §8.1 Training in the browser: all 16 levels, free, offline, with local scores.
- **Deliverables:** `web/src/pages/training.ts` and `web/test/training.test.ts`:
  - a level select for the 16 levels;
  - scores from the core's `level_score`, with the weights of `seasons/calibration-1.json`;
  - a local best per level in localStorage, wrapped in try/catch so the page works without storage;
  - a random training `runNonce` from `crypto.getRandomValues`, since §6.3 allows any value in training;
  - a journal download after each attempt;
  - links to the replay viewer and the editor;
  - no wallet and no network call.
- **Done when:**
  - all 16 levels start and finish, tested by driving 16 bot journals through the page logic;
  - the scores shown equal `level_score`;
  - the page works when localStorage throws.

  With M2.9, this closes README §9's M2, whose deliverables include the replay viewer (M2.3) and the editor (M2.5), so this PR updates the status lines.
- **Verify with:** `npm --prefix web test -- training && npm --prefix web run build`
- **Skills:** none; tier `web`. **README:** §8.1, §8.4, §9 M2. **Needs user:** none. Optional, not gating: play a few levels in Training on this PR's preview, and check the scores and local bests (round D7).

#### M2.11 Bold playtest bot in the reference mix

- **Goal:** a reference mix whose clear rate falls with the knobs of the ramp, so that M2.7 and M2.8 can meet the P11 curve with the default 3-minute time limit. Boss speed and size, and lives, set the rate; minions lower it by a few points.
- **Why:** M2.6's Greedy keeps the boss out of its reach for the whole cut. On an open field it clears 100 % whatever the boss's speed or size, and still 95 % with an 8-cell boss moving every tick and three period-1 minions; corridors barely move it. Only short time limits bring it lower: at boss period 1, a 700-tick limit (47 s) gives 49 % and a 900-tick limit 76 %. The owner chose a bolder bot over short limits (2026-10-30).
- **Deliverables:**
  - Greedy's boss margin becomes a `Caution`: `reach_pct` percent of the cells the boss can move while the cut is open, plus `cells`. Greedy keeps 100 % and 2 cells; the new **Bold** policy keeps 75 % and 1 cell.
  - Committer plays Bold's cuts.
  - `levels/targets.json`: the reference mix becomes Bold and Committer.
  - L01 retuned to its band under the new mix: boss period 3 and 5 lives. `levels/README.md` and the playtest report are regenerated.
  - `reports/bold-sweep.md`: the mix's clear rate on single test levels, with each level's knobs.
- **Done when:**
  - `--check` passes on L01 with the new mix;
  - over 300 runs, the mix's clear rate falls from at least 90 % on an open field with a period-3 boss and 5 lives to at most 25 % on the same field with 3 lives, an 8-cell boss at period 1 and three period-1 minions, with the steps between in `reports/bold-sweep.md`;
  - the drift gates are green.
- **Verify with:** `cargo run -p jiro-tools --release --locked -- playtest --levels levels/ --only 1 --runs 1000 --seed 1 --check levels/targets.json`, and the commands of `reports/bold-sweep.md` for its rows.
- **Skills:** `parity-testing`. **README:** §5. **Needs user:** approve the bold bot, the reference mix and the retuned L01 (merge; round D3b).

## 8. M3 Phone version

Scheduled by the owner on 2026-11-11 (README §13 D16). **Put aside on 2026-11-27:** the owner paused M3.14-M3.23 to reach testnet-1 faster; M3.11-M3.13 have merged, and the items below wait until the owner resumes them. [`docs/PHONE.md`](docs/PHONE.md) is its specification: the web client, touch-first, installable for Training, with Challenge in wallet browsers. Its [§12.1](docs/PHONE.md#121-the-owners-decisions) records the owner's answers of 2026-11-11 to its decisions; OD2, the hidden-page policy, stays open until M3.16 (P21).

The items below are part of this plan: they are in the item count, §4, §11-§14 and §16. Ids start at M3.11: M3.1-M3.10 were the handheld items removed on 2026-11-10, and ids are never reused (§1.1). The phases are in [`docs/PHONE.md` §1.2](docs/PHONE.md#12-what-comes-first-and-what-comes-after), the dependency graph and the owner rounds in its [§11](docs/PHONE.md#11-work-breakdown) and in §12 and §13 here, and A1-A15 below are its acceptance criteria ([§10](docs/PHONE.md#10-acceptance-criteria)).

| ID | Title | Depends on | Size | Needs user |
|---|---|---|---|---|
| M3.11 | Phone version: decisions and plan amendment | The owner schedules M3 (round H1) | S | Answer the open decisions; approve D16 (merge) |
| M3.12 | Phone baseline: WebKit parity, probe page, device measurements | M3.11 | L | Run the device checklist on your phones |
| M3.13 | Touch controls | M3.12 | M | Approve the README §2 sentence and the guide amendments |
| M3.14 | Phone play view and field scale | M3.13 | M | The touch playtest, with two other players; approve the parameters and the guide amendments |
| M3.15 | Installable app; Training on phones | M3.14 | S | Install on two phones |
| M3.16 | Hidden-page policy and Training pause | M3.12 | M | Choose the policy; approve the README text; merge while no run can be bought or committed on time |
| M3.17 | Wake lock, storage and the resume guard | M3.11 | M | The 60-s idle check on two phones |
| M3.18 | Challenge on phones, in wallet browsers | M3.14, M3.16, M3.17; M5.6, unless behind a flag (OD7) | M | Connect from a wallet browser on the preview |
| M3.19 | Phone runs on testnet; M3 closes | M3.15, M3.18, a season accepting runs after testnet-1 | S | Fund the wallets and play runs on phones; provide the season |
| M3.20 | Offline Training: the service worker (optional) | M3.15, M3.19 | M | Play Training in airplane mode on two phones |
| M3.21 | Wallet connector spike (only if Challenge outside wallet browsers is wanted, P20) | M3.18 | M | Devices, wallet apps, a Reown project id if AppKit is tried; choose |
| M3.22 | Wallet connector (only if M3.21 chooses one) | M3.21 | M | Play two runs through it |
| M3.23 | Gamepad controls (optional) | M3.13 | S | none |

#### M3.11 Phone version: decisions and plan amendment

- **Goal:** M3 scheduled: the owner's answers to the open decisions recorded, and D16 adopted.
- **Deliverables:**
  - `docs/PHONE.md`: the answers to OD1 and OD3-OD7 in its §12.1 (OD2 stays open until M3.16), its status line, and any scope the answers change.
  - README:
    - the status line;
    - §2's first paragraph, which points to D16;
    - §6.5's last sentence: "On phones it is the same client *(D16)*." The PR states that this is not rule text, so `RULES_VERSION` stays and no vector moves;
    - §9's M3 row, as quoted in `docs/PHONE.md` §11;
    - §13: D1 extended, and a D16 row.
  - This plan:
    - the status line; the item count, M3 13 (two conditional, two optional), 73 items in all; §1.1's conditional and optional items; §1.4's milestone-closing PRs, with M3.19; §4's M3 row, closed by M3.19; this section's status;
    - §11 rows: D16 (OD1, with OD6's store presence); P18 (service worker); P19 (touch scheme and X's guard, OD3: M3.11, and M3.14 for the hold; needed by M3.13); P20 (phone wallet path, OD5); P21 (hidden-page policy, OD2: decided in M3.16, needed by M3.18); P22 (field scale on phones, OD4: M3.11, needed by M3.14); P23 (phones in testnet-1, OD7: M3.11, needed by M3.18);
    - §12's graph and critical path; §13's round H; §14's risks, from `docs/PHONE.md` §13; §16, store builds deferred;
    - [`docs/SEASON_RUNBOOK.md` §2](docs/SEASON_RUNBOOK.md#2-freeze-rule), the freeze rule: from a season's open until no run of it can still be committed on time, no PR that changes the hidden-page policy, H, the frame-gap bound or, once the touch controls are live on Challenge, `xHold` merges (`docs/PHONE.md` §6.3).
  - `CLAUDE.md`: the project line, which names M3; `docs/PHONE.md` among the owners of numbers, and its sync row, with the same merge condition (`docs/PHONE.md` §11).
- **Done when:**
  - the README diff touches no line of §4, §5, §6.1-§6.4 or §6.6, and only the last sentence of §6.5;
  - the M3 items follow §1.1's fields;
  - every link and anchor the PR adds resolves;
  - **(user)** the owner answered the open decisions in the PR, and the PR records each answer.
- **Verify with:** `git diff origin/main -- README.md`, read section by section, and `bash scripts/check-rule-tags.sh`.
- **Skills:** none. **README:** §2, §6.5, §9, §13. **Needs user:** answer the open decisions, and approve D16 by merging (round H1).

#### M3.12 Phone baseline: WebKit parity, probe page, device measurements

- **Goal:** evidence that the unchanged core and client run on phone engines, and the platform facts that M3.14 and M3.16-M3.18 depend on, measured before any phone rule text is written.
- **Deliverables:**
  - `web/vectors.html` and `web/src/pages/vectors.ts`: every vector of `vectors/` replayed in the page, through one module shared with `web/test/vectors.mjs`; `traceKeccak` compared, and a `.trace` fetched only on a mismatch, to name the first differing tick.
  - `web/probe.html` and `web/src/pages/probe.ts`: the lifecycle log with both clocks, kept in IndexedDB; the clock probe, 2,700 ticks through `createLoop`; the feature report of `docs/PHONE.md` §9.3; the results as JSON to copy.
  - Both pages, and `vectors/`, built only for pull-request previews, through a build flag that `pages.yml` sets on `pull_request`.
  - `web/playwright.config.ts`: the `chromium-phone` and `webkit-iphone` projects; `pages.yml` installs WebKit.
  - `reports/phone-baseline.md`: checks 1-9 and 11 of `docs/PHONE.md` Appendix A, on today's site and the probe page; each fact of its §14 that this item settles, marked confirmed, refuted or untested; the hidden spans of common interruptions, for OD2.
- **Done when:**
  - the vectors page reports 0 mismatches in CI under WebKit and Chromium;
  - a production build contains neither page;
  - **(user)** the report has `docs/PHONE.md` §9.5's rows 1 and 3 filled from this PR's HTTPS preview, wallet browsers included;
  - **(user)** A1 holds on rows 1 and 3, in every context of each;
  - **(user)** A3 holds on rows 1 and 3. If it fails, the PR stops for the owner's decision under `docs/PHONE.md` §1.3.
- **Verify with:** `npm --prefix web run e2e -- --project=webkit-iphone vectors`, and this PR's `pages.yml` run.
- **Skills:** `parity-testing`; tier `web`. **README:** §6.6. **Needs user:** run the checklist on your phones and paste the probe's JSON (round H2).

#### M3.13 Touch controls

- **Goal:** the game playable by touch, on the single input path, with journals identical to keyboard play of the same controls.
- **Deliverables:**
  - `web/src/input.ts`: an input source (`sample()`, `clear()`) that `HeldKeys` implements, and one that ORs several; `session.ts` and `run/play.ts` take it.
  - `web/src/touch.ts`: the stick with the conditional diagonal band, A, B, and X with `xHold` as a parameter, the releases, and the defaults of `docs/PHONE.md` §3.4.
  - The controls' markup on `index.html` only, shown on `(pointer: coarse)`, with the on, off and mirrored setting stored per browser, and the Controls panel's touch text. Until M3.14 they sit in a bar under the field. The Challenge page gets them in M3.18 (OD7).
  - Style guide §4: touch-control names and letters among Jiro Pixel 12's uses; §8: the "Touch controls" component, which cites `docs/PHONE.md` for its sizes; §10: X's hold in whole ticks, and no haptics.
  - README §2: on a touchscreen, on-screen controls produce the same controls, and X may need a short hold, set in `docs/PHONE.md`.
  - `web/README.md`: the touch controls.
  - Tests: `web/test/touch.test.ts`, `web/test/touch-journal.test.ts` and `web/e2e/touch.spec.ts`.
- **Done when:**
  - the touch cases of `docs/PHONE.md` §9.1 pass, A5's release and hold cases among them;
  - the journal-equivalence test reproduces `open-field-capture`'s journal and final hash (A2);
  - in both phone projects, a level starts by tap, is steered by the stick and ends by holding X;
  - Training still imports nothing from `web/src/chain`.
- **Verify with:** `npm --prefix web test -- touch input training`, and `npm --prefix web run e2e -- touch`.
- **Skills:** `parity-testing`; tier `web`. **README:** §2, §6.1, §6.2, R4.5-1, R4.5-6, R4.5-7, R4.4-7. **Needs user:** approve the README §2 sentence and the guide amendments (round H3).

#### M3.14 Phone play view and field scale

- **Goal:** on a phone, in either orientation, the field, the HUD and the controls fill the screen during play, the field as large as whole CSS px per cell allow, with no browser gesture interfering; the touch parameters set by a playtest.
- **Shipped in M5.34** (owner, 2026-12-01, decision 8): the Training-only part, Training's play view in both orientations: the picker and Play first with the field, HUD and stick hidden until Play, the compact HUD, the field in whole cells of c CSS px with no safe-area insets, `touch-action: none` on the field in play, the end panel in view, and the whole controls bar as the stick's zone. Left here: Challenge's play view, `viewport-fit=cover` and safe areas, the "turn the phone" panel, the stacked lockup at 1 CSS px per cell, phone targets and 16-px textareas, the playtest and its parameters, and `phone-layout.spec.ts`.
- **Deliverables:**
  - `web/src/render.ts` draws whole cells of c CSS px; `fitField` in `web/src/page.ts` applies `docs/PHONE.md` §4.1 on coarse pointers and is unchanged on fine ones; the "turn the phone" panel.
  - `web/src/style.css` and the pages: the play view in portrait and landscape; the compact HUD; the end panel in view; gesture suppression; `viewport-fit=cover` and safe areas on the five pages; phone targets and 16-px textareas; the stacked lockup at 1 CSS px per cell under `(min-resolution: 2dppx)`; the field and HUD hidden until Play, so Play is on the first screen.
  - The playtest build, behind a preview-only flag: after each X commit it asks "Did you mean to commit?" and logs the answer for A7.
  - `docs/PHONE.md`: §4.3 derived again on devices; §3.4's defaults and `xHold`, from the playtest.
  - Style guide §8 (scale, play view, compact HUD, and in Units the stacked lockup at 1 px per cell at a device pixel ratio of 2 or more), §9 (stamps at every whole cell size) and §14 (phone targets).
  - Tests: `web/test/layout.test.ts`; `web/test/pages.test.ts` and `web/e2e/smoke.spec.ts` updated; `web/e2e/phone-layout.spec.ts`.
- **Done when:**
  - A4a holds in `chromium-phone`;
  - the desktop smoke test is unchanged but for the viewport tag;
  - **(user)** A4b holds on the owner's phones;
  - **(user)** A7 holds, and the owner approved the touch parameters, or named the changes, which the PR then makes.
- **Verify with:** `npm --prefix web test -- layout pages`, and `npm --prefix web run e2e -- phone-layout smoke`.
- **Skills:** none; tier `web`. **README:** none. **Needs user:** the touch playtest, with two other players, and the guide amendments (round H3, with M3.13's text).

#### M3.15 Installable app; Training on phones

- **Goal:** the site installs as an app on iOS and Android, and Training on phones is released.
- **Deliverables:**
  - `web/public/site.webmanifest`: the fields of `docs/PHONE.md` §5.1. Style guide §16: follow-up 1's manifest text and the "Phone" line rewritten.
  - The install hint, which says the installed app keeps its own data.
  - Journals and level files shared through the Web Share API on phones (`docs/PHONE.md` §5.3).
  - `web/README.md`: installing.
  - The README and plan status lines: Training plays on phones by touch and installs as an app.
  - `web/e2e/install.spec.ts`.
- **Done when:**
  - A6's manifest part holds in CI;
  - **(user)** the owner installed the app from this PR's preview on an iPhone and an Android phone, and it opened standalone.
- **Verify with:** `npm --prefix web run e2e -- install`.
- **Skills:** none; tier `web`. **README:** the status line. **Needs user:** install on two phones (round H4).

#### M3.16 Hidden-page policy and Training pause

- **Goal:** a hidden page costs a player only what the chosen policy says, the same on every client, with its costs measured before the owner chooses it.
- **Deliverables:**
  - `reports/hidden-cost.md`, written by a script in `web/scripts/`: the cost table of `docs/PHONE.md` §6.3, measured with the core. For each level, its gate-set journals (`vectors/levels/`) replayed to a random tick, then 75, 450 and 1,800 ticks with no control held, counting lives lost and levels zeroed, 100 samples per level and length. With M3.12's interruption lengths.
  - The policy the owner chooses (OD2) in `web/src/loop.ts`, `web/src/run/play.ts` and `web/src/pages/challenge.ts`; a frame gap above 1,000 ms counted as hidden; the controls released on hide.
  - Training's pause: the loop's start time made movable, "Paused" and a tap to resume in `web/src/pages/training.ts`.
  - The reveal sent at once when the page is visible again (`web/src/run/flow.ts`); the sleep correction, if M3.12 found that the clock stops during sleep.
  - The run store's save interval at 250 ms, and a save on `hidden` and `pagehide`.
  - `web/scripts/challenge-e2e.mjs`: `--hide-at <level> <seconds>`.
  - README §7.2: the hidden-page client duty, under "Closing a level early"; §8.1: Training pauses while its page is hidden. `docs/PHONE.md` §6.3: the chosen policy and its threshold.
- **Done when:**
  - A8 and A9 hold in unit tests and in the local-chain e2e, with `--hide-at 2 5` and `--hide-at 2 30`;
  - a test shows that Challenge has no path to a pause;
  - **(user)** the owner chose the policy from the measured table;
  - **(user)** on the day of merge, `node scripts/contracts/season.mjs status --network arbitrum-sepolia`, pasted in the PR, shows that no run can be bought or committed on time: no season accepting runs, and the last season's end past by more than 296 blocks, 1,080 s and its `commitSlack` ([`docs/SEASON_RUNBOOK.md` §2](docs/SEASON_RUNBOOK.md#2-freeze-rule)).
- **Verify with:** `npm --prefix web test -- loop play training reload`; local chain: `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --hide-at 2 30`.
- **Skills:** `parity-testing`, `frontend-ux`; tiers `web`, `contracts`. **README:** §7.2, §8.1. **Needs user:** choose the policy (OD2), approve the README text, and merge between seasons (round H5).

#### M3.17 Wake lock, storage and the resume guard

- **Goal:** a phone keeps its screen on and its run, and no run resumes under rules that would void its journals.
- **Deliverables:**
  - The wake lock of `docs/PHONE.md` §6.5, in Training and Challenge.
  - `navigator.storage.persist()` before the first `startRun` and at a standalone launch; `persisted()` on the pre-buy panel.
  - Buy refused without IndexedDB, without `navigator.locks` and offline, each with its own message; the storage notice and the reveal-window notice before Buy.
  - The reconnect at load, without a prompt, through `sharedConnection`.
  - Run records that carry `RULES_VERSION`, the 16 level ids and a schema version; resuming refuses a mismatch (`docs/PHONE.md` §5.4).
  - Tests, with mocks.
- **Done when:**
  - A10's request and release cases and A11 hold in unit tests;
  - **(user)** A10's device part holds on this PR's preview, on an iPhone and an Android phone: with Auto-Lock or the screen timeout at 30 s, the screen stayed on through a 60-s idle in a level, and locked or dimmed through the same idle on the level select.
- **Verify with:** `npm --prefix web test -- wake storage resume store`.
- **Skills:** `frontend-ux`, `wallets`; tiers `web`, `contracts`. **README:** §7.2. **Needs user:** the 60-s idle check on two phones (round H5).

#### M3.18 Challenge on phones, in wallet browsers

- **Goal:** a player buys, plays by touch and commits a Challenge run on a phone, in a wallet app's browser.
- **Deliverables:**
  - `web/src/chain/wallet.ts`: EIP-6963 discovery, then `window.ethereum`; on a phone without a wallet, the message with links into wallet browsers, on Challenge and Season.
  - The Challenge run view on coarse pointers: the run's status and margin in the HUD; the panels collapsed during a run; the entropy wait and the reveal prompt in view; Stop behind its hold; the outcomes and the run file's share after the commit.
  - The touch controls on `challenge.html`, which M3.13 left out.
  - If this PR merges before M5.6's report (P23): the touch controls on Challenge, the phone run view and the links behind a flag that stays off until testnet-1 closes.
  - [`docs/TESTNET.md`](docs/TESTNET.md)'s known gaps: phones in wallet browsers replace "Desktop and keyboard only".
  - README §8.2: on a phone, Challenge is played in a wallet app's own browser *(D16)*.
  - `web/e2e/challenge-phone.spec.ts`: the local-chain run in both phone projects, and in `chromium-phone` at 375 × 548, with an injected wallet that forwards to the local chain.
- **Done when:**
  - the unit tests cover the EIP-6963 order and the phone message;
  - A12 holds;
  - **(user)** the owner connected from MetaMask's in-app browser on a phone, on this PR's preview, and saw the season.
- **Verify with:** `npm --prefix web test -- chain wallet`; local chain: `node scripts/contracts/localnet.mjs --up`, then `npm --prefix web run e2e -- challenge-phone`.
- **Skills:** `wallets`, `frontend-ux`, `qa`; tiers `web`, `contracts`. **README:** §7.2, §8.2. **Needs user:** the wallet-browser check (round H6).

#### M3.19 Phone runs on testnet; M3 closes

- **Goal:** README §9's M3 done-when: Challenge runs played by touch on phones commit on time on testnet, with the phone overhead measured against `commitSlack`.
- **Deliverables:**
  - `reports/phone-runs.md`, per run: the device, the browser context and the wallet; the entropy wait; reveal receipt to the first tick; the transitions; the time hidden; commit signing and inclusion; the margin at commit; whether the journals replay from calldata. Then each run's overhead against `commitSlack` and M5.5's derivation, a slack recommendation for the next season, and the phone runs' clears and X commits against the season's other runs.
  - Appendix A's checks for the phone runs.
  - The status lines; README line 3, "It plays in the browser, on desktops and phones"; §9's M3 row.
- **Done when:**
  - A13 holds;
  - **(user)** the owner played at least one of the runs on a phone, and names the run ids.

  This closes README §9's M3, so this PR updates the status lines.
- **Verify with:** `node scripts/contracts/season.mjs status --network arbitrum-sepolia --season <season>`, and the report's Arbiscan links.
- **Skills:** `onchain-referee`, `qa`. **README:** §9 M3. **Needs user:** fund the wallets and play runs on phones; a season accepting runs after testnet-1, such as testnet-2, which D12 makes a 72-hour season (round H7).

#### M3.20 Offline Training: the service worker (optional)

- **Goal:** Training, Replay's file path and the Editor work offline, and every online load still gets the current build.
- **Deliverables:**
  - A Vite plugin in `web/vite.config.ts` that writes `dist/sw.js` as `docs/PHONE.md` §5.2 specifies, its registration on the five pages, and the kill switch.
  - README §8.1: "Once loaded, Training also plays offline." `web/README.md`: offline behavior and the kill switch.
  - Tests: `web/test/sw.test.ts`, and `web/e2e/pwa.spec.ts` on a server that answers `.html` paths with a 308, as Cloudflare does.
- **Done when:**
  - A14 and A15 hold in the e2e;
  - a test shows the install failing on a redirected response and on a response of the wrong content type;
  - **(user)** on an iPhone and an Android phone, the installed app played Training in airplane mode.
- **Verify with:** `npm --prefix web test -- sw`, and `npm --prefix web run e2e -- pwa`.
- **Skills:** none; tier `web`. **README:** §8.1. **Needs user:** the airplane-mode check on two phones (round H9).

#### M3.21 Wallet connector spike (only if Challenge outside wallet browsers is wanted, P20)

- **Goal:** measured evidence to choose a connector or a session-key smart account, or to stay with wallet browsers.
- **Deliverables:**
  - A spike build behind a flag, on this PR's preview only; the PR merges the report, not the spike.
  - `reports/phone-wallets.md`:
    - for MetaMask Connect, Reown AppKit, Base Account and a smart-account wallet with session keys: Arbitrum Sepolia support, bundle size, services and ids, and license;
    - in Safari and Chrome tabs and in installed apps, on iOS and Android, for each of `startRun`, `revealRun` and `commitRun`: the round trip, whether the page comes back by itself, and whether it was discarded;
    - each against the reveal window and the slack, and a recommendation.
- **Done when:**
  - the report covers the four options on both platforms, or says why one was dropped;
  - **(user)** the owner chooses.
- **Verify with:** the report's measurements.
- **Skills:** `wallets`, `frontend-ux`, `tools`; tier `web`. **README:** §7.2. **Needs user:** devices, the wallet apps, a Reown project id if AppKit is tried, and the choice (round H8).

#### M3.22 Wallet connector (only if M3.21 chooses one)

- **Goal:** Challenge outside wallet browsers, through the path M3.21 chose.
- **Deliverables:** the connector behind `wallet.ts`'s interface, its dependency pinned; tests with a mock connector; README §8.2's sentence extended.
- **Done when:**
  - the local-chain e2e passes through a mock connector;
  - **(user)** two Sepolia runs played through it on a phone, on time, recorded in `reports/phone-runs.md`.
- **Verify with:** `npm --prefix web test -- wallet`, and the report.
- **Skills:** `wallets`, `frontend-ux`; tiers `web`, `contracts`. **README:** §8.2. **Needs user:** play the two runs (round H8).

#### M3.23 Gamepad controls (optional)

- **Goal:** a Bluetooth or USB controller plays on phones and desktops, through the same input source.
- **Deliverables:** `web/src/gamepad.ts`: the standard mapping, polled once per sample; the d-pad and left stick give directions by the stick logic of `docs/PHONE.md` §3.2; buttons map to A, B and X, X with no hold. Tests with a mocked `navigator.getGamepads`.
- **Done when:** the journal-equivalence test passes with gamepad input.
- **Verify with:** `npm --prefix web test -- gamepad`.
- **Skills:** `parity-testing`; tier `web`. **README:** §2. **Needs user:** none.

## 9. M4 Referee and contracts

M4.1 and M4.2 start once the gameplay vectors and the case generator land (M1.9, M1.10). M4.3-M4.7 start after M0. The zk proving pipeline (M4.8) starts with the zk choice (M1.12). All of them run in parallel with M2.

Commands below use Foundry. If M0.2 chose ethblockdigger's harness (P2), M0.2's PR rewrote these file names and commands. Settlement follows P16 (a) and journal publication P5 (a); as decided in M0.7.

| ID | Title | Depends on | Size | Needs user |
|---|---|---|---|---|
| M4.1 | Stylus referee crate, TestVM parity, size gate | M0.7, M1.9, M1.10 | M | none |
| M4.2 | Stylus gas on nitro-devnode (provisional) | M0.3, M4.1, M4.3 | M | none |
| M4.15 | Stylus gas optimization (only if M4.9's gate run fails while activations are open): **deferred** by M4.9 (§16) | M4.2, M2.9 | M | none |
| M4.3 | Contracts project, ported base, ABIs, activation reading | M0.2, M0.3, M0.7 | M | none |
| M4.4 | IReferee, MockReferee and run-nonce fixtures | M4.3, M1.2 | S | none |
| M4.5 | Season contract with onchain best-run points | M4.3, M4.4 | M | none |
| M4.6 | Challenge: pay, reveal, commit | M4.4, M4.5 | M | none |
| M4.7 | Settlement, run file, deadline fixtures, invariant suite | M4.6, M1.9 | L | none |
| M4.8 | zk proving pipeline and costs | M1.12, M4.3 | M | A prover credential, only if proving fails here and on Actions |
| M4.9 | D2, part 2: gas gate, 16-level costs, verification backend | M2.9, M4.2, M4.7, M4.8, M4.15 if filed | S | Approve D2 |
| M4.11 | Deploy tooling and local chain | M2.8, M4.1, M4.7 | M | none |
| M4.16 | End-to-end suite on nitro-devnode | M4.2, M4.11 | M | none |
| M4.10 | ZkReferee adapter (if activations are paused, or D2 = zk) | M4.7, M4.8, M4.16; M4.9 if activations are open | M | none, if round F0 has run when M4.8 asked |
| M4.12 | Economy document and contract review | M0.3, M4.7, M4.9, M4.10 if D2 = zk | S | Accept the residual risks |
| M4.13 | Bot-advantage study (optional) | M2.9 | M | none |
| M4.14 | Arbitrum Sepolia deployment and first settled run | M4.9, M4.11, M4.12, M4.16, M4.10 if D2 = zk, M4.17+ | M | Keys, funding, approval |

#### M4.1 Stylus referee crate, TestVM parity, size gate

- **Goal:** the core as a reproducible Stylus contract that fits within Arbitrum's size limit. The TestVM runs the contract natively, so it checks the contract code, not the wasm build; M4.2 checks the wasm build.
- **Deliverables:**
  - `referee/stylus` (`jiro-referee-stylus`), with stylus-sdk 0.10.8 pinned as in ethblockdigger:
    - implements the `verifyRun`, `verify` and `rulesVersion` of README §7.3; `verifyRun` replays its six levels in order;
    - any rejection, and any non-empty proof, reverts with `Error(string)` and a reason code;
    - the verify path computes no per-tick state hash.
  - `referee/build-wasm.sh`, adapted from ethblockdigger's [`build-wasm.sh`](https://github.com/detychey/ethblockdigger/blob/main/referee/build-wasm.sh):
    - checks the rustc pin;
    - builds with `--profile stylus`;
    - runs `binaryen@120.0.0` `wasm-opt -Oz`;
    - remaps the `CARGO_HOME` path;
    - enforces the 24 KB brotli and 128 KB raw limits;
    - prints the sha256.
  - `referee/stylus/tests/verify_native.rs`, using the stylus-test TestVM as ethblockdigger's [`verify_native.rs`](https://github.com/detychey/ethblockdigger/blob/main/referee/stylus/tests/verify_native.rs) does. It replays every vector and M1.10's 200 fixed difffuzz cases, and fails, rather than skipping, when `target/difffuzz` is missing.
  - The stylus CI job, which generates the fixed cases before the test.
- **Done when:**
  - the TestVM reproduces every vector outcome and every fixed case, and rejects every malformed vector with its reason;
  - `verifyRun` on six game vectors returns their six outcomes;
  - the brotli size is printed and under 24 KB, and the raw size is under 128 KB;
  - two clean builds print the same sha256.
- **Verify with:**
  - `cargo run -p jiro-tools --release --locked -- difffuzz --seed 1 --cases 200 --out target/difffuzz && cargo test -p jiro-referee-stylus --locked`
  - `bash referee/build-wasm.sh`, run twice, comparing the sha256 lines.
- **Skills:** `onchain-referee`, `deterministic-core`; tier `contracts`. **README:** §7.3, §10. **Needs user:** none.

#### M4.2 Stylus gas on nitro-devnode (provisional)

- **Goal:** the first Stylus gas numbers, measured on the deployed wasm, early enough that the core's data layout is still cheap to change, and a check that the wasm build agrees with native. This is a report, not the gate: the gate set (§4) exists only from M2.9, and M4.9 measures it.
- **Deliverables:**
  - `scripts/contracts/nitro/run-dev-node.sh`, vendored from OffchainLabs/nitro-devnode at a fixed commit sha, fetched from `raw.githubusercontent.com`, with `NITRO_NODE_VERSION` set explicitly. Both pins are recorded in `docs/TOOLING.md` (§3.2).
  - `.github/workflows/stylus-gas.yml`, following §1.3: `pull_request` on `core/`, `referee/`, `vectors/`, `scripts/contracts/stylus-gas.mjs` and itself (or the `ci:heavy` label), plus `workflow_dispatch`. It:
    1. installs Foundry with a pinned `foundry-rs/foundry-toolchain` step, since the dev-node script calls `cast`;
    2. starts nitro-devnode in Docker on the runner, with the vendored script;
    3. installs cargo-stylus 0.10.10, cached;
    4. builds with `referee/build-wasm.sh`;
    5. deploys and activates the referee with nitro-devnode's public development key;
    6. generates M1.10's 200 fixed difffuzz cases;
    7. runs `scripts/contracts/stylus-gas.mjs`.
  - `scripts/contracts/stylus-gas.mjs`, in the Node package of M4.3, using ethers v6:
    - runs `eth_estimateGas` of `verify` for each vector, and checks the returned outcome against the vector;
    - runs `eth_call` of `verify` on each fixed difffuzz case, and compares the outcome with native's;
    - prints the gas table between log markers, and also writes it to the job summary.
  - The Stylus section of `docs/VERIFICATION.md`: the table, marked provisional, the commit sha and the run link.

  In the public profile, this workflow checks the deployed wasm build against native on every PR that touches the core or the referee; in the private profile, on labeled runs. The secondary route runs the same script in the container, if M0.2 found a working `dockerd`.
- **Done when:**
  - this PR's `stylus-gas.yml` run records gas for every vector, including the full journal and `worst-case`;
  - the outcomes returned onchain equal native on every vector and every fixed case;
  - the PR states whether any provisional number exceeds 1M. That is a warning, not a gate result: this item never marks M4.15.
- **Verify with:**
  - `get_job_logs` for this PR's `stylus-gas.yml` run, reading the table between its markers;
  - with local Docker: `node scripts/contracts/stylus-gas.mjs --rpc http://127.0.0.1:8547 vectors/ target/difffuzz`
- **Skills:** `onchain-referee`, `gas`, `l2s`; tier `contracts`. **README:** §7.3, §9 M4. **Needs user:** none.

#### M4.15 Stylus gas optimization (only if M4.9's gate run fails while activations are open)

**Deferred** (§16) by M4.9 on 2026-11-02: the gate failed, at 11,599,408 gas on `levels/10-worst`, while activations were paused on Arbitrum Sepolia and Arbitrum One, so D2 = zk ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#d2-the-backend)). The hot paths and levers below are the plan's, not measured by M4.9.

- **Goal:** bring the gate set (§4) within 1M gas without changing any outcome.
- **When.** M4.9 files this item when its gate run fails and activations are open, and fills in the hot paths and levers it measured: an incremental rail bitmap; no full-grid scan per tick; keccak once per level; no per-tick hashing in `verify`. If the gate fails while activations are paused, M4.9 marks this item "deferred" (§16).
- **Deliverables:** changes to the core's hot paths named by M4.9; a re-measurement in `docs/VERIFICATION.md`.
- **Done when:**
  - `bash scripts/check-rules-version.sh --reverse` passes: no vector changed and no version bumped;
  - every `ci.yml` parity job that exists on `main` is green;
  - this PR's `stylus-gas.yml` run, over the gate set, shows the maximum at or below 1M.
- **Verify with:** `cargo run -p jiro-tools --release --locked -- vectors && bash scripts/check-drift.sh vectors/ && bash scripts/check-rules-version.sh --reverse`, and `get_job_logs` for this PR's `stylus-gas.yml` run.
- **Skills:** `deterministic-core`, `onchain-referee`, `gas`. **README:** §7.3. **Needs user:** none.

#### M4.3 Contracts project, ported base, ABIs and activation reading

- **Goal:** one contract toolchain, with ethblockdigger's entropy base ported verbatim, generated ABIs for the web app, and an early reading of the Stylus activation status.
- **Deliverables:**
  - `contracts/`, on the toolchain M0.2 chose (P2). It uses one harness or the other, never both:
    - Foundry: `foundry.toml` pinning solc 0.8.28, ethblockdigger's `evmVersion` and OpenZeppelin v5;
    - or, if `forge` failed the probe, ethblockdigger's solc-npm + ethereumjs + vitest harness (`scripts/contracts/compile.ts`, `evm.ts`, `contracts/test/helpers.ts`) for every contract test, zk verifier tests included.
  - `scripts/contracts/package.json`: a Node package with ethers v6, for the deploy, gas, activation and season scripts.
  - Files ported verbatim, each with a provenance header naming the ethblockdigger commit sha:
    - [`ArbBlockhashEntropy.sol`](https://github.com/detychey/ethblockdigger/blob/main/contracts/src/ArbBlockhashEntropy.sol), which takes ArbSys as a constructor argument;
    - `interfaces/IEntropySource.sol`, `interfaces/IArbSys.sol`;
    - the mocks `MockArbSys` (settable block number) and `MockEntropy`. ethblockdigger's `MockUSDC` is not needed: runs are paid in ETH (D12).
  - Entropy tests, ported from [`entropy.test.ts`](https://github.com/detychey/ethblockdigger/blob/main/contracts/test/entropy.test.ts).
  - `contracts/abi/`: the ABI of every contract, written by the contracts job and checked with `check-drift.sh`, so the web app never needs the contract toolchain.
  - `scripts/contracts/activation.mjs`: reads `ArbWasm.activationGas()` from the precompile at `0x0000000000000000000000000000000000000071`. Activations count as open at or below cargo-stylus's 30,000,000 threshold, as ethblockdigger's [`checks.ts`](https://github.com/detychey/ethblockdigger/blob/main/scripts/contracts/checks.ts) checks. M4.9, M4.10 and M4.16 reuse it.
  - The first activation readings on Arbitrum Sepolia and Arbitrum One, with block number and date, in `docs/VERIFICATION.md` (created if it does not exist yet).
  - The contracts CI job.
- **Done when:**
  - the entropy tests cover commit, not ready, window lapse, re-anchor, and namespacing by sender;
  - CI is green, with no ABI drift;
  - the ported files differ from ethblockdigger's only in the provenance header, with the diff shown in the PR;
  - the activation readings are recorded.
- **Verify with:**
  - `cd contracts && forge build && forge test -vv`
  - for each ported file: `diff` against `../ethblockdigger/contracts/src/`, after stripping the provenance header.
  - `bash scripts/check-drift.sh contracts/abi/`
  - `node scripts/contracts/activation.mjs --rpc https://sepolia-rollup.arbitrum.io/rpc` and `--rpc https://arb1.arbitrum.io/rpc`
- **Skills:** `onchain-referee`, `ship`, `testing`, `security`; tier `contracts`. **README:** §7.2, §7.3, §10. **Needs user:** none.

#### M4.4 IReferee, MockReferee and run-nonce fixtures

- **Goal:** the contract side of the frozen interfaces, pinned by the shared fixtures.
- **Deliverables:**
  - `contracts/src/interfaces/IReferee.sol`: the README §7.3 `verifyRun`, `verify`, `rulesVersion` and `Outcome`, `drawSlot` included.
  - `contracts/src/mocks/MockReferee.sol`: returns configurable outcomes and rules version. It is adapted from ethblockdigger's [`MockReferee.sol`](https://github.com/detychey/ethblockdigger/blob/main/contracts/src/mocks/MockReferee.sol).
  - Run-nonce entries ("jiro.run") in `vectors/derivations.json`, computed by ethers only, through `tools/xcheck/derivations.mjs`. The core never computes a run nonce.
  - Tests that read `vectors/derivations.json`: the Solidity run nonce and run commitment.
- **Done when:**
  - the Solidity run nonce and run commitment equal every fixture;
  - the fixture file regenerates with no drift;
  - the MockReferee tests pass.
- **Verify with:**
  - `cd contracts && forge test --match-contract 'RunNonce|MockReferee' -vv`
  - `node tools/xcheck/derivations.mjs --write && bash scripts/check-drift.sh vectors/derivations.json`
- **Skills:** `onchain-referee`, `journal-codec`; tier `contracts`. **README:** §6.4, §7.3. **Needs user:** none.

#### M4.5 Season contract with onchain best-run points

- **Goal:** ethblockdigger's `Season`, with points accrued onchain instead of posted by an oracle as a Merkle root, the referee bound to each season, and the sequencing of README §8.4.
- **Deliverables:**
  - `contracts/src/Season.sol`, adapted from ethblockdigger's [`Season.sol`](https://github.com/detychey/ethblockdigger/blob/main/contracts/src/Season.sol). It keeps the rake cap at 2,000 bps, the rollover of seasons with no qualified points, pro-rata claims, and dust kept in escrow.
    - The constructor takes the immutable `treasury` and the operator. `bindChallenge(challenge)`, operator only, sets `Challenge` once. `closeSeason` credits the rake to the treasury, and `withdrawRake()`, callable by anyone, zeroes the credit before sending it there.
    - `open(params)`, restricted to the operator, commits the parameters of README §8.4, `referee` included, which are immutable afterwards. It starts the season at `block.timestamp` and records the referee's codehash. It reverts unless `referee.rulesVersion()` equals `params.rulesVersion`, unless the previous season has ended, and on any parameter outside its README §8.4 range, duplicate level ids included.
    - `slotOf(levelId)` and `weightOf(levelId)` serve settlement's lookups.
    - `Season` holds all the ETH (README §8.4). `payFee(season)`, payable and callable only by `Challenge`, reverts unless `season` is the season accepting runs and `msg.value` equals its `runFee` exactly (D12), then adds the fee to that season's pot. `currentSeason()` returns the number of the last season opened. `isSolvent()` checks the README §8.4 invariant.
    - `recordRun(season, player, runId, uint32 score, uint32 ticks, uint8 clears)`, callable only by `Challenge`, reverting once the season is closed:
      - keeps each player's best run by qualification (`clears ≥ minClears`), then score, then fewer ticks (D10);
      - maintains `totalQualifiedPoints` incrementally.
    - `closeSeason` is permissionless after the season end plus the grace period, and closes seasons in order. It credits the rake to the treasury. The players' pot of a season with no qualified points becomes the pending rollover, which the next season to close absorbs without raking it. It sends no ETH.
    - `claim` pays bestScore × playersPot / totalQualifiedPoints, rounded down.
  - `contracts/test/Season.t.sol`.
- **Done when** tests cover:
  - Points:
    - a better run replacing a worse one;
    - a tie going to fewer ticks;
    - a higher-scoring run that clears too few levels never replacing a qualifying one;
    - a player with no qualifying run earning no share, with `minClears` at 1 and at 2.
  - Season lifecycle:
    - parameters immutable after open;
    - `open` with a referee of another rules version reverting;
    - `open(s + 1)` before `end(s)` reverting, and succeeding after it;
    - each parameter outside its range reverting, a rake above 2,000 bp and a duplicate level id included;
    - `payFee` and `recordRun` from any address other than `Challenge` reverting; `payFee` with no open season, with a `season` other than the one accepting runs, and with a `msg.value` below or above the fee reverting; and `recordRun` after the close reverting;
    - a close before end plus grace reverting, and any address able to close after it;
    - the rake credited to the treasury at close and sent by `withdrawRake()`, a second withdrawal sending nothing, and a treasury that rejects ETH leaving close and claims working;
    - a claim re-entered from a receiving contract paying nothing more;
    - the pot of a season with no qualified points, including one whose only qualified players scored 0, reaching the next season to close, unraked, and seasons closing only in order.
  - Claims:
    - a double claim reverting;
    - claims rounding down, with the dust kept.
- **Verify with:** `cd contracts && forge test --match-contract Season -vv`
- **Skills:** `onchain-referee`, `security`, `testing`; tier `contracts`. **README:** §8.2, §8.4, §10. **Needs user:** none.

#### M4.6 Challenge: pay, reveal, commit

- **Goal:** the keyless pay, reveal and commit flow of ethblockdigger's `Vault`, for Challenge runs, with the journals published at commit (P5).
- **Deliverables:**
  - `contracts/src/Challenge.sol`, modeled on [`Vault.sol`](https://github.com/detychey/ethblockdigger/blob/main/contracts/src/Vault.sol). Unlike `Vault`, it holds no referee of its own; the run's season names it.
    - `startRun(season)` is `payable`. It forwards `season` and `msg.value` to `Season.payFee(season)` (M4.5), which reverts unless `season` is the season accepting runs and `msg.value` equals its run fee (D12). It then records the run's player and season, and commits entropy, with the id namespaced as in `Vault`. `Challenge` holds no ETH.
    - `revealRun(runId)`, player only, derives the `runNonce` per README §6.4 and records `revealedAt`.
    - A lapsed reveal window forfeits the run, and the fee stays in the pot. There is no free re-anchor, which would re-roll the levels.
    - `commitRun(runId, bytes[6] journals)`, player only, can be called once. It computes the run commitment from the journals (README §6.4), stores it, and records `committedAt`. It reverts after `revealedAt + 1,080 + commitSlack` (README §7.2). It never parses the journals, which are there to publish them as calldata.
    - Every step emits an event, and `RunRevealed` carries the run nonce.
  - `contracts/test/Challenge.t.sol`.
  - The gas of `startRun`, `revealRun`, and `commitRun` with a typical six-journal blob and with a full one (6 × 8,171 bytes), in the matching TBD cells of `docs/ECONOMY.md`.
- **Done when:**
  - each revert has its own test: no open season, a `season` other than the one accepting runs, a `msg.value` below or above the fee, reveal by another address, commit by another address, reveal before ready, double reveal, lapsed window, commit before reveal, double commit, commit after `revealedAt + 1,080 + commitSlack`;
  - the stored commitment equals the run commitment of the journals passed;
  - events carry the expected arguments;
  - `Season.isSolvent()` holds after every operation in the tests;
  - the commit gas is recorded.
- **Verify with:** `cd contracts && forge test --match-contract Challenge -vv --gas-report`
- **Skills:** `onchain-referee`, `security`, `standards`; tier `contracts`. **README:** §6.4, §7.2, §8.2, §8.4, §10. **Needs user:** none.

#### M4.7 Settlement, run file, deadline fixtures and invariant suite

- **Goal:** settlement bound to its run and its season's referee, with the duration-based deadline, and solvency under random use.
- **Deliverables:**
  - In `Challenge.sol`, one internal check path used by two entry points:
    - `settleRun(runId, levels[6], journals[6], proof)`, the main path (P16):
      1. check that the run is committed and not settled, and that `block.timestamp ≤ end + grace` for its season;
      2. check that keccak256(concat(keccak256(journal_i))) == the commitment;
      3. for each level, take the slot and weight from the run's season by `levelId_i = keccak256(levels[i])`, reverting if the level is not in the season;
      4. call `verifyRun(levels, journals, weights, proof)` on the referee of the run's season;
      5. check each returned Outcome: `journalHash`, `runNonce`, `levelIndex` == i, `mode` == 1, `rulesVersion` == the season's, `levelId` == `levelId_i`, and `drawSlot` == the season's slot of `levelId_i` (P17);
      6. store each level's score, ticks used and whether its `endReason` is Cleared, which give the run's score, ticks and clears (README §7.2).
    - `settleLevel(runId, i, journalHashes[6], level, journal, proof)`, the fallback: the same checks for one level through `verify`, with the commitment checked against `journalHashes` on every call. `settleRun` stays available after a partial `settleLevel` (README §7.2).
  - Once all six levels are settled, `Challenge`:
    - checks committedAt ≤ revealedAt + ceil(Σ ticks / 15) + commitSlack;
    - then calls `Season.recordRun`. A late run is marked late and earns nothing.
  - Settlement rules:
    - it stays open until the season end plus grace;
    - anyone may submit;
    - the credit goes to the run's player.
  - **Deadline fixtures:** cases added to `vectors/derivations.json` through `tools/xcheck`: revealedAt, the six ticksUsed, commitSlack, committedAt, and the expected accept or reject, with cases on both sides of each ceil-division boundary. `Settlement.t.sol` reads them, and M5.2 reuses them.
  - **Run file v1,** in `docs/VERIFICATION.md`: a JSON file with the format version, chainId, `Challenge` address, runId, runNonce, the six level bytes or level ids, the six drawn slots and the six journals in hex. M4.10, M5.2 and M5.5 use it.
  - `contracts/test/{Settlement,Invariant}.t.sol`.
  - Settlement gas excluding `verifyRun`, recorded in `docs/VERIFICATION.md`.
- **Done when:**
  - each `settleRun` rejection has its own test: wrong commitment, a journal not matching it, foreign nonce, wrong `levelIndex`, a level not in the season, a `drawSlot` naming another level, wrong `rulesVersion`, training-mode journal, double settle, settle before commit, settle after the grace period;
  - a late commit is marked late, earns nothing and cannot be settled again, without a revert;
  - the run's score, ticks and clears reach `Season.recordRun`, on both paths;
  - a happy path settles a run through `settleRun`, another through six `settleLevel` calls, and a third through `settleRun` after two `settleLevel` calls, with MockReferee returning real vector outcomes;
  - a run of season s settles through season s's referee during s's grace period, after season s + 1 has opened with a different referee and rules version;
  - every deadline fixture gives its expected result;
  - an invariant suite over `Challenge` and `Season` keeps `isSolvent()` true and Σ claims ≤ the players' pot. It runs random start, reveal, commit, settle, close, claim and rake-withdrawal sequences: at least 256 runs × depth 50 on Foundry, or 20 seeded sequences of 50 steps each on the harness.
- **Verify with:**
  - `cd contracts && forge test --match-contract 'Settlement|Invariant' -vv --gas-report`
  - `node tools/xcheck/derivations.mjs --write && bash scripts/check-drift.sh vectors/derivations.json`
- **Skills:** `onchain-referee`, `journal-codec`, `security`, `testing`; tier `contracts`. **README:** §6.4, §7.2, §7.3, §8.2. **Needs user:** none.

#### M4.8 zk proving pipeline and costs

- **Goal:** real proofs and their costs, so that README §9's M4 gate can be met with the zk backend, without waiting for the frozen levels: the pipeline only needs valid levels.
- **Deliverables:**
  - a run mode in the guest (P16 a): six levels, journals and weights in, alongside the level mode of M1.12. Both modes commit keccak256 of each level and journal, each weight and each Outcome (README §7.3), in a byte encoding this item fixes in `referee/zk/README.md`;
  - a `prove` subcommand in the zk host, for both modes;
  - `.github/workflows/zk-prove.yml`: `pull_request` on itself and on the host's prove module (or the `ci:heavy` label), so this PR runs it, and `workflow_dispatch` afterwards, with a 6 h job limit. It:
    - proves the `worst-case` vector in level mode, and a run of six game vectors in run mode;
    - runs the onchain-verifiable wrapping step;
    - prints the proof fixture in hex, wall time, peak RAM and proof size between log markers.
  - the same proofs attempted in the container (4 CPUs, 15 GB), recording which environment succeeded;
  - the proof fixture, committed from the log, and a contract test that verifies it against the framework's verifier contract, with its gas;
  - the network-proving price, from the framework's public pricing, per level proof and per run proof;
  - season aggregation: the cost of one aggregated proof against N run proofs, measured with the framework's aggregation tooling if it runs here, otherwise taken from its documentation with the source;

  All of it goes into the zk costs section of `docs/VERIFICATION.md`, and fills the matching TBD cells of `ECONOMY.md`. If neither the container nor the runner can prove and wrap within limits, the item records the failure and the hosted-prover route with its price, and asks for the prover-network credential and its spend cap: in round F0, unless round B3 already set them.
- **Done when:**
  - a real proof verifies in a contract test with its gas reported, or the failure is recorded along with the hosted-prover alternative and its price, and round F0 is requested in the PR;
  - CPU proving time and peak RAM are recorded for each environment tried, for both modes;
  - the aggregation option is recorded with its source.
- **Verify with:**
  - `cargo run --release --manifest-path referee/zk/Cargo.toml -p zk-host -- prove --level vectors/game/worst-case.json`
  - `get_job_logs` for this PR's `zk-prove.yml` run, reading between its markers;
  - `cd contracts && forge test --match-contract ZkVerify --gas-report`
- **Skills:** `onchain-referee`; tiers `zk`, `contracts`. **README:** §7.3. **Needs user:** only if proving and wrapping are impractical here and on Actions: a prover-network account, its credential and a spend cap (round F0, or B3 if already done).

#### M4.9 D2, part 2: gas gate, 16-level costs and verification backend

- **Goal:** measure the M4 gas gate (§4) and the zk cycles on the frozen levels, and decide the testnet verification backend from the activation status and the numbers.
- **Deliverables:**
  - executor cycles for the 32 gate-set vectors of `vectors/levels/`: max and median per level, and per six-level run;
  - the gate run: a `stylus-gas.yml` run over the gate set, dispatched on this branch (the workflow is on `main` since M4.2);
  - fresh `activation.mjs` readings on Arbitrum Sepolia and Arbitrum One, with block number and date;
  - the final table of `docs/VERIFICATION.md`: gas per level, cycles, proving cost per run, settlement overhead (M4.7), and the aggregation option (M4.8);
  - README §7.3 and §13 D2, including whether testnet-1 aggregates proofs;
  - this plan: M4.10 marked "not built (D2 = Stylus)" if Stylus is chosen and M4.10 has not started; M4.15 marked "not built", "deferred" or filed.

  **The rule.** Stylus whenever activations are open on the target chain (README §7.3, point 4), and ZkReferee while they stay paused.
  - If the gate passes, M4.15 is marked "not built".
  - If it fails while activations are open, this PR files M4.15 with the hot paths it measured, waits for it to merge, and runs the gate again. If it still fails, the PR shows both cost tables and the user chooses the backend.
  - If it fails while activations are paused, the PR records the failure, marks M4.15 "deferred" (§16), and D2 = zk meets the M4 gate through the measured zk costs.

  The PR names the backend that M4.14 deploys, and records that switching backends later means opening a new season with the other referee (M0.7).
- **Done when:**
  - D2 reads Decided, with the numbers and the activation readings;
  - the gate result is stated: the maximum gas over the gate set and the level it comes from, pass or fail;
  - cycles cover all 16 levels;
  - M4.15 is marked or filed.
- **Verify with:**
  - `cargo run --release --manifest-path referee/zk/Cargo.toml -p zk-host -- execute vectors/levels/`
  - `actions_run_trigger` on `stylus-gas.yml` with `ref` = this branch, then `get_job_logs`
  - `node scripts/contracts/activation.mjs --rpc https://sepolia-rollup.arbitrum.io/rpc` and `--rpc https://arb1.arbitrum.io/rpc`
- **Skills:** `onchain-referee`, `gas`, `l2s`, `ship`; tier `zk`. **README:** §7.3, §9 M4, §13 D2. **Needs user:** approve D2, or choose the backend if the gate failed with activations open (round F1).

#### M4.11 Deploy tooling and local chain

- **Goal:** a scripted deployment and a local chain for the dApp work.
- **Deliverables:**
  - `scripts/contracts/deploy.mjs`, adapted from ethblockdigger's `scripts/contracts/deploy.ts` without its MockUSDC: `ArbBlockhashEntropy`, the referee (Stylus through cargo-stylus, or MockReferee on the local chain; M4.10 adds ZkReferee), `Season` with the treasury, `Challenge`.
  - `scripts/contracts/localnet.mjs`, the local chain for M5:
    - starts anvil, or the Hardhat node from npm if Foundry did not install (ethblockdigger rehearsed on a local Hardhat chain);
    - deploys MockArbSys, `ArbBlockhashEntropy` with MockArbSys as its constructor argument, MockReferee configured with vector outcomes, `Season` with a season of the 16 level ids, and `Challenge`;
    - advances the reveal with `MockArbSys.setBlockNumber`;
    - writes `deployments/local.json`, naming the backend.
  - `deployments/README.md`: the schema of `deployments/<network>.json`, which keeps a list of contract generations, newest first, so earlier addresses are never overwritten.
- **Done when:**
  - `localnet.mjs --check` runs the happy path against MockReferee: start, reveal, commit with the journals, `settleRun`;
  - `deploy.mjs` deploys the full set on the local chain and writes a record that matches the schema.
- **Verify with:** `node scripts/contracts/localnet.mjs --check`
- **Skills:** `onchain-referee`, `ship`, `testing`; tier `contracts`. **README:** §7.2, §10. **Needs user:** none.

#### M4.16 End-to-end suite on nitro-devnode

- **Goal:** an end-to-end run against the real Stylus referee on a local Arbitrum node, and the preflight that guards every deployment.
- **Deliverables:**
  - `scripts/contracts/preflight.mjs`, adapted from ethblockdigger's `preflight.ts`, checking:
    - the chain id: 421614 or a local node only;
    - the balances, and that the deployer is not the tester;
    - the cargo-stylus version and the activation status (`activation.mjs`, M4.3);
    - a clean `referee/` tree;
    - with `--check-solvent`, `isSolvent()` on a deployment.
  - `scripts/contracts/preflight.test.mjs`: the chain-id and deployer checks, against stubbed providers.
  - An `advanceBlocks(n)` helper for nitro-devnode, which only makes blocks when transactions arrive: it sends filler transactions, staying within the entropy source's 256-block read window.
  - `scripts/contracts/e2e.mjs`, adapted from ethblockdigger's [`e2e.ts`](https://github.com/detychey/ethblockdigger/blob/main/scripts/contracts/e2e.ts), with these cases:
    - the happy path: pay, reveal, play the drawn levels with bots through `jiro-tools playtest --nonce --level-index`, commit with the journals, then `settleRun`;
    - the `settleLevel` fallback, six calls;
    - a late commit, marked late at settlement;
    - a journal copied from another run, rejected;
    - a wrong `rulesVersion`, rejected;
    - season close, claim and rake withdrawal, on a season whose length and grace are short enough for the run (seconds to minutes, README §8.4 allows from 1 s), stated in the script.
  - `.github/workflows/e2e.yml`, following §1.3: `pull_request` on `contracts/`, `scripts/contracts/`, `referee/` and itself (or the `ci:heavy` label), and `workflow_dispatch`. It installs Foundry with a pinned `foundry-rs/foundry-toolchain` step, starts nitro-devnode with the vendored script of M4.2, runs the cases with the real Stylus referee and the public development key, and prints the gas per transaction between log markers.
- **Done when:**
  - this PR's `e2e.yml` run is green on nitro-devnode, with real `verifyRun` and `verify` calls;
  - the gas of every transaction is in the log, `settleRun` and the six `settleLevel` calls included;
  - a test shows the preflight refusing any other chain id.
- **Verify with:**
  - `get_job_logs` for this PR's `e2e.yml` run
  - `node --test scripts/contracts/preflight.test.mjs`
- **Skills:** `onchain-referee`, `ship`, `testing`; tier `contracts`. **README:** §7.2, §10. **Needs user:** none.

#### M4.10 ZkReferee adapter (if activations are paused, or D2 = zk)

- **Goal:** the zk backend behind the same `IReferee`, so `Challenge` and `Season` don't change.
- **When it runs.** It starts once the activation reading (M4.3, refreshed at the start of this item) shows activations paused on Arbitrum Sepolia, which is the expected case, so the zk chain does not wait for M4.9. Otherwise it waits for M4.9, and M4.9's PR marks it "not built" if Stylus is chosen. If M4.8 asked for a prover credential, round F0 runs before this item starts.
- **Deliverables:**
  - `contracts/src/ZkReferee.sol`, implementing `IReferee`, for an image id or program key fixed at construction:
    - `verifyRun` verifies one run proof, whose public values are keccak256 of each level and journal, the six weights and the six Outcomes;
    - `verify` verifies one level proof, with the same public values for one level;
    - `rulesVersion()` returns its program's version.
  - `ZkReferee` decodes the public values in M4.8's encoding, and calls the framework's verifier of a fixed version, held immutably, never an upgradeable router or gateway (`docs/ECONOMY.md`).
  - The ZkReferee branch of `deploy.mjs`, wired to that verifier.
  - The host's `prove --run <run file>`, producing the settlement proof of a run file (M4.7).
  - A zk mode of `scripts/contracts/e2e.mjs`: it proves the run with the host's `prove`, then settles. In `e2e.yml` it runs against the framework's mock verifier with mock proofs; M4.14 runs it with real proofs.
  - `referee/zk/README.md`: how to prove a run for settlement.
  - `contracts/test/ZkReferee.t.sol`.
  - **Fixture set.** One real run proof of six levels, produced by a `zk-prove.yml` dispatch on this branch within its 6 h limit, or through the prover network with the round F0 credential. If a run proof does not fit those limits, a real proof of one level, settled through `settleLevel`, and the full six-level run settled through the framework's mock verifier. The PR states which set it used.
- **Done when:**
  - a test settles a run through `Challenge` with ZkReferee and the fixture set;
  - tampered public values, a proof for another journal, and a wrong image id each revert;
  - this PR's `e2e.yml` run passes the zk mode.

  **Merged with the last line open.** PR #62 merged on 2026-11-02 before its `e2e.yml` run: November's Actions minutes were nearly used up, and the owner chose local checks only. The zk mode passed in the container (`docs/VERIFICATION.md`, End to end, zk mode). The `e2e.yml` run follows the 1 December reset, or M4.14's real-proof run on Arbitrum Sepolia covers it, if the owner prefers.
- **Verify with:**
  - `cd contracts && forge test --match-contract ZkReferee -vv`
  - `get_job_logs` for this PR's `e2e.yml` run
- **Skills:** `onchain-referee`, `security`; tiers `zk`, `contracts`. **README:** §7.3. **Needs user:** none, if round F0 has run when M4.8 asked for a credential.

#### M4.12 Economy document and contract review

- **Goal:** the residual risks of the money contracts are written down, reviewed and accepted before any deployment.
- **Deliverables:**
  - `docs/ECONOMY.md`, completed, with its TBD cells filled from `docs/VERIFICATION.md`:
    - the money flow and the solvency invariant;
    - a threat table modeled on ethblockdigger's [`TOKENOMICS.md`](https://github.com/detychey/ethblockdigger/blob/main/docs/TOKENOMICS.md) §6.3, covering:
      - real-time bots;
      - copied journals;
      - the nonce preview of up to 256 blocks;
      - sybils;
      - deadline gaming, and censorship near the deadline;
      - settlement griefing and abandoned runs;
      - rake, treasury and rollover;
      - a season's referee and its rules version;
      - a consensus bug in a live season's referee, accepted residual on testnet;
      - journal publication (P5);
      - unaudited code.
    - if D2 = zk, the prover trust assumptions: the image id and verifier address pinned in `ZkReferee`; who holds a hosted prover's credential and its spend cap; and the operator as the only prover in practice.
  - A review of `contracts/`, including `ZkReferee.sol` when D2 = zk, with the ethskills `security`, `audit` and `qa` skills, plus slither if M0.2 installed it. Each finding gets a severity and one of three outcomes:
    - **fixed:** small fixes, under 20 changed lines each, land in this PR with a test;
    - **split:** every other fix becomes its own numbered item from M4.17 on, with a regression test. M4.14 depends on each of them.
    - **accepted:** recorded with the reason it stays.
- **Done when:**
  - every finding is marked fixed (with the test name), split (with the item id) or accepted (with the reason);
  - every threat row names its mitigation and the test that covers it, or reads "accepted residual";
  - no high or medium slither finding is left unaddressed.
- **Verify with:**
  - `cd contracts && forge test`
  - `slither contracts/src`, if installed.
- **Skills:** `onchain-referee`, `security`, `audit`, `qa`; tier `contracts`. **README:** §7.4, §8, §10. **Needs user:** read `ECONOMY.md` and accept the residual risks for testnet (round F1).

#### M4.13 Bot-advantage study (optional)

- **Goal:** put a number on README §7.4's main product risk. The item is optional: no done-when depends on it, and it is off the critical path.
- **Deliverables:**
  - `tools/src/bots/search.rs`: a nonce-aware lookahead bot that runs a beam search over masks with the core. Its budget is 1 s of compute per game second on one core, so it would still meet the commit deadline.
  - `playtest --shard <i>/<n>`: runs only the i-th of n seed ranges, so the study can span sessions.
  - `reports/bot-advantage/shard-<i>.json`, committed after each shard as a checkpoint, and `reports/bot-advantage.md`, merged from the shards: the bot's run-score uplift over the scripted bots, with confidence intervals, over 200 six-level runs.
  - A section of `docs/ECONOMY.md` with recommendations on the D10 qualification threshold, and on fresh entropy per level before mainnet.

  **Wall time.** At the full budget, 200 runs of up to 6 × 180 s cost about 216,000 core-seconds, about 15 hours on the container's 4 CPUs. The study therefore runs as 8 shards of 25 runs, about 2 hours each.
- **Done when:**
  - all 8 shards are committed;
  - the report gives the mean and median uplift with intervals;
  - `ECONOMY.md` states the recommendation.
- **Verify with:** for each shard i in 1-8, `cargo run -p jiro-tools --release --locked -- playtest --policy search --runs 200 --seed 7 --shard $i/8 --out reports/bot-advantage/shard-$i.json`; then `cargo run -p jiro-tools --release --locked -- playtest --merge reports/bot-advantage/ --out reports/bot-advantage.md`.
- **Skills:** `parity-testing`. **README:** §7.4, §8.2. **Needs user:** optional: provide a few of your own Training journals as a human baseline.

#### M4.14 Arbitrum Sepolia deployment and first settled run

- **Goal:** README §9's M4 done-when: a run settled end to end on testnet.
- **Session.** The deployment steps run in a session started after round F2 has set the keys as cloud-environment variables.
- **Deliverables:** `deployments/arbitrum-sepolia.json`, `seasons/testnet-0.json` and `docs/DEPLOYMENT.md`. The steps:
  1. run the preflight;
  2. deploy `ArbBlockhashEntropy`, with ArbSys at `0x64`;
  3. deploy the referee M4.9 chose: Stylus, or ZkReferee wired to the framework's verifier of a fixed version;
  4. deploy `Season` with the treasury set to the deployer key's address (testnet only), and open the provisional season of `seasons/testnet-0.json`, committed in this PR: the ids and weights of `calibration-1.json`, the deployed referee, a length of 1 day and a grace of 24 h, so that M5.5 can close it, the D12 fee, the 120 s slack proposed in README §8.4, `minClears` 1, and a rake the PR states. Before opening, it checks the 16 levels with the level tool and, for a Stylus referee, its remaining activation time, and it records the season number `open` assigned in `deployments/arbitrum-sepolia.json`;
  5. deploy `Challenge`;
  6. verify the Solidity sources on Sourcify. For a Stylus referee, add a `deployment_tx` input to `stylus-gas.yml` that runs `cargo stylus verify --deployment-tx <tx>` (it needs Docker), and dispatch it;
  7. run the e2e happy path with a bot run, in zk mode with real proofs if D2 = zk. If the bot's run clears no level, play another, so that M5.5 can rehearse a claim;
  8. time the largest commit: buy a second run and commit six full journals, the 8,171 bytes of `vectors/game/full-journal`'s journal each (`commitRun` never parses them, so the run need not settle);
  9. record the addresses, transaction links, gas per transaction, verify gas per level, reveal timing, the `commitRun` inclusion latency of the full six-journal commit, from submission to its block's timestamp, the margin left at commit by the settled bot run, its deadline minus `committedAt`, and, with zk, the bot run's proving time and proving cycles, from which M5.5 presents the proving route.

  `docs/DEPLOYMENT.md` also holds a redeploy section, modeled on ethblockdigger's [`DEPLOYMENT.md`](https://github.com/detychey/ethblockdigger/blob/main/docs/DEPLOYMENT.md) B5: contracts are immutable, so a redeploy is a new generation, appended to the deployments record's list of generations.
- **Done when:**
  - a run is settled end to end on Arbitrum Sepolia, with Arbiscan links in `docs/DEPLOYMENT.md`, and it cleared at least one level;
  - `isSolvent()` returns true;
  - `docs/DEPLOYMENT.md` records the full six-journal commit's inclusion latency and the bot run's margin at commit;
  - the Solidity sources are verified on Sourcify (links in `DEPLOYMENT.md`);
  - for a Stylus referee, the `cargo stylus verify` run passes (run link);
  - README §9's M4 gate holds as M4.9 states it.

  This closes README §9's M4, so this PR updates the status lines.
- **Verify with:**
  - `node scripts/contracts/e2e.mjs --network arbitrum-sepolia --cases happy-path`
  - `cast call "$(jq -r '.generations[0].Season' deployments/arbitrum-sepolia.json)" 'isSolvent()(bool)' --rpc-url https://sepolia-rollup.arbitrum.io/rpc` prints `true`; without Foundry, `node scripts/contracts/preflight.mjs --network arbitrum-sepolia --check-solvent`.
- **Skills:** `onchain-referee`, `ship`, `addresses`, `l2s`; tier `contracts`. **README:** §7.2, §9 M4. **Needs user:** create a testnet-only deployer key and a separate tester key as cloud-environment variables, fund both with Arbitrum Sepolia ETH, and approve the deployment (round F2).

## 10. M5 dApp and testnet season

| ID | Title | Depends on | Size | Needs user |
|---|---|---|---|---|
| M5.1 | Wallet and chain plumbing | M2.10, M4.11 | M | none |
| M5.2 | Challenge run flow in the browser | M5.1 | L | none |
| M5.3 | Settlement, season pages, replay of committed runs | M2.3, M4.9, M5.2 | L | none |
| M5.5 | Season settlement, testnet-1 parameters and runbook | M5.3, M5.8 | M | Choose the proving route; approve the parameters, the schedule and the prover's secret |
| M5.6 | Testnet season 1 | M5.3, M5.5, M5.9, M5.25 | M | Testers, play, approvals |
| M5.7 | Challenge page wiring | M5.2 | M | none |
| M5.8 | Season operations: status, close, withdraw and claim; testnet-0 close | M4.14 | M | none |
| M5.9 | GPU proving on a rented card | M5.5, M5.10 | M | Rent the GPU and run the measurement on it |
| M5.10 | RISC Zero 3.1.0: the patched verifier, generation 2 on Arbitrum Sepolia | M4.14, M5.8 | M | Approve deploying generation 2 (round F4) |
| M5.11 | Proving-cycle cap: design | M5.9 | S | Approve the cap's mechanism and value by merging (round F5) |
| M5.12 | Rules version 3: the cycle cap and the fast cut always on | M5.11 | L | none |
| M5.13 | Settlement cost: hashes-only settlement, proof aggregation and a prover bounty; design | M5.6 | M | Approve the design by merging (round G4) |
| M5.14 | The v1 payout: README and docs | M5.9 | M | none |
| M5.15 | The v1 payout in the contracts: capped tickets and the bot-neutral pot | M5.14 | L | none |
| M5.16 | Paid levels and testnet-1's v1 season file | M5.14, M5.19 | M | none |
| M5.17 | Generation 3 on Arbitrum Sepolia | M5.15, M5.16 | M | Approve deploying generation 3 (round F6) |
| M5.18 | Twin bosses: rules version 4 and level format v2 | M5.12 | L | none |
| M5.19 | Twin-boss levels 10, 13, 15 and 16 | M5.18, M5.20 | M | Play the four levels on the preview and approve them (round F7) |
| M5.20 | Rules version 5: separation clears only at half the target | M5.18 | M | none |
| M5.21 | About page | M5.15, M5.20 | M | none |
| M5.22 | Challenge as the landing page | M5.21 | S | Merge right after testnet-1's open |
| M5.23 | Feedback form | M5.21 | M | Enable Email Routing, verify the inbox, widen the deploy token and set the Worker's secret |
| M5.24 | Rules version 6: no commit (X) | M5.20, M5.21 | L | Approve deploying generation 4 (round F8) |
| M5.25 | Generation 4 on Arbitrum Sepolia | M5.24 | M | Approve deploying generation 4 (round F8) |
| M5.26 | Faucet links for an empty wallet | M5.21 | S | none |
| M5.27 | RPC load: the operator's RPC and the season's open block | M5.25 | S | Create an Alchemy key; set the Actions secret `ARBITRUM_SEPOLIA_RPC_URL` (round G5) |
| M5.28 | The season index: a Cloudflare copy of the season's history, with the chain as the referee | M5.25 | L | Give the Cloudflare token D1 and Workers permissions, then merge (round G6) |
| M5.30 | Index access | M5.28 | M | Set the Worker secret `INDEX_TOKEN` and export it as `JIRO_INDEX_TOKEN`; optionally add the WAF rate-limiting rule (round G7) |
| M5.31 | Paid-run safety: retries, purchase recovery, resume after the season's end | M5.22 | L | Merge before testnet-1's end, 2026-12-03 18:01 UTC |
| M5.32 | Challenge: a paid run you can follow, and a landing page that explains it | M5.31 | L | Play a run on the preview, then merge |
| M5.33 | Season's Ranking, the nav and the share text | M5.28, M5.31 | L | none |
| M5.34 | Training teaches the game and practises Challenge; play cues | M5.31 | L | Play Training on the preview, on a desktop and a phone, and approve the copy |
| M5.35 | Replay and the Level editor | M5.3, M5.31 | L | none |
| M5.36 | Backup public RPC | M5.31 | M | none |
| M5.37 | Wallet send failures: name them and re-prompt | M5.32, M5.36 | M | none |
| M5.38 | The keeper: README and docs | M5.25, M5.37 | M | Approve the keeper design, `docs/keeper-design/`, and answer its decisions K1 to K10 (round G8) |
| M5.39 | The keeper in the contracts: anyone reveals, and the player's signed commit | M5.38 | M | none |
| M5.40 | The keeper service: a Cloudflare Worker with a Durable Object | M5.39 | L | none |
| M5.41 | Challenge with the keeper: sign the commit, follow the keeper's reveal, keep the fallbacks | M5.39, M5.40 | L | Play a run on the preview against generation 5, then merge |
| M5.42 | Generation 5 on Arbitrum Sepolia, with the keeper live | M5.39, M5.40 | M | Approve deploying generation 5 (round F9); set the keeper's key and fund it (round G9) |

Each verify line says which chain it uses: the local chain of `localnet.mjs` (M4.11) with MockReferee, `e2e.yml` on nitro-devnode with the real referee, or Arbitrum Sepolia.

#### M5.1 Wallet and chain plumbing

- **Goal:** the web app talks to the deployed contracts, while Training stays wallet-free.
- **Deliverables:**
  - `web/src/chain/`:
    - ethers v6, pinned, as in ethblockdigger;
    - an EIP-1193 injected wallet, with a switch to Arbitrum Sepolia;
    - a loader for `deployments/<network>.json`, reading its newest generation;
    - typed bindings generated from `contracts/abi/` (M4.3), never hand-written;
    - the ETH balance, with a link to an Arbitrum Sepolia faucet for testers.
  - A footer with the contract addresses and the build's git sha.
  - `web/test/chain.test.ts`, with a mock EIP-1193 provider.
  - `web/scripts/chain-smoke.mjs`.
  - A test that the Training pages import nothing from `web/src/chain`.
- **Done when:**
  - the mock-provider tests cover connecting, the wrong network and balance reads;
  - the bindings regenerate from `contracts/abi/` with no drift;
  - on the local chain, the smoke script runs `startRun` for the season accepting runs, passing its number and fee, through this module;
  - the Training import test passes.
- **Verify with:**
  - `npm --prefix web test -- chain`
  - local chain: `node scripts/contracts/localnet.mjs --up && node web/scripts/chain-smoke.mjs --rpc http://127.0.0.1:8545`
- **Skills:** `wallets`, `frontend-ux`, `frontend-playbook`; tiers `web`, `contracts`. **README:** §8.1, §8.2. **Needs user:** none.

#### M5.2 Challenge run flow in the browser

- **Goal:** a full Challenge run in the browser, committed within its deadline, on the rules the season accepts, and robust to a page reload.
- **Split:** built, this item came out above L's 2,000 lines, so its PR split the page wiring out into M5.7. M5.2 keeps the run flow of `web/src/run/`, which its headless e2e and unit tests drive without the page, so every done-when line below stays here; M5.7 wires the flow into `challenge.html`. The review's fixes brought M5.2 above L again, so what only the page needs moved to M5.7 too: the handling of several runs and tabs (`playUnfinished`, `withRunLock`), the season view's entries (`seasonEntries`), the countdown's live margin (`marginOf`), and the player's stop, which closes the level in play and gives each unplayed level an X at tick 0. M5.2's size is L, as built.
- **Deliverables:** `web/src/run/`:
  - Run start:
    - a season check: the flow refuses to call `startRun` unless the wasm core's `RULES_VERSION` equals the season's `rulesVersion` and the 16 shipped level ids equal the season's ids;
    - `startRun(s)`, where s is the season number whose `rulesVersion` and level ids the season check passed, sending that season's fee;
    - a wait that polls the entropy source's `isRevealable` until the entropy block exists (usually 10 to 20 s, README §7.2), then `revealRun` at once.
  - Play:
    - the six drawn levels, from the wasm core's draw;
    - back-to-back play with mode-1 journals, and no pause;
    - the run's deadline with the contract's formula, tested against the deadline fixtures of `vectors/derivations.json` (M4.7).
  - Interruption:
    - the run state (nonce, drawn levels, current level) and the live events and current tick are written to IndexedDB every second;
    - after a reload, the flow closes the interrupted level's journal as README §7.2 specifies. It replays the stored journal through tick c − 1, where c = max(n, e + 1), n is the stored tick count and e the last event's tick. If the level ended by then, it keeps the journal as it is; otherwise it appends an X at tick c. It then resumes the run at the next level.
  - Commit:
    - one `commitRun` transaction as soon as the run ends, carrying the six journals (P5), with the margin left before the deadline;
    - the journals kept in IndexedDB, and written as a run file (M4.7).
  - `web/scripts/challenge-e2e.mjs`.
- **Done when:**
  - a headless e2e on the local chain goes from buy to commit, with bot inputs fed through `input.ts`;
  - the committed commitment equals the core's `run_commitment` of the stored journals, and the commit calldata carries them;
  - the deadline computation matches every deadline fixture;
  - a season with another `rulesVersion` or another level id is refused before `startRun`, with a test each, and a `startRun` sent after the accepting season changed reverts;
  - a reload in the middle of the third level, simulated in the headless e2e, still commits a run within the deadline whose six journals replay;
  - a reload right after a level ends, one by lives out and one by a clear, before the next level is persisted, still commits a run whose six journals replay;
  - a run file reloads and reproduces the six outcomes.
- **Verify with:**
  - `npm --prefix web test -- run deadline season-check reload`
  - local chain: `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` and `--reload-at 3`
- **Skills:** `frontend-ux`, `onchain-referee`; tiers `web`, `contracts`. **README:** §6.4, §7.2, §8.2. **Needs user:** none.

#### M5.3 Settlement, season pages, replay of committed runs

- **Goal:** verify-by-exception settlement from the dApp, a leaderboard without an indexer, and every committed run replayable from chain data.
- **Amended on 2026-11-30 (README §13 D24):** the owner reversed "without an indexer" for history reads: "yes, go ahead with the indexer, I guess this will be useful for the posttestnet version too", and "redirect the RPC work to a Cloudflare-hosted copy of the season's history (an indexer), with the chain kept as the referee". M5.28 builds the season index; the season page reads its players from it when it checks out against `Season`, and keeps this item's chunked `eth_getLogs` scan as its fallback, and `settle.mjs` keeps the chain scan as its default.
- **Size:** built, this item came out at L, about 1,940 changed lines, within L's 2,000: the settlement's fallback and retries, the trace path of the calldata loader, and the end-to-end season of two players, with its close and claims, are most of it.
- **Deliverables:**
  - `web/src/pages/settle.ts`, for the backend in `deployments/<network>.json`:
    - Stylus: settles the player's best run with one `settleRun` transaction, falling back to six `settleLevel` transactions if it fails for gas, with progress, retries and decoded revert reasons;
    - zk: the operator settles (M5.5), because proving needs credentials that cannot live in a browser; the contract itself stays open to any submitter (README §7.2). The page exports the run file and shows the settlement cutoff: the season's end plus grace, read from the `Season` contract (M4.5). M5.5 adds that the operator settles best runs from chain data.
  - `web/src/pages/season.ts`: parameters, pot, end time and a countdown, a permissionless close button, and claiming.
  - A leaderboard, built from `Challenge` and `Season` events through chunked `eth_getLogs`.
  - `web/src/chain/calldata.ts`: the M2.3 viewer loads any committed run's journals from its commit transaction (P5). It decodes a direct call's input as `commitRun`; for a smart-account wallet, it finds the embedded `commitRun` call by its selector and run id, and otherwise falls back to `debug_traceTransaction` where the RPC serves it, or says the run needs a trace RPC. It keeps the journals only if they match the stored commitment.
  - Tests.
- **Done when:**
  - on the local chain, with two bot players, the leaderboard equals `Season`'s best scores, and the claim amounts shown equal the contract's;
  - a run replayed from its commit calldata shows the outcomes the referee returned when it was settled;
  - a run committed through a forwarder contract on the local chain, standing in for a smart account, loads and replays to the same outcomes as a direct commit;
  - with `deployments/local.json` naming the zk backend, `settle.ts` exports a run file that reloads to the six outcomes, and shows the contract's cutoff.
- **Verify with:**
  - `npm --prefix web test -- leaderboard season settle`
  - local chain: `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --players 2 --settle`, and the same with `--backend zk`
- **Skills:** `frontend-ux`, `indexing`, `onchain-referee`; tiers `web`, `contracts`. **README:** §7.2, §7.3, §8.2, §8.4. **Needs user:** none.

#### M5.5 Season settlement, testnet-1 parameters and runbook

- **Goal:** each season's best runs settled on the proving route the owner chooses, the testnet-1 parameters set from measurements, and the runbook and tester guide of a season.
- **Split:** on 2026-11-10, while a review of the proving decision ran, the operations that are the same on every proving route moved to M5.8: `status`, `close`, `withdraw` and `claim`, the daily status, close and rake withdrawal of `season-ops.yml`, and the testnet-0 rehearsal. This item extends both files.
- **Deliverables:**
  - The operator's settlement, `web/scripts/settle.mjs`, beside `scripts/contracts/season.mjs`: it replays runs with the web app's core, which it loads through Vite, as `challenge-e2e.mjs` does.
    - It rebuilds from chain data the run file (M4.7) of each committed run of the season, as `committedRun` in `web/src/chain/calldata.ts` does (M5.3): the six journals of its `commitRun` calldata (P5), the run nonce of its reveal, and its drawn levels, from the shipped level bytes whose ids the season holds. It replays the runs offline with the core and the season's weights, picks each player's best on-time run in D10 order (qualification, then score, then fewer ticks), and submits each best run not yet settled, proving it first when D2 = zk. Players hand nothing off (owner, 2026-11-08, "Rebuild from chain (Recommended)"; README §7.5).
    - `season.mjs`, beside M4.14's `open` and M5.8's `status`, `close`, `withdraw` and `claim`, gets `bots`: the tester's bot runs in a season, paid, revealed, played by the playtest bots and committed, for the operator to settle.
  - **The proving route** for players' runs on zk (owner, 2026-11-08, "Decide at M5.5"). The PR presents it with measured numbers: the proving time of M4.14's bot run, and a prover network's price, about 0.0000184 ETH per Groth16 proof on Boundless (M4.8). The owner chooses in round G2 between a prover network on a capped account, with round F0's credential, and the owner's own machine. The settlement grace derives from the route.
    - Boundless stopped taking proof requests on 2026-11-05 (its foundation's announcement, read on 2026-11-10), and Bonsai closed in December 2025 (M4.8), so no prover network proves RISC Zero runs: the route is the owner's machine, on a CPU, measured, or a GPU, not yet measured on this guest.
    - **Chosen** (owner, 2026-11-11, round G2, "GPU first, 48 h grace"): GPU proving, with a CPU as the fallback, and README §8.4's 48 h of grace. The owner then chose to start on a GPU rented by the hour rather than its RTX 3060 ("we will rent GPU online a priori as a starter"). M5.9 builds the GPU prover and measures it before testnet-1 opens.
  - `seasons/testnet-1.json` (P13), which references `calibration-1.json` for the ids and weights:
    - the referee from `deployments/arbitrum-sepolia.json`;
    - the fee (0.00005 ETH, in wei), the rake, `minClears`, and a length of 14 days (D12);
    - the settlement grace. With Stylus, the 48 h proposal. With zk, derived from the proving route: its proving time per run and the expected number of settled runs, with the derivation stated.
    - commitSlack, sized from the level transitions of a headless six-level run of the Challenge page on the local chain, as M5.7 runs it, and from the inclusion latency of the full six-journal `commitRun` and the margin at commit that M4.14 records in `docs/DEPLOYMENT.md`: at least 2 × the worst observed transition and transaction overhead. If M4.13 ran, its threshold recommendation is applied through `minClears` or declined here, with the reason.
  - In `.github/workflows/season-ops.yml` (M5.8), two more daily steps: the bot runs from `TESTER_KEY` on the days the runbook lists, and with zk, `settle`, only when the route is a prover network. With no prover network left, only the bot run is added: the operator settles from its own machine.

    **Actions cannot prove whole runs.** A whole six-level run takes about 9 to 11 h to prove on 4 CPUs (M4.14's prep, PR #67), and up to 16 to 17 h for the gate set's heaviest run (`docs/ECONOMY.md`). GitHub-hosted jobs stop at 6 h (`docs/VERIFICATION.md`, Proving). Private-repository runners have 2 vCPUs and about 7 GB, and even a public repository's 4-vCPU runners (§2) would need the 9 to 11 h. The workflow therefore never proves on its runner: it only requests proofs from a prover network, and on the owner's machine the owner runs `web/scripts/settle.mjs`.
  - `docs/SEASON_RUNBOOK.md`:
    - the season's dates, the end of settlement (end plus grace, `Season.settlementEndOf`), and what runs on which date;
    - the freeze rule: while a season is open, no PR that changes `core/` or `levels/` merges, so that a rule change that moves no vector cannot slip in;
    - with zk, the operator's settlement: the route the owner chose, with the numbers the PR presented, when `settle.mjs` runs on it, and how the operator checks that every player's best run has settled before end plus grace;
    - the slack and grace derivations.
  - `docs/TESTNET.md`, the tester guide:
    - getting test ETH from an Arbitrum Sepolia faucet;
    - the controls and rules: keyboard mapping, Commit, the zero score when the lives run out;
    - with zk, that the operator settles each player's best run from chain data, so players do nothing after committing, and that a player may still prove and settle their own run from the page's run file until end plus grace;
    - the feedback channel, where testers attach their journal or run file: GitHub issues, since the repository is public from round F3; a form or mailbox the user names in round G2 only if it is still private;
    - known gaps: test ETH only; unaudited contracts; the run nonce computable up to 256 blocks before the reveal; a lapsed reveal forfeits the run; a reload closes the current level; desktop and keyboard only.
  - In `web/src/pages/settle.ts` (M5.3), on zk: the page keeps its run-file export, for a player who proves and settles their own run, and says that the operator settles each player's best run from chain data, with nothing to send. It also names the feedback channel.
- **Done when:**
  - on the local chain, `settle.mjs` rebuilds each committed run's file from chain data and the shipped levels, equal to the run file the dApp wrote at commit (M5.2), and submits only each player's best run;
  - this PR's `season-ops.yml` run is green;
  - `testnet-1.json` is complete, and the runbook states the proving route the owner chose and explains the slack and grace derivations.
- **Verify with:**
  - local chain: `node scripts/contracts/localnet.mjs --up --backend zk`, then `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545 --players 2 --settle --backend zk`, whose operator step is `settle.mjs`; on a fresh chain, `season.mjs bots --network local --season local --runs 2`, then `node web/scripts/settle.mjs --network local --season local --dry-run`
- **Skills:** `onchain-referee`; tiers `contracts`, `web`. **README:** §7.2, §7.5, §8.2, §8.4. **Needs user:** choose the proving route; approve the testnet-1 parameters; add the prover credential as an Actions secret if a prover network proves; approve the season-ops schedule; name a tester feedback channel only if the repository is still private (round G2).

#### M5.6 Testnet season 1

- **Goal:** README §9's M5 done-when: a full season closes and pays out on testnet.
- **Checkpoints,** each a commit on the draft PR: open; mid-season status, at T0 + 36 h; the scoring runs settled, after the end; close after end plus grace; claims and the report. `send_later` reminders are set for mid-season (2026-12-02 06:00 UTC) and for end plus grace (2026-12-04 18:00 UTC).
- **Cadence** (owner, 2026-11-29: "regarding adjusting and iterating after test 1, We should have 72h long testnet seasons and 24h breaks between seasons on testnet while we adjust and take the feedback we ve received"): testnet-1 lasts 72 h, from 2026-11-30 18:00 to 2026-12-03 18:00 UTC, and its 24 h grace, to 2026-12-04 18:00 UTC, is the break before testnet-2 may open. Later testnet seasons follow the same cadence, 72 h of runs then a 24 h break, while the levels and parameters are adjusted from the testers' feedback (`docs/SEASON_RUNBOOK.md` §8).
- **Deliverables:**
  - testnet season 1, opened on Arbitrum Sepolia with `seasons/testnet-1.json`;
  - testers playing in the browser, and bots playing from the tester key;
  - every scoring run settled (the v1 payout, M5.15): by players with Stylus; with zk, by the operator's `web/scripts/settle.mjs` from chain data, after the end and optionally at mid-season, proven on a rented GPU that M5.9 measured (round G2, M5.5), or by players who prove their own; on testnet-1 the operator settles every scoring run whatever it costs (owner, 2026-11-27);
  - after the end plus the grace period, any address closes the season, players claim their games' prizes, and `season.mjs withdraw` sends the rake to the treasury;
  - `docs/TESTNET-1-REPORT.md`:
    - runs, settled runs, and gas and verification cost per settled run;
    - deadline margins and misses, interrupted levels included;
    - rejected settlements;
    - payouts, the rake sent to the treasury, and `isSolvent` after every claim;
    - suspicious patterns found in the published journals;
    - no statistics of the commit (X): this question, filed on 2026-11-27 (`TODO.md`), was settled before testnet-1 opened, when rules version 6 removed X (owner, 2026-11-29: "Remove X and keep the zero"; M5.24);
    - per paid level, the share of people's games that ran out of lives and the people's average ticket, from replaying every committed journal, which the owner uses to replace a level at the next open (owner, 2026-11-27: between seasons, decided by a person, replace, never remove, at most one new level a season) and to tune the paid levels toward an average ticket of 0.80 to 0.85;
    - a summary of the tester feedback.
  - `deployments/arbitrum-sepolia.json`, with a new generation appended if anything was redeployed.
- **Done when:**
  - the season closed through a permissionless `closeSeason` transaction;
  - at least one player claimed the prize of their games, and `isSolvent` held after every claim;
  - each claim paid exactly the bot-neutral pot's prizes of the player's paid games (README §8.4, M5.14), rounded down, as `Season.prizeOf` gives it (M5.15); no game was paid more than its fee; and the pot minus Σ prizes, claimed or not, is at most the number of claimants, in wei (rounding dust: at most one wei per player);
  - (user) at least one settled run was played by a person in the browser, not by a bot: the user names its run id.

  This closes README §9's M5, so this PR updates the status lines.
- **Verify with:**
  - `node scripts/contracts/season.mjs status --network arbitrum-sepolia --season seasons/testnet-1.json`
  - Arbiscan links for the close and claim transactions, in the report.
- **Skills:** `onchain-referee`, `qa`. **README:** §8.2, §9 M5. **Needs user:** recruit testers, approve opening the season, fund your browser wallet and play (at least one browser run), keep the tester key funded, rent a GPU for the settlement session after the end, and one at mid-season if the runbook's queue check asks for it, and check the report after the close (round G3).

#### M5.7 Challenge page wiring

- **Goal:** the Challenge page plays a run through the flow of M5.2, so that a player with a browser wallet buys, plays and commits a run on the PR's preview.
- **Why:** split out of M5.2, whose PR came out above L. The page is UI over `web/src/run/`, which M5.2's headless e2e and unit tests already check without it. After M5.2's review, what only the page needs in `web/src/run/` moved here too, to keep M5.2 within L.
- **Deliverables:** `web/src/pages/challenge.ts` and `web/challenge.html`:
  - the season view: price, pot and parameters (`seasonEntries` in `src/run/season.ts`), and Buy, which pays into the season shown and runs the season check before `startRun`;
  - the run: the field and the HUD of the level in play, its status, the live deadline countdown and the time left before `commitRun`'s bound (`marginOf` in `src/run/play.ts`), and a control that ends the run and commits it at once, closing the level in play and giving each unplayed level an X at tick 0 (`stopRequested`);
  - after a reload, every unfinished run of the account resumed in turn when the wallet connects (`playUnfinished` in `src/run/flow.ts`); one run at a time in a tab, and a Web Lock per run across tabs (`withRunLock` in `src/run/store.ts`);
  - after the commit, the six Outcomes and the run file download;
  - a warning when the tab is hidden, since browsers throttle background timers;
  - the shipped levels (`web/src/shipped.ts`) and the HUD (`showHud` in `web/src/page.ts`), moved out of Training to be shared with it.
- **Done when:**
  - on the local chain, in headless Chromium with a wallet forwarded to anvil, the page shows the season, buys, reveals, plays and commits a run, and offers its run file;
  - a real page reload in a level resumes the run at the next level, with the interrupted level closed as README §7.2 specifies;
  - ending the run early gives every unplayed level an X at tick 0 and commits;
  - hiding the tab during a run shows the warning;
  - Training still imports nothing from `web/src/chain`, and its tests pass.
- **Verify with:**
  - `npm --prefix web test`, `typecheck`, `lint` and `build`
  - local chain: `node scripts/contracts/localnet.mjs --up`, then `challenge.html?network=local` in headless Chromium with a forwarded wallet
- **Skills:** `frontend-ux`, `wallets`; tiers `web`, `contracts`. **README:** §7.2, §8.2. **Needs user:** none.

#### M5.8 Season operations: status, close, withdraw and claim; testnet-0 close

- **Goal:** watch, close and pay out a season from the command line and on a daily schedule, with the operations that are the same on every proving route, and a rehearsed close, claim and rake withdrawal on Sepolia.
- **Why:** split out of M5.5 on 2026-11-10, so that this part could go ahead while a review of the proving decision ran. M5.5 keeps the proving route, `settle`, the bot runs, `testnet-1.json`, the runbook and the tester guide.
- **Deliverables:**
  - `scripts/contracts/season.mjs`, four commands beside M4.14's `open`, over every generation of `deployments/<network>.json`:
    - `status`, read at one block: each season's dates and phase; its runs bought, revealed, committed, settled and late, from `Challenge`; its fees, players' pot, claims and rounding dust, and each player's best run and share, from `Season`; and each `Season`'s balance, rollover, rake owed and `isSolvent`. It exits 1 when a `Season` is not solvent;
    - `close`: `closeSeason` once the next season to close has passed its end plus grace, and nothing before;
    - `withdraw`: `withdrawRake` when rake is owed, to the treasury;
    - `claim`: the signer's claim in a closed season.

    They sign with `TESTER_KEY`. Anyone may close and withdraw (README §8.4), the tester is the bot player who claims, and the operator's key stays out of Actions.
  - `.github/workflows/season-ops.yml`, following §1.3, with `cancel-in-progress: false`:
    - a daily `schedule`: `status`, failing when a `Season` is not solvent, then `close` and `withdraw`, which send nothing until a season's end plus grace has passed;
    - `pull_request` on itself and `season.mjs`: the read-only `status` on Sepolia, with no secret;
    - `workflow_dispatch`.
  - **testnet-0 rehearsal:** once its end plus grace has passed (2026-11-11, 12:14:45 UTC), `season.mjs close`, `claim` for the M4.14 bot player and `withdraw` for the rake, with the `isSolvent` result and the dust, recorded in `docs/DEPLOYMENT.md`.
- **Done when:**
  - on the local chain, with a settled run and an unrevealed one: `status` equals `Challenge`'s and `Season`'s views; `close` sends nothing before the end plus grace and closes the season after it; `claim` pays the only qualified player the whole players' pot; `withdraw` sends the rake to the treasury; and `status` fails on a `Season` that is not solvent;
  - this PR's `season-ops.yml` run is green;
  - `testnet-0` is closed, the bot player has claimed and the rake has reached the treasury on Sepolia, with Arbiscan links and `isSolvent` true.
- **Verify with:**
  - `node --test scripts/contracts/season.test.mjs`
  - `node scripts/contracts/season.mjs status --network arbitrum-sepolia --season testnet-0` shows the season closed and claimed.
- **Skills:** `onchain-referee`; tier `contracts`. **README:** §8.4. **Needs user:** none. The owner kept `TESTER_KEY` as an Actions secret in round F2; a `workflow_dispatch` run after the merge checks it.

#### M5.9 GPU proving on a rented card

- **Goal:** the operator proves a whole run on an NVIDIA card rented by the hour, with its time measured before testnet-1 opens, so that the 48 h grace of `seasons/testnet-1.json` rests on a measured number, and settles a season's runs without any key on the rented machine.
- **Why:** split out of M5.5 on 2026-11-11. In round G2 the owner chose GPU proving with a 48 h grace ("GPU first, 48 h grace"), after Boundless stopped taking proof requests on 2026-11-05, then chose to start on a GPU rented by the hour rather than the owner's RTX 3060 ("we will rent GPU online a priori as a starter"). The verification review of 2026-11-10 proposed the measurement as its first work item, and no secret on the GPU machine.
- **Deliverables:**
  - `zk-host` gains RISC Zero's `cuda` build feature (`risc0-zkvm/cuda`), off by default. The guest, the image id, the seal and the contracts do not change: `zk-host image-id` equals the CPU build's, generation 2's `ZkReferee`'s (M5.10).
  - `web/scripts/settle.mjs` takes `--segment-po2 <n>` and passes it to `zk-host prove`, for a card that needs segments smaller than the default. `referee/zk/peak-memory.sh` also samples the cards' memory.
  - No key on the rented machine: `settle.mjs --export` writes the run files to prove, `referee/zk/prove-runs.sh` proves them on the GPU, and `settle.mjs` settles with the proofs, needing no `zk-host` for a run whose proof is there.
  - `referee/zk/gpu-measure.sh`, the benchmark: on a fresh x86-64 Linux machine with an NVIDIA card, the CUDA toolkit and rzup's `risc0-groth16` 0.2.0 component (the Groth16 setup files that the `cuda` build reads instead of running Docker), cloned at the fixed path, it installs the zk toolchain, builds with `--features cuda`, checks the image id before any proof, then proves a ladder of six committed run-mode inputs of 7 to about 177 segments, three rounds in different orders, `run1` and `heaviest` at 2^19 and 2^21, a cold proof and a sentinel: 24 proofs, each under `peak-memory.sh` with the card's telemetry, about 67 min on an RTX 4090 (estimate). A failed proof is recorded and the others go on; a rerun resumes. It records the machine of each session, and writes an archive to download (`referee/zk/README.md`, Proving on a GPU).
  - `referee/zk/gpu_bench.py` (Python's standard library, unit-tested in the zk-exec job): one JSON record per proof, and the summary: the table per input and segment size, the model wall time = a + b × segments, the segment size to use, the cost of a run from its proving cycles (the scripted players' runs, the proposed cap of 150 million proving cycles, a cost-maximising run of about 2.9 billion) in USD and ETH against 80% of the rake, the runs the grace proves, the CPU comparison, and the acceptance criteria A1 to A8 below. `referee/zk/gpu-onchain.sh` checks every proof through the deployed `ZkReferee`.
  - `scripts/contracts/verify-proof.mjs`: an `eth_call` of `verifyRun` on the deployed `ZkReferee`, for the proof of a run file or of six game vectors.
  - The benchmark run on a rented card, a RunPod community RTX 4090 suggested. Its inputs are committed: among them testnet-0's settled run 1, 13 segments, which took 75 min on 4 CPUs and compares directly with the CPU and with its proof of record, and the gate set's heaviest run, 131 segments (`docs/VERIFICATION.md`).
  - In `docs/VERIFICATION.md`, from the summary: the table per input and segment size (segments, wall time, each phase, seconds per segment, peak GPU and host memory), the model, the segment size chosen, the cost per run, and a session's set-up and build time.
  - `docs/SEASON_RUNBOOK.md` §5 checks the 48 h grace against the summary's runs proven in the grace, margin 2. If 48 h does not cover twice the time to prove one run per expected player, the grace in `testnet-1.json` changes before the open.
- **Done when:**
  - the benchmark's acceptance criteria hold, fixed before the measurement: A1, every proof has the deployed image id; A2, every proof verified locally with a 260-byte seal, the same public values for each input, and run 1's equal to its CPU proof of record's; A3, `gpu-onchain.sh` sees every ok proof accepted by `verifyRun` on Arbitrum Sepolia, run 1's with run score 20310, the score it settled with; A4, each input's repeats within 5% or 3 s; A5, no clock slowed by hardware, heat or power brake, and an idle card before each proof; A6, a linear model with R² ≥ 0.99, every input within 5% or 3 s, and the largest predicted within 5% without it; A7, 3 warm proofs of each input and `heaviest` tried at 2^21; A8, the sentinel within 5% or 3 s of the first proofs, and each round within 5%. A failed A4 to A8 is redone or explained in the PR; A1 to A3 cannot be waived;
  - the measured table, the model and the cost per run are in `docs/VERIFICATION.md`, and the runbook's grace check uses the summary.
- **Verify with:**
  - on the rented machine, rzup's `risc0-groth16` 0.2.0 component installed, `bash referee/zk/gpu-measure.sh --out /workspace/gpu-bench` from a clone at `/home/runner/work/jiro-ikusu/jiro-ikusu`; then `bash referee/zk/gpu-onchain.sh` on the downloaded benchmark, from any machine
  - `python3 -B -m unittest discover -s referee/zk -p 'test_*.py'` (zk-exec job), and the scripts end to end with stand-ins for the card, `nvcc`, `cargo` and `zk-host`, as this PR records
  - the CPU build without the feature still builds and executes as before (`zk-exec` job), and `node scripts/contracts/verify-proof.mjs --network arbitrum-sepolia --proof seasons/testnet-0/runs/run-1.proof.json --run seasons/testnet-0/runs/run-1.json --season seasons/testnet-0.json` accepts the CPU proof of record.
- **Skills:** `onchain-referee`; tier `zk`. **README:** §7.3, §7.5. **Needs user:** rent the GPU, x86-64 Linux with an NVIDIA card of at least 16 GB and the CUDA toolkit, install rzup's `risc0-groth16` 0.2.0 component, clone the repository at the fixed path there, run `bash referee/zk/gpu-measure.sh --out /workspace/gpu-bench`, and attach the archive it names to the PR (round G2b).

#### M5.10 RISC Zero 3.1.0: the patched verifier, generation 2 on Arbitrum Sepolia

- **Goal:** testnet-1 opens on a RISC Zero verifier that is not stopped, and stays watched: the zk backend on `risc0-zkvm` 3.1.0, a new generation whose `ZkReferee` pins RISC Zero's emergency stop over its 3.1 Groth16 verifier, and a check of that stop at the deployment, at the open and every day.
- **Why:** filed on 2026-11-26. RISC Zero's advisories GHSA-g6qg-9j8p-7j87 and GHSA-mm6c-35cm-g4x2 (critical, 2026-11-11) report that a valid 3.0 Groth16 receipt could be turned into one for any claim. The fix is `risc0-zkvm` 3.1.0 with a new trusted setup (2026-11-10); 3.0.x is yanked. On 2026-11-19 RISC Zero paused the emergency stop `0x724d…7797` that generation 1's `ZkReferee` pins (block 330,861,170), so generation 1 verifies nothing, for good ([`docs/DEPLOYMENT.md` §4](docs/DEPLOYMENT.md#4-redeploy-and-generations), what forces a new generation). Only run 1 of testnet-0 ever settled through it (one `RunSettled`, no `LevelSettled`). Nothing read the stop between deployments, so the pause went unnoticed for a week. Cold builds of 3.0.6 also fail since RISC Zero closed the S3 bucket that `risc0-circuit-recursion` 4.0.5's build script reads.
- **Session.** The deployment runs in a session that holds `DEPLOYER_KEY`, after round F4, from this PR's head at the fixed path, as M4.14's did after F2.
- **Deliverables:**
  - `risc0-zkvm` `=3.1.0` in `referee/zk/host/Cargo.toml` and `referee/zk/guest/Cargo.toml`, `risc0-build` `=3.0.7` (no 3.1.0 exists), and both lockfiles; no source change. Built at the fixed path, the verify image id is `0xc9634ada0eab5e9a7bb0a9ddce14df5634f7dddd2caac79416ae3cd8eda915a8`.
  - `zk-prove.yml`'s `GROTH16_PROVER_IMAGE`: `risczero/risc0-groth16-prover:v2026-10-20.1`, the image `risc0-groth16` 3.0.6 runs.
  - `contracts/lib/risc0-ethereum` at commit `ff30da77ba4afdd496290ebebedb205348b15d83` (tag `v3.1.0`), with `contracts/foundry.lock`; `ZkVerify.t.sol` asserts the verifier's `SELECTOR` is `0xe71e6620` and that a seal of selector `0x73c457ba` reverts with `SelectorMismatch`. The four proofs of `contracts/test/fixtures/zk-proofs.json` made again on 3.1.0: `level` and `run` from this PR's `zk-prove.yml` run, `worstCase` from a dispatch of it, `challengeRun` in the container. Only their image ids, seals and sources change.
  - testnet-0's run 1 proven again on 3.1.0 in the container, as `seasons/testnet-0/runs/run-1.risc0-3.1.proof.json`, beside its proof of record, which stays as it settled. A node test checks that the five real proofs share one image id, carry 260-byte seals of selector `0xe71e6620`, and that run 1's has the public values of `run-1.proof.json`.
  - `scripts/contracts/deploy.mjs` pins RISC Zero's 3.1 emergency stops, `0xA1DCB16cb765b3CA71605339F0C37Bfe0F60bA29` on Arbitrum Sepolia and `0x5144A37e65fd032F628663Cb21E16490378a8630` on Arbitrum One, and holds the one check of a stop: the stop a `ZkReferee` calls (or the pinned one) is the pinned one, has code, is not paused, and is over the verifier `0x8c915b5071206C6E328BC18529586c513408aB3b` of selector `0xe71e6620`. `deploy.mjs` runs it before deploying a `ZkReferee`, `preflight.mjs` in its `RISC Zero verifier` row (with `--check-solvent`, on the newest generation's `ZkReferee`), `season.mjs open` before opening a season, and `season.mjs status` for each zk generation, failing when a season that is not closed sits on a stop that fails it. The superseded 3.1 verifier, selector `0x8b38038c`, whose stops RISC Zero paused and for which no published crate proves, is never pinned.
  - `scripts/contracts/verify-proof.mjs` and its test, moved from M5.9's PR: an `eth_call` of `verifyRun` on the newest generation's `ZkReferee`.
  - `scripts/contracts/season.test.mjs` asserts testnet-0's referee against the generation that holds testnet-0, not the newest one.
  - Generation 2 on Arbitrum Sepolia: `docs/DEPLOYMENT.md` §2's preflight, deployment, Sourcify verification and solvency check, after the fork rehearsal. It opens no season: M5.6 opens testnet-1 on it.
  - Docs: a "RISC Zero 3.1.0" section in `docs/VERIFICATION.md`; `docs/DEPLOYMENT.md` (the current backend, §1, §2 step 1, §4, and a §8 for generation 2); `docs/ECONOMY.md`'s verification-gas and zk-prover-trust rows; `referee/zk/README.md`; `deployments/README.md`'s backend row; `docs/SEASON_RUNBOOK.md` §1; README §13 D2; this plan (§3.2, §10, §12, §13 round F4, §14).
- **Done when:**
  - a cold `--locked` build at the fixed path prints the image id that every new fixture and run 1's 3.1.0 proof carry;
  - `ci.yml` is green on the PR's final head (`zk-exec` included), and `zk-prove.yml`'s pull-request run is green on the head that commits the fixtures, each job's log showing `verified: yes`, the image id, a 260-byte seal and selector `0xe71e6620`;
  - `forge test` verifies the four new fixtures against `v3.1.0`'s verifier, and each fixture's public values equal the 3.0 fixture's;
  - `node --test scripts/contracts/` passes, with run 1's 3.1.0 proof having the public values of `run-1.proof.json`;
  - before the deployment, each new seal verifies through the live stop `0xA1DC…bA29` (`eth_call`), the fork rehearsal settles `challengeRun` through the forked stop, and the preflight on Arbitrum Sepolia reads `ready: yes`;
  - generation 2 is the newest generation of `deployments/arbitrum-sepolia.json`, and generation 1 is unchanged. Its `ZkReferee` reads `verifier()` `0xA1DC…bA29`, `imageId()` the build's, `rulesVersion()` 2; that stop reads `paused()` false and `verifier()` `0x8c91…aB3b`, whose `SELECTOR()` is `0xe71e6620`. Its four sources are verified on Sourcify, and `preflight.mjs --check-solvent` reads `ready: yes`;
  - `verify-proof.mjs` accepts run 1's 3.1.0 proof through generation 2 with run score 20310, and the 3.0 proof of record reverts there with `SelectorMismatch(0x73c457ba, 0xe71e6620)`;
  - `season.mjs status --network arbitrum-sepolia` prints each zk generation's stop and passes.
- **Verify with:**
  - at `/home/runner/work/jiro-ikusu/jiro-ikusu`, with `RISC0_DEV_MODE` unset: `RISC0_BUILD_LOCKED=1 cargo build --release --locked --manifest-path referee/zk/Cargo.toml -p zk-host`, `zk-host image-id`, `zk-host execute vectors/`
  - `forge test --match-contract 'ZkVerify|ZkReferee' --gas-report`, then `forge test`; `node --test scripts/contracts/`
  - `node scripts/contracts/fork-rehearsal.mjs`; `node scripts/contracts/preflight.mjs --network arbitrum-sepolia --backend zk`
  - Arbitrum Sepolia: `node scripts/contracts/verify-proof.mjs --network arbitrum-sepolia --proof seasons/testnet-0/runs/run-1.risc0-3.1.proof.json --run seasons/testnet-0/runs/run-1.json --season seasons/testnet-0.json`, `node scripts/contracts/preflight.mjs --network arbitrum-sepolia --check-solvent` and `node scripts/contracts/season.mjs status --network arbitrum-sepolia`
- **Skills:** `onchain-referee`, `security`, `addresses`, `ship`; tiers `zk`, `contracts`. **README:** §7.3, §13 D2. **Needs user:** approve deploying generation 2 (round F4).

#### M5.11 Proving-cycle cap: design

- **Goal:** a bound on the proving cycles of any legal run, chosen before testnet-1 opens, so that no run costs far more to prove than its fee and the grace always fits every player's best run.
- **Why:** filed on 2026-11-27. M5.9's benchmark prices a run's proof at 7.3 s + 2.15 s per segment of 2^20 cycles on a rented RTX 4090. Its extrapolated cost-maximising legal run, about 2.9 billion cycles, takes about 99 min and 1.47 USD to prove, against a 0.085 USD fee: 14 such runs fill a 48 h grace. At the proposed cap of 150 million cycles a run takes 5.3 min and 0.08 USD, and the grace holds 269 runs. The owner agreed on 2026-11-27 to design the cap before testnet-1, and to ship it in one rules version with the fast cut always on (M5.12).
- **Deliverables:** a decision PR, no code:
  - the worst case: the proving cycles of the costliest legal level of each of the 16 levels, measured with the core's executor on inputs built to maximise them, replacing the 2.9 billion extrapolation;
  - the mechanism, with its cost and fairness:
    - a work budget in the core: a level ends once its cycles, or a deterministic proxy the core counts such as cells filled, reach the budget, as the time limit ends it; a rules change, in M5.12;
    - a bound on the level set, checked when a season opens: every level's worst case times six stays under the cap; no rules change, if the worst case can be bounded;
    - not settling runs above the cap is ruled out: it would strand honest runs;
  - the cap's value, and testnet-1's grace from it: 12 h, 24 h or 48 h, with the runs each holds on one card;
  - the README §4, §5, §7 or §8 text M5.12 implements.
- **Done when:** the PR states the measured worst case per level, the mechanism, the value and the grace, with the README text to implement, and the owner merges it.
- **Verify with:** `zk-host execute` on the worst-case inputs, with their cycle counts in the PR.
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §4, §5, §8.4. **Needs user:** approve the mechanism and the value by merging (round F5).

#### M5.12 Rules version 3: the cycle cap, the fast cut always on, and no shield

- **Goal:** testnet-1 opens on rules version 3: M5.11's cycle cap, the fast cut always on while cutting, and the shield (B) removed.
- **Why:** filed on 2026-11-27. The owner chose the fast cut always on, keeping the commit (X) for now, in one rules version with the cap (owner, 2026-11-27: "fast cut always on, keep X, bundle with the cap"). This supersedes the 2026-11-10 deferral of the slow-cut question to testnet-1's data (`TODO.md`). On the playtest of the first draft, the owner also removed the shield, in the same rules version (owner, 2026-11-27: "let's remove the shield and simplify the game play, less button to press is better"), and chose to accept rules version 3's difficulty curve, re-centring each level's band on its measured clear rate and retuning only the levels that break the curve's order. Generation 2's `ZkReferee` pins rules version 2 and its image id, so rules version 3 needs generation 3, which M5.17 deploys with the v1 payout's contracts.
- **Deliverables:**
  - the core: while cutting, the player always takes two sub-steps, as with A held before ([README §4.5](README.md#45-player)), except where PIN-04 stops the second; the shield, its charge, its slow movement and `press_tick` removed (D6); the A and B bits of [README §6.1](README.md#61-input-mask)'s input mask ignored, so the journal format stays v1; M5.11's cap; the state hash v2; `RULES_VERSION` 3;
  - README §2 (the controls table: A and B removed), §4.3, §4.5, §4.9, §6.1, §6.3 and §6.4, §13 D6 and D8, and the text M5.11 approved;
  - `vectors/` regenerated, with the moved outcomes explained; the playtest bots without A and B; the playtest, its report and `levels/README.md`; `levels/targets.json`'s bands re-centred on the measured rates, and the levels that break the curve's order retuned; a new calibration file, `calibration-2.json`, since `testnet-0` opened with `calibration-1.json` (`CLAUDE.md`'s sync table); `seasons/testnet-1.json` at rules version 3, on `calibration-2.json`, with a 24 h grace;
  - the web client: no A or B binding, the touch controls with X alone, no shield in the HUD, end reason 5, `docs/PHONE.md`; Training's bests restart, being kept per rules version;
  - the zk guest rebuilt: a new image id. The fixtures of `contracts/test/fixtures/zk-proofs.json` stay on rules version 2, with the vectors they prove frozen beside them, and are proven again after twin bosses (owner, 2026-11-27);
- **Done when:**
  - `cargo test` and the parity checks pass on rules version 3, and `vectors/` replays on the core, the wasm build and the zk guest;
  - `playtest --check levels/targets.json` passes, or the PR presents the moved clear rates for the owner's decision;
  - `ci.yml` is green on the PR's final head.
- **Verify with:** M5.10's commands, plus `jiro-tools playtest --check levels/targets.json` and `calibrate --check`.
- **Skills:** `deterministic-core`, `journal-codec`, `parity-testing`, `onchain-referee`. **README:** §2, §4, §6.1, §6.3, §13 D8. **Needs user:** none; the moved clear rates, if `playtest --check` fails.

#### M5.13 Settlement cost: hashes-only settlement, proof aggregation and a prover bounty; design

- **Goal:** before mainnet, a settled best run costs a fraction of today's gas, and any third party can prove and settle best runs for a fee, so that settlement no longer depends on the operator.
- **Why:** filed on 2026-11-27, scheduled after testnet-1 (owner, 2026-11-27). M5.9's benchmark made proving cheap, 0.01 to 0.08 USD a run on a rented GPU, so settlement gas now weighs as much: 530,256 gas for testnet-0's run 1 and about 1,000,000 for a whole bot run's longer journals ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#proving-on-a-gpu)). Two savings are known:
  - **Hashes only.** `ZkReferee` receives the six levels and journals only to hash them: the proof's public values already carry each `levelId` and `journalHash` ([`referee/zk/README.md`](referee/zk/README.md#public-values)), and `Challenge` rebuilds the commitment from the journal hashes. A zk settlement could send six level ids, six journal hashes and the proof, about 400 bytes besides the proof, instead of 1 to 49 KB.
  - **Aggregation.** One Groth16 proof per batch through RISC Zero's set verifier: about 278,653 gas per batch plus about 8,400 per run, against 227,591 per run proof ([`docs/VERIFICATION.md`](docs/VERIFICATION.md#season-aggregation)).
  - **The owner's proposal** (2026-11-27): the journals that `commitRun` already publishes in calldata (P5) are a public queue of runs waiting for a proof; once the economics make sense, any third party collects them, proves a batch, settles it, and collects a fee. The verification review sketched a related escrow, `ProofBounty`, with the payee in the zk public values ([`docs/verification-review/notes/escrow/spec.md`](docs/verification-review/notes/escrow/spec.md)); it is funded by bounties that players or sponsors post per run, where the owner's proposal pays from the protocol.
  - **Two complementary rails** (owner, 2026-11-27): the onchain bounty pays any prover from the protocol, with no trust, for best runs at the season's close; [x402](https://docs.x402.org/introduction), HTTP 402 payments in a token such as USDC (EIP-3009), is the offchain rail for "buy this proof now", paid by whoever wants it: the operator buying proofs on demand instead of renting a card, a player who wants their run settled at once, or the operator's own GPU selling proofs later.
- **Deliverables:** a decision PR; any prototype stays on an unmerged branch:
  - **hashes-only zk settlement:** the entry point, its interface beside the Stylus referee's, which needs the bytes, and the gas before and after on the committed fixtures. Since M5.15, `Challenge` reads each game's ticket from the target at offset 470 of the submitted level bytes (README §8.4), so a settlement without the bytes needs the target another way: in the proof's public values, which is a guest change and a new image id, or from `Season`, which could store each level's target at `open`;
  - **the aggregated batch:** the set verifier and its emergency stop, the batch step on the GPU and its time, and the gas per batch and per run;
  - **the prover fee:** who funds it (the rake, the pot, the player or a sponsor), its amount, which runs earn it (every scoring run of the v1 payout, M5.15, once settled, each at most once), the operator's cap of 80 % of each run's rake (owner, 2026-11-27) and the player's bounty above it, when it is paid, whether the payee is bound into the proven claim (a guest change, so a new image id) against copied submissions, the operator as the prover of last resort, and the grace third-party provers need;
  - **the x402 proof endpoint:** its request (a committed run's id, so that every job was paid for by a run fee), how a proof of 35 s to several minutes is delivered when x402 defines no asynchronous job and its facilitator calls time out after 90 s by default (payment on fetch once the proof is ready, or upfront for a job id), the token and price, the facilitator on Arbitrum (x402.org's public one serves only Base Sepolia among EVM testnets; self-facilitation is documented), and how `settle.mjs` buys proofs through it;
  - **optionally,** delta-encoded journal ticks, a journal format v2, to cut `commitRun`'s calldata, with its saving;
  - the README §7 and §8 text, the contract changes and the new generation it implies, and the follow-up implementation items.
- **Done when:** the PR presents the gas per settled run before and after, measured with `forge test --gas-report`, the fee's rules and economics, the x402 endpoint's flow, and the README text, and the owner merges it.
- **Verify with:** `forge test --gas-report` on the prototype branch; `zk-host` for the batch step.
- **Skills:** `onchain-referee`, `security`, `gas`, `concepts`. **README:** §7.2, §7.3, §7.5, §8. **Needs user:** approve the design by merging (round G4).

#### M5.14 The v1 payout: README and docs

- **Goal:** the README states the v1 payout that testnet-1 plays under, as the owner chose it on 2026-11-27.
- **Why:** filed on 2026-11-27. The owner followed the nine recommendations of the reward and anti-bot research of 2026-11-25 (owner, 2026-11-27: "Let's follow all your recommendations for the 9 items"), and chose to ship them in generation 3, before testnet-1:
  1. **Payout:** one season pot; every paid game earns its ticket, w = min(claim, target) / target, or 0 when the lives ran out; the pot is shared by the bot-neutral pot at close: prize per game = f × [(1 − r) + s × (w − w̄)], with s = min((1 − r) / w̄, r / (1 − w̄)), where f is the fee per game, r the rake and w̄ the season's average ticket. No game earns more than its fee. This replaces D10's best run per player, pro rata by score, and its qualification (`minClears`);
  2. **paid levels:** copies of the 16 levels with 3 more lives and a target of 5,000 bp, tuned toward a measured people's average ticket of 0.80 to 0.85; the 16 levels stay as they are for Training and records;
  3. **weights:** equal;
  4. **rake:** 20 % (`rakeBp` 2,000, the README's maximum);
  5. **fee:** in ETH, about 0.05 USD a game, 0.30 USD a run, set at each open;
  6. **proof costs:** the operator spends at most 80 % of each run's rake on proving and settling it, retries and fees included; a costlier run is proven when someone posts a bounty (M5.13). On testnet-1 the operator settles every scoring run whatever it costs;
  7. **retiring levels:** between seasons, decided by a person from replays; a level is replaced, never removed, and at most one new level comes each season;
  8. **house bot:** only in unpaid seasons, from a published address;
  9. **no gas refund** from the pot in v1.
- **Deliverables:** README §7.3, §7.4, §8.2 and §8.4, §13 D10 and the decision rows above, with the formula, worked examples and the reasons (the bot edge ρ, the house condition); `docs/ECONOMY.md`: the threat table (Sybil wallets, paid re-rolls, proof-cost drain, steering level statistics) and the derived numbers at ETH 1,700 USD and 0.02 gwei; `docs/SEASON_RUNBOOK.md`: settling every scoring run, the cost cap, and the review of levels between seasons.
- **Done when:** the README, `docs/ECONOMY.md` and `docs/SEASON_RUNBOOK.md` state the nine decisions, `scripts/check-rule-tags.sh` and `scripts/check-drift.sh` pass, and the PR lists every README edit with its reason.
- **Verify with:** `bash scripts/check-rule-tags.sh`; `bash scripts/check-drift.sh .`
- **Skills:** `onchain-referee`, `concepts`. **README:** §7.3, §7.4, §8.2, §8.4, §13. **Needs user:** none: the owner's decisions of 2026-11-27.

#### M5.15 The v1 payout in the contracts: capped tickets and the bot-neutral pot

- **Goal:** `Season` and `Challenge` pay M5.14's v1 payout, so that generation 3 runs it.
- **Why:** filed on 2026-11-27, from M5.14's decisions 1 and 6.
- **Deliverables:**
  - `Challenge`: each settled level's ticket from its Outcome, capped, 0 when the lives ran out; every settled run adds its games' tickets to its player and to the season;
  - `Season`: per-player tickets and games, the close math of the bot-neutral pot in integers, claims of each player's prizes, no rollover into the pot, the rake at close, `isSolvent` kept; D10's best-run ranking and `minClears` removed;
  - Foundry tests: Σ claims ≤ pot, no game paid more than its fee, the worked examples of M5.14, rounding dust of at most the number of claimants, and fuzzing over tickets and games; `contracts/abi/` regenerated; `docs/ECONOMY.md`'s threat rows tied to their tests;
  - `web/`: the season pages and claims show tickets and prizes; `web/scripts/settle.mjs` settles every scoring run, cheapest first, not each player's best; `scripts/contracts/` (`season.mjs`, `e2e.mjs`, `localnet.mjs`) follow.
- **Done when:** `forge test` passes with the new tests; `node --test scripts/contracts/` and the web tests pass; `localnet.mjs --check` and `e2e.mjs --network local` settle, close and claim under the v1 payout.
- **Verify with:** `cd contracts && forge test`; `node --test scripts/contracts/*.test.mjs`; `node scripts/contracts/e2e.mjs --network local`.
- **Skills:** `onchain-referee`, `security`, `testing`. **README:** §8.4. **Needs user:** none.

#### M5.16 Paid levels and testnet-1's v1 season file

- **Goal:** the paid level set and the season file testnet-1 opens with.
- **Why:** filed on 2026-11-27, from M5.14's decisions 2 to 5, measured on the rules testnet-1 opens with (M5.12, then the twin bosses of M5.18, M5.20 and M5.19), since they change play.
- **Deliverables:**
  - 16 paid copies of the levels, each with 3 more lives and a target of 5,000 bp, built by the level tool, valid, with their ids, in `levels/` beside the 16 levels and in `levels/README.md`;
  - the playtest on the paid set: the bot edge ρ for the reference mix and with 20 % and 40 % novices, the clear rates, the ticks per run and the proving cycles per run, in `reports/`;
  - `seasons/testnet-1.json`: the paid level ids, equal weights, `rakeBp` 2,000, a fee of about 0.30 USD a run in ETH at the open's price, rules version 5, and no `minClears`;
  - the web client: Challenge plays the paid copies, and Training keeps the 16 levels.
- **Done when:** the level tool validates the 16 paid copies, the playtest report shows ρ for the three populations, and `season.mjs open`'s checks pass on the season file against a local chain.
- **Verify with:** `jiro-tools level validate levels/paid/*.bin` (or the set's path); `jiro-tools playtest`; `node scripts/contracts/localnet.mjs --check`.
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §5, §8.4. **Needs user:** none.

#### M5.17 Generation 3 on Arbitrum Sepolia

- **Goal:** generation 3 on Arbitrum Sepolia: the `ZkReferee` of the rules testnet-1 opens with (rules version 5, after M5.20) and the v1 payout's `Season` and `Challenge`, the generation testnet-1 opens on.
- **Why:** filed on 2026-11-27, split out of M5.12 when the v1 payout joined generation 3.
- **Deliverables:** the four proofs of `contracts/test/fixtures/zk-proofs.json` proven again on the final guest, as M5.10 did (`level` and `run` from a `zk-prove.yml` run, `worstCase` from a dispatch at `segment_po2=20`, `challengeRun` in the container), which M5.12, M5.18 and M5.20 leave for this item so that they are proven once; then `docs/DEPLOYMENT.md` §2's preflight, fork rehearsal, deployment, Sourcify verification and solvency check, as M5.10 deployed generation 2, after round F6; the record in `deployments/arbitrum-sepolia.json` and a `docs/DEPLOYMENT.md` section; it opens no season: M5.6 opens testnet-1.
- **Done when:** generation 3 is the newest generation of `deployments/arbitrum-sepolia.json`, earlier generations unchanged; its `ZkReferee` reads the final `rulesVersion()`, the build's image id and the 3.1 stop; its four sources are verified on Sourcify; `preflight.mjs --check-solvent` reads `ready: yes`; and `season.mjs status --network arbitrum-sepolia` passes.
- **Verify with:** M5.10's commands.
- **Skills:** `onchain-referee`, `security`, `ship`. **README:** none. **Needs user:** approve deploying generation 3 (round F6).

#### M5.18 Twin bosses: rules version 4 and level format v2

- **Goal:** a level can have two bosses, so that testnet-1 opens with twin-boss levels.
- **Why:** filed on 2026-11-27. The owner chose twin bosses before testnet-1, despite the delay: the catalogue's "Twin bosses and the dividing wall" ([`docs/genre/ideas/level-structure-and-progression.md`](docs/genre/ideas/level-structure-and-progression.md#twin-bosses-and-the-dividing-wall), the best-scored idea), with the bosses bouncing off each other as off a wall (owner, 2026-11-27: "just make them rebound as if they hit a wall"), on levels 10, 13, 15 and 16 (M5.19).
- **The rules, as decided:**
  - **Level format v2:** a boss count (1 or 2) and, for the second boss, its size B (2 to 8), spawn rectangle and move period; v2 still decodes the 472-byte v1, so single-boss level ids survive if the PR can keep them, or the PR explains why not. A new validity rule: the two spawn rectangles' possible start bodies are always disjoint.
  - **Seed:** the second boss's start, direction and deflection key from seed material unused today (the catalogue's sketches name byte 4 bits 2 and 3 and bytes 21 to 28, or 9 to 16; the PR allocates them in README §6.4 once, for every later proposal), so D14 holds per boss.
  - **Movement:** at step 4, boss 0 moves, then boss 1, each by R4.6-6 and R4.6-7 with its own key. Each boss's edge test (R4.6-3) treats the other boss's body as a wall: it bounces, with no hit; boss 0 tests boss 1's body before boss 1 moves, and boss 1 tests boss 0's new body, one axis at a time, so the bodies never overlap. A boss blocked on both axes reverses both and holds still for that move. Either boss bumping the trail is a hit, and stepping onto either body is a hit.
  - **Capture and the dividing wall:** fill from boss 0's body (R4.8-2); if boss 1's top-left cell is then not `BOSS_ZONE`, the bosses are separated: the level ends at step 3 as cleared, with `claimBp` raised to at least the target; otherwise the pass runs as today. Separation ends the level at once, so the field never stays in two regions, and D7's coverage argument (PIN-14) holds.
  - **The work budget** (M5.11) counts both fills; M5.11's per-capture constant and bound are re-measured with two bosses, and the cap restated if it moves.
- **Deliverables:** the core and README §4, §5, §6 (format v2, seed bytes, state hash v3 with the second boss), §13 D9 and D14's divergence argument restated for two bodies that deflect each other, with M1.5's property test extended to the pair; `RULES_VERSION` 4; `vectors/` with twin-boss vectors (a bounce, a pinned boss, a separation clear, a capture that does not separate) and regenerated `vectors/format/`; the playtest bots and their reach tests for two bosses, and a split-seeking test policy for M5.19's measurements; the web renderer and the level editor for two bosses; `zk-host execute vectors/` on the rebuilt guest, whose fixtures M5.17 proves again.
- **Done when:** `cargo test`, the parity checks and difffuzz pass on rules version 4; `vectors/` replays on the core, the wasm build and the zk guest; every single-boss level plays as on rules version 3 (its vectors' outcomes unchanged apart from the rules version in the header); `ci.yml` is green.
- **Verify with:** `cargo test`; `zk-host execute vectors/`; `bash scripts/check-rules-version.sh`; the web tests.
- **Skills:** `deterministic-core`, `journal-codec`, `parity-testing`. **README:** §4, §5, §6, §13 D9 and D14. **Needs user:** none: the owner's decisions of 2026-11-27.

#### M5.19 Twin-boss levels 10, 13, 15 and 16

- **Goal:** levels 10, 13, 15 and 16 become twin-boss levels, gate layouts in which a central barrier with doors wider than a boss lets a player separate the bosses (owner, 2026-11-27).
- **Why:** filed on 2026-11-27, with M5.18. It is measured on rules version 5 (M5.20), so a level's clears by separation count only once the claim has reached half the target.
- **Deliverables:** the four levels redesigned in `levels/src/` per [`docs/genre/level-design-guide.md`](docs/genre/level-design-guide.md) §2.4, keeping their place in the difficulty curve; `levels/*.bin`, `levels/README.md`; the playtest with the reference mix and the split-seeking policy (how often each clears by area and by separation), its report and `playtest --check`; `calibrate --check`; the worst-case proving cycles of the four levels against M5.11's cap; the bot-advantage figures for the four levels.
- **Done when:** the level tool validates the four levels, `playtest --check levels/targets.json` passes, their worst case stays under the cap, and the owner approved them on the preview.
- **Verify with:** `jiro-tools level validate levels/*.bin`; `jiro-tools playtest --check levels/targets.json`; `zk-host execute` on their worst-case inputs.
- **Skills:** `deterministic-core`, `parity-testing`. **README:** §5. **Needs user:** play the four levels on the PR preview and approve them (round F7).

#### M5.20 Rules version 5: separation clears only at half the target

- **Goal:** separating the twin bosses clears the level only once the player has claimed half the target, so that a blind opening cut no longer clears a twin-boss level.
- **Why:** filed on 2026-11-27. The owner played the twin-boss levels and saw a straight blind cut split the bosses and clear level 16 in 4.4 s. Over 1,000 seeds, a fixed straight cut splits the bosses on 22 % to 57 % of seeds on every layout tried, the open field included, so no layout prevents it. The owner chose (2026-11-27): "separation clears only once you've claimed enough", so that separation is a finisher, not an opener.
- **The rules, as decided:**
  - **The floor:** half the level's target, target / 2 in integers; a fixed rule, with no level knob and no level format change.
  - **Capture:** the fills of R4.8-2 to R4.8-5 are unchanged: a region holding either boss stays open, and a separating capture takes its trail and the regions with no boss in them.
  - **Clear:** after a capture, if the bosses are separated and `claim_bp` is at the floor or above, the level clears at step 3 with `claimBp` max(claim_bp, target), as in rules version 4; under the floor a separation has no effect of its own. Walls only grow, so the bosses stay apart, and the first later capture that reaches the floor clears the same way. Each capture derives the separation from its own fills, so the state hash needs no new field.
  - **The bounce** between the bosses (M5.18) stays.
- **Deliverables:** the core and README §4.4, §4.8 [R4.8-6] and its rationale, §4.10, §4.11, §6.4, §7.3 and §13 D7 and D9, with the check of D7's coverage argument (PIN-14) now that the field can stay in two regions; `RULES_VERSION` 5; `vectors/` regenerated, with a separation under the floor that does not clear and a later capture that reaches the floor and clears with the bosses apart; the playtest, `levels/README.md` and `calibration-2.json` regenerated in place; `testnet-1.json` on rules version 5; the image id of rules version 5 where the image id of rules version 4 was pinned; the proving cycles of both fills on every capture after a separation, against M5.11's bound.
- **Done when:** `cargo test`, `check-rules-version.sh`, `check-rule-tags.sh` and the web tests pass on rules version 5; `vectors/` replays on the core, the wasm build and the zk guest; every single-boss level plays as on rules version 4 (its vectors' outcomes unchanged apart from the rules version); `ci.yml` is green.
- **Verify with:** `cargo test`; `zk-host execute vectors/`; `bash scripts/check-rules-version.sh`; the web tests.
- **Skills:** `deterministic-core`, `journal-codec`, `parity-testing`. **README:** §4, §6.4, §7.3, §13 D7 and D9. **Needs user:** none: the owner's decision of 2026-11-27.

#### M5.21 About page

- **Goal:** the site explains the game and the rules a season pays by, in plain words, to the testers recruited for testnet-1.
- **Why:** filed on 2026-11-29. The owner, before testnet-1's open: "while we wait for Monday opening let s make an about section in the website that explains the game concept and rules we apply for payouts etc", then "it s worth mentioning our zk proof system too".
- **Deliverables:**
  - `web/about.html` and `web/src/pages/about.ts`, in `vite.config.ts`'s pages and in the header bar's nav of every page: the game, twin bosses and the separation floor of rules version 5 included; Training and Challenge; a Challenge run and its tickets; the v1 payout; settlement and fairness, the house bot included; the zk proof, in its own section; the season schedule; and that this is a testnet;
  - no number in the prose that a file owns unless a test checks it against that file (`web/test/about.test.ts`); the season's terms read from the chain, or, before the first season opens, from the season file that awaits its open, and the season's `ZkReferee` with the image id, rules version and verifier it pins;
  - the ロ mark before section h2 headings (`docs/STYLE_GUIDE.md` §8), and the nav in the style guide and `web/README.md`.
- **Done when:** the web typecheck, lint, tests and build pass; the page's unit tests check every number of its prose against its owner; a Playwright test follows the About link from Training and sees the page read its season and its referee; the page renders without horizontal scroll at desktop and phone widths.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`.
- **Skills:** `frontend-ux`. **README:** none; the page restates §1, §2 and §4 to §8. **Needs user:** none.

#### M5.22 Challenge as the landing page

- **Goal:** the site lands on the Challenge page once testnet-1 has opened.
- **Why:** filed on 2026-11-29. The owner: "the default landing should be challenge rather than training when the season starts".
- **Deliverables:**
  - a static swap, with no redirect at runtime: the root, `web/index.html`, becomes the Challenge page and keeps the landing's title, description and social meta; Training moves to `web/training.html`, with its own title and description, and keeps `web/src/pages/training.ts` and its "no network call";
  - the header bar's nav on every page with Challenge first, the wordmark linking to `/`; `vite.config.ts`'s pages; the links to Training in the pages, the editor's Play and the tests;
  - the Challenge page's intro pointing newcomers to Training and About, as it reads before a season opens;
  - `web/public/challenge.html`, the old URL, forwarding to `/` with its query and hash;
  - `docs/TESTNET.md`, `web/README.md`, `docs/STYLE_GUIDE.md` §8 and §16, and the Training URLs of `docs/PHONE.md`.
- **Done when:** the web typecheck, lint, tests and build pass; `preview-files.mjs absent` passes on the production build, and the brand check; the Playwright suite passes on chromium and chromium-phone, with a test that the root marks Challenge current and links to Training and About, and that `/challenge.html?network=…` lands on `/?network=…`; the root renders without horizontal scroll at 1280 and 390 px.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node web/scripts/preview-files.mjs absent`; `node brand/build.mjs --check`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`.
- **Skills:** `frontend-ux`. **README:** none. **Needs user:** merge right after testnet-1 opens (Mon 30 Nov 2026, 18:00 UTC), so the landing switches with the season.

#### M5.23 Feedback form

- **Goal:** testers send feedback from the site, mailed to the owner's inbox, beside GitHub issues.
- **Why:** filed on 2026-11-29. The owner asked for a simple feedback form on the website whose submissions are emailed to a spare inbox of theirs, during the testnet seasons.
- **Deliverables:**
  - `web/feedback.html` and `web/src/pages/feedback.ts`, in `vite.config.ts`'s pages and in the header bar's nav of every page: a message, an optional contact, and the page, season and run as hidden fields (owner, 2026-11-30: "we don't need the fields Page Season Run id"), filled in from the Challenge and Season pages' Feedback link (`linkFeedback`) or the referring page; it checks the fields with the server's rules before it posts, and shows the server's error;
  - `web/feedback/`: the checks (`form.ts`: length caps, plain text, no control characters, no HTML, no unknown field, a honeypot) and the Worker (`handler.ts`, `worker.ts`, `wrangler.toml`) on the route `jiro-ikusu.win/api/feedback`: POST from the site's origin only, a per-address rate limit, a plain-text email with fixed headers from `feedback@jiro-ikusu.win` through Email Routing's `send_email` binding to the inbox of the `FEEDBACK_TO` secret, which no file, log of CI or answer names; Pages Functions cannot bind `send_email`, so it is a Worker;
  - `scripts/deploy/deploy.sh` deploys the Worker on pushes to `main`, and `pages.yml`'s deploy job checks out `web/feedback/`;
  - links from the About page and `docs/TESTNET.md` §5; the nav in `docs/STYLE_GUIDE.md` §8 and `web/README.md`; the token's scopes in §1.3.
- **Done when:** the web typecheck, lint, tests and build pass, `preview-files.mjs` and the brand check too; unit tests cover the checks and the handler with the binding stubbed, and that no answer or header carries the inbox; a Playwright test sends the form with `/api/feedback` stubbed and sees its success and its error, on chromium and chromium-phone; `wrangler deploy --dry-run` bundles the Worker with its bindings; the page renders without horizontal scroll at 1280 and 390 px; **(user)** a message sent from `jiro-ikusu.win/feedback.html` after the merge reaches the inbox.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node web/scripts/preview-files.mjs absent`; `node brand/build.mjs --check`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `scripts/deploy/node_modules/.bin/wrangler deploy --config web/feedback/wrangler.toml --dry-run`.
- **Skills:** `frontend-ux`. **README:** none. **Needs user:** in the Cloudflare dashboard, before the merge: enable Email Routing on `jiro-ikusu.win`, add and verify the inbox as a destination address, and add Workers Scripts Edit and Workers Routes Edit (on the zone) to the deploy token; after the first deploy on `main`, set the `FEEDBACK_TO` secret on the `jiro-ikusu-feedback` Worker. The steps are in the PR body.

#### M5.24 Rules version 6: no commit (X)

- **Goal:** the commit control X is removed from the game: a level ends only when it is cleared, at its time limit or work budget, or when its last life is lost, which still scores zero (D5).
- **Why:** filed on 2026-11-29. `TODO.md`'s entry "The commit (X)" recorded the owner's doubt of 2026-11-27 ("I don't see the use case for X right now, I have never used it myself, particularly if bots rely on it more than human we should cut it"); the reference mix's committer banked with X on 7 % to 49 % of levels. Asked to choose between removing X and keeping the claim when the last life is lost, and removing X and keeping the zero, the owner answered: "Remove X and keep the zero". It was first prepared for testnet-2; the owner then moved it to testnet-1 (2026-11-29: "do it for testnet-1"), which had not opened, so it lands before M5.6's open.
- **The rules, as decided:**
  - **No commit step:** step 2 of R4.4-5 is gone, with R4.4-7, R4.10-2 and PIN-07; the other steps keep their numbers, and `endReason` 1, Committed, is never returned again.
  - **Bit 6** of the input mask joins bits 4 and 5 as unused and ignored: the decoder accepts it, so the journal format stays v1 and `vectors/format/` changes only by the rules version in its headers (README §6.1, as rules version 3 did for A and B).
  - **Closing a level** (README §7.2): a level the client will not play on gets mask 0 at tick c when a control is still held, then plays on, standing still, until it ends.
- **Deliverables:** the core, `RULES_VERSION` 6, README §2, §4.4, §4.10, §6.1, §6.3, §7.2, §7.3, §8.4 and §13 D5 and D8; `vectors/` regenerated; the committer without its X, as the hedger, and the reference mix's decision with its evidence; `levels/targets.json` reset to the mix's measured clear rates, and the floor no longer checked against the median (owner, 2026-11-29: "Keep the zero, and reset the difficulty targets to version 6's measurements"); the playtest, `levels/README.md` and `calibration-2.json` regenerated in place; `testnet-1.json` on rules version 6; the web client without the X control, the touch COMMIT pad and `xHold`, and the closing rule; `docs/PHONE.md`, `docs/TESTNET.md`, `docs/ECONOMY.md`, `docs/VERIFICATION.md`, the style guide and `TODO.md`; the image id of rules version 6; the gate set's and the paid copies' proving cycles on rules version 6 ([`reports/rules-v6-2026-11-29.md`](reports/rules-v6-2026-11-29.md)). The four proof fixtures stay proofs of rules version 5, frozen in `contracts/test/fixtures/rules-v5/`, until the follow-up below.
- **Follow-up, after merge:** the four proofs of `contracts/test/fixtures/zk-proofs.json` proven again on rules version 6, as M5.17 did; then generation 4 on Arbitrum Sepolia (the `ZkReferee` of rules version 6, with `Season` and `Challenge` as generation 3's) by `docs/DEPLOYMENT.md` §2, after round F8; testnet-1 opens on generation 4.
- **Done when:** `cargo test`, clippy, `check-rules-version.sh`, `check-rule-tags.sh`, `forge test`, the contract scripts' tests and the web tests pass on rules version 6; `vectors/` replays on the core, the wasm build and the zk guest; `ci.yml` is green.
- **Verify with:** `cargo test --workspace`; `zk-host execute vectors/`; `bash scripts/check-rules-version.sh`; `forge test`; the web tests and Playwright.
- **Skills:** `deterministic-core`, `journal-codec`, `parity-testing`, `onchain-referee`. **README:** §2, §4, §6, §7.2, §7.3, §8.4, §13 D5 and D8. **Needs user:** none for the PR: the owner's decision of 2026-11-29. Approve deploying generation 4 once its fixtures are proven (round F8).

#### M5.25 Generation 4 on Arbitrum Sepolia

- **Goal:** generation 4 on Arbitrum Sepolia: the `ZkReferee` of rules version 6 (M5.24, no commit), with the v1 payout's `Season` and `Challenge` as in generation 3, the generation testnet-1 opens on.
- **Why:** filed on 2026-11-29. The owner chose rules version 6 before testnet-1 ("Remove X and keep the zero"), then "do it for testnet-1". Generation 3's `ZkReferee` pins rules version 5 and its image id, so rules version 6 needs generation 4. The owner took that as approval to deploy generation 4 under the gates of generation 3's round F6, and did not object.
- **Deliverables:** as M5.17: the four proofs of `contracts/test/fixtures/zk-proofs.json` proven again on rules version 6's guest (`level` and `run` from a `zk-prove.yml` run, `worstCase` from a dispatch at `segment_po2=20`, `challengeRun` in the container), with the small vectors that replace `commit-at-tick-0` and `commit-during-cut`, and `challengeRun`'s six levels kept whole, since no X closes a level early; `zk-prove.yml`'s defaults and `gpu_bench.py`'s inputs on those vectors; then `docs/DEPLOYMENT.md` §2's preflight, fork rehearsal with `seasons/testnet-1.json` as on `main`, deployment, Sourcify verification and solvency check, once M5.24 has merged; the record in `deployments/arbitrum-sepolia.json`, a `docs/DEPLOYMENT.md` section and "Generation 4's fixtures" in `docs/VERIFICATION.md`; it opens no season: M5.6 opens testnet-1.
- **Done when:** generation 4 is the newest generation of `deployments/arbitrum-sepolia.json`, earlier generations unchanged; its `ZkReferee` reads `rulesVersion()` 6, the build's image id and the 3.1 stop; its four sources are verified on Sourcify; `preflight.mjs --check-solvent` reads `ready: yes`; `verify-proof.mjs --fixture challengeRun` is accepted on it; and `season.mjs status --network arbitrum-sepolia` passes.
- **Verify with:** M5.10's commands.
- **Skills:** `onchain-referee`, `security`, `ship`. **README:** none. **Needs user:** approve deploying generation 4 (round F8; owner, 2026-11-29: "do it for testnet-1").

#### M5.26 Faucet links for an empty wallet

- **Goal:** a tester whose wallet cannot pay one run sees how much a run needs and where to get test ETH, before testnet-1 opens.
- **Why:** filed on 2026-11-29. The owner: "it s faucet access i m worried about. We should link to a few options when the players has 0 on its wallet." Testnet-1's testers are newcomers who may hold no ETH and have no mainnet history.
- **Deliverables:**
  - `web/src/chain/faucets.ts`: Arbitrum Sepolia's faucets, each with its URL, what it requires (a mainnet balance or an account marked) and what it gives, as its own page states it on the date checked, and the link to ask the team;
  - `web/src/chain/funding.ts`: the gas of one run from generation 3's measurements (`startRun`, `revealRun`, a full `commitRun` and their L1 calldata), its cost at the network's gas price with the season's run fee, whether a balance pays it, and the panel's text; only a network with faucets shows the panel, never a mainnet;
  - `web/src/pages/funding.ts` and the Challenge page: the panel under the wallet once the wallet is on Arbitrum Sepolia and cannot pay a run, re-checked by "I've got funds" and on a change of account or network;
  - `docs/TESTNET.md` §1 and `web/README.md` with the same options.
- **Done when:** the web typecheck, lint, tests and build pass, with unit tests of the run's cost, the "can pay a run" check and the panel's text; `preview-files.mjs absent` and the brand check pass; a Playwright test on chromium and chromium-phone connects a stubbed wallet at 0 ETH and sees the panel, with enough for a run and sees none, and after "I've got funds" sees it go; the panel renders without horizontal scroll at 1280 and 390 px.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node web/scripts/preview-files.mjs absent`; `node brand/build.mjs --check`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`.
- **Skills:** `frontend-ux`. **README:** none. **Needs user:** none.

#### M5.27 RPC load: the operator's RPC and the season's open block

- **Goal:** the operator's scripts read Arbitrum Sepolia through the operator's own provider, within its free tier, and every reader of a season's logs starts at the season's open block instead of searching for it, so that testnet-1's settlement and pages make fewer calls to a rate-limited RPC.
- **Why:** filed on 2026-11-30, the day testnet-1 opens. Everything read Arbitrum Sepolia through its public RPC. Past events are read with `eth_getLogs` in chunks of 10,000 blocks from the season's first block, which `firstBlockAt` found in about 30 `getBlock` calls; at about 4 blocks a second, a 96-hour season is about 1.4 million blocks, and the owner expected rate limits to bite quickly. The owner chose Alchemy's free plan as the provider (2026-11-30); its free tier caps `eth_getLogs` at 10 blocks on Arbitrum. The owner then chose a Cloudflare-hosted indexer for the season's history (M5.28), so the web pages keep the public RPC and this item has no RPC proxy.
- **Deliverables:**
  - **The operator's RPC:** `rpcOf` in `scripts/contracts/deploy.mjs`: the scripts of `scripts/contracts/` and `web/scripts/settle.mjs` read Arbitrum Sepolia through `ARBITRUM_SEPOLIA_RPC_URL` when it is set and not empty, the public RPC otherwise, `--rpc` winning over both; a URL other than the public one is printed only redacted, the fatal error included (`scripts/contracts/redact.mjs`); `season-ops.yml` passes the secret of the same name, except on pull requests;
  - **The split:** `logChunkBlocksOf` in `web/src/chain/logs.ts`, the blocks one `eth_getLogs` call may span on an RPC: 10 on Alchemy's Arbitrum Sepolia endpoint, 10,000 elsewhere. `settle.mjs` sends `eth_getLogs` to the public RPC in calls of 10,000 blocks when its RPC takes fewer, and every other call to its RPC;
  - **The open block:** `season.mjs open` records the block of the `open` transaction in the newest generation's optional `openBlocks` (`deployments/README.md`); the web's deployment record reads it, the season page reads the season's logs from it, and the replay viewer and `settle.mjs` search a run's commit block from it; `firstBlockAt` stays for older seasons, and finds the commit's last block a few blocks on, not by a search of the whole chain;
  - `web/README.md`, `deployments/README.md`, `docs/DEPLOYMENT.md` §1 and `docs/SEASON_RUNBOOK.md` §1 and §3.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of `openBlocks`, `firstBlockAt` from a block, `logChunkBlocksOf` and the log provider; the contract scripts' tests pass, with tests of `rpcOf`, its redaction and `openBlocks`; `ci.yml` is green.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8546 --players 2 --settle --backend zk` on `localnet.mjs --up --backend zk --port 8546`.
- **Skills:** `indexing`. **README:** none. **Needs user:** create an Alchemy key on the free plan (the owner's choice, 2026-11-30) and set the Actions repository secret `ARBITRUM_SEPOLIA_RPC_URL` to `https://arb-sepolia.g.alchemy.com/v2/<key>` (round G5). Without it, the scripts read the public RPC as before.

#### M5.28 The season index: a Cloudflare copy of the season's history, with the chain as the referee

- **Goal:** the season page and the operator's settlement read the season's history from a season index on Cloudflare instead of scanning Arbitrum's logs, while every outcome still comes from the chain.
- **Size:** built, about 2,050 changed lines, just over L's 2,000; its tests are a third of it. It stays one item: the Worker, its readers and its fallback are one trust model, which no half of it would test.
- **Why:** filed on 2026-11-30, the day testnet-1 opens. Every season-page load and every settlement pass scanned the season's logs in chunks of 10,000 blocks through the public RPC, well over 100 calls each over a 14-day season, and Alchemy's free tier caps `eth_getLogs` at 10 blocks. The owner: "yes, go ahead with the indexer, I guess this will be useful for the posttestnet version too", and "redirect the RPC work to a Cloudflare-hosted copy of the season's history (an indexer), with the chain kept as the referee" (README §13 D24). It reverses M5.3's "without an indexer" for history reads; M5.27's operator RPC and open blocks stay for the reads that remain on the chain, and the index starts at the seasons' open blocks.
- **Deliverables:**
  - `web/indexer/`: a Cloudflare Worker, `jiro-ikusu-index`, with a cron step every minute that follows Arbitrum Sepolia from a cursor stored in D1 to 64 blocks behind the head, in `eth_getLogs` calls of 10,000 blocks over the `Season` and `Challenge` of every generation of `deployments/arbitrum-sepolia.json`, from the earliest season's open block: its `openBlocks` (M5.27), or `START_BLOCK` for a season opened before them; it stores `RunStarted`, `RunRevealed`, `RunCommitted`, `RunSettled`, `RunLate`, `SeasonOpened`, `TicketsAdded`, `SeasonClosed` and `Claimed`, the earlier shapes of generations 1 and 2 included, keyed by (txHash, logIndex) and inserted or ignored, and each commit transaction's input; it rewinds when the cursor's block hash changes; the D1 migration; a read-only JSON API under `jiro-ikusu.win/api/index/` (head, a season's totals and players, a player's runs, a run with its commit, a season's commits), readable from any origin, cached 15 s;
  - `web/src/chain/seasonIndex.ts`: the season page's players from the index when its head trails the chain by at most 300 s and its totals of games and tickets equal `Season`'s at its head block, with every tally and prize read from `Season`, and the chain scan otherwise, with the reason under the table; `calldata.ts` takes a commit transaction from the index and keeps its journals only if they match the onchain commitment, reading the chain otherwise; `settle.mjs --from-index`, the chain scan staying the default;
  - `scripts/deploy/deploy.sh` and `pages.yml`: on `main`, the D1 database created if missing, the migrations applied and the Worker deployed; on a pull request, the Worker bundled;
  - `docs/INDEXER.md`, what the index is and is not; `docs/DEPLOYMENT.md` §11, deploying it and rebuilding it from scratch; `docs/SEASON_RUNBOOK.md` §1 and §3, its daily check and its use in settlement; `web/README.md`; README §13 D24.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of the indexer's log decoding, cursor, chunking, reorg rewind, idempotent writes and API handlers on an in-memory stand-in for D1 (`node:sqlite`), and of the page's fallback on a mismatch, a stale index, an unreachable index and an error answer; the contract scripts' tests pass; `pages.yml`'s deploy job bundles the Worker on this PR; `ci.yml` and `pages.yml` are green; **(user)** after the merge, `https://jiro-ikusu.win/api/index/head` answers and trails the chain by about a minute once the backfill is done.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node --test scripts/contracts/*.test.mjs`; `scripts/deploy/node_modules/.bin/wrangler deploy --dry-run --config web/indexer/wrangler.toml --outdir <dir>`; locally, `wrangler dev --test-scheduled` on a local D1 against Arbitrum Sepolia, then `curl /__scheduled` and `/api/index/head`.
- **Skills:** `indexing`, `frontend-ux`. **README:** §13 D24. **Needs user:** give `CLOUDFLARE_API_TOKEN` D1 Edit and Workers Scripts Edit on the account and Workers Routes Edit on the `jiro-ikusu.win` zone before merging (round G6), so that the deploy on `main` creates the database and deploys the Worker; no secret, the public RPC serving the logs.

#### M5.30 Index access

- **Goal:** only the site's pages and the operator's scripts can read the season index, and nobody can exhaust the free plan's 100,000 Worker requests and 5 million D1 rows read a day, while the season page keeps reading it.
- **Why:** filed on 2026-11-30. M5.28's API answered any origin. The owner: "someone will definitely try to hammer our API, make the indexer access private". M5.29 was skipped: a branch already used the number.
- **Deliverables:**
  - `web/indexer/access.ts`: same-origin requests from `https://jiro-ikusu.win` only, by `Origin` and `Sec-Fetch-Site`, others refused with 403 and no CORS header; the operator's `Authorization: Bearer` token, the Worker secret `INDEX_TOKEN`, compared in constant time, operator access off without it; a per-address rate limit with a Workers rate-limiting binding, 429 with `Retry-After`, which the token bypasses; the edge cache (`caches.default`) of every 200, keyed by its path, read after the rate limit and before D1; `wrangler.toml`'s `ALLOWED_ORIGIN` and `[[ratelimits]]`;
  - `web/scripts/settle.mjs --from-index` sends the token from `JIRO_INDEX_TOKEN` (`indexTokenOf` in `scripts/contracts/deploy.mjs`), stops with a message naming it when it is missing, and prints it only redacted (`redact.mjs`);
  - `docs/INDEXER.md`, who may read it, the limits and what they bound, and that `Origin` is no security boundary; `docs/DEPLOYMENT.md` §11, the token and the optional WAF rule; `docs/SEASON_RUNBOOK.md` §1 and §3; `web/README.md`.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of each layer (origin, token, rate limit, cache) on the in-memory D1, and of the season page's fallback on 403 and 429; the contract scripts' tests pass, with tests of `indexTokenOf` and its redaction; `pages.yml`'s deploy job bundles the Worker on this PR; `ci.yml` and `pages.yml` are green; **(user)** after the merge and the secret, the season page still says "Players from the season index", `curl` without the token gets 403, and with it the head.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node --test scripts/contracts/*.test.mjs`; `scripts/deploy/node_modules/.bin/wrangler deploy --dry-run --config web/indexer/wrangler.toml --outdir <dir>`.
- **Skills:** `indexing`. **README:** none. **Needs user:** set the Worker secret `INDEX_TOKEN` and export the same value as `JIRO_INDEX_TOKEN` on the operator's machine; optionally add the WAF rate-limiting rule on `/api/*` (round G7, `docs/DEPLOYMENT.md` §11).

#### M5.31 Paid-run safety: retries, purchase recovery, resume after the season's end

- **Goal:** no paid run is lost to an RPC that fails, a wallet that loses track of a payment, a reload after the season's end, a wallet on another network, a phone with no keyboard, or one click on Stop.
- **Size:** built, about 2,400 changed lines, over L's 2,000: over 1,000 are tests, and about 80 moved from the funding spec into the chain stub that the Challenge spec shares. It stays one item, as filed: its fixes share the run flow's reads, prompts and messages, and R-3 must merge before testnet-1's end.
- **Why:** filed on 2026-11-30, testnet-1 being open and its testers paying for runs. A UX review of the paid run flow reproduced, on a local chain with a stub wallet that rejects, holds or fails each prompt and a page RPC that times out, answers 503 or hangs, failures that lose runs, on the code of #129 and #130, which moved every read to the page's RPC:
  - **R-1:** the reveal's polling, and every other read of the run flow, stops at the first RPC failure, which ethers reports as `CALL_EXCEPTION` "missing revert data" on `eth_call` and `eth_estimateGas`; and the page's provider waits 300 s for a request that hangs;
  - **R-2:** the wallet's `sendTransaction` still reads through the wallet's RPC, so a flaky one reports an error after it broadcast `startRun`, and the page never looks for the run it paid for, which lapses unseen;
  - **R-3, C-11:** Connect awaits the season check before it resumes runs, and the check throws once the season has ended, so a run bought before the end, which the contract still lets reveal and commit (README §7.2), is never resumed after a reload; **R-16:** after a commit, a failing season refresh marks the run failed and offers a Continue that does nothing;
  - **R-4, J-1:** phones in wallet browsers can buy runs they cannot play, Challenge having no touch input (M3.18 is set aside);
  - **R-12:** the wallet's chain is checked once per run, so after a mid-run switch `commitRun` goes to whatever chain the wallet is on;
  - **R-14:** Buy is enabled during the scan for unfinished runs that follows Connect, and a click then fails;
  - **C-2, G-3, R-19:** "End the run and commit it now" ends a paid run in one click, closing the level in play and every later one, which since rules version 6 play on standing still: 12 of the 16 paid levels then run out of lives and score 0, and so do the unplayed ones;
  - **C-1:** the About page and `docs/TESTNET.md` §6 still say that a reload keeps the claim of the level it closes.
- **Deliverables:**
  - **Reads (R-1):** `web/src/chain/retry.ts`: `isRpcFailure`, true for `CALL_EXCEPTION` with no data and no receipt, `SERVER_ERROR`, `TIMEOUT`, `UNKNOWN_ERROR`, a `NETWORK_ERROR` other than a network change, and a fetch with no answer; `readWithRetry`, waiting 0.5, 1 and 2 s, then 4 s, until the step's deadline: the reveal window, `commitRun`'s bound, or 60 s where nothing onchain bounds the step. Every read and gas estimate of the run flow goes through it, `chainTime` and the forfeit checks included, showing "The network is not answering, retrying…"; a revert and a rejected prompt are never retried. `readOnlyProvider` gets an 8-s request timeout and polls receipts every second;
  - **Sends and lost payments (R-2):** `playerRunner` sends with `sendUncheckedTransaction`, its gas estimated on the page's RPC, and follows the hash on that RPC until it shows, so that `wait()` reads it too; a pending purchase in the run store (`{player, season, fee, fromBlock, at}`, the hash once known), in a database of its own; after a failure at Buy other than a rejection or a refusal before the prompt, "Checking whether your payment went through…", the player's `RunStarted` from that block, then "Payment found: run N is yours." and the reveal, or, 64 blocks on, "No payment found: nothing was paid."; on Connect, the purchases a reload left pending, and the player's runs of the season whose reveal lapsed unseen, stored forfeited and named;
  - **The season's end (R-3, R-16):** `newestSeason`: the page shows "Season N ended on Thu 3 Dec, 18:01 UTC. No season accepts runs now." with Buy disabled, and resumes the runs whatever the season; the season refresh after a run never marks it failed;
  - **Phones (R-4):** on `(pointer: coarse)` without `(any-pointer: fine)`, a notice in place of Buy, "Challenge runs need a keyboard for now. Play Training on this device, it has touch controls, or buy runs from a computer.", with a link to Training and "I have a keyboard connected", after which a bound key brings Buy back; `web/src/touch.ts` is untouched;
  - **The network before each prompt (R-12):** `requireNetwork`, the check of `signerOf`, asks the wallet's `eth_chainId` just before the purchase's, the reveal's and the commit's prompts, and on a mismatch sends nothing and says "Switch to Arbitrum Sepolia to commit run N", with the wallet panel's switch;
  - **The scan (R-14):** Buy disabled, reading "Checking for unfinished runs…", until the scan that follows Connect has ended;
  - **Stop (C-2, G-3, R-19):** "End the run early", whose first click turns it for 4 s into "Click again to end run N: the level in play and the levels left play on without you and usually score 0", the game running on, and whose second click within that time ends the run;
  - **Copy (C-1):** the reload's copy in `web/about.html` and `docs/TESTNET.md` §6, and plain messages for every failed step, their raw error under a closed "Technical details";
  - unit tests; `web/e2e/challenge.spec.ts` on a chain stub shared with the funding spec; `web/scripts/challenge-e2e.mjs --reload-after-season-end`, run last in `ci.yml`'s loop; `web/README.md`, `docs/PHONE.md`.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): client UI and reads only. It changes neither `core/` nor `levels/`, the hidden-page policy, its threshold H, the 1,000-ms frame-gap bound, `TRANSITION_MS` nor the deadline math, so it may merge while testnet-1 is open.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of `isRpcFailure` and `readWithRetry`, the runner, the lost payment found or not, the lapsed runs, the network check before each prompt, a run resumed after its season's end and the page's guards; the Playwright suite passes on chromium and chromium-phone; the contract scripts' tests pass; the local-chain e2e passes, `--reload-after-season-end` included; the reviewers' harness shows R-1, R-2, R-3, R-4, R-12 and R-14 failing on `main` and fixed on the branch; `ci.yml` is green; **(user)** merged before testnet-1's end.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`. **README:** none: README §7.2 already lets a run bought before the season's end reveal and commit after it. **Needs user:** merge before testnet-1's end, 2026-12-03 18:01 UTC, so that a run bought before it resumes after it.

#### M5.32 Challenge: a paid run you can follow, and a landing page that explains it

- **Goal:** a player can follow a paid run on one screen, from the purchase to the results, and a visitor understands the Challenge page, with or without a wallet.
- **Size:** L. It changes the Challenge page's markup, script and CSS, the run flow's view (`web/src/run/flow.ts`, presentation hooks in `play.ts`), the plain messages of `failure.ts`, the revert decoding of `contracts.ts`, and adds `web/src/run/text.ts`, `web/src/pages/runView.ts` and `web/src/pages/landing.ts`; over half of it is tests.
- **Why:** filed on 2026-12-01 from a five-lens UX review of the live site (2026-11-30) and the owner's decisions of 2026-12-01, testers paying for runs:
  - **G-1, R-7, V-2:** during a run the HUD, the level line, the deadline and Stop sit about 1,230 px down, under the wallet and season panels, at every laptop size; they never share the screen with the field;
  - **G-2:** a level's end freezes the field and one sentence goes off-screen; **decision 11:** a "Get ready" before level 1;
  - **R-5, G-4:** no countdown where time runs out (the entropy wait, the reveal's read window, the commit), and a developer line, "Deadline: N s of slack left … (commitRun refuses it in N s)";
  - **J-5, C-7, R-8:** nothing explains a run before Buy, and "Buying a run…" is written into the hidden run panel, so the payment prompt shows only a disabled button;
  - **R-6, R-9, R-17:** errors give wei, Unix seconds and section numbers, and put their action in another panel; **decision 10, R-11:** a run already late is committed without asking, and its result reads "-225 s before its deadline";
  - **R-10:** a reload mid-run shows "Not connected." while the run's clock runs;
  - **C-5, G-5, R-15, V-25:** the results give ticks and scores, not tickets;
  - **decision 1, J-2, J-4, C-6, V-5:** the landing page says nothing without a wallet but a red error, shows no season, no game, and does not say it is a testnet; **J-10:** Buy is enabled for a wallet that cannot pay a run; **C-22:** the in-run copy.
- **Deliverables:**
  - **The run view (G-1):** `body.in-run` during a purchase and a run hides the intro, the season card and the wallet, funding and season panels; the run panel comes first in the side column, beside the field on a desktop and above it on a phone, and is scrolled to the top at each level's start;
  - **The field's overlay (G-2, decision 11):** Training's `.end` overlay shows "Get ready" with a 3-2-1 countdown that names level 1, which uses 3 s of the commit slack; a level's end title, "Claim 40.0 % of 50 % · ticket 0.80" or "Your last life was lost, so this level scores 0.", and a whole-second countdown naming the next level, "Level 3 of 6 · 12 · Ring · 3 · 2 · 1", from a presentation hook of `play.ts`: `TRANSITION_MS` stays;
  - **The run clock (R-5, G-4):** one line, redrawn every second on the page's clock, which the run flow sets on chain time (`RunClock`): "Drawing your levels: ~12 s", "Confirm the reveal within 0:52" at the measured block time, "Time to spare 1:44" from `marginOf`, "Confirm the commit within 1:52", red under 30 s, "Late: this run earns no tickets" past an on-time deadline;
  - **Before Buy (J-5, C-7, R-8):** "How a run works" under Buy; "Buy a run · 0.000176 ETH"; the run panel open from the click, with "Step 1 of 3 · Confirm the payment in your wallet…", "Step 2 of 3 · Confirm the reveal (gas only)…" and "Step 3 of 3 · Confirm the commit…";
  - **Plain errors with one action (R-6, R-9, R-17):** a message for a cancelled reveal or commit, a revert by its name (`ContractFailure`, `revertNameOf`), a reveal or commit mined too late ("Too late: …"), and no wei, Unix seconds or section numbers; one action in the run panel, "Reveal run 2 now" or "Commit run 4 now"; no prompt again by itself after a cancelled one; "Run 12 is unfinished. Buy another anyway?";
  - **The late commit (decision 10, R-11):** "Run N is late, so its games earn no tickets. Commit anyway to publish them (costs gas), or skip.", with two buttons; "Run 12 committed 3 min 45 s after its deadline: late, its six games earn a ticket of 0.";
  - **A reload (R-10):** the run store read on load, with no wallet ("Run 12 is in progress (level 2 of 6). Its clock is running."), and a wallet connected before reconnected without a prompt (`sharedConnection`);
  - **The results (C-5, G-5, R-15, V-25):** a table with `th`, one row a level, "Level 1 · 03 · Heavy", "Cleared · 52.3 % of 50 % · ticket 1.00" and a Watch link to `replay.html?run=N&level=L`; "Tickets 4.62 of 6", or 0 for a run committed late; when the season settles and pays; "Score (record): 27,310", small; the HUD cleared;
  - **The landing page (decision 1, J-2, J-4, C-6, V-5):** the season card read through the page's RPC with no wallet; a wallet detected from `window.ethereum` or EIP-6963 within 300 ms, which makes Connect the primary action, or else "Play Training free" and "Get a wallet (MetaMask) ↗", with no error; a paid level's starting field before a run, `docs/STYLE_GUIDE.md` §6 amended; the testnet band; the intro's copy, without the Replay and Editor links;
  - **Funding (J-10):** Buy disabled below what a run costs, "Buy a run (needs ≈ 0.0003301 test ETH)"; "Ask us" unchanged (decision 3 deferred);
  - **Copy (C-22):** "Waiting for the draw (10–20 s)…", "Level 1 of 6 · 03 · Heavy", "Run 5 is lost: its reveal came too late, after about a minute. Its fee stays in the season's pot.";
  - unit tests; `web/e2e/landing.spec.ts`, `run-view.spec.ts`, and the Challenge and funding specs, on a chain stub whose wallet shares its account only once connected; `web/scripts/challenge-e2e.mjs`'s view; `web/README.md`, `docs/TESTNET.md` §4, `docs/PHONE.md` §6.6.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): client UI only. It changes neither `core/` nor `levels/`, the hidden-page policy, its threshold H, the 1,000-ms frame-gap bound, `TRANSITION_MS` nor the deadline math, so it may merge while testnet-1 is open. The "Get ready" adds 3 s of play-free time before level 1, which the commit slack covers (decision 11).
- **Done when:** the web typecheck, lint, tests and build pass, with tests of the run's texts, the run clock in each phase, the countdowns, the results, a stored run on load, the season card, the wallet detected, the messages by revert, the "Get ready" before level 1 only, the question before a late commit, and a reveal mined too late; the Playwright suite passes on chromium and chromium-phone; the contract scripts' tests pass; the local-chain e2e passes, every case of `ci.yml`'s loop; the reviewers' run-flow harness shows the findings on `main` and fixed on the branch; `ci.yml` is green; **(user)** a run played on the preview.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`. **README:** none: the run's rules, deadline and tickets are README §7.2 and §8.4's. **Needs user:** play a run on the preview, then merge.
#### M5.34 Training teaches the game and practises Challenge; play cues

- **Goal:** a first-time player learns the game on Training without the About page, practises the levels and the ticket that Challenge pays for, reads the danger of a level from the HUD, and plays Training on a phone with Play on the first screen.
- **Size:** about 1,500 changed lines, half of them tests and docs.
- **Why:** filed on 2026-12-01 from a five-lens UX review of the live site (2026-11-30) and the owner's decisions of 2026-12-01 (4: Training practises the paid copies; 7: play cues; 8: the Training-only part of M3.14; 13 dropped):
  - **G-6, J-14, V-16:** the field is a black square until Play, the controls and end rules sit in a collapsed panel, and minions, twin bosses and the zero of the last life are explained only on About;
  - **G-11:** no level is shown or described before it is played; **G-9, G-29, G-30, G-16:** the end screen leads with the state hash and ticks, shows over the clearing capture, takes no focus, and tick 0 runs at Play;
  - **J-7, G-10, C-21:** Training plays the 16 levels (targets 70 % to 81.5 %, 2 to 5 lives) with calibration weights, while Challenge pays tickets on the paid copies (50 % target, 3 more lives);
  - **G-7, G-8, G-13, G-12:** a lost life, the last life, the last seconds and the separation floor are not shown; **G-14, V-8:** rebinding takes Tab and Escape, loses focus and announces nothing;
  - **G-17, G-18, J-13:** on a 390 × 844 phone Play sits 1,266 px down, the field is 240 px where 300 to 360 fit, and a swipe on it scrolls the page.
- **Deliverables:**
  - `web/training.html` below the header and `web/src/pages/training.ts`: the first visit's "How to play" card over the field (leave the border to cut, return to claim, the boss and the minions, the last life's zero), remembered in localStorage and reopened from the Controls panel; the hint under the field; the chosen level's starting field (the editor's `startCells` and `overlay`) and its card (target, lives, time, bosses, minions, best), cleared levels marked in the picker, the level file under "More"; the picker group "Challenge levels (50 % target, +3 lives)" from `paidLevels()`, checked against `seasons/testnet-1.json` and scored by `ticketOf`, its best ticket stored apart; "Press an arrow to start" before tick 0, Restart in place of Play during a level; the end screen: titles from `END_TITLES`, times in m:ss, the Out of lives detail, "Next level: 10 · Maze" after a clear and otherwise Try again with the previous and next levels, focus on the primary button, the hash and journal under "Details", shown once the last tick's effect has run; "Cleared: bosses apart" for a clear by separation, from a flood fill of the grid; rebinding that refuses Tab, cancels on Escape, keeps focus, announces "Up is now W." and resets to the arrows, with a header row and "Rebind Up" labels; for a level from the editor (`?hex=`), "Back to the editor", to `editor.html#hex=…` (M5.35's request);
  - `web/src/page.ts`'s `showHud`, whose signature stays, with an optional `apart`: the lives in `--danger` while invulnerable, "1 · LAST LIFE" and "65.74 % at stake" on the last life, "LAST 10 s", the twin-boss note, and the compact HUD's parts; `web/src/effects.ts`: the lost life's "-1" under the 5-tick rule, and `advance` for the end; `web/src/core.ts`'s `END_TITLES`; `web/src/shipped.ts`'s `levelTitle`, one for every page, "10 · Maze"; `web/src/render.ts`'s whole cells (`fitCells`, `touchCell`);
  - Training's play view on coarse pointers (docs/PHONE.md §4, the Training-only part of M3.14): the picker and Play first, the field, HUD and stick hidden until Play; the compact HUD; the field in whole cells; `touch-action: none` on the field in play; the whole controls bar taking the first touch, the pad reading "Drag to steer" until then (`web/src/touch.ts`); the HUD beside the field in landscape;
  - README §8.1 (the paid copies in Training, with the owner's approval); `docs/STYLE_GUIDE.md` §3's `--danger` row, §8's HUD and end titles, §9 and §10; `docs/PHONE.md` §3.4, §4 and §9.4; `web/README.md`; this plan's M3.14;
  - tests: `web/test/training.test.ts`, `page.test.ts`, `effects.test.ts`, `layout.test.ts`; `web/e2e/training.spec.ts`; `web/e2e/touch.spec.ts` for the start prompt and the whole-bar zone.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): client UI only. It changes neither `core/` nor `levels/`, the hidden-page policy, its threshold H, the 1,000-ms frame-gap bound nor the run timing, so it may merge while testnet-1 is open. Challenge shows the same HUD cues and effects through `showHud` and `CaptureEffects`.
- **Done when:** the web typecheck, lint, tests and build pass; `node web/scripts/preview-files.mjs absent` and `node brand/build.mjs --check` pass; the Playwright suite passes on chromium and chromium-phone, the smoke test's golden vector included, and on webkit-iphone in `pages.yml`; the contract scripts' tests pass; the local-chain e2e of `ci.yml`'s web job passes; `ci.yml` and `pages.yml` are green; **(user)** the owner played Training on the preview on a desktop and a phone and approved the copy.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`. **README:** §8.1. **Needs user:** play Training on the preview, on a desktop and a phone, and approve the copy; About's line on Training belongs to M5.33.
#### M5.35 Replay and the Level editor

- **Goal:** watching a run, and making a level, work for someone who has not read the code: the replay's controls sit under the field, a link opens a committed run's level, the viewer says what the referee saw, and the editor keeps its level, says what is wrong in plain words and undoes.
- **Why:** filed on 2026-12-01 from a UX review of the live site (2026-11-30). At 1280 × 800 the replay's Play, Step and slider sat at y ≈ 1,169, under the whole load form, while the field spanned y 198 to 678 (G-19, P1; V-13); watching showed no claim, lives or time (G-20); one speed, no step back, and Space after a load pressed Replay again (G-21); the run's commit transaction, 66 characters in one word, made the page 647 px wide at 320 and 390 px, and nothing said what the six journals were checked against (G-22, V-6); loading said nothing, the run form came after the file inputs, and no link opened a run (G-23); the vector file input had no label (V-7, axe critical). In the editor, Play then Back lost the level (G-24, P1); a broken rule read "error 35 (OpenAreaSplit): the open area is not one 4-connected region", and the first minion failed rule 30 at once, the open field's period and respawn being 0 (G-25); and there was no legend, no shipped level to start from, no undo, and no way to drag the spawn area (G-26).
- **Deliverables:**
  - **The replay's transport (G-19, G-21, V-13):** once a recording loads, the sources collapse to one line ("Run 2 · level 1 of 6 · Change"), and under the field a transport bar: Step back (`seek(tick − 1)`), Play and Pause, Step, speeds of 0.5×, 1×, 2×, 4× and 8×, and a slider labelled in seconds and ticks; keys: Space plays or pauses, ← and → step, Shift + ← and → jump a second, Home and End go to the ends; the field takes the focus after a load, so that Space no longer presses Replay; the state hash and the inputs, and a vector's trace, under "State hash and inputs";
  - **Watching (G-20):** the HUD (`showHud`) and the capture effects (`CaptureEffects`), reset on every seek; the Outcome under "Result", which opens at the end or on demand;
  - **What the referee saw (G-22, V-6):** for a committed run, "✓ These six journals hash to run N's commitment on Challenge 0x…", the commit transaction as a short link to the explorer (`0x555e…`, in code, the whole hash its title), the level's name and draw slot, the rules version and the game's ticket (`ticketOf`); no Trace row without a trace; `overflow-wrap: anywhere` on the panel;
  - **Loading and links (G-23, V-7):** "A committed run" first, a run id and six level buttons that load directly, the file, hex and vector inputs under "Advanced", the vector input labelled; "Loading run N from Arbitrum Sepolia…" with the button disabled (`pending`, one load at a time with `exclusive`); `replay.html?run=2&level=1` loads at once, and the address follows the level shown, for M5.32's and M5.33's links;
  - **The editor's level in the URL (G-24):** `editor.html#hex=…` after every change, restored on load, so that a reload, or Back from Training after Play, finds it; Training's "Back to the editor" link when `?hex=` is present is left to M5.34, which owns Training's markup;
  - **Plain rules (G-25):** each level rule said plainly with its fix ("The field is cut in two: open a gap in the wall."), the core's error in the status's title, and the culprit marked on the field: the regions a wall cuts off shaded, a boss's spawn area, the minion spawns or the player's start ringed; a first minion gets a move period of 2 and a respawn delay of 60, those of 05 Comb, and the last one removed sets them back to 0;
  - **Making a level (G-26):** a legend of the field's colors; "Start from" one of the 16 levels; undo and redo on a stack of snapshots, a stroke or a drag at a time, with Ctrl+Z and Ctrl+Shift+Z or Ctrl+Y; a tool that drags a boss's spawn area, its body kept off the border; New, Start from and an import confirmed once the level is edited; on a touch screen, "The editor is best on a desktop";
  - unit tests; `web/e2e/replay.spec.ts`, on a public RPC stubbed from run 2's reads, recorded read-only from Arbitrum Sepolia into `web/e2e/fixtures/`, and `web/e2e/editor.spec.ts`; `web/README.md`; `docs/STYLE_GUIDE.md` §3 and §15, the editor's culprit marks.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): the replay viewer and the editor only. It changes neither `core/` nor `levels/`, nor the run timing, so it may merge while testnet-1 is open.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of the transport's keys and position, the run links, the short hash, the plain rules and their culprits, the open regions and the rail, undo and redo, the spawn drag and the URL fragment; `preview-files.mjs absent` and `brand/build.mjs --check` pass; the Playwright suite passes on chromium and chromium-phone, with the deep link, its loading message and its width, the keys, and the editor's URL round-trip through Training; the contract scripts' tests and the local-chain e2e pass; screenshots at 1280 × 800 and 390 × 844 of a real committed run; `ci.yml` and `pages.yml` are green.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node web/scripts/preview-files.mjs absent`; `node brand/build.mjs --check`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`. **README:** none. **Needs user:** none.

#### M5.33 Season's Ranking, the nav and the share text

- **Goal:** the season page ranks its players by the prize their tickets will earn, says so truthfully mid-season, and the site names it, navigates and shares as the owner decided.
- **Why:** filed on 2026-12-01, from a UX review of the live site and the owner's decisions of that day. The page listed players by their first run with the tickets Season holds, 0 until runs settle, mostly in the 24 h after the end: mid-season it showed 0.0000 tickets for everyone and a "prize if it closed now" of 80 % of their fees. The owner: "I think it's worth renaming 'Season' by 'Season's Ranking' so it's obvious the player will see its ranking there". The countdown rewrote a `role="status"` region every second.
- **Deliverables:**
  - **The ranking** (`web/src/chain/ranking.ts`): each player's settled tickets, from Season, plus the tickets of their unsettled committed runs, replayed by the core from the commit transaction's input, counted only when the journals match the run's onchain commitment and the run committed on time (a late run, such as testnet-1's run 9, counts 0); the season's commits from the index's `commits/<Challenge>/<season>` when the players came from it, from `RunCommitted` logs otherwise; every read at the block Season's tallies were read at; README §8.4's prize (`prizeOf` in `web/src/run/season.ts`, Season.prizeOf's integers) with every scoring run counted as settled; replays cached by run and capped at 500 a reading, logged and said above it; once the season is closed or its settlement over, Season's own prizes;
  - **The page** (`web/season.html`, `web/src/pages/season.ts`): "Season's Ranking" in the nav, the `<title>` and the `h1`, the URL unchanged; columns #, Player (short, the full address in `title` and on copy, "You" and "House bot" marked), Projected prize with its share of the fees paid, Tickets (projected · settled) and Games, under a caption, with `th scope="col"`, numbers right-aligned, and each row stacked as label and value lines below 512 px, the 560-px cap dropped; "Projected: every run with a ticket above 0 is settled by … Settled so far: N of M." and "Prizes depend on each game's tickets, not on rank: the ranking orders players by projected prize."; empty states; the phases' copy (open, ended, closable, closed) with times in the reader's zone and UTC and two-unit countdowns; the phase announced only when it changes and the time left outside the live region, on the About page too; "Close the season and open prizes" and "Collect your prize (≈ …)", with the wallet prompt of decision 5;
  - **The nav and the footer** of every `web/*.html`: Challenge · Training · Season's Ranking · How it works · Feedback; Replay and Editor on the footer's Tools line, which `web/src/chain/footer.ts` keeps;
  - **The share text** of every page but Training: "…where every Challenge run that scores is proven onchain.";
  - README §8.2 and the About page: "Prizes depend on no ranking: there is no best run and no qualification. The Season's Ranking page orders players by projected prize, for display only."; `docs/STYLE_GUIDE.md` §8 (nav, footer), §11 (the trust line, claim and collect, page names, times) and §16's share line.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): pages and reads only. It changes neither `core/` nor `levels/`, the hidden-page policy, the frame-gap bound nor the run timing.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of the projected ranking (settled and replayed tickets, a late run, journals that do not match, another season's run, the order, the cache, the cap), the chain's and the index's commits, `prizeOf` against README §8.4's examples, the phases' copy, the phase clock's announcements, times and countdowns, the rows and their marks, and the nav, Tools line and share text of every page; `preview-files.mjs absent` and the brand check pass; the Playwright suite passes on chromium and chromium-phone, with a spec of the ranking on a stubbed chain and index; the contract scripts' tests and the local-chain e2e pass; screenshots at 1280 and 390 px with season 1's data from the public RPC; `ci.yml` is green.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node web/scripts/preview-files.mjs absent`; `node brand/build.mjs --check`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`, `indexing`. **README:** §8.2's wording (the owner's decision of 2026-12-01). **Needs user:** none.

#### M5.36 Backup public RPC

- **Goal:** the pages and the season index keep reading Arbitrum Sepolia when Arbitrum's public RPC fails, through a second public RPC.
- **Why:** filed on 2026-12-01, testnet-1 being open. Every page read, and the season index's cron step, went through `https://sepolia-rollup.arbitrum.io/rpc` alone; M5.31 retries its failures, but a run's reveal and commit have deadlines that an RPC down for minutes would pass. The owner: "a second public RPC as fallback: the page switches to it when Arbitrum's public RPC fails."
- **The backup:** PublicNode's `https://arbitrum-sepolia-rpc.publicnode.com`, checked on 2026-12-01: chain id 0x66eee, `access-control-allow-origin: *` with its preflight, JSON-RPC batches, and `eth_getLogs` over 10,000 blocks.
- **Deliverables:**
  - `web/src/chain/networks.ts`: the network's `backupRpcUrl`, never in `rpcUrls`, which `wallet_addEthereumChain` sends a wallet; `FailoverProvider`, a `JsonRpcProvider` whose `_send` fails over request by request, so that every call site, `send` included, is unchanged (ethers' `FallbackProvider` has no `send`, which the funding panel uses): a request that fails on the first RPC (`isRpcFailure`: no answer, a timeout, an HTTP error, a 429 at once rather than after ethers' throttle), and the calls of a batch that it answers with a node's failure or not at all, go to the other RPC with the same payload, the batch's other answers kept; a revert never fails over; after a failure the backup goes first for 60 s, then the public RPC again; `readOnlyProvider` returns it on a network with a backup;
  - `web/indexer/`: `isNodeFailureAnswer` in `rpc.ts`, a JSON-RPC error that is the node failing: -32005, or -32603 naming a timeout or a rate, never an error with revert data, which the pages share, since `pages.yml`'s deploy job bundles the Worker from `web/indexer` alone; `BACKUP_RPC_URL` in `wrangler.toml`'s vars and `config.ts`; `jsonRpc` sends a call or batch that `RPC_URL` fails, by no answer, an HTTP error or a node's failure in an answer, to the backup, which takes the rest of the cron step;
  - `web/README.md`, `docs/INDEXER.md`, `docs/DEPLOYMENT.md` §1.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): reads only. It changes neither `core/` nor `levels/`, the hidden-page policy, the frame-gap bound nor the run timing.
- **Done when:** the web typecheck, lint, tests and build pass, with unit tests of the failover on a fake transport, single and batched (the primary down sends to the backup, a revert does not fail over, the primary is used again after the cool-down) and of the Worker's (a call, a batch and a whole cron step through the backup); `preview-files.mjs absent` passes; the Playwright suite passes on chromium and chromium-phone; the contract scripts' tests and the local-chain e2e pass; `ci.yml` is green.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node web/scripts/preview-files.mjs absent`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`, `indexing`. **README:** none. **Needs user:** none.

#### M5.37 Wallet send failures: name them and re-prompt

- **Goal:** a reveal or a commit that the wallet's own node fails to send is asked of the wallet again by the page, and a failure that persists names the wallet's network and the RPC to set in it.
- **Why:** filed on 2026-12-01, testnet-1 being open. The owner, on MetaMask and Arbitrum Sepolia: during run 13's reveal, with 52 s left, the page said "The network did not answer, so run 13 is not revealed yet. Try again within the time shown.", and "Reveal run 13 now" took many clicks to go through; the commit did the same. None of the failed attempts reached the chain: the wallet's nonces show only the transactions that succeeded. `stepFailure` gave that message for any error that `wrapsRpcFailure` counts, and ethers makes a wallet's -32603 "Internal JSON-RPC error", or its node's timeout, at `eth_sendTransaction` an `UNKNOWN_ERROR`, which `isRpcFailure` counts as it does the page's RPC failing. The page's reads already retry until the step's deadline (M5.31); the wallet's node failing to send is out of the page's reach, but the page can ask the wallet again.
- **Deliverables:**
  - `web/src/chain/retry.ts`: `WalletSendFailure`, which `playerRunner` makes of what `sendUncheckedTransaction` throws when `isRpcFailure` counts it; a rejection (4001) never is one, and `TransactionUnseen` is unchanged; `wrapsRpcFailure` false for it, so that no read retries it; `sendWithReprompts`, which opens the prompt again after 1, 2, then 3 s while the wait ends before the step's deadline, reading the run onchain before each and going on without a prompt when an earlier send landed, and never after a rejection;
  - `web/src/run/flow.ts`: the reveal re-prompted until its read window closes, the commit until its on-time deadline, or `commitRun`'s bound for a run already late, with "Your wallet could not send the reveal (its network did not answer). Asking your wallet again…"; `RunEnv.walletRpc`;
  - `web/src/run/failure.ts`: once the re-prompts run out, "Your wallet's network kept failing to send the reveal. In your wallet, set Arbitrum Sepolia's RPC to https://arbitrum-sepolia-rpc.publicnode.com, then try again within the time shown." (`walletRpcOf`: the network's backup RPC of M5.36, or else its public RPC), the raw error under "Technical details", and "Reveal run N now" or "Commit run N now" as before; at Buy, no new prompt, M5.31's purchase recovery, and, when it finds no payment, "Your wallet's network failed to send the payment: nothing was paid. In your wallet, set … then buy again.";
  - unit tests; `docs/TESTNET.md` §6, `web/README.md`.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): client error handling only. It changes neither `core/` nor `levels/`, the hidden-page policy, the frame-gap bound, `TRANSITION_MS` nor the deadline math, so it may merge while testnet-1 is open.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of the classification (a wallet's -32603, a wallet's timeout, a rejection, the page's RPC failing, `TransactionUnseen`) and of the re-prompts (they stop at a rejection and at the step's deadline, and skip the prompt when the run is already revealed onchain), and of the reveal, the commit and the purchase through the run flow; `preview-files.mjs absent` passes; the Playwright suite passes on chromium and chromium-phone; the local-chain e2e passes, every case of `ci.yml`'s loop; the reviewers' run-flow harness, with a wallet whose send fails N times then succeeds, shows the clicks needed on `main` and none on the branch; `ci.yml` is green.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node web/scripts/preview-files.mjs absent`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`. **README:** none. **Needs user:** none.

#### M5.38 The keeper: README and docs

- **Goal:** README and the docs say how a run is revealed and committed from generation 5: anyone may reveal, the operator's keeper reveals at once, the player signs the commit as an EIP-712 message that anyone may send, and the player's own reveal and commit stay as fallbacks.
- **Why:** filed on 2026-12-04, the day testnet-1's settlement ended. Players' wallets were testnet-1's weak point: wallet RPCs failed to send reveals, which lapsed; run 9's commit came 345 s late after refused sends; MetaMask failed many sends (M5.31, M5.37). The owner decided on 2026-12-01 that a keeper reveals each run as soon as its entropy block exists (decision 9), and that the player signs the commit for the keeper to send, so that the purchase is the player's only transaction; decision 13, a stop that keeps the claim, was dropped, since it re-opens X. [`docs/keeper-design/`](docs/keeper-design/README.md) is the design; this item and M5.39 to M5.42 wait for the owner's approval of it (round G8).
- **Deliverables:** README §7.2 (steps 2 and 3, the deadline's sentence), §7.4 (the bot's gas), §8.4 (the costs table and the house condition's cap) and a new §13 D25, from the design's §7 as the owner amends it; `docs/ECONOMY.md` §2 (the keeper's gas), §3 (nonce preview, censorship or latency near the deadline, and a row for the keeper's key and liveness) and §4 (the keeper key's custody before mainnet); `docs/SEASON_RUNBOOK.md` §2 (the keeper's code and the page's fallback thresholds freeze as client policies), §1 and §6 (the keeper's daily balance check); `docs/TESTNET.md` §4 (a run in two steps, the fallbacks); the design's §12 with the owner's answers.
- **Done when:** the README and docs edits match the owner's answers; every relative link resolves; `ci.yml` is green.
- **Verify with:** a link check over the changed files; `bash scripts/check-rule-tags.sh`.
- **Skills:** `onchain-referee`, `concepts`. **README:** §7.2, §7.4, §8.4, §13 D25. **Needs user:** approve the keeper design and answer its decisions K1 to K10 (round G8).

#### M5.39 The keeper in the contracts: anyone reveals, and the player's signed commit

- **Goal:** generation 5's `Challenge`: `revealRun` callable by anyone, and `commitRunSigned(runId, bytes[6] journals, bytes signature)`, which anyone may send with the run's player's EIP-712 signature of `Commit(uint256 runId, bytes32 commitment)`; the player's `commitRun` unchanged.
- **Why:** filed on 2026-12-04 with M5.38, from [`docs/keeper-design/`](docs/keeper-design/README.md) §4.
- **Deliverables:**
  - `contracts/src/Challenge.sol`: `onlyPlayer` off `revealRun`; OpenZeppelin's `EIP712` with the domain `Jiro-ikusu`, version `1`; `COMMIT_TYPEHASH`, `commitDigestOf(runId, commitment)` and `eip712Domain()`; `commitRunSigned`, which runs `commitRun`'s checks, computes the commitment with `RunDerivations.runCommitment`, checks the signature with `SignatureChecker.isValidSignatureNow(run.player, …)` and reverts with `BadCommitSignature(runId)` otherwise, then records the commit through the private function `commitRun` shares; `RunRevealed` and `RunCommitted` unchanged;
  - `contracts/test/Challenge.t.sol`: a reveal by a third address gives the player's run nonce; a signed commit by a third address records the commitment `commitRun` would; it reverts with another key's signature, a changed journal, another run's id, another chain id and another `Challenge`'s domain; a second commit, signed or direct, reverts `AlreadyCommitted`; the bound applies to both paths; an ERC-1271 account (a mock beside `MockForwarder`) commits with its signature, and one that reverts or returns another value does not; the gas of `commitRunSigned` with the fixture's and six full journals; `RunDerivations.t.sol`'s digest against ethers' `TypedDataEncoder` (`vectors/derivations.json` gains the worked example);
  - `contracts/abi/` regenerated; `web/src/chain/bindings/` regenerated;
  - `scripts/contracts/fork-rehearsal.mjs` and `e2e.mjs`: the design's §8 steps 3, 4 and 6 (a third address reveals, the tester signs and a third address commits, a bad signature reverts, the direct commit still works, the full commit goes in signed), with the gas printed;
  - `docs/ECONOMY.md` §3's rows covered by the new tests.
- **Done when:** `forge test`, `forge lint` and the contract scripts' tests pass; the invariant suite passes with the new calls in its handler; the fork rehearsal passes on anvil forking Arbitrum Sepolia; `ci.yml` is green.
- **Verify with:** `forge test`; `node --test scripts/contracts/*.test.mjs`; `node scripts/contracts/fork-rehearsal.mjs`.
- **Skills:** `onchain-referee`, `security`, `testing`, `journal-codec`. **README:** none beyond M5.38's. **Needs user:** none.

#### M5.40 The keeper service: a Cloudflare Worker with a Durable Object

- **Goal:** a keeper that reveals every run of the newest generation within a few seconds of its entropy block and relays the players' signed commits, with no privilege in the contracts and a capped hot key.
- **Why:** filed on 2026-12-04 with M5.38, from [`docs/keeper-design/`](docs/keeper-design/README.md) §5. Cloudflare's cron runs at most once a minute, which does not fit a read window of 64 to 91 s; a Durable Object's alarm does.
- **Deliverables:**
  - `web/keeper/`: the Worker `jiro-ikusu-keeper` on `jiro-ikusu.win/api/keeper/*`, with one Durable Object per network that holds the pending reveals, serializes every send under one nonce, and sets its alarm at the next entropy block's expected time, then every second while a reveal is pending, every 10 s otherwise to scan `RunStarted` logs near the head; `POST runs`, `POST commits` and `GET health` as the design's §5.5 says, each send simulated first, journals of at most 8,171 bytes that decode as journal v1, fees by `feesOf`; the RPC failover of `web/indexer/rpc.ts` shared, not copied; access and rate limits as the index's (M5.30); the secret `KEEPER_KEY`, without which it idles and says so;
  - `scripts/contracts/keeper.mjs`: the same module under Node, for the local chain, the fork rehearsal and the operator's backup;
  - `scripts/deploy/deploy.sh` and `pages.yml`: the Worker deployed from `main` and bundled on pull requests, as the index is;
  - `docs/DEPLOYMENT.md` §13 (deploying it, its secret, funding, rotation), `docs/SEASON_RUNBOOK.md` §1 (the health and balance checks), `season.mjs status`'s keeper balance row, `web/README.md`.
- **Done when:** the web typecheck, lint, tests and build pass, with tests on a fake clock and chain of the alarm schedule, a reveal at the entropy block, a run revealed by someone else, a lapsed run, the log scan, a valid commit relayed, each refusal of `POST commits`, the nonce under concurrent requests, the RPC failover and the idle keeper without its secret; the Node runner reveals and commits on `localnet.mjs --up`; `pages.yml`'s deploy job bundles the Worker; the CPU time of a full commit is measured against the Free plan's 10 ms and recorded; `ci.yml` and `pages.yml` are green.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `node --test scripts/contracts/*.test.mjs`; `scripts/deploy/node_modules/.bin/wrangler deploy --dry-run --config web/keeper/wrangler.toml --outdir <dir>`; `node scripts/contracts/keeper.mjs --rpc http://127.0.0.1:8545` beside `web/scripts/challenge-e2e.mjs`.
- **Skills:** `wallets`, `concepts`, `indexing`. **README:** none. **Needs user:** none for the PR; the key and its funding are round G9.

#### M5.41 Challenge with the keeper: sign the commit, follow the keeper's reveal, keep the fallbacks

- **Goal:** on generation 5, a player confirms one transaction, the purchase, and one signature, the commit; the page falls back to the player's own reveal and commit when the keeper does not act in time.
- **Why:** filed on 2026-12-04 with M5.38, from [`docs/keeper-design/`](docs/keeper-design/README.md) §9 and §10.
- **Deliverables:**
  - `web/src/run/flow.ts`: after the purchase, the run announced to the keeper and `revealedAt` followed; the reveal stored and "Get ready" started when it turns non-zero; the page's `revealRun` from 128 blocks past the entropy block, with M5.37's re-prompts; at the run's end, the commitment computed, the domain read from `eip712Domain()`, `requireNetwork`, the signature asked, the journals and the signature posted to the keeper, `committedAt` followed, and the direct `commitRun` 30 s after the signature, on the keeper's refusal or silence, or at once on a rejected signature; generation 4's flow kept for its runs;
  - `web/src/chain/contracts.ts`: `signCommit`, `commitRunSigned`; `web/src/run/text.ts` and `failure.ts`: the two steps' copy and the fallbacks' messages;
  - `web/src/chain/calldata.ts`: `commitRunSigned` calls found by selector and run id, as `commitRun`'s are, for the replay viewer, Season's Ranking and `settle.mjs`;
  - `web/src/chain/funding.ts`: a run needs the fee and `startRun`'s gas;
  - unit tests; `web/e2e/challenge.spec.ts` on the chain stub with a keeper stub that reveals, relays, is slow or is down; `web/scripts/challenge-e2e.mjs` with the Node keeper, and with no keeper; `web/README.md`, `docs/TESTNET.md` §4 and §6, `docs/PHONE.md` where it names the run's prompts.
- **The freeze** (`docs/SEASON_RUNBOOK.md` §2): it changes the run flow and the fallback thresholds, so it merges once M5.42 has recorded generation 5 and before testnet-2 opens, while no run can be committed on time.
- **Done when:** the web typecheck, lint, tests and build pass, with tests of the keeper's reveal followed, each fallback's trigger, the typed data against the contract's digest, the readers of `commitRunSigned`, and funding; the Playwright suite passes on chromium and chromium-phone; the local-chain e2e passes with and without the keeper, every case of `ci.yml`'s loop; `ci.yml` is green; **(user)** a run played on the preview against generation 5 with MetaMask, its reveal and commit sent by the keeper.
- **Verify with:** `npm --prefix web run typecheck`, `lint`, `test`, `build`; `npm --prefix web run e2e -- --project=chromium --project=chromium-phone`; `node --test scripts/contracts/*.test.mjs`; `node web/scripts/challenge-e2e.mjs --rpc http://127.0.0.1:8545` with each case of `ci.yml`'s loop, on `localnet.mjs --up`.
- **Skills:** `frontend-ux`, `wallets`. **README:** none beyond M5.38's. **Needs user:** play a run on the preview against generation 5, then merge.

#### M5.42 Generation 5 on Arbitrum Sepolia, with the keeper live

- **Goal:** generation 5 on Arbitrum Sepolia, M5.39's `Challenge` with `Season`, `ZkReferee` and `ArbBlockhashEntropy` as in generation 4, and the keeper revealing and committing its runs, the generation testnet-2 opens on.
- **Why:** filed on 2026-12-04 with M5.38. A new `Challenge` is a new generation of all four contracts (`docs/DEPLOYMENT.md` §4). If the core changes in the break between seasons, generation 5 pins its new image id, with its four proof fixtures proven again as M5.25 did; otherwise it keeps generation 4's ([`docs/keeper-design/`](docs/keeper-design/README.md) K9).
- **Deliverables:** `docs/DEPLOYMENT.md` §2's preflight; the fork rehearsal of the design's §8 with the season file testnet-2 opens with; the deployment from the PR's head, the Sourcify verification and the solvency check; the record in `deployments/arbitrum-sepolia.json`, with the keeper's address beside the generation; a `docs/DEPLOYMENT.md` section with the gas of `revealRun` by the keeper and of `commitRunSigned`; a run bought and played on the preview, revealed and committed by the keeper, its latencies recorded; it opens no season.
- **Done when:** generation 5 is the newest generation of `deployments/arbitrum-sepolia.json`, earlier generations unchanged; its four sources are an `exact_match` on Sourcify; `preflight.mjs --check-solvent` reads `ready: yes`; `verify-proof.mjs --fixture challengeRun` is accepted; `season.mjs status` passes, with the keeper's balance row; `/api/keeper/health` reads the head; a run on the preview was revealed by the keeper within 4 s of its entropy block and committed by it with the player's signature.
- **Verify with:** M5.25's commands; `curl -s https://jiro-ikusu.win/api/keeper/health`.
- **Skills:** `onchain-referee`, `security`, `ship`, `wallets`. **README:** none. **Needs user:** approve deploying generation 5 (round F9); generate the keeper's key, set it as the Worker secret `KEEPER_KEY` and fund its address (round G9).

## 11. Decision schedule

Each decision, or each part of one, is closed by the owner or by exactly one item, before its first use. Where the owner answered on 2026-10-28, the items named pin the details and propose what the answer left open. A decision item is approved by merging it.

| ID | Decision | Decided in | Needed by | Recommendation |
|---|---|---|---|---|
| D1 | Language of the core, and the platform | Owner, 2026-10-28 (Rust), 2026-11-10 (the browser, a phone version later) and 2026-11-11 (the phone version, D16) | M1.1 | Decided: one Rust core for every target; the game plays in the browser (README §2, §3). The phone version is M3, scheduled on 2026-11-11 (D16). |
| D2, part 1 | zkVM framework | M1.12, from M1.16 and M1.17 | M1.13, M4.8 | README §7.3's four tooling checks first, then measured cycles and price. Trial SP1 and RISC Zero. |
| D2, part 2 | Verification backend, and testnet aggregation | M4.9 | M4.10 (unless it starts early), M4.12, M4.14, M5.3 | Stylus whenever activations are open on the target chain; ZkReferee while they stay paused. The gas gate is defined in §4. If it fails with activations open, M4.15 runs, and if it still fails the user chooses from both cost tables. Both backends sit behind `IReferee`. Decided in M4.9 (owner, 2026-11-02): zk for testnet, activations being paused and the gate failed; M4.14 deploys ZkReferee; no aggregation on testnet; M4.15 deferred. |
| D3 | Movement on claimed cells | Owner, 2026-10-28; pinned in M0.5 | M1.6 | Decided: rail only |
| D4 | Trail rules | Owner, 2026-10-28; pinned in M0.5 | M1.6 | Decided: the own trail blocks movement; no fuse |
| D5 | Level defaults; running out of lives | Owner, 2026-10-28; pinned in M0.5 | M1.8 | Decided: 3 lives, 2,700 ticks, 7,500 bp, adjustable per level; running out of lives scores zero |
| D6 | Shield | Owner, 2026-10-28; pinned in M0.5 | M1.6 | Decided: one charge per level; an absorbed hit costs only the charge |
| D7 | Minion patrol rule; stranded minions | Approach agreed by the owner, 2026-10-28; measured in M1.7; final in M1.7, or in M1.14 (and M1.15 if the rule changes) | M1.9, M1.10, M2.6 | The right-hand rule with the orientation step, if the coverage test finds 0 traps on 100,000 boards; otherwise a replacement specified in M1.14 and approved before it is built, or a bounded trap rate the user accepts, written into README §4.7. Stranded minions are destroyed, and respawn when their countdown of R, which counts the tick of destruction, reaches zero: at tick t + R − 1 ([README §4.7](README.md#47-minions), PIN-17). |
| D8 | Key mapping | Owner, 2026-10-28; pinned in M0.5 | M1.1, M2.1 | Decided: Key0-3 = A, B, X, Y; Y and the joystick press unused and not journaled; keys configurable in the browser (M2.1) |
| D9 | Boss size | Owner, 2026-10-28; pinned in M0.5 and M0.6 | M1.3, M1.5 | Decided: a square B × B body, B per level, B = 2 to 8, default 5 |
| D10 | Ranking and payout | Owner, 2026-10-28; qualification and contract details in M0.7 | M4.5 | Decided: best settled run per player per season; pro-rata payout among qualified players. M0.7: ties go to fewer ticks, and a qualifying run clears at least `minClears` levels, a season parameter defaulting to 1, and ranks above any run that doesn't (README §8.4). Replaced on 2026-11-27 by the v1 payout (owner): one season pot of capped tickets, shared by the bot-neutral pot (M5.14, M5.15). |
| D11 | Superchallenge design | Deferred | none | Stays in [`TODO.md`](TODO.md) |
| D12 | Chain, currency, season length | Owner, 2026-10-28; pinned in M0.7 | M4.3, M4.5, M4.6 | Decided: native ETH; Arbitrum Sepolia for M4 and M5, Arbitrum One later, reusing ethblockdigger's contracts; a 0.00005 ETH Challenge run; 14-day seasons on testnet (`testnet-0` aside), likely on mainnet too, replaced on testnet (owner, 2026-11-29: "regarding adjusting and iterating after test 1, We should have 72h long testnet seasons and 24h breaks between seasons on testnet while we adjust and take the feedback we ve received") by 72-hour seasons from testnet-1, each followed by a 24 h break before the next opens; the mainnet length is open again. |
| D13 | Names | Owner, 2026-10-28; crate and contract names in M0.5 | M0.4 (crates), M4.1 (contracts) | Decided: Jiro-ikusu ([`name.md`](name.md)); the crates and contracts listed in README §13 D13, approved by merging M0.5 |
| D14 | Seed space: seeded boss randomness | Owner, 2026-10-29, from M0.7's review; rule in M1.18 | M1.5 | Decided: the level seed keeps driving the boss through the level, so no two runs share a game and inputs can be neither copied nor precomputed (README §7.4). M1.18 writes the exact rule. |
| D15 | Device scope | Owner, 2026-11-10 | none | Withdrawn: the game plays in the browser (D1). |
| D16 | Phone version: platform, order and scope, with store presence | Owner, 2026-11-11 (`docs/PHONE.md` OD1 and OD6); recorded in M3.11 | M3.12 | Decided: on phones, the same web client on the same wasm core, touch-first and installable for Training (M3.13-M3.15), with Challenge in wallet browsers (M3.18) and the service worker last and optional (P18). No store build while paid runs exist (§16), and no native client (README §13 D16). |
| P1 | Rust pin | M0.2 | M0.4 | 1.98.0, as ethblockdigger; otherwise the newest version that installs |
| P2 | Contract toolchain | M0.2 | M4.3 | Foundry at a pinned version, if `forge` installs and runs: zk verifiers ship Foundry tests, and fuzz and invariant tests are built in. Otherwise ethblockdigger's harness for everything. Never both. Decided only after the pinned installer and the direct asset URL were both tried. |
| P3 | Repository layout additions | M0.4 | M1.4, M2.1 | Add `tools/` (the native target of README §3) and `shell/` (shared code that is not consensus) to README §3 |
| P4 | Verifier interface | M0.7 | M1.8 (Outcome), M4.1, M4.4 | Decided in M0.7 (README §7.3): `verifyRun(bytes[6], bytes[6], uint16[6], bytes)` returning six Outcomes, the per-level `verify(bytes, bytes, uint16, bytes)`, and `rulesVersion()`, all `view`. The Outcome carries the decoded header fields and the draw slot. |
| P5 | Journal publication | M0.7 | M4.6, M5.2, M5.3 | Decided in M0.7 (README §7.2): (a), the six journals as `commitRun(runId, bytes[6] journals)` calldata, from which the contract computes the commitment. Alternatives were (b) an offchain public store and (c) settled runs only. |
| P6 | Commit slack | M0.7 (mechanism), M5.5 (testnet value) | M4.7 | A season parameter, `commitSlack` (README §8.4); 120 s proposed |
| P7 | wasm interface | M1.11 | M2.1 | Raw `extern "C"` exports over static state; no wasm-bindgen or wasm-pack |
| P8 | Web stack | M2.1 | M2.1 | Vite + TypeScript with a plain canvas, vitest, ESLint and one Playwright smoke test; ethers v6 in M5; no UI framework |
| P9 | Preview hosting | M2.2 | M2.2 | Cloudflare Pages through wrangler, with one preview per PR, as ethblockdigger deploys. GitHub Pages cannot serve per-PR previews and needs a paid plan for a private repository. |
| P10 | Level authoring | M2.4 | M2.7 | ASCII sources compiled by the core's level codec, with `.bin` files canonical; the editor produces the same bytes |
| P11 | Target clear-rate curve and floor | M2.6 | M2.7 | Non-increasing, from at least 90 % at level 1 to about 15 % at level 16, within ±5 pp over 1,000 seeds; a 500 bp floor, with every level's median effective claim above it. Reset on rules version 6 (owner, 2026-11-29: "Keep the zero, and reset the difficulty targets to version 6's measurements"; M5.24): the targets are bold's measured clear rates, 94 % to 15 %, within ±5 pp, and, as a consequence, the 500 bp floor bounds calibration's weights only: the median effective claim is 0 on levels 09 to 16, so no floor could stay under it, and the median-above-floor check is dropped |
| P13 | Testnet-1 parameters | M5.5 | M5.6 | Ids and weights from `calibration-1.json`; slack and grace from measurements; length per D12 |
| P14 | Repository visibility, Actions budget, CI profile | M0.2, from the owner's answer in round A1; when it goes public: owner, 2026-11-08 (§15, question 15) | M0.4 | Public, if the license allows: larger runners, unmetered minutes, required checks available, and the public CI profile. Otherwise the private CI profile, a spending limit or paid plan, and the budget recorded in `docs/TOOLING.md`. |
| P15 | License | M0.1 | M2.2 | The owner's choice; no default |
| P16 | Settlement shape | M0.7 | M4.4, M4.7, M4.8 | Decided in M0.7 (README §7.3): (a) per run, `settleRun` with one `verifyRun`, and `settleLevel` as the fallback; season aggregation decided in M4.9. The alternative was (b), per level only. |
| P17 | Draw check | M0.7 | M1.8, M4.4, M4.7 | Decided in M0.7 (README §8.2): the core returns `drawSlot`; the contract looks up the slot and weight by level id and checks the slot. No Solidity draw. |
| P18 | Service worker | Owner, 2026-11-11 (`docs/PHONE.md` OD1), the order and scope; `docs/PHONE.md` S2, the design | M3.20 | Decided: offline Training only, hand-written with no new dependency, network-first for navigations and with no build pinning (`docs/PHONE.md` §5.2). It is M3.20, an optional last step after M3.19. |
| P19 | Touch scheme and X's guard | Owner, 2026-11-11 (`docs/PHONE.md` OD3), the scheme; M3.14, the hold | M3.13 | Decided: the floating stick with the conditional diagonal band, A and B held, and X placed apart from them; a mirrored layout as an option. Open until M3.14: X's hold, `xHold`, which M3.14's playtest chooses from 0, 2, 4 and 8 ticks (A7). |
| P20 | Phone wallet path | Owner, 2026-11-11 (`docs/PHONE.md` OD5) | M3.18 | Decided: wallet browsers only for now. M3.21 and M3.22 stay conditional: built only if Challenge outside wallet browsers is wanted later. |
| P21 | Hidden-page policy, and its threshold H | M3.16, after M3.12's measurements (`docs/PHONE.md` OD2) | M3.18 | Open. Recommended: (c), a hide of at most H seconds catches up with no control held and a longer one closes the level, with H from M3.16's measured costs; 10 s is the candidate (`docs/PHONE.md` §6.3). M3.16 merges while no run can be bought or committed on time. |
| P22 | Field scale on phones | Owner, 2026-11-11 (`docs/PHONE.md` OD4) | M3.14 | Decided: whole CSS px per cell on coarse pointers, at least 4 where it fits. M3.14 builds it and amends the style guide. |
| P23 | Phones in testnet-1 | Owner, 2026-11-11 (`docs/PHONE.md` OD7) | M3.18 | Decided: phone Challenge after testnet-1. M3.18 waits for M5.6's report, or ships behind a flag that stays off during testnet-1, and chooses which; the touch controls reach the Challenge page only in M3.18, under the same condition. |

## 12. Dependency graph and critical path

Arrows read "enables"; `+` joins prerequisites. "if" marks a conditional edge.

```text
Gates and freeze
  M0.1 -> M0.2, M0.3, M0.5
  M0.2 + M0.5 -> M0.4
  M0.5 -> M0.6 ; M0.2 + M0.6 -> M0.7

Core
  M0.4 + M0.6 -> M1.1 -> M1.2, M1.3
  M0.7 -> M1.18 ; M1.2 + M1.3 -> M1.4 ; M1.2 + M1.3 + M1.18 -> M1.5
  M1.5 -> M1.6, M1.7 ; M1.7 -> M1.14 (if M1.7 finds traps)
  M1.14 -> M1.15 (if M1.14 changes the rule) ; M0.7 + M1.4 + M1.6 + M1.7 (+ M1.15 if built) -> M1.8
  M1.4 + M1.8 (+ M1.15 if built) -> M1.9 ; M1.8 (+ M1.15 if built) -> M1.10
  M1.9 -> M1.11 ; M0.2 + M1.9 -> M1.16, M1.17
  M1.10 + M1.16 + M1.17 -> M1.12 ; M1.10 + M1.11 + M1.12 -> M1.13

Browser, levels and bots
  M1.11 -> M2.1 -> M2.2, M2.3
  M1.4 -> M2.4 ; M2.1 + M2.4 -> M2.5
  M1.8 + M2.4 (+ M1.15 if built) -> M2.6 -> M2.11 -> M2.7 -> M2.8
  M1.10 + M2.2 + M2.8 -> M2.9 ; M2.1 + M2.3 + M2.5 + M2.9 -> M2.10

Verification
  M0.7 + M1.9 + M1.10 -> M4.1 ; M4.1 + M0.3 + M4.3 -> M4.2
  M1.12 + M4.3 -> M4.8
  M2.9 + M4.2 + M4.7 + M4.8 (+ M4.15 if filed) -> M4.9
  M4.2 + M2.9 -> M4.15 (if M4.9's gate run fails with activations open)
  M4.7 + M4.8 + M4.16 (+ M4.9 if activations are open) -> M4.10 (if activations are paused, or D2 = zk)

Contracts (start after M0)
  M0.2 + M0.3 + M0.7 -> M4.3 ; M4.3 + M1.2 -> M4.4 ; M4.3 + M4.4 -> M4.5
  M4.4 + M4.5 -> M4.6 ; M4.6 + M1.9 -> M4.7
  M2.8 + M4.1 + M4.7 -> M4.11 ; M4.2 + M4.11 -> M4.16
  M0.3 + M4.7 + M4.9 (+ M4.10 if zk) -> M4.12 -> M4.17+ (if findings are split)
  M2.9 -> M4.13 (optional)
  M4.9 + M4.11 + M4.12 + M4.16 (+ M4.10 if zk, + M4.17+) -> M4.14

dApp and season
  M2.10 + M4.11 -> M5.1 -> M5.2 -> M5.7 ; M5.2 + M2.3 + M4.9 -> M5.3
  M4.14 -> M5.8 -> M5.10 ; M5.3 + M5.8 -> M5.5 ; M5.5 + M5.10 -> M5.9 ; M5.3 + M5.5 + M5.9 + M5.10 -> M5.6 ; M5.4 deferred (§16)

Phone version
  M3.11 -> M3.12, M3.17 ; M3.12 -> M3.13, M3.16
  M3.13 -> M3.14 -> M3.15 ; M3.13 -> M3.23 (optional)
  M3.14 + M3.16 + M3.17 (+ M5.6's report, or a flag that stays off during testnet-1: P23) -> M3.18
  M3.15 + M3.18 (+ a season accepting runs after testnet-1) -> M3.19 ; M3.15 + M3.19 -> M3.20 (optional)
  M3.18 -> M3.21 (if Challenge outside wallet browsers is wanted: P20) -> M3.22 (if M3.21 chooses one)
```

**Critical path.** This is the longest chain to M5.6, derived from the "Depends on" columns with S = 1, M = 2 and L = 3. The planning baseline is the likely case: activations stay paused, so D2 = zk, and M1.7 finds traps that M1.14 replaces, as it did: about 1.2 % of boards (README §4.7). The number after each item is its earliest finish. The end is at 39. As built, M1.15 came before M1.8 (M1.14 > M1.15 16 > M1.8 19 > M1.9 22), which lengthens this chain by one unit, to 40. M2.11, a follow-up of M2.6 on the levels chain, adds one more and breaks the ties below: M2.6 > M2.11 > M2.7 > M2.8 > M4.11 becomes the only longest chain, ending at 41, and M1.9 > M4.7 and the browser chain move to slack 1. M5.2 came out L, and split its page wiring out into M5.7 (M). The browser chain then becomes the only longest chain, through M5.3, and ends at 42: M1.8 19 > M1.9 22 > M1.11 24 > M2.1 26 > M2.2 27 > M2.9 29 > M2.10 30 > M5.1 32 > M5.2 35 > M5.3 38 > M5.5 40 > M5.6 42. M5.7 feeds no later item, and M4.11 > M4.16 > M4.10 > M4.12 > M4.14 moves to slack 3. M5.8 (M), split out of M5.5 on 2026-11-10, runs from M4.14 to M5.5: the M4 chain's slack falls to 1, and the end stays at 42. M5.9 (M), split out of M5.5 on 2026-11-11 for the GPU route, runs from M5.5 to M5.6 and moves the end to 44: … M5.3 38 > M5.5 40 > M5.9 42 > M5.6 44. M5.10 (M), filed on 2026-11-26 after RISC Zero stopped its 3.0 verifier, runs from M5.8 to M5.9 and M5.6. It finishes at 39 (M5.8 37), with slack 1 against M5.9's start at 40, so the end stays at 44. On the calendar, though, it gates M5.9's onchain criterion and the open, and round F4 sits on it.

```text
M0.1 1 > M0.5 3 > M0.6 5 > M1.1 7 > M1.3 9 > M1.5 11 > M1.7 13 > M1.8 16 > M1.15 18
     > M1.9 21 > M4.7 24 > M4.11 26 > M4.16 28 > M4.10 30 > M4.12 31 > M4.14 33
     > M5.4 35 > M5.5 37 > M5.6 39
```

Several chains tie with it, so each of these is also critical (slack 0):

- M0.1 > M0.2 3 > M0.4 5 > M1.1, beside M0.5 > M0.6;
- M1.5 > M1.6 13 > M1.8, beside M1.7;
- M1.15 > M2.6 20 > M2.7 22 > M2.8 24 > M4.11, beside M1.9 > M4.7;
- M1.9 > M1.11 23 > M2.1 25 > M2.2 26 > M2.9 28 > M2.10 29 > M5.1 31 > M5.2 33 > M5.3 35 > M5.5, and M5.2 > M5.4.

- **Other cases:**
  - Stylus chosen (activations open): M4.10 drops out and M4.14 finishes at 32, but the browser chain through M5.3 still ends at 39.
  - M1.7 finds no traps, or the user accepts the current rule's rate: M1.14 and M1.15 drop out, and the end moves to 37.
- **Near-critical items** (slack in units):
  - 1: M1.2; M0.7 > M1.18; the zk trials M1.16, M1.17 > M1.12; M4.8; the Stylus measurement M4.1 > M4.2; M4.9; the viewer and editor M2.3, M2.5.
  - 2: M1.4; M1.10; M1.14.
  - 5 or more: M2.4 (5); the contracts chain M4.3 > M4.4 > M4.5 > M4.6 (7); M4.13 (9); M0.3 (12); M1.13 (13).
- **Owner latency.** The 39 units count agent work only. The main chain alone holds 19 sequential merges. These owner rounds (§13) sit on critical chains: A1, A2, A3 (M0.1, M0.2 and M0.5, M0.4 and M0.6), B1 (M1.7), D3, D3b, D4, D5 (the target curve, the bold bot and mix, and the layouts of M2.6, M2.11, M2.7 and M2.8), F0 when it occurs (before M4.10), F1 and F2 (M4.9 and M4.12, M4.14), F4 (M5.10), and G2 and G3 (M5.5, M5.6). Stacking (§1.2) lets agents work ahead of merges, but each review and each play turnaround on this list delays the end by its own length. The season then runs for its configured length plus the settlement grace.
- **Owner steps with little slack:** A4 and B0, the M0.7 review and the D14 rule (1); B3, the zk framework and any prover route (1); B2, the D7 replacement (2); and the reviews of M2.3 and M2.5 (1).

**The phone version (M3)** has its own chain, from [`docs/PHONE.md` §11](docs/PHONE.md#11-work-breakdown), with the same weights. It ends at 11:

```text
M3.11 1 > M3.12 4 > M3.13 6 > M3.14 8 > M3.18 10 > M3.19 11
```

- **Slack:** M3.15 1, M3.16 2, M3.17 5. M3.12 was sized M and grew to L when built (1,627 changed lines, about 350 of them code moved into a shared replay module). M3.20, M3.21, M3.22 and M3.23 feed no closing item.
- **Outside gates.** M3 stays off M5's critical path, but two of its edges wait on M5: M3.18 on M5.6's report, unless it ships behind a flag that stays off during testnet-1 (P23), and M3.19 on a season accepting runs after testnet-1.
- **M3.16 merges between seasons:** while no run can be bought or committed on time ([`docs/SEASON_RUNBOOK.md` §2](docs/SEASON_RUNBOOK.md#2-freeze-rule)).
- **Owner latency.** Rounds H1, H2, H3, H6 and H7 (§13) sit on this chain.

## 13. Human-in-the-loop checklist

The user's steps are grouped into owner rounds, in dependency order. A round can start once the PRs it lists are ready for review: every done-when line ticked except the (user) lines, which are the user's step (§1.2). With stacking, consecutive rounds of one chain, such as A2 and A3, can be done in one sitting by merging bottom-up. Rounds marked **critical** are on a critical chain (§12). Rounds marked **does not gate** collect impressions only. Routine review and merge of agent-only items is not listed.

To answer a (user) line, comment on the PR (text, or JSON in a code block) or upload files to its branch; the agent records the evidence, and you merge after it has ticked the line.

### Round A: repository and M0 decisions

- [ ] **A1, critical** (M0.1 ready):
  - Answer the repository questions: the license (§15, question 14), visibility, the Actions plan and a spending limit (question 15), and preview privacy (question 16). Answered on 2026-10-28.
  - Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as Actions repository secrets (needed from M2.2). The token needs Cloudflare Pages Edit on the account, and DNS Edit on the `jiro-ikusu.win` zone.
  - Merge M0.1 once the agent has committed the license.
- [ ] **A2, critical** (M0.2, M0.5 ready):
  - Review `.claude/settings.json` and `scripts/bootstrap.sh` (M0.2).
  - Approve the 18 pinned details and the crate and contract names (M0.5).
  - Merge both.
- [ ] **A3, critical** (M0.4, M0.6 ready):
  - Approve the formats (M0.6).
  - Merge M0.4; then, if the plan allows, make the `ci.yml` jobs required checks on `main`.
  - Merge M0.6.
- [ ] **A4** (M0.7 ready; slack 1): choose the settlement shape (P16), the journal publication (P5) and the draw check (P17); approve the D10 qualification, the interface, the season-bound referee, the treasury, the sequencing and the slack proposal. Merge.
- [ ] **A5** (M0.3 ready; any time before M4.3): read the imported ethskills, and approve dropping `feedback`. Merge.

### Round B: M1 decisions

- [ ] **B0** (M1.18 ready; slack 1): approve the D14 rule, and merge.
- [ ] **B1, critical** (M1.7 ready): review the measured trap rate, and merge.
- [ ] **B2, only if M1.7 found traps** (M1.14 ready; slack 2): approve the replacement rule, or accept a bounded trap rate, which M1.14 then writes into README §4.7 and the D7 row.
- [ ] **B3** (M1.16, M1.17, M1.12 ready; slack 1):
  - Merge the two trial rows, then approve the framework (M1.12).
  - If wrapping failed in the container and on Actions, choose a route for real proofs: approve a prover network with a spend cap and set its credential (it bills on a mainnet chain; secrets table, §1.3), or choose a public repository, a machine of yours with Docker and 32 GB, or a settlement on the local node for M4 (question 7).

### Round D: browser play and levels

- [ ] **D1, does not gate** (M2.2 ready): play the open-field level on the PR's preview, and comment on feel, controls and rendering.
- [ ] **D2** (M2.4 ready; slack 5): approve the README §5 amendment.
- [ ] **D3, critical** (M2.6 ready): approve the target curve and the floor.
- [ ] **D3b, critical** (M2.11 ready): approve the bold bot, the reference mix of Bold and Committer, and the retuned L01.
- [ ] **D4, critical** (M2.7 ready): approve layouts 1-8 from the ASCII previews and the bot numbers; the levels are also playable on the PR's preview.
- [ ] **D5, critical** (M2.8 ready): approve layouts 9-16.
- [ ] **D6** (M2.9 ready; slack 1): play all 16 levels on the PR's preview, and comment one line per level. Merging freezes the levels.
- [ ] **D7, does not gate** (M2.10 ready): play a few levels in Training on the PR's preview, and check the scores and local bests.

### Round F: testnet deployment

- [ ] **F0, critical when it occurs** (M4.8 ready, only if M4.8 asked for a prover credential): approve the prover network's spend cap and set its credential as a cloud-environment variable, and as an Actions secret if a workflow proves, before M4.10 starts. M4.8 proved in the container and on Actions, so it asked for no credential, and F0 has not run. Round G2 runs this step if the owner chooses a prover network for players' runs (M5.5).
- [ ] **F1, critical** (M4.9, M4.12 ready):
  - Approve D2, or choose the backend if the gate failed with activations open (M4.9).
  - Read `ECONOMY.md` and accept the residual risks (M4.12).
- [ ] **F2, critical** (M4.14 open):
  - Create a testnet-only deployer key and a separate tester key, as cloud-environment variables.
  - Fund both with Arbitrum Sepolia ETH.
  - Approve the deployment. M4.14's work continues in a fresh session.
- [x] **F3** (M4.14 merged; before G3 recruits testers): done on 2026-11-10.
  - Make the repository public in GitHub's settings, which only you can do (§15, question 15).
  - Then switch CI to the public profile (§1.3, P14): an agent's follow-up PR changes the workflows' triggers (`docs/TOOLING.md`), and you merge it.
- [x] **F4, critical** (M5.10 ready: its fixtures, fork rehearsal and preflight done): approve deploying generation 2 on Arbitrum Sepolia from M5.10's PR head: `ZkReferee` over RISC Zero's 3.1 emergency stop `0xA1DCB16cb765b3CA71605339F0C37Bfe0F60bA29`, image id `0xc9634ada…15a8`, rules version 2, the deployer as operator and treasury as in generation 1. An agent session with `DEPLOYER_KEY` deploys it and records it in the PR; then merge M5.10. Once M5.10's done-when lines are ticked, M5.9's 3.1.0 GPU session can start (G2b).
- [x] **F5, critical** (M5.11 ready): approve the proving-cycle cap's mechanism and value, and testnet-1's grace, by merging M5.11. Done on 2026-11-27: the owner merged M5.11 (`0d79d99`) in #105.
- [x] **F6, critical** (M5.17 ready: M5.12, M5.15 and M5.16 merged, the fork rehearsal and preflight done): approve deploying generation 3 on Arbitrum Sepolia from M5.17's PR head, at rules version 5 with the v1 payout, as generation 2 was deployed. Approved in advance (owner, 2026-11-28: "you have my approval for F6 already"); deployed from `e658bc9` the same day ([`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) §9).
- [ ] **F7** (M5.19 ready): play levels 10, 13, 15 and 16 with twin bosses on the PR preview, and approve them.
- [x] **F8, critical** (M5.24 merged, its four fixtures proven again on rules version 6, the fork rehearsal and preflight done): approve deploying generation 4 on Arbitrum Sepolia, the `ZkReferee` of rules version 6 with image id `0x796e514e…7d22`, as generation 3 was deployed; testnet-1 opens on it. Approved (owner, 2026-11-29: "do it for testnet-1"), under generation 3's F6 gates; M5.25 deployed it from `ee6f42b` the same day ([`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) §10).
- [ ] **F9** (M5.42 ready: M5.39 and M5.40 merged, the fork rehearsal and preflight done): approve deploying generation 5 on Arbitrum Sepolia from M5.42's PR head, with the keeper's `Challenge` (M5.39) and the image id of the core the break leaves, as generation 4 was deployed; testnet-2 opens on it.

### Round G: testnet season

- [x] **G2, critical** (M5.5 ready): done on 2026-11-11.
  - Choose the proving route for players' runs from the numbers M5.5 presents: a prover network on a capped account, whose spend cap you approve and whose credential you set (F0's step), or your own machine. The settlement grace follows from it. Answered: "GPU first, 48 h grace", since no prover network is left; M5.9 follows.
  - Approve the testnet-1 parameters. Answered: approved as M5.5 proposed them.
  - Add the prover credential as an Actions secret, if a prover network proves. `TESTER_KEY` already is one (round F2). Not needed: no prover network proves.
  - Approve the season-ops schedule. Answered: approved, with the daily bot run.
  - Testers report through GitHub issues. Only if the repository is still private (F3), name a form or a mailbox instead.
- [x] **G2b, critical** (M5.9 ready): done on 2026-11-26, on RunPod's secure cloud after two community machines failed. Rent a GPU machine, x86-64 Linux with an NVIDIA card of at least 16 GB and the CUDA toolkit (a RunPod community RTX 4090 pod, about 0.34 USD an hour, is suggested), install rzup's `risc0-groth16` 0.2.0 component, clone the repository at `/home/runner/work/jiro-ikusu/jiro-ikusu`, run `bash referee/zk/gpu-measure.sh --out /workspace/gpu-bench` (about 67 min of proving after the build, estimate), and attach the archive it names to M5.9's PR (`referee/zk/README.md`, Proving on a GPU).
- [ ] **G3, critical** (M5.6 open):
  - Recruit testers once the repository is public (F3), and approve opening the season.
  - Fund your browser wallet from an Arbitrum Sepolia faucet, play at least one run in the browser, keep the tester key funded, and name your run's id.
  - After the end, inside the 24 h grace, and at mid-season if the runbook's queue check asks for it, settle on a rented GPU as the runbook says: `settle.mjs --export`, `prove-runs.sh` on the GPU, then `settle.mjs` with the proofs, until nothing is left to settle, before end plus grace.
  - After the close, check the report.
- [ ] **G4** (M5.13 ready, after testnet-1): approve the settlement-cost design, hashes-only settlement, aggregation, the prover fee and the x402 proof endpoint, by merging M5.13.
- [ ] **G5** (M5.27 ready; does not gate the season): create an Alchemy key on the free plan, with Arbitrum Sepolia enabled (the owner's choice, 2026-11-30; M5.27's PR compares the free tiers), then add `https://arb-sepolia.g.alchemy.com/v2/<key>` as the Actions repository secret `ARBITRUM_SEPOLIA_RPC_URL`. On the operator's machine, export the URL as `ARBITRUM_SEPOLIA_RPC_URL` before `settle.mjs`, or, where a network secret injects `Authorization: Bearer <key>` for `arb-sepolia.g.alchemy.com`, `https://arb-sepolia.g.alchemy.com/v2/` with no key in it.
- [ ] **G6** (M5.28 ready; does not gate the season): give `CLOUDFLARE_API_TOKEN` D1 Edit and Workers Scripts Edit on the account, and Workers Routes Edit on the `jiro-ikusu.win` zone, then merge M5.28: the deploy on `main` creates the D1 database `jiro-ikusu-index`, applies its migration and deploys the Worker `jiro-ikusu-index` on `jiro-ikusu.win/api/index/*`. It needs no secret. About an hour later, once it has caught up, `https://jiro-ikusu.win/api/index/head` trails the chain by about a minute, and the season page says "Players from the season index".
- [ ] **G7** (M5.30 ready; does not gate the season): generate a token (`openssl rand -hex 32`), set it as the secret `INDEX_TOKEN` of the Worker `jiro-ikusu-index` (Workers & Pages, `jiro-ikusu-index`, Settings, Variables and Secrets), export the same value as `JIRO_INDEX_TOKEN` on the operator's machine, and merge M5.30; optionally add the WAF rate-limiting rule on `/api/*` of [`docs/DEPLOYMENT.md` §11](docs/DEPLOYMENT.md#11-the-season-index). Then `curl -s https://jiro-ikusu.win/api/index/head` answers 403, with the token it gives the head, and the season page still says "Players from the season index".
- [ ] **G8** (`docs/keeper-design/` ready, after testnet-1): approve the keeper design and answer its decisions K1 to K10, each with a recommendation ([`docs/keeper-design/` §12](docs/keeper-design/README.md#12-decisions-for-the-owner)); M5.38 then writes them into README.
- [ ] **G9** (M5.40 merged, before M5.42's deployment): generate a key for the keeper alone, never the deployer's, operator's or tester's; set it as the secret `KEEPER_KEY` of the Worker `jiro-ikusu-keeper` (Workers & Pages, `jiro-ikusu-keeper`, Settings, Variables and Secrets); fund its address with at most the cap K7 sets (0.005 ETH recommended) of Arbitrum Sepolia ETH; and, if M5.40 found the Free plan's CPU limit binding, move the account to the Workers Paid plan (K6).

### Round H: phone version

Put aside with M3.14-M3.23 on 2026-11-27 (owner), until the phone version resumes.

Device steps run on the PR's HTTPS preview, on your own phones: rows 1 and 3 of [`docs/PHONE.md` §9.5](docs/PHONE.md#95-devices) at least.

- [ ] **H1, critical** (M3.11 ready):
  - Answer the open decisions of `docs/PHONE.md` §12.1, OD1 and OD3-OD7. Answered on 2026-11-11: option (a) of each, the recommended one, which adopts D16 (§11: D16, P18-P20, P22, P23); OD2 stays open until M3.16 (P21).
  - Approve D16, and merge M3.11.
- [ ] **H2, critical** (M3.12 ready): run `docs/PHONE.md` Appendix A's checks on your phones, wallet browsers included, and paste the probe page's JSON. If the clock probe fails (A3), decide under its §1.3.
- [ ] **H3, critical** (M3.13, M3.14 ready):
  - Approve the README §2 sentence and the style guide amendments (M3.13).
  - Run the touch playtest with two other players on their own phones (A7), check A4b on your phones, and approve the touch parameters, `xHold` among them, and the guide amendments (M3.14).
- [ ] **H4** (M3.15 ready; slack 1): install the app on an iPhone and an Android phone, and check that it opens standalone.
- [ ] **H5** (M3.16, M3.17 ready; slack 2):
  - Choose the hidden-page policy and its threshold from the measured costs (OD2, P21), and approve the README §7.2 and §8.1 text. Merge M3.16 only when no run can be bought or committed on time.
  - The 60-s idle check on an iPhone and an Android phone (M3.17).
- [ ] **H6, critical** (M3.18 ready): connect from MetaMask's in-app browser on a phone, and check that the season shows.
- [ ] **H7, critical** (M3.19 open): provide a season accepting runs after testnet-1, such as testnet-2; fund the wallets; play Sepolia runs on phones in wallet browsers, at least one yourself, and name the run ids.
- [ ] **H8, conditional** (M3.21 ready, only if Challenge outside wallet browsers is wanted, P20):
  - Provide the devices and wallet apps, and a Reown project id if AppKit is tried; choose a connector or none (M3.21).
  - Play two Sepolia runs through the chosen connector on a phone (M3.22).
- [ ] **H9, optional** (M3.20 ready): play Training in airplane mode in the installed app, on an iPhone and an Android phone.

## 14. Risk register

| Risk | Mitigation | Retired by |
|---|---|---|
| Stylus activations stay paused (since 2026-10-02), so no Stylus referee can be deployed for the testnet season | Gas measured on nitro-devnode, where the pause doesn't apply (M4.2, M4.9); an activation reading from M4.3 on, so ZkReferee starts before D2 (M4.10); zk costs measured (M4.8, M4.9); D2 decided from a live reading (M4.9) | M4.9 |
| The container has no Docker daemon | nitro-devnode on GitHub Actions runners, triggered and read with the MCP tools (M4.2, M4.16); M0.2 also tries starting `dockerd` | M4.2 |
| Toolchains fail to install; GitHub API calls and release-note pages are refused | Pinned installers that fetch release assets, sha256-checked direct downloads where an installer insists on the API, versions read from the installed tools (M0.2); npm-hosted tools preferred; the contract toolchain follows the probe (P2) | M0.2 |
| Actions minutes run out: the organization's private repositories share a metered pool, ethblockdigger included | The private CI profile: merged `ci.yml` jobs, heavy workflows only on dispatch or the `ci:heavy` label, weekly schedules (M0.4); minutes per run and a monthly budget checked before heavy runs (§1.3). In November 2026 the budget ran low: the owner chose local checks only, and M4.10's `e2e.yml` run waits for the 1 December reset. The repository went public on 2026-11-10, after M4.14 settled a run, with unmetered minutes and the public CI profile from then on (round F3; §15, question 15) | Round F3 |
| Runners are too small for proving or the time gates | Time gates measured in the container; runner size recorded (M0.4); proving tried in both environments (M1.16, M1.17, M4.8) | M4.8 |
| Stylus gas exceeds 1M per level | Provisional numbers on the deployed wasm right after M1.9 (M4.2); the gate defined once on the 16 levels (§4) and measured in M4.9; an optimization item that keeps outcomes unchanged (M4.15); the user chooses if the gate still fails | M4.9 |
| The Stylus wasm exceeds 24 KB brotli | Size gate in CI from M4.1; `opt-level = "z"` in the `stylus` profile only | M4.1 |
| No zkVM passes the four checks, or CPU proving or wrapping is impractical | One trial per framework, including a wrapping attempt with peak RAM (M1.16, M1.17); an exit with user options (M1.12); real proofs in the container and on Actions (M4.8); a prover route chosen in round B3, or round F0 before M4.10 | M4.8 |
| A prover network needs real money on a mainnet chain | Its chain, token, minimum deposit and cost per proof recorded (M1.16, M1.17); a separate account with a spend cap the user approves (rounds B3, F0, and G2 for players' runs); other routes offered (question 7), and the owner's own machine for players' runs (M5.5) | M4.10; M5.5 for players' runs |
| Minions get trapped on 2-wide rails (D7) | The coverage property over every cell of the rail component, on 10,000 boards in CI and 100,000 locally and nightly, with one committed count each (M1.7); a replacement or an accepted rate specified and approved before it is built (M1.14, M1.15) | M1.7, or M1.15 |
| Targets disagree, through `usize` width, overflow, floats or iteration order | The M0.4 gates: lints including `indexing_slicing`, soft-float references in the project crates of a linked probe, no `usize` in state or codecs, overflow checks in every workspace root, three cross builds. Per-tick traces on native and wasm (M1.11); trace digests on the zk executor (M1.12); difffuzz across native, wasm and the executor (M1.13). The Stylus contract code under the TestVM, which runs natively (M4.1). The wasm build itself, deployed on nitro-devnode, on the vectors and the 200 fixed cases (M4.2). | M1.13, M4.2 |
| Spec gaps get resolved silently in code | The M0.5-M0.7 freeze; every rule unit of README §4 tagged or marked as rationale, checked in CI (M0.5, M0.4); every tag mapped to a vector or test, checked by test (M1.9); the `CLAUDE.md` sync table and the PR template for later gaps | M1.9 |
| A rule changes without a `RULES_VERSION` bump | The behavior-change definition (M0.1, PIN-13); `check-rules-version.sh` in the vectors-drift job, shown failing once (M1.9); the reverse check for optimizations (M4.15); no `core/` or `levels/` change while a season is open (M5.5) | M1.9 |
| Levels or rules change after costs were measured or a season opened | The level freeze at M2.9; the `CLAUDE.md` calibration rule; the runbook's freeze while a season is open (M5.5) | M2.9, M5.5 |
| A client on other rules than the season's takes a paid run that cannot settle | The season check before `startRun` (M5.2); a season-bound referee (M0.7, M4.5) | M5.2 |
| A page reload mid-level makes the whole run late | The level's journal is closed as README §7.2 specifies, so its ticks used follow the wall time (M0.7); IndexedDB persistence every second (M5.2); tested with a simulated reload (M5.2) | M5.2 |
| Browser timer lateness or background-tab throttling eats the commit slack | The absolute-deadline loop (M2.1); a hidden-tab warning (M5.7); the slack as a season parameter, sized from measurements (M5.5) | M5.5 |
| The commit slack is too tight for real players | Level transitions measured in a headless run of the Challenge page (M5.5) and the full commit's inclusion latency on Sepolia (M4.14); the slack set before the season opens (M5.5); deadline margins and misses in the season report (M5.6) | M5.5 |
| Season deadlines pass while no agent session is running | `season-ops.yml` on a daily schedule, never cancelled mid-run, failing on insolvency; `send_later` reminders for the season checkpoints (M5.8, M5.6) | M5.6 |
| Actions cannot prove players' whole runs: a whole six-level run takes about 9 to 11 h to prove on 4 CPUs (M4.14's prep, PR #67), up to 16 to 17 h for the gate set's heaviest (`docs/ECONOMY.md`); GitHub-hosted jobs stop at 6 h (`docs/VERIFICATION.md`), on a public repository's 4-vCPU runners too, and private-repository runners have 2 vCPUs and about 7 GB (§2) | `season-ops.yml` never proves on its runner (M5.5). M5.5 presents the proving route with measured numbers, and the owner chooses in round G2 between a prover network on a capped account (round F0's credential) and the owner's own machine | M5.5 |
| The settlement grace is too short for zk proving | Grace derived from the proving route the owner chose in round G2, a GPU rented by the hour, and checked against its measured time per run before the open (M5.5, M5.9); the operator settles in a session after the end of each 72-hour season, and also at mid-season when the runs expected at the end exceed what one card proves in the grace (`docs/SEASON_RUNBOOK.md` §5) | M5.5, M5.9 |
| RISC Zero stops the verifier a generation pins, or a published crate proves for another verifier than the one pinned | One check in deploy.mjs reads the stop a ZkReferee calls: the pinned one, not paused, over the verifier of the pinned selector. It runs before a deployment, in the preflight, before `season.mjs open`, and daily in `season-ops.yml`'s status, which fails when a season that is not closed sits on a stop that fails it. `forge test` verifies the crates' proofs against the submodule's `ControlID` and asserts its selector; the fork rehearsal verifies through the forked stop. A stopped verifier forces a new generation (`docs/DEPLOYMENT.md` §4). RISC Zero stopped its 3.0 verifier on 2026-11-19, noticed on 2026-11-26: M5.10 moves to 3.1.0, deploys generation 2 and adds the daily check | M5.10, for the 3.0 stop; not retired for later stops |
| Close and claim fail on Sepolia when they first matter | `testnet-0` closed and claimed in a rehearsal before `testnet-1` opens (M5.8) | M5.8 |
| The run commitment computed in Solidity diverges from the core's, or the Solidity run nonce from its fixtures | The ethers fixtures of `vectors/derivations.json`, read by both (M1.2, M4.4); the run nonce in Solidity only, and the draw in the core only (P17) | M4.4 |
| Inputs copied from public journals or precomputed for every boss start (README §7.4) | D14: seeded boss randomness, so no two runs share a game (M1.18, M1.5) | M1.5 |
| Real-time bots dominate paid play (README §7.4) | The entry fee, D10 qualification, journals published at commit and replayable (P5, M5.3), the optional bot-advantage study (M4.13), observation in the season report (M5.6) | Not retired; observed in M5.6 |
| Ephemeral sessions lose tools, measurements, work in progress or the user's replies | The tiered bootstrap and hook (M0.2); draft-PR claims and checkpoints; `subscribe_pr_activity`, or a `resume M<x>` session, for (user) lines (§1.2); every measurement committed | M0.2 |
| Imported ethskills steer agents against the spec, fetch unreviewed text, or send project details to a third party | A separate PR with sha256 pins, conflicts listed, and the user's review (M0.3); `feedback` not imported; the `CLAUDE.md` rule against fetching from or sending to ethskills.com (M0.1); the README stays authoritative | M0.3 |
| Toolchain drift changes the referee's bytes, or a zkVM's rustc lags the pin | Pinned rustc, binaryen and cargo-stylus; `--locked`; sha256 compared across clean builds (M4.1); a core MSRV from the zkVM toolchains, built in CI (M0.2, M1.1) | M4.1 |
| Keys in the agent's environment | Testnet-only keys, stored per the secrets table (§1.3); the prover credential in its own capped account; the preflight refuses any other chain id (M4.16) | M4.14 |
| Preview URLs are reachable by anyone who has them, while the repository is private | Asked in round A1 (§15, question 16); Cloudflare Access on the Pages project if the user wants previews private | M2.2 |
| A consensus bug is found in a live season's referee, which is immutable and has no pause | Accepted residual on testnet (M0.7, M4.12); a procedure listed as a pre-mainnet prerequisite (§16) | Out of scope (pre-mainnet) |
| Unaudited contracts, and the regulatory exposure of a paid pot | Testnet with test ETH only; the residual risks in `ECONOMY.md` (M4.12); an audit, a legal read with geo-gating as its fallback, and key custody listed as pre-mainnet prerequisites | Out of scope (pre-mainnet) |
| On a phone, an interruption costs a paid run ticks, lives or slack: iOS suspends a hidden page, a hide during the entropy wait or the `revealRun` prompt forfeits the run, and a slack sized on desktop may be too tight | The hidden-page policy (P21); controls released on hide; the reveal sent on return; the wake lock; saving every 250 ms; pre-buy notices; phone runs measured, and the next season's slack sized from desktop and phone runs | M3.16, M3.17, M3.19 |
| A revealed run is lost on a phone to a kill, eviction or the separate storage of Safari, the installed app and each wallet browser | `persist()`; the pre-buy notice; saving every 250 ms; Buy refused without IndexedDB. Accepted residual: journals are local until the commit. | M3.16, M3.17 |
| A cached or newly deployed build resumes a run under other rules | The resume guard; network-first navigations; the season check at Buy (M5.2); the runbook's freeze while a season is open | M3.17, M3.20 |
| Two honest-client policies in one season | M3.16 merges while no run can be bought or committed on time; later changes to the policy, H, the frame-gap bound or, once the touch controls are live on Challenge, `xHold` fall under the runbook's freeze (M3.11) | M3.11, M3.16 |
| Wallet browsers lack a feature, reload the tab or clear data | Feature checks with their own messages; device checks | M3.12, M3.18 |
| Touch players are handicapped in the shared ranking, or commit or stop a run by accident | X's hold measured and X placed apart from A and B (P19); the Stop hold; touch against keyboard compared in the report | M3.13, M3.14, M3.18, M3.19 |
| Browser or system gestures reload or leave the page mid-level | `touch-action` and `overscroll-behavior`; edge clearance. Residual: the edge gestures of iOS and Android that a page cannot block (A4b). | M3.14 |
| JavaScriptCore runs the wasm differently; iOS 27 runs it without JIT over `http://`; Lockdown Mode has no wasm | WebKit parity in CI; the vectors page on every device; HTTPS previews; a clear engine message | M3.12 |
| Phone players skew testnet-1's fast-cut measurement | No phone Challenge during testnet-1 (P23) | M5.6 |
| The installed app splits Training bests from the browser's, or freezes after backgrounding with a service worker on iOS | The install hint says so; backgrounding checked on an iPhone with the worker; the kill switch | M3.15, M3.20 |
| Every iOS fact is confirmed only in owner rounds, and a slipped round stalls M3; Apple restricts Home Screen web apps | Round H batched (§13); an optional device cloud; Safari tabs still work, and a Training-only wrapper is reconsidered | Not retired |

The M3 rows merge the risks of [`docs/PHONE.md` §13](docs/PHONE.md#13-risks), which states each in full.

## 15. Open questions

Each question has a default in this plan, and the item that settles it unless the user decides otherwise.

| # | Question | Plan default | Settled in |
|---|---|---|---|
| 1 | README §3 and §7.3 give the verifier as `verify(journal) → outcome`. The referee also needs the level bytes, the season weights and, for zk, a proof. Accept the wider interface? | `verifyRun` for a whole run and `verify` per level, both returning Outcomes with the decoded header fields and the draw slot, plus a `rulesVersion()` view | M0.7 |
| 2 | Settlement must check that each level is the one the draw assigned. Should the contracts compute the draw too? | No. The core returns `drawSlot`, the contract looks up each weight by level id and checks the slot, so the draw has one implementation. Either backend can return it, since both run the core. A Solidity draw only if the user prefers it. | M0.7, M4.4 |
| 3 | The deadline needs the sum of ticks used, which only replay reveals. Does ranking a run require all six levels to be settled? | Yes | M0.7 |
| 4 | README §7.3 says journals are published so anyone can replay them, but the commit carries only a hash. Where are they published? | In the `commitRun` calldata, which keeps README §7.3, §7.4 and §8.4. Alternatives: an offchain public store, or settled runs only with the README amended. | M0.7 |
| 5 | Does the 1M gas gate cover `verify` alone, or settlement overhead too? | `verify` alone, over the gate set of §4; the overhead is recorded separately | M4.9 |
| 6 | Is a nitro-devnode on a GitHub Actions runner acceptable as README §7.3's "local Arbitrum node"? | Yes | M4.2 |
| 7 | If Stylus stays paused, "settled on testnet" needs ZkReferee with real proofs, possibly from a paid prover. Is that acceptable, or should M4 accept a settlement on the local node plus measured zk costs? | ZkReferee on Sepolia | M4.9 |
| 8 | If D2 = zk, proving needs credentials that cannot live in a browser. Who proves, and how do run files reach the prover? | Settled by the owner on 2026-11-08 ("Rebuild from chain (Recommended)"): run files need not reach anyone. The operator's `web/scripts/settle.mjs` rebuilds every committed run's file from chain data, replays the runs offline, and proves and settles each player's best run (README §7.5). Players do nothing after committing, and any player can still prove and settle their own run until end plus grace. Where the operator proves is chosen in M5.5 (owner, 2026-11-08, "Decide at M5.5"): a prover network on a capped account, or the owner's own machine, since Actions cannot prove whole runs (§14). | Owner, 2026-11-08; built in M5.5 |
| 9 | A 7-day testnet season, against ethblockdigger's 14 days? | Settled by the owner on 2026-10-28: 14 days on testnet, likely on mainnet too. Replaced on testnet by the owner on 2026-11-29: 72-hour seasons from testnet-1, with 24 h breaks between them while the levels and parameters are adjusted; the mainnet length is open again (README §13 D12) | Owner, 2026-10-28; 2026-11-29 |
| 10 | When does `RULES_VERSION` bump during development? | On every behavior change: one that moves a committed vector's outcome, error code or trace, or implements a rule edit made after the rule was first implemented. First implementations of frozen rules don't bump it. M1.9's gate enforces this. | M0.5 |
| 11 | What happens if the page reloads mid-level in a Challenge run? | The level's journal is closed with the events received and an X at tick max(n, e + 1), where n is the ticks known to be processed and e the last event's tick, or with no X if the level has already ended (README §7.2), so the level keeps its claim and its ticks used follow the wall time; the run continues at the next level. | M5.2 |
| 12 | README §5 says the 16 levels are authored with the editor, but an agent cannot drive a GUI reliably. | ASCII sources compiled by the core codec, with the editor producing the same bytes; README §5 is amended | M2.4 |
| 13 | `GUIDELINES.md` references Cometh's `AGENTS_COMETH.md`. Copy it from ethblockdigger, or drop the reference? | Copy it | M0.1 |
| 14 | Neither repository has a license file. Which license applies? | Settled by the owner on 2026-10-28: MIT | Owner, 2026-10-28; committed in M0.1 |
| 15 | The repository is private, in an organization whose private repositories share 2,000 Actions minutes a month on the free plan, on 2-vCPU runners, with no branch protection or GitHub Pages. Can it be public, or which plan and spending limit apply? | Settled by the owner on 2026-10-28: private, on the free plan's minutes with the private CI profile, until a working version exists; then public, with the public CI profile. On 2026-11-08 the owner set the moment ("After M4.14 settles (Recommended)"): once M4.14 has settled a run on Arbitrum Sepolia, before testers are recruited for season 1. | Owner, 2026-10-28; recorded in M0.2 (P14). Owner, 2026-11-08; done in round F3, on 2026-11-10 |
| 16 | Cloudflare Pages previews are reachable by anyone who has the URL. Is that acceptable while the repository is private? | Settled by the owner on 2026-10-28: yes, previews stay public | Owner, 2026-10-28; applied in M2.2 |
| 17 | `skills-import.md` lists the ethskills `feedback` skill, which has no `name` field and posts notes to ethskills.com. Import it? | No; it is marked "not imported" | M0.3 |
| 18 | Settle a run in one transaction, or level by level? | One `settleRun` per run, which on zk means one proof per run as README §7.3 says; `settleLevel` stays as the fallback | M0.7 |

## 16. Deferred work

- **Superchallenge** (M6, D11). It stays in [`TODO.md`](TODO.md), which keeps its analysis and the bounty-rounds proposal. It needs its own design pass and a legal read before any work starts. Until then, v1 decoders reject journal mode 2 (M0.5). When it comes back, it reuses the level format and validity check (M1.3), the level tool and editor (M2.4, M2.5), and ethblockdigger's `MapNFT` and map renderer.
- **Proving service** (a later version): a third-party service that proves runs through an API and settles them for the player, with gasless claims, which need a new `Season` generation with signed claims and a relay-fee cap. Its design is in README §7.5.
- **Store builds** (D16, `docs/PHONE.md` OD6): no App Store or Google Play build while paid runs exist (owner, 2026-11-11). Both stores allow paid contests only under gambling licenses, and a store app would bring Training players with no path to Challenge. If store presence ever matters, a free, Training-only build on its own origin or path is the option to weigh ([`docs/PHONE.md` §1.4](docs/PHONE.md#14-why-no-store-build)).
- **Stylus gas optimization while activations are paused.** If M4.9's gate fails while activations are paused, M4.15 is marked "deferred" and runs when activations reopen, before any Stylus season. M4.9 deferred it on 2026-11-02 (gate maximum 11,599,408 gas, activations paused).
- **Pre-mainnet prerequisites** (not scheduled; listed in `docs/ECONOMY.md` from M0.7):
  - a professional audit of the contracts;
  - a legal read of the paid prize pool, with geo-gating as the fallback if the read requires it;
  - custody of the operator key behind `Season.open` and of the treasury address, for example a multisig;
  - a procedure for a consensus bug found in a live season's referee, which is immutable and has no pause of its own; it also covers a stopped verifier under a zk referee, whose next season opens with a new `ZkReferee` (M4.12);
  - an Arbitrum One deployment in native ETH, with a season length still open (D12), whose first season takes its weights from bot data (M0.7);
  - weights for later seasons from the previous season's public journals plus bot data (README §8.4), through a `calibrate --from-season <season>` mode;
  - fresh entropy per level (README §7.4);
  - season proof aggregation, hashes-only settlement and a prover fee, designed in M5.13;
  - a reactivation policy for the Stylus referee.
