// Whether a wallet can pay one Challenge run (plan M5.26): the season's run fee, plus the gas of
// the run's three transactions at the network's gas price. Below that, on a network with
// faucets, the Challenge page shows where to get test ETH; on a mainnet it never does.

import { ASK_US, type Faucet, FAUCETS_CHECKED } from "./faucets";
import type { Network } from "./networks";
import { formatEth, formatEthApprox } from "./wallet";

/**
 * The gas of one run, in Arbitrum gas, from generation 3's measurements (docs/DEPLOYMENT.md §9):
 * `startRun` for the contract's first run, `revealRun`, and `commitRun` of six full journals, the
 * largest a run can commit; plus their L1 data gas, which Arbitrum Sepolia charges since
 * generation 3, at the rate its Challenge deployment paid, 311,897 L1 gas for 9,699 calldata
 * bytes, rounded up to 33 gas a byte.
 */
const START_RUN_GAS = 211_038n;
const REVEAL_RUN_GAS = 63_294n;
const FULL_COMMIT_RUN_GAS = 1_940_060n;
const RUN_CALLDATA_BYTES = 36n + 36n + 49_604n;
const L1_GAS_PER_CALLDATA_BYTE = 33n;
export const RUN_GAS = START_RUN_GAS + REVEAL_RUN_GAS + FULL_COMMIT_RUN_GAS + RUN_CALLDATA_BYTES * L1_GAS_PER_CALLDATA_BYTE;

/** The gas price may double before the commit, and a wallet's maximum fee per gas, which the
 *  node checks the balance against, is commonly twice the base fee. */
const GAS_PRICE_HEADROOM = 2n;

export interface RunCost {
  runFee: bigint;
  gas: bigint;
  total: bigint;
}

export function runCost(runFee: bigint, gasPrice: bigint): RunCost {
  if (runFee < 0n) throw new Error(`run fee ${runFee} wei is not an amount`);
  if (gasPrice <= 0n) throw new Error(`gas price ${gasPrice} wei is not a price`);
  const gas = RUN_GAS * gasPrice * GAS_PRICE_HEADROOM;
  return { runFee, gas, total: runFee + gas };
}

export function canPayRun(balance: bigint, cost: RunCost): boolean {
  return balance >= cost.total;
}

export interface FundingNeed {
  cost: RunCost;
  faucets: readonly Faucet[];
}

/** What the funding panel shows, or undefined when it stays hidden: on a network with no faucets,
 *  or when the balance pays a run. */
export function fundingNeed(network: Network, balance: bigint, cost: RunCost): FundingNeed | undefined {
  const faucets = network.faucets ?? [];
  if (faucets.length === 0 || canPayRun(balance, cost)) return undefined;
  return { cost, faucets };
}

export interface FundingOption {
  name: string;
  url: string;
  label: string;
  text: string;
  route?: { name: string; url: string };
}

export interface FundingPanel {
  title: string;
  amount: string;
  options: FundingOption[];
  checked: string;
}

/** The panel's text for `need`, on `network`, for a wallet holding `balance`. */
export function fundingPanel(network: Network, need: FundingNeed, balance: bigint): FundingPanel {
  const { runFee, gas, total } = need.cost;
  return {
    title: `You need test ETH on ${network.chainName} to play`,
    amount:
      `One run needs ${formatEthApprox(total, 1n)}: the run fee, ${formatEth(runFee)}, and up to ${formatEthApprox(gas, 1n)} ` +
      `of gas for its three transactions at the network's gas price now. This wallet holds ${formatEth(balance)}. ` +
      "Test ETH is free and has no value; get some from one of these, to this wallet's address:",
    options: [
      ...need.faucets.map(({ name, url, requires, gives, needsMainnetEth, route }) => ({
        name,
        url,
        label: needsMainnetEth ? "needs mainnet ETH" : "no mainnet ETH needed",
        text: `${requires}. Gives ${gives}.`,
        ...(route === undefined ? {} : { route }),
      })),
      { name: "Ask us", url: ASK_US.url, label: ASK_US.label, text: `${ASK_US.text}.` },
    ],
    checked: `Faucet requirements as their pages stated them on ${FAUCETS_CHECKED}; they change without notice.`,
  };
}
