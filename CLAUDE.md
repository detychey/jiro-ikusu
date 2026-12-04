# CLAUDE.md

@.claude/AGENTS_COMETH.md

## Project

Jiro-ikusu: a territory-capture arcade game, played in the browser, with paid Challenge runs verified onchain on Arbitrum. A phone version, the same web client made touch-first, is milestone M3 (README §13 D16).

- [`README.md`](README.md) is the normative specification. If a skill, this file or the plan disagrees with it, the README wins.
- [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) is the work breakdown. Follow its §1 to pick up, claim and finish a work item: one item, one pull request.

## Project rules

- **ethskills.** Use the committed copies under `.claude/skills/`. Never fetch from or send anything to ethskills.com, including the `feedback` skill's POST and the "send a note via feedback" lines of other ethskills, unless the user asks for it in the current session.
- **Status lines.** Milestone-closing PRs update the README status line and the plan's status line.
- **Alchemy is for the operator's scripts only.** `ARBITRUM_SEPOLIA_RPC_URL` (Alchemy's free tier, 300 CU/s) serves `settle.mjs`, `season.mjs` and `season-ops.yml`. Never send it chained or looped requests of your own, such as a block-by-block scan, a loop of `eth_getBlockByNumber`, or batched calls: a scan on 2026-12-01 hit its rate limit (owner, 2026-12-02). For one-off investigations, read through https://arbitrum-sepolia-rpc.publicnode.com or the season index (`docs/INDEXER.md`), with a pause between calls.

### Keep related files in sync

**Behavior change** means a change that alters the outcome, error code or trace of a committed vector, or that implements an edit to README §4-§6 rule text made after that rule was first implemented. Implementing a frozen rule for the first time is not a behavior change: `RULES_VERSION` stays, and vectors are added, not modified. M1.9's version gate checks this.

| A change to | Also, in the same PR |
|---|---|
| `core/src/**` that changes behavior | Bump `RULES_VERSION`. Update README §4-§6, and §7.3, §8.2 or §8.4 where the Outcome, the draw or level scores change. Regenerate `vectors/` and explain the moved outcomes. Once M2.6 has merged, rerun the playtest, regenerate its report and rebuild `levels/README.md`, whose measured clear rates come from it. Once M2.9 has merged, rerun `calibrate --check`: regenerate the calibration file in place until a season that references it has opened, and write a new calibration file for a new season after that. |
| a byte format | Bump the format's version; regenerate `vectors/format/` |
| `core/src/consts.rs` | README §2, §4 and §5 |
| `levels/src/**` | Rebuild `levels/*.bin` and `levels/README.md`. Once M2.6 has merged, the playtest report, then `levels/README.md` again, whose measured clear rates come from it. Once M2.9 has merged, the calibration rule above. |
| `levels/targets.json` or `tools/src/bots/**` | Rerun `playtest --check levels/targets.json` and regenerate its report in `reports/`, then rebuild `levels/README.md`, whose measured clear rates come from it. Once M2.9 has merged, the calibration rule above. |
| `seasons/*.json` | README §8.4 and `docs/ECONOMY.md` |
| `contracts/src/**` | README §7 and §8, if a frozen rule or range changes; regenerate `contracts/abi/` (from M4.3); the threat table of `docs/ECONOMY.md`, if a mitigation moved |
| `brand/**` | Run `node brand/build.mjs` and commit `web/public/`. Update `docs/STYLE_GUIDE.md` when a rule, or a value it quotes, changes. |
| a color in `web/src/render.ts` or `web/src/style.css` | Update `brand/src/palette.txt`, run `node brand/build.mjs` and commit `web/public/`; a change to the boss also updates `SPAWN_AREA_COLOR` in `web/src/pages/editor.ts` |
| the touch module (`web/src/touch.ts`), the phone play view, the hidden-page policy, the run store's save interval (`SAVE_INTERVAL_MS`) or the service worker | Update `docs/PHONE.md` where it owns the number or the policy. A change to the hidden-page policy, its threshold H, the frame-gap bound or, once the touch controls are live on Challenge, `xHold` merges only while no run can be bought or committed on time (`docs/SEASON_RUNBOOK.md` §2). |

Owners of numbers: README §4 and §5 own the game's rule numbers and defaults; README §7 and §8 own those of runs, settlement and seasons, parameter ranges included; `levels/README.md`, generated from `levels/src/`, owns the per-level knobs; `levels/targets.json` owns the reference mix of playtest bots, the target clear rates, their tolerance and the claim floor (README §5, P11); `seasons/*.json` own the season parameters; `docs/ECONOMY.md` derives from them and owns none. `docs/PHONE.md` owns the phone client's parameters: the touch geometry and holds, the play view's reserves and compact HUD, the bound that marks a frame gap as hidden, the run store's save interval, the hidden-page threshold, the service worker's navigation timeout and the device matrix. `brand/src/` owns the identity's coordinates, glyph bitmaps, palette hex values and checksums; `docs/STYLE_GUIDE.md` owns its rules.
