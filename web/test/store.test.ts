// The run store in IndexedDB (plan M5.2).

import { describe, expect, it, vi } from "vitest";
import { DATABASE, done, openRunStore, type PendingPurchase, purchaseKey, runKey, withRunLock } from "../src/run/store";
import { freshStore, revealedRun } from "./challenge";
import { loadEngine } from "./drive";

describe("the run store", () => {
  it("keeps a run across connections, as across a reload", async () => {
    const { factory, store } = await freshStore();
    const record = revealedRun(await loadEngine());
    await store.put(record);
    expect(await (await openRunStore(factory)).get(record.key)).toEqual(record);
  });

  it("lists the player's runs on a Challenge contract, in run order, whatever the address case", async () => {
    const { store } = await freshStore();
    const run = revealedRun(await loadEngine());
    const at = (runId: string, player = run.player) => ({ ...run, runId, player, key: runKey(run.chainId, run.challenge, runId) });
    await Promise.all([store.put(at("10")), store.put(at("9")), store.put(at("11", "0x0000000000000000000000000000000000000003"))]);
    const runs = await store.runsOf(run.chainId, run.challenge.toUpperCase().replace("0X", "0x"), run.player);
    expect(runs.map(({ runId }) => runId)).toEqual(["9", "10"]);
  });
});

describe("the pending purchases (plan M5.31)", () => {
  const CHALLENGE = "0x0000000000000000000000000000000000000001";
  const PLAYER = "0x0000000000000000000000000000000000000002";
  const purchaseAt = (at: number, player = PLAYER): PendingPurchase => ({
    key: purchaseKey(31337, CHALLENGE, player, at),
    chainId: 31337,
    challenge: CHALLENGE,
    player,
    season: "1",
    fee: "176000000000000",
    fromBlock: 100,
    at,
  });

  it("are kept across connections, the player's alone, oldest first", async () => {
    const { factory, store } = await freshStore();
    await Promise.all([store.putPurchase(purchaseAt(20)), store.putPurchase(purchaseAt(10)), store.putPurchase(purchaseAt(15, "0x0000000000000000000000000000000000000003"))]);
    const kept = await (await openRunStore(factory)).purchasesOf(31337, CHALLENGE, PLAYER.toUpperCase().replace("0X", "0x"));
    expect(kept.map(({ at }) => at)).toEqual([10, 20]);
  });

  it("keep the transaction's hash once it is known", async () => {
    const { store } = await freshStore();
    await store.putPurchase(purchaseAt(10));
    await store.putPurchase({ ...purchaseAt(10), hash: `0x${"ab".repeat(32)}` });
    expect((await store.purchasesOf(31337, CHALLENGE, PLAYER)).map(({ hash }) => hash)).toEqual([`0x${"ab".repeat(32)}`]);
  });

  it("are forgotten once deleted", async () => {
    const { store } = await freshStore();
    await store.putPurchase(purchaseAt(10));
    await store.deletePurchase(purchaseAt(10).key);
    expect(await store.purchasesOf(31337, CHALLENGE, PLAYER)).toEqual([]);
  });

  it("leave the runs' database as it was, version 1 with its runs alone, which a tab of an older page holds open", async () => {
    const { factory } = await freshStore();
    const database = await done(factory.open(DATABASE), "opening the runs' database");
    expect([database.version, [...database.objectStoreNames]]).toEqual([1, ["runs"]]);
  });
});

/** The Web Locks of the page's tabs, which share them: a lock asked for with ifAvailable while
 *  another tab holds it is not granted. */
function tabLocks(): LockManager {
  const held = new Set<string>();
  const request = async (name: string, _options: LockOptions, callback: (lock: Lock | null) => Promise<unknown>) => {
    if (held.has(name)) return callback(null);
    held.add(name);
    try {
      return await callback({ name, mode: "exclusive" });
    } finally {
      held.delete(name);
    }
  };
  return { request } as unknown as LockManager;
}

describe("a run's lock", () => {
  it("keeps a second tab from playing a run the first plays", async () => {
    const locks = tabLocks();
    const record = revealedRun(await loadEngine());
    let release = () => {};
    const first = withRunLock(locks, record.key, () => new Promise<void>((resolve) => (release = resolve)));
    const secondPlay = vi.fn(async () => {});
    const second = await withRunLock(locks, record.key, secondPlay);
    release();
    expect([second, secondPlay.mock.calls.length, await first]).toEqual([false, 0, true]);
  });
});
