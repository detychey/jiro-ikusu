// The Challenge page's run view and landing (plan M5.32): how it says times, levels, claims and
// tickets; the run clock's line in each phase; the field's countdowns and level ends; the results;
// a stored run on load; the season card; the wallet it detects; and the plain messages of a
// failed step, by the contract's revert.

import { AbiCoder, type ContractRunner, Interface, makeError } from "ethers";
import { describe, expect, it } from "vitest";
import { CHALLENGE_ABI, connectChallenge } from "../src/chain/bindings/Challenge";
import { ContractFailure, revertNameOf } from "../src/chain/contracts";
import { RunFailure, stepFailure, unsentPurchaseFailure } from "../src/run/failure";
import { claimText, clockText, durationText, levelLabel, ticketText, timeLeftText } from "../src/run/text";
import { detectWallet, seasonCardText } from "../src/pages/landing";
import { clockLine, countdownLine, levelEndDetail, nextText, resultText, storedRunText, ticketsLine } from "../src/pages/runView";

describe("the run's texts", () => {
  it.each([
    [52_000, "0:52"],
    [104_000, "1:44"],
    [51_001, "0:52"],
    [0, "0:00"],
    [-5_000, "0:00"],
  ])("a clock of %i ms reads %s", (ms, text) => {
    expect(clockText(ms)).toBe(text);
  });

  it.each([
    [225n, "3 min 45 s"],
    [120n, "2 min"],
    [45n, "45 s"],
  ])("a duration of %i s reads %s", (seconds, text) => {
    expect(durationText(seconds)).toBe(text);
  });

  it("names a shipped level by its word and number", () => {
    expect(levelLabel("03-heavy")).toBe("Heavy (03)");
  });

  it("rounds a claim down, so that a level short of its target never reads as reaching it", () => {
    expect(claimText(4_999, 5_000)).toBe("49.9 % of 50 %");
  });

  it("rounds a ticket down to two places", () => {
    expect(ticketText(9_999)).toBe("0.99");
  });

  it.each([
    [254_000n, "2 d 22 h"],
    [18_720n, "5 h 12 min"],
    [720n, "12 min"],
    [30n, "under a minute"],
  ])("a season with %i s left reads %s", (seconds, text) => {
    expect(timeLeftText(seconds)).toBe(text);
  });
});

describe("the run clock's line", () => {
  it.each([
    ["draw", 11_200, "Drawing your levels: ~12 s"],
    ["reveal", 52_000, "Confirm the reveal within 0:52"],
    ["reveal", 0, "The reveal window has closed."],
    ["play", 104_000, "Time to spare 1:44"],
    ["play", 0, "Late: this run earns no tickets"],
    ["commit", 112_000, "Confirm the commit within 1:52"],
    ["commit", -1_000, "Late: this run earns no tickets"],
  ] as const)("in the %s phase, %i ms before its deadline, reads %s", (phase, left, text) => {
    expect(clockLine({ phase, until: 0 }, left)).toBe(text);
  });
});

describe("the field's overlay", () => {
  it.each([
    [3, "Level 3 of 6 · Ring (12) · 3"],
    [2, "Level 3 of 6 · Ring (12) · 3 · 2"],
    [1, "Level 3 of 6 · Ring (12) · 3 · 2 · 1"],
  ])("counts down whole seconds, %i left, naming the next level", (left, text) => {
    expect(countdownLine("Level 3 of 6 · Ring (12)", left, 3)).toBe(text);
  });

  it("gives a level's claim of its target and its ticket", () => {
    expect(levelEndDetail("Time limit", 2_000, 5_000, 4_000)).toBe("Claim 20.0 % of 50 % · ticket 0.40");
  });

  it("says that the last life lost scores the level 0", () => {
    expect(levelEndDetail("Out of lives", 4_000, 5_000, 0)).toBe("Your last life was lost, so this level scores 0.");
  });
});

describe("the results", () => {
  it("give each level's end, claim and ticket", () => {
    expect(resultText("Cleared", 5_230, 5_000, 10_000)).toBe("Cleared · 52.3 % of 50 % · ticket 1.00");
  });

  it("count the run's tickets", () => {
    expect(ticketsLine(46_200, true)).toBe("Tickets 4.62 of 6");
  });

  it("count no ticket for a run committed late", () => {
    expect(ticketsLine(46_200, false)).toBe("Tickets 0.00 of 6: the run was committed late, so every game's ticket is 0 (on time, they would have made 4.62).");
  });

  it("say when the run settles and its prize can be collected", () => {
    expect(nextText(1_796_320_900n, 86_400n)).toBe("What's next: runs are settled after the season ends (Thu 3 Dec, 18:01 UTC); collect your prize from Fri 4 Dec, 18:01 UTC on ");
  });
});

describe("a run this browser holds, shown on load", () => {
  const reveal = { runNonce: "0x00", revealedAt: 1, chainOffsetMs: 0, drawSlots: [0, 1, 2, 3, 4, 5] };

  it("in play, with the level a reload interrupted", () => {
    expect(storedRunText({ runId: "12", reveal, journals: ["0x"], live: { levelIndex: 1, events: [], ticks: 9 } })).toBe(
      "Run 12 is in progress (level 2 of 6). Its clock is running.",
    );
  });

  it("not revealed yet", () => {
    expect(storedRunText({ runId: "12", reveal: undefined, journals: [], live: undefined })).toBe(
      "Run 12 is bought and waits for its reveal, within about a minute of its purchase.",
    );
  });

  it("played, waiting for its commit", () => {
    expect(storedRunText({ runId: "12", reveal, journals: Array(6).fill("0x"), live: undefined })).toBe(
      "Run 12 has played its six levels and waits for its commit. Its clock is running.",
    );
  });
});

describe("the season card", () => {
  const card = { number: 1n, accepting: true, runFee: 176_000_000_000_000n, end: 1_796_320_900n, fees: 1_000_000_000_000_000n, rakeBp: 2_000n };
  const eth = (wei: bigint) => `${wei} wei`;

  it("shows an open season's time left, price and pot", () => {
    expect(seasonCardText(card, card.end - 254_000n, eth)).toBe(
      "Season 1 · open · 2 d 22 h left · a run: 176000000000000 wei plus gas, 6 levels · the pot so far: 800000000000000 wei",
    );
  });

  it("shows when a season ended", () => {
    expect(seasonCardText({ ...card, accepting: false }, card.end + 10n, eth)).toBe(
      "Season 1 · ended Thu 3 Dec, 18:01 UTC · no season accepts runs now · its pot: 800000000000000 wei",
    );
  });
});

describe("the wallet the page detects", () => {
  const wallet = { request: async () => undefined };

  it("is window.ethereum", async () => {
    expect(await detectWallet(Object.assign(new EventTarget(), { ethereum: wallet }) as unknown as Window & { ethereum?: typeof wallet })).toBe(wallet);
  });

  it("is a wallet that answers EIP-6963's request", async () => {
    const page = new EventTarget();
    page.addEventListener("eip6963:requestProvider", () => page.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { provider: wallet } })));
    expect(await detectWallet(page as unknown as Window)).toBe(wallet);
  });

  it("is none, after the wait, without a wallet", async () => {
    expect(await detectWallet(new EventTarget() as unknown as Window, 10)).toBeUndefined();
  });
});

describe("a step the chain refuses, by its revert", () => {
  const challenge = connectChallenge("0x0000000000000000000000000000000000000001", {} as ContractRunner);
  const reverted = (data: string) => makeError("execution reverted", "CALL_EXCEPTION", { action: "estimateGas", data, reason: null, transaction: { to: null, data: "0x" }, invocation: null, revert: null });
  const refused = (revert: string) => new ContractFailure(`reverts with ${revert}`, revert, reverted("0x12345678"));

  it("is named by the custom error the contract reverted with", () => {
    const data = new Interface(CHALLENGE_ABI).encodeErrorResult("CommitTooLate", [4n, 2_200n]);
    expect(revertNameOf(reverted(data), [challenge])).toBe("CommitTooLate");
  });

  it("is named by a require's message", () => {
    const data = `0x08c379a0${AbiCoder.defaultAbiCoder().encode(["string"], ["window lapsed"]).slice(2)}`;
    expect(revertNameOf(reverted(data), [challenge])).toBe("window lapsed");
  });

  it("says a reveal came too late", () => {
    expect((stepFailure(refused("window lapsed"), "reveal", "5") as RunFailure).message).toBe(
      "Too late: run 5's reveal came after its window closed, about a minute after its purchase. Run 5 is lost, and its fee stays in the season's pot.",
    );
  });

  it("says a commit came too late", () => {
    expect((stepFailure(refused("CommitTooLate"), "commit", "4") as RunFailure).message).toMatch(/^Too late: run 4's commit came after the last moment any run can commit/);
  });

  it("says a run was revealed elsewhere", () => {
    expect((stepFailure(refused("AlreadyRevealed"), "reveal", "2") as RunFailure).message).toBe("Run 2 is already revealed, from another tab or browser.");
  });

  it("says a season that accepts no runs took nothing", () => {
    expect((unsentPurchaseFailure(refused("NotAcceptingRuns")) as RunFailure).message).toBe("The season no longer accepts runs: nothing was paid.");
  });
});

describe("a prompt the player cancels", () => {
  const rejected = makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" });

  it("at the reveal, says the run is paid and its fee is lost unless revealed in time", () => {
    expect((stepFailure(rejected, "reveal", "2") as RunFailure).message).toBe("You cancelled the reveal. Run 2 is paid: reveal it within the time shown, or its fee is lost.");
  });

  it("at the commit, says to commit in time to stay on time", () => {
    expect((stepFailure(rejected, "commit", "4") as RunFailure).message).toBe("You cancelled the commit. Commit run 4 within the time shown to keep it on time.");
  });
});
