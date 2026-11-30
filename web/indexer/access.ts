// Who may read the season index (plan M5.30; docs/INDEXER.md), so that nobody can exhaust the
// free plan's Worker requests and D1 reads. The pages of the site read it same-origin, and the
// operator's scripts with the INDEX_TOKEN secret; every other request is refused before D1. A site
// reader is rate-limited per client address, and a 200 is cached at the edge for MAX_AGE_SECONDS,
// so that many readers of one answer cost one D1 read. A browser sends no Origin on a same-origin
// GET, only Sec-Fetch-Site; a script can forge both, so this keeps other websites out, not scripts.

import type { RateLimiter } from "../feedback/handler";
import { answer } from "./api";

/** The rate limit's period, in seconds: wrangler.toml's [[ratelimits]] period. */
export const RATE_LIMIT_PERIOD_SECONDS = 60;

export interface AccessEnv {
  /** The site's origin, from wrangler.toml: the only one whose pages may read the index. */
  ALLOWED_ORIGIN: string;
  /** The operator's token, a secret the owner sets on the Worker. Without it, operator access is off. */
  INDEX_TOKEN?: string;
  /** Per client address and per Cloudflare location, approximate. */
  RATE_LIMIT: RateLimiter;
}

/** The edge cache, caches.default in the Worker. */
export interface EdgeCache {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, response: Response): Promise<void>;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Whether `given` is `expected`, in a time that tells nothing of either: both are hashed first. */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= (a[i] as number) ^ (b[i] as number);
  return difference === 0;
}

type Reader = "operator" | "site";

/** Who `request` comes from: the operator, with the token, or a page of the site; otherwise the refusal. */
export async function readerOf(request: Request, env: AccessEnv): Promise<Reader | Response> {
  const authorization = request.headers.get("Authorization");
  if (authorization !== null) {
    const token = env.INDEX_TOKEN?.trim() ?? "";
    if (token === "") return answer(403, { error: "operator access to the index is off: the Worker has no INDEX_TOKEN" });
    const given = /^Bearer (.+)$/.exec(authorization)?.[1] ?? "";
    if (await sameSecret(given, token)) return "operator";
    return answer(401, { error: "the index token is wrong" }, { "WWW-Authenticate": "Bearer" });
  }
  const origin = request.headers.get("Origin");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  const fromTheSite = (origin ?? env.ALLOWED_ORIGIN) === env.ALLOWED_ORIGIN && (fetchSite ?? "same-origin") === "same-origin";
  if ((origin === null && fetchSite === null) || !fromTheSite) {
    return answer(403, { error: `the index answers the pages of ${env.ALLOWED_ORIGIN} and the operator's token only` });
  }
  return "site";
}

/** The edge cache's key for `request`: its URL without the query, which no answer reads. */
function cacheKey(request: Request): Request {
  const { origin, pathname } = new URL(request.url);
  return new Request(`${origin}${pathname}`);
}

/**
 * The answer to `request`: refused unless readerOf lets it in, then rate-limited unless it is the
 * operator's, then from the edge cache, and only then from `readDatabase`, whose 200 to a GET the
 * cache keeps; `waitUntil` lets the cache write finish after the answer.
 */
export async function serveIndex(
  request: Request,
  env: AccessEnv,
  cache: EdgeCache,
  readDatabase: () => Promise<Response>,
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const reader = await readerOf(request, env);
  if (reader instanceof Response) return reader;
  if (reader === "site") {
    const address = request.headers.get("CF-Connecting-IP");
    if (address === null) return answer(400, { error: "the request has no client address" });
    if (!(await env.RATE_LIMIT.limit({ key: address })).success) {
      return answer(429, { error: "too many requests from your address: wait a minute" }, { "Retry-After": String(RATE_LIMIT_PERIOD_SECONDS) });
    }
  }
  if (request.method !== "GET") return readDatabase();
  const key = cacheKey(request);
  const cached = await cache.match(key);
  if (cached !== undefined) return cached;
  const response = await readDatabase();
  if (response.status === 200) waitUntil(cache.put(key, response.clone()));
  return response;
}
