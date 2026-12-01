// The Challenge runs this browser holds, in IndexedDB (plan M5.2): one record per run, keyed by
// chain, Challenge address and run id. While a level is in play, the page writes its live events
// and tick count every second, so a reload can close the level as README §7.2 specifies; the
// closed journals stay after the commit, for the run file. Purchases whose run the page has not
// seen yet are kept beside them (plan M5.31), in a database of their own, so that the runs'
// database keeps its version and a tab of an older page keeps reading it.

import type { JournalEvent } from "../journal";

export const DATABASE = "jiro-ikusu";
const RUNS = "runs";
const PURCHASES_DATABASE = "jiro-ikusu-purchases";
const PURCHASES = "purchases";

/** What the reveal gave the run (README §6.4, §8.2), and the chain's clock as the page saw it. */
export interface Reveal {
  runNonce: string;
  /** block.timestamp of the reveal, in seconds. */
  revealedAt: number;
  /** The chain's clock minus the page's, in milliseconds, measured when the reveal's receipt
   *  arrived: the countdown reads the chain's time as the page's time plus this. */
  chainOffsetMs: number;
  drawSlots: number[];
}

/** The level in play at the last write: the events and the number of ticks processed. */
export interface LiveLevel {
  levelIndex: number;
  events: JournalEvent[];
  ticks: number;
}

export interface Commit {
  /** The commitRun transaction, unless a reload lost its receipt: the chain then had the commit. */
  transaction?: string;
  /** block.timestamp of the commit, in seconds. */
  committedAt: number;
}

export interface RunRecord {
  key: string;
  chainId: number;
  challenge: string;
  player: string;
  runId: string;
  season: string;
  /** The season's commitSlack, in seconds. */
  commitSlack: number;
  /** The season's 16 weights, in draw-slot order, which score the run (README §8.4). */
  weightsBp: number[];
  reveal?: Reveal;
  /** The closed journals, in levelIndex order, in hex. */
  journals: string[];
  live?: LiveLevel;
  commit?: Commit;
  /** Why this browser can never commit the run: a lapsed reveal, commitRun's bound passed, or
   *  other journals committed. */
  forfeited?: string;
}

/** A payment that may have bought a run the page has not seen yet (plan M5.31): stored before the
 *  wallet's prompt, with the transaction once the wallet names it, and removed once its run is
 *  stored or nothing was paid. */
export interface PendingPurchase {
  key: string;
  chainId: number;
  challenge: string;
  player: string;
  season: string;
  /** The run fee sent, in wei. */
  fee: string;
  /** The latest block before the prompt, from which the page looks for the run's RunStarted. */
  fromBlock: number;
  /** The page's clock at the prompt, in milliseconds. */
  at: number;
  hash?: string;
}

export interface RunStore {
  get(key: string): Promise<RunRecord | undefined>;
  put(record: RunRecord): Promise<void>;
  /** The player's runs on this Challenge contract, oldest first; every player's without `player`,
   *  as the page reads them on load, before any wallet connects (plan M5.32). */
  runsOf(chainId: number, challenge: string, player?: string): Promise<RunRecord[]>;
  putPurchase(purchase: PendingPurchase): Promise<void>;
  deletePurchase(key: string): Promise<void>;
  /** The player's pending purchases on this Challenge contract, oldest first. */
  purchasesOf(chainId: number, challenge: string, player: string): Promise<PendingPurchase[]>;
}

export function runKey(chainId: number, challenge: string, runId: bigint | string): string {
  return `${chainId}/${challenge.toLowerCase()}/${runId}`;
}

export function purchaseKey(chainId: number, challenge: string, player: string, at: number): string {
  return `${chainId}/${challenge.toLowerCase()}/${player.toLowerCase()}/${at}`;
}

/** Runs `play` while this tab holds the run's Web Lock, so that two tabs never play one run;
 *  returns false, without running it, while another tab holds the lock. */
export function withRunLock(locks: LockManager, key: string, play: () => Promise<void>): Promise<boolean> {
  return locks.request(`${DATABASE}/${key}`, { ifAvailable: true }, async (lock) => {
    if (lock === null) return false;
    await play();
    return true;
  });
}

/** The result of an IndexedDB request, or its error, as a promise. */
export function done<T>(request: IDBRequest<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error(`IndexedDB: ${what} failed`, { cause: request.error }));
  });
}

/** The database `name`, version 1, with the one object store `store`, keyed by "key". */
async function openDatabase(factory: IDBFactory, name: string, store: string): Promise<IDBDatabase> {
  const opening = factory.open(name, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(store, { keyPath: "key" });
  return done(opening, `opening the database ${name}`);
}

/** Runs `change` on `store` of `database` in one transaction, resolving once it is written. */
async function write(database: IDBDatabase, store: string, change: (objects: IDBObjectStore) => void, what: string): Promise<void> {
  const transaction = database.transaction(store, "readwrite");
  change(transaction.objectStore(store));
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(new Error(`IndexedDB: ${what} failed`, { cause: transaction.error }));
  });
}

/** The records of `all` on `challenge` of `chainId` that belong to `player`, or to anyone without it. */
function ofPlayer<T extends { chainId: number; challenge: string; player: string }>(all: T[], chainId: number, challenge: string, player?: string): T[] {
  return all.filter(
    (record) =>
      record.chainId === chainId &&
      record.challenge.toLowerCase() === challenge.toLowerCase() &&
      (player === undefined || record.player.toLowerCase() === player.toLowerCase()),
  );
}

export async function openRunStore(factory: IDBFactory): Promise<RunStore> {
  const database = await openDatabase(factory, DATABASE, RUNS);
  const purchases = await openDatabase(factory, PURCHASES_DATABASE, PURCHASES);
  const runs = (mode: IDBTransactionMode) => database.transaction(RUNS, mode).objectStore(RUNS);
  return {
    get: async (key) => (await done(runs("readonly").get(key), `reading run ${key}`)) as RunRecord | undefined,
    put: (record) => write(database, RUNS, (objects) => objects.put(record), `writing run ${record.key}`),
    runsOf: async (chainId, challenge, player) => {
      const all = (await done(runs("readonly").getAll(), "listing the runs")) as RunRecord[];
      return ofPlayer(all, chainId, challenge, player).sort((a, b) => (BigInt(a.runId) < BigInt(b.runId) ? -1 : 1));
    },
    putPurchase: (purchase) => write(purchases, PURCHASES, (objects) => objects.put(purchase), `writing purchase ${purchase.key}`),
    deletePurchase: (key) => write(purchases, PURCHASES, (objects) => objects.delete(key), `deleting purchase ${key}`),
    purchasesOf: async (chainId, challenge, player) => {
      const all = (await done(purchases.transaction(PURCHASES, "readonly").objectStore(PURCHASES).getAll(), "listing the purchases")) as PendingPurchase[];
      return ofPlayer(all, chainId, challenge, player).sort((a, b) => a.at - b.at);
    },
  };
}
