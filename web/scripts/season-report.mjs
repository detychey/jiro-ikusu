// A season's data for its report and the level review between seasons (docs/SEASON_RUNBOOK.md §7,
// plan M5.6): every run of the season, read from chain data, and every committed journal replayed
// by the core, settled or not, as settle.mjs rebuilds them. It prints, per paid level, people's
// games apart from the house bot's (README §7.4, D22): the games, the share that ran out of lives,
// d, and the average ticket; and writes every game to a JSON file. It sends nothing.
// Usage: node web/scripts/season-report.mjs --network <network> --season <label> --bot <address> --out <file.json> [--rpc <url>]

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { hexlify, JsonRpcProvider } from "ethers";
import { createServer } from "vite";
import { rpcOf } from "../../scripts/contracts/deploy.mjs";

const WEB_ROOT = fileURLToPath(new URL("../", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WASM = join(process.env.CARGO_TARGET_DIR ?? join(REPO_ROOT, "target"), "wasm32-unknown-unknown", "release", "jiro_wasm.wasm");
const LEVELS_DIR = join(REPO_ROOT, "levels", "paid");
const USAGE = "usage: node web/scripts/season-report.mjs --network <network> --season <label> --bot <address> --out <file.json> [--rpc <url>]";

/** The paid levels' names and bytes, in index order, which is the order of the season's draw slots. */
function paidLevels() {
  return readdirSync(LEVELS_DIR)
    .filter((name) => name.endsWith(".bin"))
    .sort()
    .map((name) => ({ name: name.replace(/\.bin$/, ""), bytes: new Uint8Array(readFileSync(join(LEVELS_DIR, name))) }));
}

/** Per level, the games of `games`: their count, the share out of lives, d, and the average ticket. */
function levelStats(games) {
  const byLevel = new Map();
  for (const game of games) byLevel.set(game.level, [...(byLevel.get(game.level) ?? []), game]);
  return [...byLevel.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([level, played]) => ({
      level,
      games: played.length,
      d: played.filter((game) => game.endReason === "Out of lives").length / played.length,
      averageTicket: played.reduce((sum, game) => sum + game.ticketBp, 0) / played.length / 10_000,
    }));
}

async function main() {
  const { values } = parseArgs({ options: { network: { type: "string" }, season: { type: "string" }, bot: { type: "string" }, out: { type: "string" }, rpc: { type: "string" } } });
  if (values.network === undefined || values.season === undefined || values.bot === undefined || values.out === undefined) throw new Error(USAGE);
  const bot = values.bot.toLowerCase();
  const server = await createServer({ root: WEB_ROOT, logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom" });
  let provider;
  try {
    const load = (path) => server.ssrLoadModule(path);
    const { networkNamed } = await load("/src/chain/networks.ts");
    const { bundledDeployment, openBlockOf } = await load("/src/chain/deployments.ts");
    const { connectContracts } = await load("/src/chain/contracts.ts");
    const { committedRun } = await load("/src/chain/calldata.ts");
    const { Core } = await load("/src/core.ts");
    const { scoreRun, ticketOf } = await load("/src/run/score.ts");
    const { deadlineOf } = await load("/src/run/deadline.ts");
    const { logChunkBlocksOf } = await load("/src/chain/logs.ts");

    const network = networkNamed(values.network);
    const deployment = bundledDeployment(network);
    const number = deployment.seasons[values.season];
    if (number === undefined) throw new Error(`the newest generation of deployments/${values.network}.json holds no season ${values.season}`);
    const url = rpcOf(values.network, values.rpc);
    provider = new JsonRpcProvider(url, network.chainId, { staticNetwork: true, cacheTimeout: -1, batchMaxCount: 1 });
    const core = await Core.load(readFileSync(WASM));
    const levels = paidLevels();
    const contracts = connectContracts(deployment, provider);
    const season = BigInt(number);
    const { commitSlack } = await contracts.season.paramsOf(season);
    const readOptions = { openBlockOf: (label) => openBlockOf(deployment, label), logProvider: provider, chunk: logChunkBlocksOf(url) };

    const runs = [];
    const games = [];
    const runCount = await contracts.challenge.runCount();
    for (let runId = 1n; runId <= runCount; runId++) {
      const run = await contracts.challenge.runs(runId);
      if (run.season !== season) continue;
      const player = run.player.toLowerCase();
      const entry = { runId: Number(runId), player, bot: player === bot, revealed: run.revealedAt !== 0n, committed: run.committedAt !== 0n };
      runs.push(entry);
      if (!entry.committed) continue;
      const { file, weightsBp } = await committedRun(contracts, provider, core, levels.map(({ bytes }) => bytes), runId, readOptions);
      const { outcomes, tickets } = scoreRun(core, file, weightsBp);
      const deadline = deadlineOf(run.revealedAt, outcomes.map(({ ticksUsed }) => ticksUsed), commitSlack);
      entry.revealedAt = Number(run.revealedAt);
      entry.committedAt = Number(run.committedAt);
      entry.deadline = Number(deadline);
      entry.onTime = run.committedAt <= deadline;
      entry.tickets = tickets / 10_000;
      for (const [i, outcome] of outcomes.entries()) {
        const level = levels[file.drawSlots[i]];
        if (level === undefined || hexlify(level.bytes) !== file.levels[i].toLowerCase()) throw new Error(`run ${runId}'s level ${i} is not levels/paid's level of draw slot ${file.drawSlots[i]}`);
        games.push({
          runId: entry.runId,
          bot: entry.bot,
          onTime: entry.onTime,
          level: level.name,
          endReason: outcome.endReason,
          claimBp: outcome.claimBp,
          ticketBp: entry.onTime ? ticketOf(outcome, level.bytes) : 0,
          ticksUsed: outcome.ticksUsed,
        });
      }
    }
    writeFileSync(values.out, `${JSON.stringify({ network: values.network, season: values.season, runs, games }, null, 2)}\n`);

    const people = games.filter((game) => !game.bot);
    console.log(`${values.season}: ${runs.length} runs, ${runs.filter((run) => run.committed).length} committed, ${games.length} games replayed, ${people.length} of them people's`);
    console.log("| Level | People's games | Out of lives, d | People's average ticket |");
    console.log("|---|---:|---:|---:|");
    for (const { level, games: count, d, averageTicket } of levelStats(people)) {
      console.log(`| ${level} | ${count} | ${d.toFixed(2)} | ${averageTicket.toFixed(2)} |`);
    }
  } finally {
    provider?.destroy();
    await server.close();
  }
}

await main();
