// Who may read the season index (plan M5.30): the site's pages, same-origin, and the operator's
// token; everyone else is refused before D1. A page's reads are rate-limited per client address,
// the operator's are not, and a 200 is cached at the edge, keyed by its path, after the rate limit.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { type AccessEnv, type EdgeCache, RATE_LIMIT_PERIOD_SECONDS, sameSecret, serveIndex } from "../indexer/access";
import { handleApi } from "../indexer/api";
import { followChain } from "../indexer/follow";
import { memoryDatabase } from "./d1";
import { CONFIG, FakeChain } from "./indexer";

const SITE = "https://jiro-ikusu.win";
const TOKEN = "f".repeat(64);
const CLIENT = "203.0.113.9";
const HEAD_URL = `${SITE}/api/index/head`;
/** What a browser sends on the season page's fetch: no Origin on a same-origin GET. */
const PAGE = { "Sec-Fetch-Site": "same-origin", "CF-Connecting-IP": CLIENT };
const OPERATOR = { Authorization: `Bearer ${TOKEN}`, "CF-Connecting-IP": CLIENT };
const db = memoryDatabase();

beforeAll(async () => {
  await followChain(db, new FakeChain(), CONFIG, 1_800_000_000);
});

function memoryCache(): EdgeCache {
  const stored = new Map<string, Response>();
  return {
    match: async (key) => stored.get(key.url)?.clone(),
    put: async (key, response) => void stored.set(key.url, response),
  };
}

function setup({ token = TOKEN as string | null, allowed = true } = {}) {
  const limited: string[] = [];
  const limiter = { allowed };
  const env: AccessEnv = {
    ALLOWED_ORIGIN: SITE,
    ...(token === null ? {} : { INDEX_TOKEN: token }),
    RATE_LIMIT: {
      limit: async ({ key }) => {
        limited.push(key);
        return { success: limiter.allowed };
      },
    },
  };
  const cache = memoryCache();
  const reads: string[] = [];
  const pending: Promise<unknown>[] = [];
  const serve = async (headers: Record<string, string>, url = HEAD_URL) => {
    const request = new Request(url, { headers });
    const response = await serveIndex(
      request,
      env,
      cache,
      () => {
        reads.push(url);
        return handleApi(request, db, CONFIG);
      },
      (promise) => void pending.push(promise),
    );
    await Promise.all(pending);
    return response;
  };
  return { serve, limited, reads, limiter };
}

describe("a page of the site", () => {
  it("reads the index with a same-origin fetch, which carries no Origin", async () => {
    expect((await setup().serve(PAGE)).status).toBe(200);
  });

  it("reads the index with the site's Origin", async () => {
    expect((await setup().serve({ Origin: SITE, "CF-Connecting-IP": CLIENT })).status).toBe(200);
  });

  it.each([
    ["another origin", { Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" }],
    ["a preview's origin", { Origin: "https://pr-125.jiro-ikusu.pages.dev", "Sec-Fetch-Site": "cross-site" }],
    ["a cross-site fetch without Origin", { "Sec-Fetch-Site": "cross-site" }],
    ["the address bar", { "Sec-Fetch-Site": "none" }],
    ["a script without Origin or token", {}],
  ])("is refused from %s, before D1", async (_what, headers) => {
    const { serve, reads } = setup();
    const response = await serve({ ...headers, "CF-Connecting-IP": CLIENT });
    expect([response.status, reads]).toEqual([403, []]);
  });

  it("gets no CORS header when refused", async () => {
    const response = await setup().serve({ Origin: "https://example.com", "CF-Connecting-IP": CLIENT });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("gets no CORS header when answered", async () => {
    expect((await setup().serve(PAGE)).headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("the operator", () => {
  it("reads the index with the token, without Origin", async () => {
    expect((await setup().serve(OPERATOR)).status).toBe(200);
  });

  it("is refused with a wrong token", async () => {
    const { serve, reads } = setup();
    const response = await serve({ Authorization: `Bearer ${"e".repeat(64)}` });
    expect([response.status, reads]).toEqual([401, []]);
  });

  it("is refused with a token that is not a Bearer", async () => {
    expect((await setup().serve({ Authorization: TOKEN })).status).toBe(401);
  });

  it("is refused while the Worker has no token: operator access fails closed", async () => {
    expect((await setup({ token: null }).serve(OPERATOR)).status).toBe(403);
  });

  it("is refused while the Worker's token is empty", async () => {
    expect((await setup({ token: " " }).serve({ Authorization: "Bearer  " })).status).toBe(403);
  });

  it("is not rate-limited", async () => {
    const { serve, limited } = setup({ allowed: false });
    const response = await serve(OPERATOR);
    expect([response.status, limited]).toEqual([200, []]);
  });
});

describe("sameSecret", () => {
  it.each([
    [TOKEN, TOKEN, true],
    [TOKEN.slice(1), TOKEN, false],
    [`${TOKEN}0`, TOKEN, false],
    ["", TOKEN, false],
  ])("compares %s with %s as %s", async (given, expected, same) => {
    expect(await sameSecret(given, expected)).toBe(same);
  });
});

describe("the rate limit", () => {
  it("is keyed by the client's address", async () => {
    const { serve, limited } = setup();
    await serve(PAGE);
    expect(limited).toEqual([CLIENT]);
  });

  it("answers 429 with Retry-After, before D1", async () => {
    const { serve, reads } = setup({ allowed: false });
    const response = await serve(PAGE);
    expect([response.status, response.headers.get("Retry-After"), reads]).toEqual([429, String(RATE_LIMIT_PERIOD_SECONDS), []]);
  });

  it("refuses a page's request without a client address", async () => {
    expect((await setup().serve({ "Sec-Fetch-Site": "same-origin" })).status).toBe(400);
  });

  it("has wrangler.toml's period", () => {
    const toml = readFileSync(join(import.meta.dirname, "..", "indexer", "wrangler.toml"), "utf8");
    expect(/simple = \{ limit = \d+, period = (\d+) \}/.exec(toml)?.[1]).toBe(String(RATE_LIMIT_PERIOD_SECONDS));
  });
});

describe("the edge cache", () => {
  it("answers a repeated read without D1", async () => {
    const { serve, reads } = setup();
    await serve(PAGE);
    const second = await serve(PAGE);
    expect([second.status, reads.length]).toEqual([200, 1]);
  });

  it("keeps the answer's max-age", async () => {
    const { serve } = setup();
    await serve(PAGE);
    expect((await serve(PAGE)).headers.get("Cache-Control")).toBe("public, max-age=15");
  });

  it("is keyed by the path, whatever the query", async () => {
    const { serve, reads } = setup();
    await serve(PAGE);
    await serve(PAGE, `${HEAD_URL}?bust=1`);
    expect(reads.length).toBe(1);
  });

  it("keeps no error", async () => {
    const { serve, reads } = setup();
    await serve(PAGE, `${SITE}/api/index/nothing`);
    await serve(PAGE, `${SITE}/api/index/nothing`);
    expect(reads.length).toBe(2);
  });

  it("is read after the rate limit", async () => {
    const { serve, limiter } = setup();
    await serve(PAGE);
    limiter.allowed = false;
    expect((await serve(PAGE)).status).toBe(429);
  });
});
