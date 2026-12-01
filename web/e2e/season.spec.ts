// The Season's Ranking page (plan M5.33), on a stubbed Arbitrum Sepolia and season index: season 1
// is open with testnet-1's terms and three runs, two of a tester and one of the house bot, none
// committed. The page names itself in the nav, announces the phase with its time left apart,
// ranks the players by projected prize in a table with column headers and a caption, marks the
// house bot, and stacks each row below 512 px without scrolling sideways.

import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { Interface } from "ethers";

const PUBLIC_RPC = "https://sepolia-rollup.arbitrum.io/rpc";
const INDEX = "https://jiro-ikusu.win/api/index";
const TESTNET_1 = JSON.parse(readFileSync(new URL("../../seasons/testnet-1.json", import.meta.url), "utf8"));
const CONTRACTS = new Interface([
  "function currentSeason() view returns (uint256)",
  "function lastClosedSeason() view returns (uint256)",
  "function endOf(uint256) view returns (uint256)",
  "function settlementEndOf(uint256) view returns (uint256)",
  "function paramsOf(uint256) view returns (tuple(address referee, uint16 rulesVersion, bytes32[16] levelIds, uint16[16] weightsBp, uint256 runFee, uint16 rakeBp, uint64 length, uint64 grace, uint64 commitSlack))",
  "function seasons(uint256) view returns (uint256 start, bool closed, bytes32 refereeCodehash, uint256 fees, uint256 games, uint256 tickets, uint256 playersPot, uint256 totalClaimed)",
  "function tallyOf(uint256, address) view returns (uint64 games, uint128 tickets, bool claimed)",
  "function prizeOf(uint256, address) view returns (uint256)",
]);
const TESTER = "0xAC9ba72fb61aA7c31A95df0A8b6ebA6f41EF875e";
const HOUSE_BOT = "0x534379c3CB4119601811eCFE89DDd50bb4dF11B6";
const ZERO_WORD = `0x${"0".repeat(64)}`;
/** The latest block: 2 d 22 h before the season's end. */
const NOW = 1_796_068_900;
const END = NOW + 252_000;
const RUN_FEE = BigInt(TESTNET_1.runFee);
const GAMES: Record<string, bigint> = { [TESTER]: 12n, [HOUSE_BOT]: 6n };

/** Season.prizeOf with no tickets, below the plain pot: 80 % of the fees each player paid. */
const prizeOf = (player: string) => ((GAMES[player] ?? 0n) * RUN_FEE * 8_000n) / (6n * 10_000n);

function call(data: string): string {
  const parsed = CONTRACTS.parseTransaction({ data });
  if (parsed === null) throw new Error(`stub chain: no function ${data.slice(0, 10)}`);
  const { referee, rulesVersion, levelIds, weightsBp, rakeBp, length, grace, commitSlack } = TESTNET_1;
  const results: Record<string, () => unknown[]> = {
    currentSeason: () => [1n],
    lastClosedSeason: () => [0n],
    endOf: () => [BigInt(END)],
    settlementEndOf: () => [BigInt(END + grace)],
    paramsOf: () => [[referee ?? HOUSE_BOT, rulesVersion, levelIds, weightsBp, RUN_FEE, rakeBp, length, grace, commitSlack]],
    seasons: () => [BigInt(END - length), false, ZERO_WORD, 3n * RUN_FEE, 18n, 0n, 0n, 0n],
    tallyOf: () => [GAMES[String(parsed.args[1])] ?? 0n, 0n, false],
    prizeOf: () => [prizeOf(String(parsed.args[1]))],
  };
  const result = results[parsed.name];
  if (result === undefined) throw new Error(`stub chain: no ${parsed.name}`);
  return CONTRACTS.encodeFunctionResult(parsed.name, result());
}

async function stubSeason(page: Page): Promise<void> {
  const answer = ({ id, method, params }: { id: number; method: string; params?: [{ data?: string }] }) => {
    const results: Record<string, () => unknown> = {
      eth_chainId: () => "0x66eee",
      eth_blockNumber: () => "0x64",
      eth_call: () => call(params?.[0]?.data ?? "0x"),
      eth_getBlockByNumber: () => ({
        number: "0x64",
        hash: ZERO_WORD,
        parentHash: ZERO_WORD,
        timestamp: `0x${NOW.toString(16)}`,
        nonce: "0x0000000000000000",
        difficulty: "0x0",
        gasLimit: "0x1",
        gasUsed: "0x0",
        miner: HOUSE_BOT,
        extraData: "0x",
        baseFeePerGas: "0x0",
        transactions: [],
      }),
    };
    const result = results[method];
    if (result === undefined) throw new Error(`stub chain: no ${method}`);
    return { jsonrpc: "2.0", id, result: result() };
  };
  await page.route(PUBLIC_RPC, async (route) => {
    const request: unknown = route.request().postDataJSON();
    await route.fulfill({ json: Array.isArray(request) ? request.map(answer) : answer(request as never) });
  });
  const head = { network: "arbitrum-sepolia", chainId: 421614, blockNumber: 100, blockHash: ZERO_WORD, blockTimestamp: NOW, indexedAt: NOW };
  await page.route(`${INDEX}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const players = [
      { player: TESTER.toLowerCase(), runs: 2, tickets: "0" },
      { player: HOUSE_BOT.toLowerCase(), runs: 1, tickets: "0" },
    ];
    const json = path.includes("/seasons/") ? { head, number: 1, totals: { runs: 3, tickets: "0" }, players } : { head, runs: [] };
    await route.fulfill({ json, headers: { "Access-Control-Allow-Origin": "*" } });
  });
}

test("the Season's Ranking ranks the players by projected prize", async ({ page }) => {
  await stubSeason(page);
  await page.goto("/season.html");
  await expect(page.locator('header.bar nav a[aria-current="page"]')).toHaveText("Season's Ranking");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jiro-ikusu Season's Ranking");
  await expect(page.locator("#players caption")).toHaveText("Season 1's players, by projected prize");
  await expect(page.locator('#players th[scope="col"]')).toHaveText(["#", "Player", "Projected prize", "Tickets (projected · settled)", "Games"]);
  await expect(page.locator("#players tbody tr").first().locator("td")).toHaveText(["1", "0xAC9b…875e", "0.0002816 ETH (80 %)", "0.0000\u00a0·\u00a00.0000", "12"]);
  await expect(page.locator("#players tbody tr").nth(1).locator("td").nth(1)).toHaveText("0x5343…11B6 House bot");
  await expect(page.locator("#players span[title]").first()).toHaveAttribute("title", TESTER);
  await expect(page.locator("#projection-note")).toHaveText("Projected: every run with a ticket above 0 is settled by Fri 4 Dec, 18:01 UTC. Settled so far: 0 of 0.");
});

test("the Season's Ranking announces the phase apart from its time left", async ({ page }) => {
  await stubSeason(page);
  await page.goto("/season.html");
  await expect(page.locator("#season-phase")).toHaveText(/^Open: runs on sale until Thu 3 Dec, .*18:01 UTC/);
  await expect(page.locator("#season-left")).toHaveText(/^, 2 d 2[12] h left\.$/);
  await expect(page.locator("#season-left")).not.toHaveAttribute("role", "status");
});

test("the Season's Ranking keeps to the screen's width", async ({ page }) => {
  await stubSeason(page);
  await page.goto("/season.html");
  await expect(page.locator("#players tbody tr")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("the footer's Tools line leads to Replay and Editor", async ({ page }) => {
  await stubSeason(page);
  await page.goto("/season.html");
  await page.locator("footer .tools").getByRole("link", { name: "Editor" }).click();
  await expect(page.locator('footer .tools a[aria-current="page"]')).toHaveText("Editor");
});
