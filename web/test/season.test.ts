// The Season's Ranking page (plan M5.3, M5.33): where the season stands, announced once a phase,
// with its time left; when anyone may close it; the players' pot; each ranked row; the times in
// the reader's zone and UTC; and the prize of README §8.4 as Season computes it.

import { Interface } from "ethers";
import { describe, expect, it } from "vitest";
import { CHALLENGE_ABI } from "../src/chain/bindings/Challenge";
import { SEASON_ABI } from "../src/chain/bindings/Season";
import type { Contracts } from "../src/chain/contracts";
import { closable, phaseClock, phaseOf, phaseText, playerTag, prizeText, projectionNote, rankedCells, readSeason, timeLeftText } from "../src/pages/season";
import { countdown, localAndUtcMinute, prizeOf } from "../src/run/season";
import { shippedLevels } from "./challenge";
import { loadEngine } from "./drive";

/** testnet-1's end, Thu 3 Dec 2026, 18:01:40 UTC, and its settlement's, a day later. */
const END = 1_796_320_900n;
const SETTLEMENT_END = END + 86_400n;
const PARIS = "Europe/Paris";

function phaseView(closed = false, closesNext = true) {
  return { facts: { end: END }, settlementEnd: SETTLEMENT_END, closed, closesNext };
}

describe("the season's phase", () => {
  it.each([
    ["open", END - 1n, phaseView()],
    ["ended", END, phaseView()],
    ["ended", SETTLEMENT_END, phaseView()],
    ["closable", SETTLEMENT_END + 1n, phaseView()],
    ["waiting", SETTLEMENT_END + 1n, phaseView(false, false)],
    ["closed", SETTLEMENT_END + 1n, phaseView(true)],
  ] as const)("is %s at %s", (phase, now, view) => {
    expect(phaseOf(view, now)).toBe(phase);
  });

  it.each([
    ["open", "Open: runs on sale until Thu 3 Dec, 19:01 your time (18:01 UTC)"],
    ["ended", "Ended Thu 3 Dec, 18:01 UTC. The operator is settling runs until Fri 4 Dec, 18:01 UTC; prizes can be collected after that."],
    ["closable", "Settlement is over. Prizes open once the season is closed; anyone can close it:"],
    ["waiting", "Settlement is over. Prizes open once the season is closed, after the seasons before it."],
    ["closed", "Closed: prizes never expire."],
  ] as const)("reads, %s: %s", (phase, text) => {
    expect(phaseText(phase, phaseView(), PARIS)).toBe(text);
  });

  it("points to the Season's Ranking page for the close where no button follows", () => {
    expect(phaseText("closable", phaseView(), PARIS, false)).toBe("Settlement is over. Prizes open once the season is closed; anyone can close it on the Season's Ranking page.");
  });

  it("gives the time left while the season is open", () => {
    expect(timeLeftText("open", phaseView(), END - 252_000n)).toBe(", 2 d 22 h left.");
  });

  it("gives no time left once the season has ended", () => {
    expect(timeLeftText("ended", phaseView(), END)).toBe("");
  });
});

/** An element's text alone, as the phase clock writes it, counting its writes. */
function fakeElement() {
  let text = "";
  const writes: string[] = [];
  return {
    writes,
    element: {
      get textContent() {
        return text;
      },
      set textContent(value: string) {
        text = value;
        writes.push(value);
      },
    } as unknown as HTMLElement,
  };
}

describe("the phase clock", () => {
  it("announces the phase once while it lasts, however often it ticks", () => {
    const [status, left] = [fakeElement(), fakeElement()];
    let now = END - 7_200n;
    const tick = phaseClock(() => phaseView(), () => now, { status: status.element, left: left.element, timeZone: PARIS });
    for (; now < END - 7_100n; now += 1n) tick();
    expect(status.writes).toEqual(["Open: runs on sale until Thu 3 Dec, 19:01 your time (18:01 UTC)"]);
  });

  it("rewrites the time left above an hour once a minute at most", () => {
    const [status, left] = [fakeElement(), fakeElement()];
    let now = END - 7_200n;
    const tick = phaseClock(() => phaseView(), () => now, { status: status.element, left: left.element, timeZone: PARIS });
    for (; now < END - 7_080n; now += 1n) tick();
    expect(left.writes).toEqual([", 2 h 0 min left.", ", 1 h 59 min left.", ", 1 h 58 min left."]);
  });

  it("announces the next phase when it comes", () => {
    const [status, left] = [fakeElement(), fakeElement()];
    let now = END - 1n;
    const tick = phaseClock(() => phaseView(), () => now, { status: status.element, left: left.element, timeZone: PARIS });
    tick();
    now = END;
    tick();
    expect(status.writes.length).toBe(2);
  });
});

describe("a time", () => {
  it("is in the reader's zone, then in UTC", () => {
    expect(localAndUtcMinute(END, PARIS)).toBe("Thu 3 Dec, 19:01 your time (18:01 UTC)");
  });

  it("is in UTC alone for a reader on UTC", () => {
    expect(localAndUtcMinute(END, "UTC")).toBe("Thu 3 Dec, 18:01 UTC");
  });

  it("names the UTC day when the reader's day differs", () => {
    expect(localAndUtcMinute(END, "Asia/Tokyo")).toBe("Fri 4 Dec, 03:01 your time (Thu 3 Dec, 18:01 UTC)");
  });
});

describe("a countdown", () => {
  it.each([
    [252_000n, "2 d 22 h"],
    [3_661n, "1 h 1 min"],
    [2_530n, "42 min 10 s"],
    [10n, "10 s"],
  ])("of %s s reads %s", (seconds, text) => {
    expect(countdown(seconds)).toBe(text);
  });
});

describe("a player's prize, as Season.prizeOf computes it (README §8.4)", () => {
  /** README §8.4's second example: tickets 1, 1, 0, 0, 0 at r = 20 %, f = 100 wei: f twice, 0.667 f three times. */
  const sums = { fees: 3_000n, rakeBp: 2_000n, games: 5n, tickets: 20_000n };

  it("pays a perfect game its fee below the plain pot", () => {
    expect(prizeOf(sums, { games: 1n, tickets: 10_000n })).toBe(600n);
  });

  it("pays a lost game L below the plain pot", () => {
    expect(prizeOf(sums, { games: 1n, tickets: 0n })).toBe(400n);
  });

  it("shares the plain pot by tickets from an average ticket of 1 − r", () => {
    expect(prizeOf({ fees: 1_000n, rakeBp: 2_000n, games: 2n, tickets: 18_000n }, { games: 1n, tickets: 10_000n })).toBe(444n);
  });

  it("is 0 for a player with no games", () => {
    expect(prizeOf(sums, { games: 0n, tickets: 0n })).toBe(0n);
  });
});

const ROW = { player: "0xAC9ba72fb61aA7c31A95df0A8b6ebA6f41EF875e", runs: 2, games: 12n, tickets: 45_000n, prize: 300n, projectedTickets: 90_000n, projectedPrize: 324_400_000_000_000n };

describe("a ranked row", () => {
  it("shows the projected prize, its share of the fees, both tickets and the games", () => {
    expect(rankedCells(ROW, 1, 176_000_000_000_000n, true)).toEqual([
      ["#", "1"],
      ["Player", "0xAC9b…875e"],
      ["Projected prize", "0.0003244 ETH (92 %)"],
      ["Tickets (projected · settled)", "9.0000\u00a0·\u00a04.5000"],
      ["Games", "12"],
    ]);
  });

  it("shows Season's prize and settled tickets once nothing settles any more", () => {
    expect(rankedCells({ ...ROW, claimed: 300n }, 1, 176_000_000_000_000n, false).slice(2, 4)).toEqual([
      ["Prize", "0.0003244 ETH (92 %), collected"],
      ["Tickets", "4.5000"],
    ]);
  });

  it("marks the connected wallet's row", () => {
    expect(playerTag(ROW.player, ROW.player.toLowerCase(), 421614)).toBe("You");
  });

  it("marks the house bot's row", () => {
    expect(playerTag("0x534379c3CB4119601811eCFE89DDd50bb4dF11B6", undefined, 421614)).toBe("House bot");
  });

  it("marks no other row", () => {
    expect(playerTag(ROW.player, undefined, 421614)).toBeUndefined();
  });

  it("rounds a prize to 4 significant digits, marked", () => {
    expect(prizeText(162_245_000_000_000n, 176_000_000_000_000n)).toBe("≈ 0.0001622 ETH (92 %)");
  });
});

describe("the projection's note", () => {
  const ranking = { rows: [], settled: 1, scoring: 3, notes: [] };

  it("says when every scoring run settles, and how many have", () => {
    expect(projectionNote({ final: false, projected: true, closed: false, settlementEnd: SETTLEMENT_END, ranking })).toBe(
      "Projected: every run with a ticket above 0 is settled by Fri 4 Dec, 18:01 UTC. Settled so far: 1 of 3.",
    );
  });

  it("says the prizes are Season's once settlement is over", () => {
    expect(projectionNote({ final: true, projected: false, closed: false, settlementEnd: SETTLEMENT_END, ranking })).toBe(
      "Settlement is over: these are the prizes Season pays once the season is closed.",
    );
  });
});

describe("the close", () => {
  it("is not offered at the last second of the settlement", () => {
    expect(closable(phaseView(), SETTLEMENT_END)).toBe(false);
  });

  it("is offered once the settlement has ended", () => {
    expect(closable(phaseView(), SETTLEMENT_END + 1n)).toBe(true);
  });

  it("is not offered while an earlier season is still open", () => {
    expect(closable(phaseView(false, false), SETTLEMENT_END + 1n)).toBe(false);
  });
});

/** Season 1 with fees of 1,000 wei, a 10 % rake, and no run; closed, its players' pot is 900 wei. */
function seasonOne(closed: boolean) {
  const season = {
    interface: new Interface(SEASON_ABI),
    getAddress: async () => "0x0000000000000000000000000000000000000005",
    paramsOf: async () => ({ runFee: 50n, rulesVersion: 2n, rakeBp: 1_000n, grace: 172_800n, commitSlack: 120n }),
    seasons: async () => ({ start: 1n, closed, fees: 1_000n, games: 0n, tickets: 0n, playersPot: closed ? 900n : 0n }),
    endOf: async () => END,
    settlementEndOf: async () => SETTLEMENT_END,
    lastClosedSeason: async () => (closed ? 1n : 0n),
  };
  const challenge = { interface: new Interface(CHALLENGE_ABI), getAddress: async () => "0x0000000000000000000000000000000000000006" };
  const provider = { getBlockNumber: async () => 0, getBlock: async () => ({ number: 0, timestamp: 1 }), getLogs: async () => [] };
  return { contracts: { season, challenge } as unknown as Contracts, provider: provider as never };
}

describe("the players' pot of the claims", () => {
  it("is projected from the fees and the rake while the season is open", async () => {
    const { contracts, provider } = seasonOne(false);
    expect((await readSeason(contracts, provider, 1n)).playersPot).toBe(900n);
  });

  it("is the contract's once the season has closed", async () => {
    const { contracts, provider } = seasonOne(true);
    expect((await readSeason(contracts, provider, 1n)).playersPot).toBe(900n);
  });
});

describe("the projection", () => {
  it("falls back to Season's prizes, and says why, when the page cannot replay the season", async () => {
    const { contracts, provider } = seasonOne(false);
    const replays = { core: await loadEngine(), levels: shippedLevels(), cache: new Map() };
    const view = await readSeason(contracts, provider, 1n, { replays });
    expect([view.projected, view.ranking.notes]).toEqual([
      false,
      [
        `Prizes could not be projected (this page cannot play the season: it accepts rules version 2, and the page plays rules version ${replays.core.rulesVersion}): they are what Season would pay if the season closed now.`,
      ],
    ]);
  });
});
