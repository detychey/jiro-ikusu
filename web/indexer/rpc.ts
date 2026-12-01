// JSON-RPC over fetch, for the season index's cron step (plan M5.28): single calls and batches,
// each failure an error that names the method, and a backup RPC that takes over the step's calls
// once the first RPC fails (plan M5.36). The pages' FailoverProvider shares isNodeFailureAnswer,
// which lives here because pages.yml's deploy job bundles this Worker from web/indexer alone,
// with no web/src and no ethers.

export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export interface Rpc {
  call<T>(method: string, params: unknown[]): Promise<T>;
  /** The results of `calls`, in their order, sent as one batch. */
  batch<T>(calls: { method: string; params: unknown[] }[]): Promise<T[]>;
}

interface Answer {
  id?: unknown;
  result?: unknown;
  error?: { code?: unknown; message?: unknown };
}

function resultOf(answer: Answer, method: string): unknown {
  if (answer.error !== undefined) throw new Error(`${method}: the RPC answered error ${String(answer.error.code)}: ${String(answer.error.message)}`);
  if (!("result" in answer)) throw new Error(`${method}: the RPC answered neither a result nor an error`);
  return answer.result;
}

/** EIP-1474's limit exceeded: the node refuses the call for now, as a rate limit does. */
const LIMIT_EXCEEDED = -32005;
const INTERNAL_ERROR = -32603;
/** What an internal error says when the node timed out or rate-limited the call. */
const NODE_BUSY = /time ?out|timed out|\brate\b|ratelimit/i;
const HEX_DATA = /^0x[0-9a-fA-F]*$/;

/** The error of a JSON-RPC answer, as a node sends it. */
export interface JsonRpcErrorAnswer {
  code?: unknown;
  message?: unknown;
  data?: unknown;
}

/**
 * Whether a JSON-RPC error answer is the node failing rather than the chain answering (plan
 * M5.36): limit exceeded, or an internal error that names a timeout or a rate; never an error with
 * revert data.
 */
export function isNodeFailureAnswer({ code, message, data }: JsonRpcErrorAnswer): boolean {
  if (typeof data === "string" && HEX_DATA.test(data)) return false;
  if (code === LIMIT_EXCEEDED) return true;
  return code === INTERNAL_ERROR && typeof message === "string" && NODE_BUSY.test(message);
}

/** The RPC failing to answer: no answer, or an HTTP error. */
class RpcUnavailable extends Error {}

/** Whether `answers`, one answer or a batch's, hold a node's failure rather than the chain's answer. */
function holdsNodeFailure(answers: unknown): boolean {
  return (Array.isArray(answers) ? answers : [answers]).some((answer: Answer | null) => answer?.error !== undefined && isNodeFailureAnswer(answer.error));
}

/**
 * JSON-RPC to `url`. With `backupUrl`, a call or batch that `url` fails, by no answer, an HTTP
 * error or a node's failure in an answer (isNodeFailureAnswer), is sent again to `backupUrl`, which
 * then takes every later call: one cron step, a minute at most, after which the next step's
 * jsonRpc starts on `url` again, and a failing RPC costs the step one subrequest.
 */
export function jsonRpc(url: string, fetcher: Fetch, backupUrl?: string): Rpc {
  let nextId = 1;
  let primaryFailed = false;
  async function postTo(target: string, body: unknown, what: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetcher(target, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch (error) {
      throw new RpcUnavailable(`${what}: ${target} did not answer`, { cause: error });
    }
    if (!response.ok) throw new RpcUnavailable(`${what}: ${target} answered HTTP ${response.status}`);
    return response.json();
  }
  async function post(body: unknown, what: string): Promise<unknown> {
    if (backupUrl === undefined) return postTo(url, body, what);
    if (!primaryFailed) {
      try {
        const answers = await postTo(url, body, what);
        if (!holdsNodeFailure(answers)) return answers;
      } catch (error) {
        if (!(error instanceof RpcUnavailable)) throw error;
      }
      primaryFailed = true;
    }
    return postTo(backupUrl, body, what);
  }
  return {
    async call<T>(method: string, params: unknown[]): Promise<T> {
      return resultOf((await post({ jsonrpc: "2.0", id: nextId++, method, params }, method)) as Answer, method) as T;
    },
    async batch<T>(calls: { method: string; params: unknown[] }[]): Promise<T[]> {
      if (calls.length === 0) return [];
      const first = nextId;
      nextId += calls.length;
      const what = `a batch of ${calls.length} ${calls[0]?.method}`;
      const answers = await post(
        calls.map(({ method, params }, i) => ({ jsonrpc: "2.0", id: first + i, method, params })),
        what,
      );
      if (!Array.isArray(answers)) throw new Error(`${what}: the RPC did not answer with a batch`);
      return calls.map(({ method }, i) => {
        const answer = (answers as Answer[]).find(({ id }) => id === first + i);
        if (answer === undefined) throw new Error(`${what}: no answer to call ${i}, ${method}`);
        return resultOf(answer, method) as T;
      });
    },
  };
}
