// A wallet whose own node fails to send (plan M5.37): what ethers makes of a wallet's -32603 or
// timeout at eth_sendTransaction is a WalletSendFailure, told apart from a rejection, from the
// page's RPC failing and from a transaction the page's RPC has not shown; and the reveal's and the
// commit's prompts are opened again by themselves, while the step's time remains.

import { BrowserProvider, FetchRequest, JsonRpcProvider, JsonRpcSigner, makeError, type TransactionRequest } from "ethers";
import { describe, expect, it } from "vitest";
import { playerRunner, TransactionUnseen } from "../src/chain/contracts";
import { ARBITRUM_SEPOLIA, LOCAL } from "../src/chain/networks";
import { REPROMPT_WAITS_MS, sendWithReprompts, WalletSendFailure, wrapsRpcFailure, wrapsWalletSendFailure } from "../src/chain/retry";
import { isRejection, type RunFailure, stepFailure, walletResendText, walletRpcOf, walletUnsentPaymentText } from "../src/run/failure";

const PLAYER = "0x0000000000000000000000000000000000000002";
const TRANSACTION: TransactionRequest = { to: "0x0000000000000000000000000000000000000001", data: "0x", gasLimit: 100_000n, maxFeePerGas: 40_000_000n, maxPriorityFeePerGas: 0n };
const HASH = `0x${"ab".repeat(32)}`;
const WALLET_RPC = walletRpcOf(ARBITRUM_SEPOLIA);

/** An EIP-1193 wallet on chain 31337 whose eth_sendTransaction answers `send`. */
function walletAnswering(send: () => Promise<unknown>) {
  return {
    request: async ({ method }: { method: string }) => {
      if (method === "eth_chainId") return "0x7a69";
      if (method === "eth_sendTransaction") return send();
      throw Object.assign(new Error(`the stub wallet has no ${method}`), { code: 4200 });
    },
  };
}

/** The page's RPC, whose every request is answered with `answer` (a JSON-RPC result or error). */
function pageRpc(answer: (id: number) => object): JsonRpcProvider {
  const request = new FetchRequest("http://rpc.test");
  request.getUrlFunc = async (sent) => {
    const { id } = JSON.parse(new TextDecoder().decode(sent.body ?? new Uint8Array())) as { id: number };
    return { statusCode: 200, statusMessage: "OK", headers: {}, body: new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id, ...answer(id) })) };
  };
  return new JsonRpcProvider(request, 31337, { staticNetwork: true, batchMaxCount: 1 });
}

/** A fake clock that records its waits. */
function fakeClock() {
  const clock = {
    time: 0,
    waits: [] as number[],
    now: () => clock.time,
    sleep: async (ms: number) => {
      clock.waits.push(ms);
      clock.time += ms;
    },
  };
  return clock;
}

/** What the player's runner throws when the wallet's eth_sendTransaction answers `send` and the
 *  page's RPC `page`, on a fake clock. */
async function sendThrough(send: () => Promise<unknown>, page = pageRpc(() => ({ result: null }))): Promise<unknown> {
  const signer = new JsonRpcSigner(new BrowserProvider(walletAnswering(send), 31337), PLAYER);
  const runner = playerRunner(signer, page, () => {}, fakeClock());
  if (runner.sendTransaction === undefined) throw new Error("the player's runner cannot send");
  return runner.sendTransaction(TRANSACTION).then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
}

const failing = (error: object) => () => Promise.reject(Object.assign(new Error((error as { message: string }).message), error));
const WALLET_INTERNAL_ERROR = { code: -32603, message: "Internal JSON-RPC error.", data: { code: -32603, message: "request timed out" } };
const WALLET_TIMEOUT = { code: -32603, message: "Request timeout on the free plan" };
const USER_REJECTED = { code: 4001, message: "MetaMask Tx Signature: User denied transaction signature." };

describe("a failure while the wallet sends", () => {
  it.each([
    ["a wallet's -32603 Internal JSON-RPC error", failing(WALLET_INTERNAL_ERROR), true],
    ["a timeout of the wallet's node", failing(WALLET_TIMEOUT), true],
    ["a rejection in the wallet (4001)", failing(USER_REJECTED), false],
  ])("is a WalletSendFailure, or not, for %s", async (_, send, walletFailure) => {
    expect(wrapsWalletSendFailure(await sendThrough(send))).toBe(walletFailure);
  });

  it("is never the page's RPC failing, which the run flow would retry as a read", async () => {
    expect(wrapsRpcFailure(await sendThrough(failing(WALLET_INTERNAL_ERROR)))).toBe(false);
  });

  it("keeps a rejection a rejection", async () => {
    expect(isRejection(await sendThrough(failing(USER_REJECTED)))).toBe(true);
  });

  it("keeps the wallet's error as its cause, for the technical details", async () => {
    const error = await sendThrough(failing(WALLET_INTERNAL_ERROR));
    expect((error as WalletSendFailure).cause).toMatchObject({ code: "UNKNOWN_ERROR", error: { code: -32603, message: "Internal JSON-RPC error." } });
  });
});

describe("a failure of the page's RPC around the send", () => {
  it("at the gas estimate is the page's RPC failing, not the wallet's", async () => {
    const signer = new JsonRpcSigner(new BrowserProvider(walletAnswering(async () => HASH), 31337), PLAYER);
    const runner = playerRunner(signer, pageRpc(() => ({ error: WALLET_TIMEOUT })), () => {}, fakeClock());
    const error = await runner.sendTransaction?.({ ...TRANSACTION, gasLimit: undefined }).catch((thrown: unknown) => thrown);
    expect([wrapsRpcFailure(error), wrapsWalletSendFailure(error)]).toEqual([true, false]);
  });

  it("after the wallet sent the hash is TransactionUnseen, not a WalletSendFailure", async () => {
    const error = await sendThrough(async () => HASH);
    expect([error instanceof TransactionUnseen, wrapsWalletSendFailure(error)]).toEqual([true, false]);
  });
});

describe("the message of a reveal or commit the wallet failed to send", () => {
  const sent = () => sendThrough(failing(WALLET_INTERNAL_ERROR));

  it("names the wallet's network and the RPC to set in it", async () => {
    expect((stepFailure(await sent(), "reveal", "13", WALLET_RPC) as RunFailure).message).toBe(
      "Your wallet's network kept failing to send the reveal. In your wallet, set Arbitrum Sepolia's RPC to https://arbitrum-sepolia-rpc.publicnode.com, then try again within the time shown.",
    );
  });

  it("names the commit at the commit", async () => {
    expect((stepFailure(await sent(), "commit", "13", WALLET_RPC) as RunFailure).message).toMatch(/^Your wallet's network kept failing to send the commit\. /);
  });

  it("keeps the raw error as its cause, under Technical details", async () => {
    const error = await sent();
    expect((stepFailure(error, "reveal", "13", WALLET_RPC) as RunFailure).cause).toBe(error);
  });

  it("is not the page's network message", async () => {
    const pageFailure = makeError("request timeout", "TIMEOUT");
    expect((stepFailure(pageFailure, "reveal", "13", WALLET_RPC) as RunFailure).message).toBe(
      "The network did not answer, so run 13 is not revealed yet. Try again within the time shown.",
    );
  });

  it("says a send the page's RPC has not shown as before", () => {
    expect((stepFailure(new TransactionUnseen(HASH), "reveal", "13", WALLET_RPC) as RunFailure).message).toBe(
      "Your wallet sent the reveal of run 13, but the network has not shown it yet. Check again.",
    );
  });

  it("says that the page asks the wallet again meanwhile", () => {
    expect(walletResendText("reveal")).toBe("Your wallet could not send the reveal (its network did not answer). Asking your wallet again…");
  });

  it("says that a payment it failed to send paid nothing", () => {
    expect(walletUnsentPaymentText(WALLET_RPC)).toBe(
      "Your wallet's network failed to send the payment: nothing was paid. In your wallet, set Arbitrum Sepolia's RPC to https://arbitrum-sepolia-rpc.publicnode.com, then buy again.",
    );
  });
});

describe("the RPC to set in the wallet", () => {
  it.each([
    ["Arbitrum Sepolia", ARBITRUM_SEPOLIA, "https://arbitrum-sepolia-rpc.publicnode.com"],
    ["the local chain, which has no backup", LOCAL, "http://127.0.0.1:8545"],
  ])("on %s is its backup public RPC, or else its public RPC", (_, network, url) => {
    expect(walletRpcOf(network).url).toBe(url);
  });
});

const walletFailure = () => new WalletSendFailure(makeError("could not coalesce error", "UNKNOWN_ERROR", { error: WALLET_INTERNAL_ERROR }));
const rejection = () => makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" });

/** A send that throws each of `errors` in turn, then answers "sent". */
function sendFailingFirst(...errors: unknown[]) {
  let calls = 0;
  const send = async () => {
    const error = errors[calls];
    calls += 1;
    if (error !== undefined) throw error;
    return "sent";
  };
  return { send, calls: () => calls };
}

const notLanded = async () => false;

describe("the prompt again after the wallet failed to send", () => {
  it("opens until a send goes through, and answers it", async () => {
    const { send, calls } = sendFailingFirst(walletFailure(), walletFailure());
    expect([await sendWithReprompts(send, notLanded, 60_000, () => {}, fakeClock()), calls()]).toEqual(["sent", 3]);
  });

  it("waits 1, 2, then 3 s before each, and throws the failure once they run out", async () => {
    const clock = fakeClock();
    const failures = Array.from({ length: 5 }, walletFailure);
    await expect(sendWithReprompts(sendFailingFirst(...failures).send, notLanded, 60_000, () => {}, clock)).rejects.toBe(failures[3]);
    expect(clock.waits).toEqual(REPROMPT_WAITS_MS);
  });

  it("is told before each wait", async () => {
    const first = walletFailure();
    const told: unknown[] = [];
    await sendWithReprompts(sendFailingFirst(first).send, notLanded, 60_000, (error) => told.push(error), fakeClock());
    expect(told).toEqual([first]);
  });

  it("stops when the player cancels the prompt opened again", async () => {
    const cancelled = rejection();
    const { send, calls } = sendFailingFirst(walletFailure(), cancelled);
    await expect(sendWithReprompts(send, notLanded, 60_000, () => {}, fakeClock())).rejects.toBe(cancelled);
    expect(calls()).toBe(2);
  });

  it("never opens after the player cancels", async () => {
    const { send, calls } = sendFailingFirst(rejection());
    await sendWithReprompts(send, notLanded, 60_000, () => {}, fakeClock()).catch(() => {});
    expect(calls()).toBe(1);
  });

  it("stops at the step's deadline: no wait ends at or past it", async () => {
    const clock = fakeClock();
    const failures = Array.from({ length: 5 }, walletFailure);
    await expect(sendWithReprompts(sendFailingFirst(...failures).send, notLanded, 3_000, () => {}, clock)).rejects.toBe(failures[1]);
    expect(clock.waits).toEqual([1_000]);
  });

  it("does not open when the chain shows that an earlier send landed", async () => {
    const { send, calls } = sendFailingFirst(walletFailure(), walletFailure());
    expect([await sendWithReprompts(send, async () => true, 60_000, () => {}, fakeClock()), calls()]).toEqual([undefined, 1]);
  });

  it("is not for the page's RPC failing, which the step's reads retry", async () => {
    const pageFailure = makeError("request timeout", "TIMEOUT");
    const { send, calls } = sendFailingFirst(pageFailure);
    await expect(sendWithReprompts(send, notLanded, 60_000, () => {}, fakeClock())).rejects.toBe(pageFailure);
    expect(calls()).toBe(1);
  });
});
