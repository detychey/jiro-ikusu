// The About page (plan M5.21): every number its prose states, checked against the file that owns
// it (CLAUDE.md, "Owners of numbers"); the season terms it lists, from a season file or the chain;
// and the pins of the referee it shows.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARBITRUM_SEPOLIA, LOCAL } from "../src/chain/networks";
import { awaitingOpen, readLiveSeason, refereeFacts, seasonFileTerms, seasonName, termsFacts } from "../src/pages/about";
import { sourceConstant } from "./drive";

const repo = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, repo), "utf8");

/** The text of about.html, without its tags, its whitespace collapsed. */
const prose = read("web/about.html")
  .replace(/<[^>]+>/g, "")
  .replace(/\s+/g, " ");


const core = (name: string) => sourceConstant("core/src/consts.rs", name);
const W = core("W");
const TICK_HZ = core("TICK_HZ");
const RUN_LEVELS = core("RUN_LEVELS");
const SEASON_LEVELS = core("SEASON_LEVELS");

/** The level bytes of levels/<dir>, by file name in index order (README §5). */
function levelFiles(dir: string): [string, Buffer][] {
  return readdirSync(new URL(dir, repo))
    .filter((name) => name.endsWith(".bin"))
    .sort()
    .map((name) => [name, readFileSync(new URL(`${dir}${name}`, repo))]);
}

const LIVES_OFFSET = 469;
const TARGET_OFFSET = 470;
const levels = levelFiles("levels/");
const paid = levelFiles("levels/paid/");

/** The one value that `values` all equal. */
function single(values: number[]): number {
  const [first] = values;
  if (first === undefined || values.some((value) => value !== first)) throw new Error(`not one value: ${values.join(", ")}`);
  return first;
}

const extraLives = single(paid.map(([, bytes], i) => (bytes[LIVES_OFFSET] ?? 0) - (levels[i]?.[1][LIVES_OFFSET] ?? 0)));
const paidTargetBp = single(paid.map(([, bytes]) => bytes.readUInt16BE(TARGET_OFFSET)));
/** The levels with two bosses: level bytes v2, 478 bytes long (README §5). */
const twinLevels = levels.filter(([, bytes]) => bytes.length === 478).map(([name]) => String(Number(name.slice(0, 2))));
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

describe("the page's prose states the numbers of their owners", () => {
  it.each([
    ["the grid (README §4.1)", `a grid of ${W} × ${W} cells`],
    ["the tick rate (README §1)", `${TICK_HZ} ticks a second`],
    ["the protection after a hit (README §4.9)", `For ${core("INVULNERABLE_TICKS") / TICK_HZ} seconds after the hit`],
    ["the longest time limit (README §5)", `at most ${core("MAX_TICKS") / TICK_HZ / 60} minutes`],
    ["the twin-boss levels (README §5)", `Levels ${twinLevels.slice(0, -1).join(", ")} and ${twinLevels.at(-1)} have two bosses`],
    ["Training's levels (README §8.1)", `plays the ${SEASON_LEVELS} levels`],
    ["a run's games (README §8.2)", `A run is ${WORDS[RUN_LEVELS]} games: ${WORDS[RUN_LEVELS]} different levels`],
    [
      "the paid levels (README §8.2)",
      `the season's ${SEASON_LEVELS} paid levels, copies of the ${SEASON_LEVELS} levels with ${extraLives} more lives and a target of ${paidTargetBp / 100} %`,
    ],
    ["the entropy block (README §7.2)", `an Arbitrum block ${sourceConstant("contracts/src/ArbBlockhashEntropy.sol", "REVEAL_DELAY")} blocks ahead`],
    ["the reveal window (README §7.2)", `readable for ${sourceConstant("contracts/src/ArbBlockhashEntropy.sol", "READ_WINDOW")} blocks, about a minute`],
    ["the rake's cap (README §8.4)", `at most ${sourceConstant("contracts/src/Season.sol", "MAX_RAKE_BP") / 100} % in the contract`],
    ["the games of a run (README §8.4)", `${sourceConstant("contracts/src/Season.sol", "GAMES_PER_RUN")} per run bought`],
    ["the fee per game (README §8.4)", `the run fee / ${RUN_LEVELS}`],
    ["a season's levels (README §8.4)", `the ${SEASON_LEVELS} levels with their weights`],
  ])("%s", (_, phrase) => {
    expect(prose).toContain(phrase);
  });

  it.each([
    ["the entropy block's delay", "usually 10 to 20 seconds later"],
    ["the reveal window's length", "about a minute"],
  ])("as the README estimates %s", (_, phrase) => {
    expect([read("README.md").includes(phrase), prose.includes(phrase)]).toEqual([true, true]);
  });

  it("says, as README §8.2 does, that prizes depend on no ranking, and what the Season's Ranking orders (plan M5.33)", () => {
    const said = "Prizes depend on no ranking: there is no best run and no qualification.";
    const ranking = "orders players by projected prize, for display only.";
    expect([read("README.md").includes(said), read("README.md").includes(ranking), prose.includes(said), prose.includes(ranking), prose.includes("There is no ranking")]).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
  });

  it("says that a reload's closed level plays on standing still, as README §7.2 does since rules version 6 (plan M5.31)", () => {
    const rule = "a closed level plays on with the player standing still until it ends";
    const said = "A reload closes the level in play. It plays on without you, standing still, until it ends";
    expect([read("README.md").includes(rule), prose.includes(said), prose.includes("with the claim it had")]).toEqual([true, true, false]);
  });
});

/** seasons/testnet-1.json's terms: M5.16's, with the 72-hour length of D12 (owner, 2026-11-29), on rules version 6 (M5.24). */
const TESTNET_1 = { runFee: "176000000000000", rakeBp: 2_000, length: 259_200, grace: 86_400, commitSlack: 120, rulesVersion: 6 };

describe("a season file's terms", () => {
  it("are read from its fields", () => {
    expect(seasonFileTerms(TESTNET_1, "testnet-1")).toEqual({
      runFee: 176_000_000_000_000n,
      rakeBp: 2_000n,
      length: 259_200n,
      grace: 86_400n,
      commitSlack: 120n,
      rulesVersion: 6n,
    });
  });

  it("refuse a run fee that is not a wei amount", () => {
    expect(() => seasonFileTerms({ ...TESTNET_1, runFee: "0.000176" }, "bad")).toThrow("seasons/bad.json: runFee is not a wei amount");
  });

  it("refuse a missing parameter", () => {
    expect(() => seasonFileTerms({ ...TESTNET_1, grace: undefined }, "bad")).toThrow("seasons/bad.json: grace is not a whole number");
  });
});

const opened = { ...TESTNET_1, network: "arbitrum-sepolia", referee: "0x1097BDED737146D4A83Cf969a357e504FA028c5a" };
const unopened = { ...TESTNET_1, network: "arbitrum-sepolia", referee: null };

describe("the season file that awaits its open", () => {
  it("is the network's file whose referee is still null", () => {
    expect(awaitingOpen({ "../seasons/testnet-0.json": opened, "../seasons/testnet-1.json": unopened }, "arbitrum-sepolia")?.name).toBe("testnet-1");
  });

  it("is none once every file of the network has opened", () => {
    expect(awaitingOpen({ "../seasons/testnet-0.json": opened }, "arbitrum-sepolia")).toBeUndefined();
  });

  it("is never another network's", () => {
    expect(awaitingOpen({ "../seasons/testnet-1.json": unopened }, "local")).toBeUndefined();
  });

  it("cannot be told when two files await their open", () => {
    expect(() => awaitingOpen({ "a/testnet-1.json": unopened, "a/testnet-2.json": unopened }, "arbitrum-sepolia")).toThrow(
      "several season files await their open on arbitrum-sepolia: testnet-1, testnet-2",
    );
  });
});

describe("the season's terms as the page lists them", () => {
  it("add the fee per game, the average prize and the plain pot's average ticket", () => {
    const facts = termsFacts(seasonFileTerms(TESTNET_1, "testnet-1"));
    expect(facts.map(({ label, text }) => [label, text])).toEqual([
      ["Run fee", "0.000176 ETH"],
      ["Fee per game", "≈ 0.00002933 ETH: f, the run fee / 6"],
      ["Rake", "20 %: r, to the treasury"],
      ["Average prize", "≈ 0.00002347 ETH a game: (1 − r) × f"],
      ["Plain pot", "from an average ticket of 0.8: 1 − r"],
      ["Length", "3 d 0 h"],
      ["Settlement", "until 24 h after the end"],
      ["Commit slack", "120 s"],
      ["Rules version", "6"],
    ]);
  });
});

describe("a season onchain", () => {
  it("lasts from its start to its end", async () => {
    const season = {
      paramsOf: async () => ({ runFee: 60n, rakeBp: 2_000n, grace: 86_400n, commitSlack: 120n, rulesVersion: 6n, referee: "0x05" }),
      seasons: async () => ({ start: 1_000n, closed: false }),
      endOf: async () => 260_200n,
      settlementEndOf: async () => 346_600n,
    };
    expect((await readLiveSeason(season as never, 1n)).terms.length).toBe(259_200n);
  });

  it("is named by the label its open gave it", () => {
    expect(seasonName({ seasons: { "testnet-1": 1 } }, 1n)).toBe("Season 1 (testnet-1)");
  });

  it("is named by its number alone without a label", () => {
    expect(seasonName({ seasons: {} }, 2n)).toBe("Season 2");
  });
});

const PINS = {
  address: "0x535486F299cBafC23c2eea2Ad23829B05AffD825",
  imageId: "0x9a81d92cbf95714f2637b0a873dd403d2c498ba3db29a4308900e37088fecbdd",
  rulesVersion: 5n,
  verifier: "0xA1DCB16cb765b3CA71605339F0C37Bfe0F60bA29",
};

describe("the referee's pins", () => {
  it("link the referee and its verifier to the explorer, and the referee's source to Sourcify", () => {
    expect(refereeFacts(ARBITRUM_SEPOLIA, PINS)).toEqual([
      { label: "ZkReferee", text: PINS.address, href: `https://sepolia.arbiscan.io/address/${PINS.address}` },
      { label: "Source", text: "verified on Sourcify", href: `https://repo.sourcify.dev/421614/${PINS.address}` },
      { label: "Image id", text: PINS.imageId },
      { label: "Rules version", text: "5" },
      { label: "Verifier", text: `${PINS.verifier}, RISC Zero's emergency stop`, href: `https://sepolia.arbiscan.io/address/${PINS.verifier}` },
    ]);
  });

  it("link nothing on a network without an explorer", () => {
    expect(refereeFacts(LOCAL, PINS).map(({ label, href }) => [label, href])).toEqual([
      ["ZkReferee", undefined],
      ["Image id", undefined],
      ["Rules version", undefined],
      ["Verifier", undefined],
    ]);
  });
});
