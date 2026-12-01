// The Challenge page as a landing page (plan M5.32): whether the browser has a wallet, from
// window.ethereum or an EIP-6963 announcement, which picks the page's primary action; the season
// card, read through the page's own RPC with no wallet; and the field before a run, drawn as a
// paid level starts.

import { type Core, RUN_LEVELS } from "../core";
import type { Renderer } from "../render";
import { CHALLENGE, startSession } from "../session";
import { projectedPlayersPot, utcMinute } from "../run/season";
import { timeLeftText } from "../run/text";
import type { Wallet } from "../chain/wallet";

/** How long the page waits for an EIP-6963 wallet to announce itself. */
export const ANNOUNCE_WAIT_MS = 300;

/** The page's wallet: window.ethereum, or else the first wallet that answers EIP-6963's request
 *  within `waitMs`; undefined when the browser has none. */
export function detectWallet(page: Window & { ethereum?: Wallet }, waitMs = ANNOUNCE_WAIT_MS): Promise<Wallet | undefined> {
  if (page.ethereum !== undefined) return Promise.resolve(page.ethereum);
  return new Promise((resolve) => {
    const done = (wallet: Wallet | undefined) => {
      page.removeEventListener("eip6963:announceProvider", announced);
      clearTimeout(timer);
      resolve(wallet);
    };
    const announced = (event: Event) => done((event as CustomEvent<{ provider: Wallet }>).detail.provider);
    const timer = setTimeout(() => done(undefined), waitMs);
    page.addEventListener("eip6963:announceProvider", announced);
    page.dispatchEvent(new Event("eip6963:requestProvider"));
  });
}

/** What the season card reads of the newest season. */
export interface SeasonCard {
  number: bigint;
  accepting: boolean;
  runFee: bigint;
  end: bigint;
  fees: bigint;
  rakeBp: bigint;
}

/** The season card's line at block.timestamp `now`, amounts in `eth`: "Season 1 · open · 2 d 22 h
 *  left · a run: 0.000176 test ETH plus gas, 6 levels · the pot so far: 0.0042 test ETH". */
export function seasonCardText(card: SeasonCard, now: bigint, eth: (wei: bigint) => string): string {
  const pot = eth(projectedPlayersPot(card));
  if (!card.accepting) return `Season ${card.number} · ended ${utcMinute(card.end)} · no season accepts runs now · its pot: ${pot}`;
  const left = card.end > now ? card.end - now : 0n;
  return `Season ${card.number} · open · ${timeLeftText(left)} left · a run: ${eth(card.runFee)} plus gas, ${RUN_LEVELS} levels · the pot so far: ${pot}`;
}

/** No control held: the field before a run plays no tick. */
const NO_INPUT = { sample: () => 0, clear: () => {} };

/** Draws `level` on the field as it starts in Challenge with `runNonce`, before any input. */
export function drawLevelStart(core: Core, renderer: Renderer, level: Uint8Array, runNonce: Uint8Array = new Uint8Array(32)): void {
  startSession(core, level, runNonce, NO_INPUT, () => 0, CHALLENGE);
  const grid = core.grid();
  renderer.drawCells(grid, grid.keys());
  renderer.frame(core.snapshot());
}
