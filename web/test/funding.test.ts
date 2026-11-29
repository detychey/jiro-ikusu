// Whether a wallet can pay one Challenge run, and the funding panel the Challenge page shows when
// it cannot (plan M5.26).

import { describe, expect, it } from "vitest";
import { ARBITRUM_SEPOLIA_FAUCETS, ASK_US } from "../src/chain/faucets";
import { canPayRun, fundingNeed, fundingPanel, RUN_GAS, runCost } from "../src/chain/funding";
import { ARBITRUM_SEPOLIA, LOCAL, type Network } from "../src/chain/networks";

const RUN_FEE = 176_000_000_000_000n;
const GAS_PRICE = 20_000_000n;
const COST = runCost(RUN_FEE, GAS_PRICE);
const ARBITRUM_ONE: Network = { name: "arbitrum-one", chainId: 42161, chainName: "Arbitrum One", rpcUrls: [], blockExplorerUrls: [] };

describe("the cost of a run", () => {
  it("adds the gas of its three transactions, with their L1 data, to the run fee", () => {
    expect(RUN_GAS).toBe(211_038n + 63_294n + 1_940_060n + 49_676n * 33n);
  });

  it("prices the gas at twice the network's gas price", () => {
    expect(COST).toEqual({ runFee: RUN_FEE, gas: RUN_GAS * GAS_PRICE * 2n, total: RUN_FEE + RUN_GAS * GAS_PRICE * 2n });
  });

  it("refuses a gas price of zero", () => {
    expect(() => runCost(RUN_FEE, 0n)).toThrow("gas price 0 wei is not a price");
  });

  it("refuses a negative run fee", () => {
    expect(() => runCost(-1n, GAS_PRICE)).toThrow("run fee -1 wei is not an amount");
  });
});

describe("can pay a run", () => {
  it("is true at exactly the cost", () => {
    expect(canPayRun(COST.total, COST)).toBe(true);
  });

  it("is false one wei short", () => {
    expect(canPayRun(COST.total - 1n, COST)).toBe(false);
  });

  it("is false at 0", () => {
    expect(canPayRun(0n, COST)).toBe(false);
  });
});

describe("the funding need", () => {
  it("lists Arbitrum Sepolia's faucets for an empty wallet", () => {
    expect(fundingNeed(ARBITRUM_SEPOLIA, 0n, COST)).toEqual({ cost: COST, faucets: ARBITRUM_SEPOLIA_FAUCETS });
  });

  it("is none for a wallet that pays a run", () => {
    expect(fundingNeed(ARBITRUM_SEPOLIA, COST.total, COST)).toBeUndefined();
  });

  it("is none on a mainnet, which has no faucets", () => {
    expect(fundingNeed(ARBITRUM_ONE, 0n, COST)).toBeUndefined();
  });

  it("is none on the local chain, whose accounts start funded", () => {
    expect(fundingNeed(LOCAL, 0n, COST)).toBeUndefined();
  });
});

describe("the funding panel", () => {
  const need = fundingNeed(ARBITRUM_SEPOLIA, 0n, COST);
  if (need === undefined) throw new Error("an empty wallet needs funds");
  const panel = fundingPanel(ARBITRUM_SEPOLIA, need, 0n);

  it("says what the player needs", () => {
    expect(panel.title).toBe("You need test ETH on Arbitrum Sepolia to play");
  });

  it("states the amount a run needs, its fee and its gas, and the balance", () => {
    expect(panel.amount).toMatch(
      /^One run needs ≈ 0\.0003301 ETH: the run fee, 0\.000176 ETH, and up to ≈ 0\.0001541 ETH of gas .* This wallet holds 0\.0 ETH\./,
    );
  });

  it("lists each faucet, then asking us", () => {
    expect(panel.options.map(({ url }) => url)).toEqual([...ARBITRUM_SEPOLIA_FAUCETS.map(({ url }) => url), ASK_US.url]);
  });

  it("marks the faucets that need mainnet ETH", () => {
    expect(panel.options.map(({ label }) => label)).toEqual([
      "no mainnet ETH needed",
      "needs mainnet ETH",
      "needs mainnet ETH",
      "needs mainnet ETH",
      "needs a GitHub account",
    ]);
  });

  it("gives the bridge as the route of the Sepolia faucet", () => {
    expect(panel.options[0]?.route?.url).toBe("https://bridge.arbitrum.io/?sourceChain=sepolia&destinationChain=arbitrum-sepolia");
  });
});

describe("the faucets", () => {
  it.each(ARBITRUM_SEPOLIA_FAUCETS.map(({ name, url }) => [name, url]))("%s links over https", (_, url) => {
    expect(new URL(url).protocol).toBe("https:");
  });

  it("include one that needs no mainnet ETH", () => {
    expect(ARBITRUM_SEPOLIA_FAUCETS.some(({ needsMainnetEth }) => !needsMainnetEth)).toBe(true);
  });
});
