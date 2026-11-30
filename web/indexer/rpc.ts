// JSON-RPC over fetch, for the season index's cron step (plan M5.28): single calls and batches,
// each failure an error that names the method.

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

export function jsonRpc(url: string, fetcher: Fetch): Rpc {
  let nextId = 1;
  async function post(body: unknown, what: string): Promise<unknown> {
    const response = await fetcher(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`${what}: the RPC answered HTTP ${response.status}`);
    return response.json();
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
