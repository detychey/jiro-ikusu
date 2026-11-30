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
  /** Where its ETH goes next, when it gives Sepolia ETH rather than Arbitrum Sepolia ETH. */
  route?: { name: string; url: string };
}

export const FAUCETS_CHECKED = "2026-11-29";

/** The faucet the wallet panel names beside Arbitrum's list (owner, 2026-11-30). */
export const ALCHEMY_FAUCET: Faucet = {
  name: "Alchemy",
  url: "https://www.alchemy.com/faucets/arbitrum-sepolia",
  requires: "at least 0.001 ETH and some past transactions on Ethereum mainnet, at the same address",
  gives: "0.1 ETH every 24 hours",
  needsMainnetEth: true,
};

export const ARBITRUM_SEPOLIA_FAUCETS: readonly Faucet[] = [
  {
    name: "Sepolia PoW Faucet",
    url: "https://sepolia-faucet.pk910.de/",
    requires: "a captcha and some minutes of mining in the browser tab",
    gives: "at least 0.05 Sepolia ETH a claim, on Ethereum's Sepolia: a deposit moves it to Arbitrum Sepolia in about 15 to 30 minutes",
    needsMainnetEth: false,
    route: { name: "the Arbitrum bridge", url: "https://bridge.arbitrum.io/?sourceChain=sepolia&destinationChain=arbitrum-sepolia" },
  },
  ALCHEMY_FAUCET,
  {
    name: "QuickNode",
    url: "https://faucet.quicknode.com/arbitrum/sepolia",
    requires: "a small ETH balance on Ethereum mainnet, at the same address (the amount is not stated)",
    gives: "a drip every 12 hours, its size shown once the address is entered",
    needsMainnetEth: true,
  },
  {
    name: "GetBlock",
    url: "https://getblock.io/faucet/arb-sepolia/",
    requires: "a GetBlock account, and at least 0.005 ETH on Arbitrum One at the same address",
    gives: "0.1 ETH every 24 hours",
    needsMainnetEth: true,
  },
];

/** Where a tester asks the team for test ETH. Once the Feedback page (plan M5.23) is on main,
 *  point this at it: `{ url: "feedback.html", label: "a private form", ... }`. */
export const ASK_US = {
  url: "https://github.com/detychey/jiro-ikusu/issues/new?title=Test%20ETH%20on%20Arbitrum%20Sepolia",
  label: "needs a GitHub account",
  text: "open an issue with your address, and we send enough for a few runs",
};
