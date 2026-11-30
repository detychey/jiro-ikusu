// Where a tester with an empty wallet gets Arbitrum Sepolia ETH (plan M5.26): each faucet's own
// page, read on FAUCETS_CHECKED, states what it requires and what it gives. docs/TESTNET.md §1
// lists the same options; a change here changes it too.

export interface Faucet {
  name: string;
  url: string;
  /** What the faucet asks of the tester, as its page states it. */
  requires: string;
  /** What it sends, and how often. */
  gives: string;
  /** Whether it asks for ETH on a mainnet, which a newcomer may not hold. */
  needsMainnetEth: boolean;
}

export const FAUCETS_CHECKED = "2026-11-29";

/** The one faucet listed: the others were down (owner, 2026-11-30). */
export const ALCHEMY_FAUCET: Faucet = {
  name: "Alchemy",
  url: "https://www.alchemy.com/faucets/arbitrum-sepolia",
  requires: "at least 0.001 ETH and some past transactions on Ethereum mainnet, at the same address",
  gives: "0.1 ETH every 24 hours",
  needsMainnetEth: true,
};

export const ARBITRUM_SEPOLIA_FAUCETS: readonly Faucet[] = [ALCHEMY_FAUCET];

/** Where a tester asks the team for test ETH: the Feedback page (plan M5.23). */
export const ASK_US = {
  url: "feedback.html",
  label: "a private form",
  text: "send us your address, and we send enough for a few runs",
};
