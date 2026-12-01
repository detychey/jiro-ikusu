import { describe, expect, it } from "vitest";
import { type Block, Interface, JsonRpcProvider, JsonRpcSigner, makeError, toBeHex, type TransactionResponse } from "ethers";
import { SEASON_ABI, type SeasonParams } from "../src/chain/bindings/Season";
import {
  acceptingSeason,
  chainErrorMessage,
  connectContracts,
  feesOf,
  gasLimitOf,
  newestSeason,
  playerRunner,
  TRANSACTION_SEEN_MS,
  TransactionUnseen,
} from "../src/chain/contracts";
import { bundledDeployment, type Deployment, newestGeneration, openBlockOf } from "../src/chain/deployments";
import { footerEntries } from "../src/chain/footer";
import { ARBITRUM_SEPOLIA, LOCAL, networkOfPage } from "../src/chain/networks";
import {
  connect,
  formatEth,
  formatEthApprox,
  injectedWallet,
  onNetwork,
  requireNetwork,
  sharedConnection,
  signerOf,
  switchNetwork,
  type Wallet,
  WrongNetwork,
} from "../src/chain/wallet";

const ACCOUNT = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const MAINNET = 1;
const SEASON = new Interface(SEASON_ABI);

const OLDER = {
  deployedAt: "2026-11-01T10:00:00.000Z",
  sourceCommit: "5fdebf579c9e2dfed08edf11bc21136bd89575bd",
  backend: "mock",
  operator: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  treasury: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  ArbSys: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  ArbBlockhashEntropy: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  Referee: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
  Season: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
  Challenge: "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9",
  seasons: { local: 1 },
};
const NEWER = {
  ...OLDER,
  deployedAt: "2026-11-01T11:00:00.000Z",
  backend: "stylus",
  Season: "0x610178dA211FEF7D417bC0e6FeD39F05609AD788",
  Challenge: "0xB7f8BC63BbcaD18155201308C8f3540b07f84F5e",
};

function recordOf(network: string, chainId: number, generations: object[] = [NEWER, OLDER]) {
  return { network, chainId, generations };
}

const SEPOLIA_DEPLOYMENT: Deployment = newestGeneration(recordOf("arbitrum-sepolia", ARBITRUM_SEPOLIA.chainId), ARBITRUM_SEPOLIA);

interface Request {
  method: string;
  params?: unknown;
}

function rpcError(code: number): Error {
  return Object.assign(new Error(`rpc error ${code}`), { code });
}

/**
 * A scripted EIP-1193 wallet on `chainId`, which knows the chains in `knows`. Methods in `rejects`
 * fail as the user's rejection (4001), and `call` answers eth_call.
 */
interface MockOptions {
  chainId: number;
  knows?: number[];
  balance?: bigint;
  rejects?: string[];
  call?: (data: string) => string;
  timestamp?: number;
  /** The accounts eth_accounts shares: none once the wallet is locked or the page disconnected. */
  shared?: string[];
}

function mockWallet(options: MockOptions) {
  const state = { chainId: options.chainId, knows: new Set([options.chainId, ...(options.knows ?? [])]) };
  const requests: Request[] = [];
  const wallet: Wallet = {
    request: async (request: Request) => {
      requests.push(request);
      if (options.rejects?.includes(request.method)) throw rpcError(4001);
      const params = (request.params ?? []) as Record<string, string>[];
      switch (request.method) {
        case "eth_requestAccounts":
          return [ACCOUNT];
        case "eth_accounts":
          return options.shared ?? [ACCOUNT];
        case "eth_chainId":
          return toBeHex(state.chainId);
        case "wallet_switchEthereumChain": {
          const chainId = Number(params[0]?.chainId);
          if (!state.knows.has(chainId)) throw rpcError(4902);
          state.chainId = chainId;
          return null;
        }
        case "wallet_addEthereumChain":
          // EIP-3085 lets a wallet add a chain without switching to it, as this one does.
          state.knows.add(Number(params[0]?.chainId));
          return null;
        case "eth_getBalance":
          return toBeHex(options.balance ?? 0n);
        case "eth_blockNumber":
          return "0x10";
        case "eth_getBlockByNumber":
          return blockAt(options.timestamp ?? 0);
        case "eth_call":
          if (options.call === undefined) break;
          return options.call(params[0]?.data ?? "0x");
      }
      throw new Error(`mock wallet: unexpected ${request.method}`);
    },
  };
  return { wallet, requests, state };
}

function blockAt(timestamp: number) {
  const hash = `0x${"11".repeat(32)}`;
  return {
    hash,
    parentHash: `0x${"22".repeat(32)}`,
    number: "0x10",
    timestamp: toBeHex(timestamp),
    nonce: "0x0000000000000000",
    difficulty: "0x0",
    gasLimit: "0x1c9c380",
    gasUsed: "0x0",
    miner: "0x0000000000000000000000000000000000000000",
    extraData: "0x",
    baseFeePerGas: "0x1",
    transactions: [],
  };
}

/** An eth_call answer for Season: currentSeason is `current`, and its params have `runFee` and `end`. */
function seasonCalls(current: bigint, runFee: bigint, end: bigint) {
  return (data: string): string => {
    const call = SEASON.parseTransaction({ data });
    if (call?.name === "currentSeason") return SEASON.encodeFunctionResult("currentSeason", [current]);
    if (call?.name === "endOf") return SEASON.encodeFunctionResult("endOf", [end]);
    if (call?.name === "paramsOf") {
      const params = [OLDER.Referee, 3, Array(16).fill(`0x${"01".repeat(32)}`), Array(16).fill(1), runFee, 1000, 1, 1, 1];
      return SEASON.encodeFunctionResult("paramsOf", [params]);
    }
    throw new Error(`mock Season: unexpected call ${call?.name}`);
  };
}

async function localSigner(wallet: Wallet) {
  return signerOf(wallet, await connect(wallet), LOCAL);
}

describe("connecting", () => {
  it("returns the wallet's account and chain", async () => {
    const { wallet } = mockWallet({ chainId: ARBITRUM_SEPOLIA.chainId });
    expect(await connect(wallet)).toEqual({ account: ACCOUNT, chainId: ARBITRUM_SEPOLIA.chainId });
  });

  it("reports a connection the user rejected", async () => {
    const { wallet } = mockWallet({ chainId: ARBITRUM_SEPOLIA.chainId, rejects: ["eth_requestAccounts"] });
    await expect(connect(wallet)).rejects.toThrow("the connection request was rejected in the wallet");
  });

  it("finds no shared connection, without prompting, once the wallet is locked or disconnected", async () => {
    const { wallet, requests } = mockWallet({ chainId: ARBITRUM_SEPOLIA.chainId, shared: [] });
    expect(await sharedConnection(wallet)).toBeUndefined();
    expect(requests.map(({ method }) => method)).toEqual(["eth_accounts"]);
  });

  it("refuses a page without an injected wallet", () => {
    expect(() => injectedWallet({})).toThrow("no wallet found");
  });

  it("gives the signer of the account on the network", async () => {
    const { wallet } = mockWallet({ chainId: ARBITRUM_SEPOLIA.chainId });
    const signer = await signerOf(wallet, await connect(wallet), ARBITRUM_SEPOLIA);
    expect(signer.address).toBe(ACCOUNT);
  });
});

describe("the wrong network", () => {
  it("is detected on connecting", async () => {
    const { wallet } = mockWallet({ chainId: MAINNET });
    expect(onNetwork(await connect(wallet), ARBITRUM_SEPOLIA)).toBe(false);
  });

  it("gives no signer", async () => {
    const { wallet } = mockWallet({ chainId: MAINNET });
    await expect(signerOf(wallet, await connect(wallet), ARBITRUM_SEPOLIA)).rejects.toThrow("Switch to Arbitrum Sepolia to play.");
  });

  it("refuses a prompt, naming what the switch is for (plan M5.31)", async () => {
    const { wallet } = mockWallet({ chainId: MAINNET });
    await expect(requireNetwork(wallet, ARBITRUM_SEPOLIA, "commit run 7")).rejects.toThrow(new WrongNetwork(ARBITRUM_SEPOLIA, MAINNET, "commit run 7"));
  });

  it("says in the refusal's cause which chain the wallet is on", async () => {
    const { wallet } = mockWallet({ chainId: MAINNET });
    const refusal = await requireNetwork(wallet, ARBITRUM_SEPOLIA, "commit run 7").catch((error: unknown) => error);
    expect((refusal as Error).cause).toEqual(new Error("the wallet is on chain 1, and Arbitrum Sepolia is chain 421614"));
  });

  it("asks the wallet its chain before each prompt, so that a switch since the last one counts", async () => {
    const { wallet, state } = mockWallet({ chainId: ARBITRUM_SEPOLIA.chainId });
    await requireNetwork(wallet, ARBITRUM_SEPOLIA, "reveal run 7");
    state.chainId = MAINNET;
    await expect(requireNetwork(wallet, ARBITRUM_SEPOLIA, "commit run 7")).rejects.toThrow("Switch to Arbitrum Sepolia to commit run 7.");
  });

  it("switches to Arbitrum Sepolia when the wallet knows it", async () => {
    const { wallet, requests, state } = mockWallet({ chainId: MAINNET, knows: [ARBITRUM_SEPOLIA.chainId] });
    await switchNetwork(wallet, ARBITRUM_SEPOLIA);
    expect(state.chainId).toBe(ARBITRUM_SEPOLIA.chainId);
    expect(requests.map(({ method }) => method)).not.toContain("wallet_addEthereumChain");
  });

  it("adds Arbitrum Sepolia when the wallet does not know it", async () => {
    const { wallet, requests, state } = mockWallet({ chainId: MAINNET });
    await switchNetwork(wallet, ARBITRUM_SEPOLIA);
    expect(state.chainId).toBe(ARBITRUM_SEPOLIA.chainId);
    expect(requests.find(({ method }) => method === "wallet_addEthereumChain")?.params).toEqual([
      {
        chainId: "0x66eee",
        chainName: "Arbitrum Sepolia",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: ["https://sepolia-rollup.arbitrum.io/rpc"],
        blockExplorerUrls: ["https://sepolia.arbiscan.io"],
      },
    ]);
  });

  it("reports a switch the user rejected", async () => {
    const { wallet } = mockWallet({ chainId: MAINNET, knows: [ARBITRUM_SEPOLIA.chainId], rejects: ["wallet_switchEthereumChain"] });
    await expect(switchNetwork(wallet, ARBITRUM_SEPOLIA)).rejects.toThrow("the switch to Arbitrum Sepolia was rejected in the wallet");
  });
});

describe("the balance", () => {
  it("reads the account's balance in wei", async () => {
    const { wallet } = mockWallet({ chainId: LOCAL.chainId, balance: 123_456_789_000_000_000n });
    const signer = await localSigner(wallet);
    expect(await signer.provider.getBalance(ACCOUNT)).toBe(123_456_789_000_000_000n);
  });

  it("shows in ETH", () => {
    expect(formatEth(50_000_000_000_000n)).toBe("0.00005 ETH");
  });

  it("links to a faucet on Arbitrum Sepolia", () => {
    expect(ARBITRUM_SEPOLIA.faucetUrl).toBe("https://www.alchemy.com/faucets/arbitrum-sepolia");
  });
});

describe("the deployment record", () => {
  it("gives its newest generation", () => {
    const deployment = newestGeneration(recordOf("local", LOCAL.chainId), LOCAL);
    expect(deployment.addresses.Challenge).toBe(NEWER.Challenge);
  });

  it("gives the newest generation's backend", () => {
    expect(newestGeneration(recordOf("local", LOCAL.chainId), LOCAL).backend).toBe("stylus");
  });

  it("refuses another network's record", () => {
    expect(() => newestGeneration(recordOf("local", LOCAL.chainId), ARBITRUM_SEPOLIA)).toThrow(
      'deployments/arbitrum-sepolia.json records the network "local", not arbitrum-sepolia',
    );
  });

  it("refuses a record of another chain", () => {
    expect(() => newestGeneration(recordOf("local", MAINNET), LOCAL)).toThrow("records chain 1, not Jiro-ikusu local chain (31337)");
  });

  it("refuses a record with no generation", () => {
    expect(() => newestGeneration(recordOf("local", LOCAL.chainId, []), LOCAL)).toThrow("has no generation");
  });

  it("refuses a generation whose contract is not an address", () => {
    expect(() => newestGeneration(recordOf("local", LOCAL.chainId, [{ ...NEWER, Season: "0x1234" }]), LOCAL)).toThrow(
      "the newest generation's Season is not an address",
    );
  });

  it("gives no open blocks for a generation that records none", () => {
    expect(newestGeneration(recordOf("local", LOCAL.chainId), LOCAL).openBlocks).toEqual({});
  });

  it("refuses open blocks that are not block numbers", () => {
    expect(() => newestGeneration(recordOf("local", LOCAL.chainId, [{ ...NEWER, openBlocks: { local: "7" } }]), LOCAL)).toThrow(
      "the newest generation's openBlocks are not block numbers",
    );
  });

  it("gives the open block of a season by its number", () => {
    expect(openBlockOf({ seasons: { "testnet-0": 1, "testnet-1": 2 }, openBlocks: { "testnet-1": 7_000 } }, 2n)).toBe(7_000);
  });

  it("gives no open block for a season whose open the record does not hold", () => {
    expect(openBlockOf({ seasons: { "testnet-0": 1 }, openBlocks: {} }, 1n)).toBeUndefined();
  });

  it("refuses a network the build has no record of", () => {
    expect(() => bundledDeployment({ ...LOCAL, name: "nowhere" })).toThrow("deployments/nowhere.json is missing");
  });
});

describe("the page's network", () => {
  it("is Arbitrum Sepolia by default", () => {
    expect(networkOfPage("")).toBe(ARBITRUM_SEPOLIA);
  });

  it("is the local chain with ?network=local", () => {
    expect(networkOfPage("?network=local")).toBe(LOCAL);
  });

  it("refuses an unknown network", () => {
    expect(() => networkOfPage("?network=mainnet")).toThrow('unknown network "mainnet"');
  });
});

describe("the footer", () => {
  it("links every contract address to the explorer", () => {
    const entries = footerEntries(SEPOLIA_DEPLOYMENT, "abc123");
    expect(entries.find(({ label }) => label === "Challenge")).toEqual({
      label: "Challenge",
      text: NEWER.Challenge,
      href: `https://sepolia.arbiscan.io/address/${NEWER.Challenge}`,
    });
  });

  it("lists the five contracts, then the build", () => {
    const labels = footerEntries(SEPOLIA_DEPLOYMENT, "abc123").map(({ label }) => label);
    expect(labels).toEqual(["Network", "ArbSys", "ArbBlockhashEntropy", "Referee", "Season", "Challenge", "Build"]);
  });

  it("shows the build's git sha", () => {
    expect(footerEntries(SEPOLIA_DEPLOYMENT, "abc123").at(-1)).toEqual({ label: "Build", text: "abc123" });
  });

  it("shows the build alone without a deployment", () => {
    expect(footerEntries(undefined, "abc123")).toEqual([{ label: "Build", text: "abc123" }]);
  });
});

describe("the season accepting runs", () => {
  async function seasonOn(call: (data: string) => string, timestamp: number) {
    const { wallet } = mockWallet({ chainId: LOCAL.chainId, call, timestamp });
    const signer = await localSigner(wallet);
    return { season: connectContracts(SEPOLIA_DEPLOYMENT, signer).season, provider: signer.provider };
  }

  it("gives the newest season's number and fee", async () => {
    const { season, provider } = await seasonOn(seasonCalls(2n, 50_000_000_000_000n, 2_000n), 1_000);
    expect(await acceptingSeason(season, provider)).toMatchObject({ number: 2n, runFee: 50_000_000_000_000n, end: 2_000n });
  });

  it("gives the newest season's parameters, for the season check", async () => {
    const { season, provider } = await seasonOn(seasonCalls(2n, 50_000_000_000_000n, 2_000n), 1_000);
    const { params } = await acceptingSeason(season, provider);
    expect([params.rulesVersion, params.levelIds.length]).toEqual([3n, 16]);
  });

  it("refuses when no season has opened", async () => {
    const { season, provider } = await seasonOn(seasonCalls(0n, 0n, 0n), 1_000);
    await expect(acceptingSeason(season, provider)).rejects.toThrow("no season has opened yet");
  });

  it("refuses when the newest season has ended", async () => {
    const { season, provider } = await seasonOn(seasonCalls(2n, 50_000_000_000_000n, 2_000n), 2_000);
    await expect(acceptingSeason(season, provider)).rejects.toThrow("season 2 ended at 2000");
  });
});

describe("the newest season (plan M5.31)", () => {
  async function newestAt(current: bigint, timestamp: number) {
    const { wallet } = mockWallet({ chainId: LOCAL.chainId, call: seasonCalls(current, 50_000_000_000_000n, 2_000n), timestamp });
    const signer = await localSigner(wallet);
    return newestSeason(connectContracts(SEPOLIA_DEPLOYMENT, signer).season, signer.provider);
  }

  it("accepts runs before its end", async () => {
    expect((await newestAt(2n, 1_999))?.accepting).toBe(true);
  });

  it("is given, as ended, once its end has passed, so that the page can still resume runs bought before", async () => {
    expect(await newestAt(2n, 2_000)).toMatchObject({ number: 2n, end: 2_000n, accepting: false });
  });

  it("is none before the first season opens", async () => {
    expect(await newestAt(0n, 1_000)).toBeUndefined();
  });
});

describe("a returned struct", () => {
  it("reads Season's length field by index, as a Result's length is its field count", () => {
    const params = [OLDER.Referee, 3, Array(16).fill(`0x${"01".repeat(32)}`), Array(16).fill(1), 1, 1000, 604_800, 1, 1];
    const result = SEASON.decodeFunctionResult("paramsOf", SEASON.encodeFunctionResult("paramsOf", [params]));
    const decoded = result[0] as SeasonParams;
    expect(decoded[6]).toBe(604_800n);
    // @ts-expect-error SeasonParams names no length field: the name reads the Result's field count.
    const shadowed: bigint = decoded.length;
    expect(shadowed).toBe(9);
  });
});

describe("a player's gas limit", () => {
  it("is the estimate plus half, rounded down", () => {
    expect(gasLimitOf(204_563n)).toBe(306_844n);
  });
});

describe("a player's fees", () => {
  it("allow twice the base fee, with no tip", () => {
    expect(feesOf(20_012_000n)).toEqual({ maxFeePerGas: 40_024_000n, maxPriorityFeePerGas: 0n });
  });
});

describe("a player's runner", () => {
  const PLAYER = "0x0000000000000000000000000000000000000abc";
  const HASH = `0x${"ab".repeat(32)}`;
  const SEEN = { hash: HASH } as TransactionResponse;

  /** A runner whose wallet answers HASH to a transaction it sends, and whose reader answers
   *  `shown` to getTransaction, an answer a call, the last one repeated; on a fake clock. */
  function runnerOf(shown: (TransactionResponse | null | Error)[] = [SEEN]) {
    const wallet = new JsonRpcProvider("http://127.0.0.1:1", LOCAL.chainId, { staticNetwork: true });
    const reader = new JsonRpcProvider("http://127.0.0.1:2", LOCAL.chainId, { staticNetwork: true });
    const signer = new JsonRpcSigner(wallet, PLAYER);
    const sent: unknown[] = [];
    signer.sendUncheckedTransaction = async (transaction) => {
      sent.push(transaction);
      return HASH;
    };
    signer.sendTransaction = async () => Promise.reject(new Error("the wallet's RPC is never asked for the transaction"));
    reader.estimateGas = async () => 21_000n;
    reader.getBlock = async () => ({ baseFeePerGas: 20_012_000n }) as Block;
    let asked = 0;
    reader.getTransaction = async () => {
      const answer = shown[Math.min(asked++, shown.length - 1)] ?? null;
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const clock = { time: 0, now: () => clock.time, sleep: async (ms: number) => void (clock.time += ms) };
    const retried: unknown[] = [];
    const runner = playerRunner(signer, reader, (error) => retried.push(error), clock);
    return { runner, reader, signer, sent, retried, clock, asked: () => asked };
  }

  it("reads and waits for receipts through the page's reader", () => {
    const { runner, reader } = runnerOf();
    expect(runner.provider).toBe(reader);
  });

  it("sends a read through the reader, from the player", async () => {
    const { runner, reader, signer } = runnerOf();
    const calls: unknown[] = [];
    reader.call = async (transaction) => {
      calls.push(transaction);
      return "0x";
    };
    await runner.call?.({ to: PLAYER, data: "0x12" });
    expect(calls).toEqual([{ to: PLAYER, data: "0x12", from: signer.address }]);
  });

  it("estimates the gas through the reader, then has the wallet send the transaction with that limit plus half", async () => {
    const { runner, sent } = runnerOf();
    await runner.sendTransaction?.({ to: PLAYER, data: "0x12" });
    expect(sent).toEqual([{ to: PLAYER, data: "0x12", gasLimit: 31_500n, maxFeePerGas: 40_024_000n, maxPriorityFeePerGas: 0n }]);
  });

  it("keeps the fee fields a transaction already has", async () => {
    const { runner, sent } = runnerOf();
    await runner.sendTransaction?.({ to: PLAYER, data: "0x12", gasLimit: 50_000n, maxFeePerGas: 7n });
    expect(sent).toEqual([{ to: PLAYER, data: "0x12", gasLimit: 50_000n, maxFeePerGas: 7n }]);
  });

  it("refuses to send when the reader's latest block has no base fee", async () => {
    const { runner, reader, sent } = runnerOf();
    reader.getBlock = async () => null;
    await expect(runner.sendTransaction?.({ to: PLAYER, data: "0x12" })).rejects.toThrow("the node returned no latest block with a base fee");
    expect(sent).toEqual([]);
  });

  it("follows the sent transaction on the reader, whose wait() then reads the receipt (plan M5.31)", async () => {
    const { runner } = runnerOf();
    expect(await runner.sendTransaction?.({ to: PLAYER, data: "0x12" })).toBe(SEEN);
  });

  it("asks the reader again until it shows the sent transaction", async () => {
    const { runner, asked } = runnerOf([null, null, SEEN]);
    await runner.sendTransaction?.({ to: PLAYER, data: "0x12" });
    expect(asked()).toBe(3);
  });

  it("retries the reader's failures while it looks for the sent transaction", async () => {
    const timeout = makeError("request timeout", "TIMEOUT");
    const { runner, retried } = runnerOf([timeout, SEEN]);
    await runner.sendTransaction?.({ to: PLAYER, data: "0x12" });
    expect(retried).toEqual([timeout]);
  });

  it("gives up with the transaction's hash once the reader has not shown it for TRANSACTION_SEEN_MS", async () => {
    const { runner, clock } = runnerOf([null]);
    await expect(runner.sendTransaction?.({ to: PLAYER, data: "0x12" })).rejects.toThrow(new TransactionUnseen(HASH));
    expect(clock.time).toBe(TRANSACTION_SEEN_MS);
  });
});

describe("chain errors", () => {
  const contracts = () => {
    const runner = new JsonRpcProvider("http://127.0.0.1:1", LOCAL.chainId, { staticNetwork: true });
    const { season, challenge } = connectContracts(SEPOLIA_DEPLOYMENT, runner);
    return [challenge, season];
  };

  it("decode a revert with the contracts' custom errors", () => {
    const data = SEASON.encodeErrorResult("WrongFee", [1n, 50_000_000_000_000n]);
    const transaction = { to: null, data: "0x" };
    const error = makeError("execution reverted", "CALL_EXCEPTION", {
      action: "estimateGas",
      data,
      reason: null,
      transaction,
      invocation: null,
      revert: null,
    });
    expect(chainErrorMessage(error, contracts())).toBe("reverts with WrongFee(1, 50000000000000)");
  });

  it("show the data of a revert no contract decodes, as the Stylus referee's error code", () => {
    const error = makeError("execution reverted", "CALL_EXCEPTION", {
      action: "estimateGas",
      data: "0xdeadbeef07",
      reason: null,
      transaction: { to: null, data: "0x" },
      invocation: null,
      revert: null,
    });
    expect(chainErrorMessage(error, contracts())).toBe("reverts with the error data 0xdeadbeef07");
  });

  it("say when the user rejected the transaction", () => {
    const error = makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" });
    expect(chainErrorMessage(error, contracts())).toBe("the transaction was rejected in the wallet");
  });
});

describe("an amount that need not be whole", () => {
  it.each([
    ["a sixth of testnet-1's run fee, rounded down", 176_000_000_000_000n, 6n, "≈ 0.00002933 ETH"],
    ["80 % of that sixth, rounded up", 176_000_000_000_000n * 8_000n, 6n * 10_000n, "≈ 0.00002347 ETH"],
    ["an exact quotient, as it is", 176_000_000_000_000n, 8n, "0.000022 ETH"],
    ["a quotient that rounds to one more digit", 99_996n, 1n, "≈ 0.0000000000001 ETH"],
    ["a whole amount under 4 digits", 123n, 1n, "0.000000000000000123 ETH"],
    ["a fraction of a wei", 1n, 3n, "≈ 0.0 ETH"],
    ["zero", 0n, 6n, "0.0 ETH"],
  ])("shows %s", (_, numerator, denominator, shown) => {
    expect(formatEthApprox(numerator, denominator)).toBe(shown);
  });

  it("refuses a denominator of 0", () => {
    expect(() => formatEthApprox(1n, 0n)).toThrow("1 / 0 wei is not an amount");
  });
});
