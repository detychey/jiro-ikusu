// The Season and Challenge events the season index keeps (plan M5.28), with the earlier shapes of
// RunSettled and SeasonClosed that generations 1 and 2 emit, and their decoding. Every parameter is
// a static ABI type, so a log decodes word by word with no ABI library: the Worker bundles none.
// Topic hashes are keccak256 of the signatures; web/test/indexer-events.test.ts checks them.

export type ContractKind = "Season" | "Challenge";
type ParamType = "uint" | "address" | "bytes32" | "bool";

interface Param {
  name: string;
  type: ParamType;
  indexed: boolean;
}

export interface EventSpec {
  name: string;
  signature: string;
  topic: string;
  emitter: ContractKind;
  params: readonly Param[];
}

const indexed = (name: string, type: ParamType): Param => ({ name, type, indexed: true });
const data = (name: string, type: ParamType): Param => ({ name, type, indexed: false });

export const EVENTS: readonly EventSpec[] = [
  {
    name: "RunStarted",
    signature: "RunStarted(uint256,address,uint256,bytes32)",
    topic: "0xa3f6dc430911b3602c05af70d5311c5532d6af6f908ef52bf6b524a912ee8f0f",
    emitter: "Challenge",
    params: [indexed("runId", "uint"), indexed("player", "address"), indexed("season", "uint"), data("entropyId", "bytes32")],
  },
  {
    name: "RunRevealed",
    signature: "RunRevealed(uint256,bytes32,uint64)",
    topic: "0xd31c844d2773fe7c498e398043e220630d9a33b5643b826d5b616d3cc43dc0c5",
    emitter: "Challenge",
    params: [indexed("runId", "uint"), data("runNonce", "bytes32"), data("revealedAt", "uint")],
  },
  {
    name: "RunCommitted",
    signature: "RunCommitted(uint256,bytes32,uint64)",
    topic: "0xc845f8f73c12fa20bb3394c9256eb3c45ccf05c03cf4eb873801c064e5926c15",
    emitter: "Challenge",
    params: [indexed("runId", "uint"), data("commitment", "bytes32"), data("committedAt", "uint")],
  },
  {
    name: "RunSettled",
    signature: "RunSettled(uint256,address,uint32,uint32,uint8,uint32)",
    topic: "0x4c464b148d06196f5af9dcfde56d3063bcb726e2c6f9f9151f1266f685ee0174",
    emitter: "Challenge",
    params: [indexed("runId", "uint"), indexed("player", "address"), data("score", "uint"), data("ticks", "uint"), data("clears", "uint"), data("tickets", "uint")],
  },
  {
    name: "RunSettled",
    signature: "RunSettled(uint256,address,uint32,uint32,uint8)",
    topic: "0x4c5094c809cfbe2ea15644fbb310c28a53bfd1099ea09816f7362afd4fa48853",
    emitter: "Challenge",
    params: [indexed("runId", "uint"), indexed("player", "address"), data("score", "uint"), data("ticks", "uint"), data("clears", "uint")],
  },
  {
    name: "RunLate",
    signature: "RunLate(uint256,uint256,uint64)",
    topic: "0xf45df3cd3bb330c70c581ea56c610239a19ecdb662ac35f2a557be5adccfb08d",
    emitter: "Challenge",
    params: [indexed("runId", "uint"), data("deadline", "uint"), data("committedAt", "uint")],
  },
  {
    name: "SeasonOpened",
    signature: "SeasonOpened(uint256,address,bytes32,uint256,uint256)",
    topic: "0xc6f2c3943f44dccf8dd65def60d436c8c78c9f04ad8d7e781f6508d470908dfd",
    emitter: "Season",
    params: [indexed("season", "uint"), data("referee", "address"), data("refereeCodehash", "bytes32"), data("start", "uint"), data("end", "uint")],
  },
  {
    name: "TicketsAdded",
    signature: "TicketsAdded(uint256,address,uint256,uint32)",
    topic: "0xe89c344c1e95b3d0df79f83c68f43ab5a80b829e66951c7f25b7dd3f6e52bdad",
    emitter: "Season",
    params: [indexed("season", "uint"), indexed("player", "address"), indexed("runId", "uint"), data("tickets", "uint")],
  },
  {
    name: "SeasonClosed",
    signature: "SeasonClosed(uint256,uint256,uint256)",
    topic: "0xa4fe1280ba448d2a4fe31a77e8bdfcf07e6881259e96c54e3d8e39f7e78d80c3",
    emitter: "Season",
    params: [indexed("season", "uint"), data("rake", "uint"), data("playersPot", "uint")],
  },
  {
    name: "SeasonClosed",
    signature: "SeasonClosed(uint256,uint256,uint256,bool)",
    topic: "0xe54ccc71d3f0922aef76f61c88ecc7ff16941960758722c7b8d440f13a0239f4",
    emitter: "Season",
    params: [indexed("season", "uint"), data("rake", "uint"), data("playersPot", "uint"), data("rolledOver", "bool")],
  },
  {
    name: "Claimed",
    signature: "Claimed(uint256,address,uint256)",
    topic: "0x4ec90e965519d92681267467f775ada5bd214aa92c0dc93d90a5e880ce9ed026",
    emitter: "Season",
    params: [indexed("season", "uint"), indexed("player", "address"), data("amount", "uint")],
  },
];

export const TOPICS: readonly string[] = EVENTS.map(({ topic }) => topic);

/** A log as eth_getLogs returns it. */
export interface RpcLog {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;
  blockHash: string;
  transactionHash: string;
  logIndex: string;
  removed?: boolean;
}

/** A decoded log, as the index stores it: uints as decimal strings, addresses and hashes lowercase. */
export interface IndexedEvent {
  txHash: string;
  logIndex: number;
  blockNumber: number;
  blockHash: string;
  address: string;
  name: string;
  /** The runId, season and player arguments, where the event has them, as columns to query by. */
  runId: number | null;
  season: number | null;
  player: string | null;
  args: Record<string, string | boolean>;
}

const WORD = /^0x[0-9a-f]{64}$/;

function decodeWord(word: string, { name, type }: Param, where: string): string | boolean {
  if (!WORD.test(word)) throw new Error(`${where}: ${name} is not a 32-byte word: ${word}`);
  const value = BigInt(word);
  switch (type) {
    case "uint":
      return value.toString();
    case "bytes32":
      return word;
    case "address":
      if (value >> 160n !== 0n) throw new Error(`${where}: ${name} is not an address: ${word}`);
      return `0x${word.slice(26)}`;
    case "bool":
      if (value > 1n) throw new Error(`${where}: ${name} is not a bool: ${word}`);
      return value === 1n;
  }
}

/** A quantity of JSON-RPC, as a safe integer. */
export function quantity(hex: string, what: string): number {
  if (!/^0x[0-9a-f]+$/i.test(hex)) throw new Error(`${what} is not a JSON-RPC quantity: ${hex}`);
  const value = Number(BigInt(hex));
  if (!Number.isSafeInteger(value)) throw new Error(`${what} is beyond a safe integer: ${hex}`);
  return value;
}

function column(args: Record<string, string | boolean>, name: string, where: string): number | null {
  const value = args[name];
  if (value === undefined) return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${where}: ${name} ${String(value)} is beyond a safe integer`);
  return number;
}

/**
 * The log decoded by its first topic. `kindOf` names the contract at the log's address; the log
 * must come from the contract that declares its event. Throws on any log it cannot decode: one
 * the getLogs filter let through is a bug, not a log to skip.
 */
export function decodeLog(log: RpcLog, kindOf: (address: string) => ContractKind | undefined): IndexedEvent {
  const where = `log ${log.logIndex} of transaction ${log.transactionHash}`;
  if (log.removed === true) throw new Error(`${where} is marked removed`);
  const spec = EVENTS.find(({ topic }) => topic === log.topics[0]?.toLowerCase());
  if (spec === undefined) throw new Error(`${where} has an unknown first topic ${String(log.topics[0])}`);
  const address = log.address.toLowerCase();
  if (kindOf(address) !== spec.emitter) throw new Error(`${where}: ${spec.name} from ${address}, which is no indexed ${spec.emitter}`);
  const topics = log.topics.slice(1).map((topic) => topic.toLowerCase());
  const body = log.data.toLowerCase().slice(2);
  const words = Array.from({ length: body.length / 64 }, (_, i) => `0x${body.slice(64 * i, 64 * (i + 1))}`);
  const indexedParams = spec.params.filter((param) => param.indexed);
  const dataParams = spec.params.filter((param) => !param.indexed);
  if (topics.length !== indexedParams.length || words.length !== dataParams.length || body.length % 64 !== 0) {
    throw new Error(`${where}: ${spec.signature} with ${topics.length} indexed topics and ${body.length / 64} data words`);
  }
  const args: Record<string, string | boolean> = {};
  indexedParams.forEach((param, i) => (args[param.name] = decodeWord(topics[i] as string, param, where)));
  dataParams.forEach((param, i) => (args[param.name] = decodeWord(words[i] as string, param, where)));
  const player = args.player;
  return {
    txHash: log.transactionHash.toLowerCase(),
    logIndex: quantity(log.logIndex, `${where}'s index`),
    blockNumber: quantity(log.blockNumber, `${where}'s block`),
    blockHash: log.blockHash.toLowerCase(),
    address,
    name: spec.name,
    runId: column(args, "runId", where),
    season: column(args, "season", where),
    player: typeof player === "string" ? player : null,
    args,
  };
}
