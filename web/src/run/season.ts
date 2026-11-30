// The season check (README §6.3, §8.4): the page plays a season only under the rules it accepts,
// on the levels it draws from. The wasm core's RULES_VERSION must be the season's rulesVersion,
// and the 16 shipped levels' ids the season's levelIds, slot by slot; otherwise settlement would
// reject every journal of the run, so the page refuses to buy one.

/** The fields of a season's parameters that the check reads. */
export interface SeasonRules {
  rulesVersion: bigint;
  levelIds: readonly string[];
}

/** Throws, with the reason, unless the page may buy a run in `season`. */
export function checkSeason(rulesVersion: number, shippedLevelIds: readonly string[], season: SeasonRules): void {
  const refuse = (reason: string): never => {
    throw new Error(`this page cannot play the season: ${reason}`);
  };
  if (season.rulesVersion !== BigInt(rulesVersion)) {
    refuse(`it accepts rules version ${season.rulesVersion}, and the page plays rules version ${rulesVersion}`);
  }
  if (season.levelIds.length !== shippedLevelIds.length) {
    refuse(`it draws from ${season.levelIds.length} levels, and the page ships ${shippedLevelIds.length}`);
  }
  const slot = season.levelIds.findIndex((levelId, i) => levelId.toLowerCase() !== shippedLevelIds[i]?.toLowerCase());
  if (slot >= 0) refuse(`its level in slot ${slot} is ${season.levelIds[slot]}, and the page ships ${shippedLevelIds[slot]}`);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A block timestamp, in seconds, to the minute in UTC, as "Thu 3 Dec, 18:01 UTC". */
export function utcMinute(timestamp: bigint): string {
  const date = new Date(Number(timestamp) * 1000);
  const twoDigits = (value: number) => String(value).padStart(2, "0");
  const time = `${twoDigits(date.getUTCHours())}:${twoDigits(date.getUTCMinutes())}`;
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}, ${time} UTC`;
}

/** Why no season accepts runs (plan M5.31): none has opened, when `newest` is undefined, or the
 *  newest ended. A run bought before the end can still be revealed and committed (README §7.2). */
export function noSeasonText(newest: { number: bigint; end: bigint } | undefined): string {
  if (newest === undefined) return "No season has opened yet.";
  return `Season ${newest.number} ended on ${utcMinute(newest.end)}. No season accepts runs now.`;
}

/** What the season view shows (README §8.4): the season's price, pot and parameters. */
export interface SeasonFacts {
  number: bigint;
  runFee: bigint;
  end: bigint;
  rulesVersion: bigint;
  rakeBp: bigint;
  grace: bigint;
  commitSlack: bigint;
  /** The season's run fees so far. */
  fees: bigint;
  /** Its paid games so far, 6 per run bought. */
  games: bigint;
  /** The tickets of its on-time settled runs so far, in basis points. */
  tickets: bigint;
}

/** The players' pot that closing the season now would give (README §8.4): the fees, less the
 *  rake rounded down. Nothing rolls over. */
export function projectedPlayersPot(facts: Pick<SeasonFacts, "fees" | "rakeBp">): bigint {
  return facts.fees - (facts.fees * facts.rakeBp) / 10_000n;
}

/** The season's average ticket so far, w̄ = W / G, to four places, or "none" before its first run. */
export function averageTicket({ games, tickets }: Pick<SeasonFacts, "games" | "tickets">): string {
  if (games === 0n) return "none";
  return (Number((tickets * 10_000n) / games) / 1e8).toFixed(4);
}

/** The season view's entries, as label and text, with the players' pot of `projectedPlayersPot`. */
export function seasonEntries(facts: SeasonFacts, formatEth: (wei: bigint) => string): [string, string][] {
  return [
    ["Season", String(facts.number)],
    ["Run fee", formatEth(facts.runFee)],
    ["Players' pot", `${formatEth(projectedPlayersPot(facts))}: ${formatEth(facts.fees)} of fees less the ${Number(facts.rakeBp) / 100} % rake`],
    ["Payout", "every game earns by its ticket, its claim over its level's target up to 1; no game earns more than its fee"],
    ["Games", `${facts.games}, average ticket ${averageTicket(facts)}`],
    ["Ends", new Date(Number(facts.end) * 1000).toISOString()],
    ...settlementEntries(facts),
  ];
}

/** The entries of the parameters that bound a run's commit and settlement (README §8.4). */
export function settlementEntries(facts: Pick<SeasonFacts, "grace" | "commitSlack" | "rulesVersion">): [string, string][] {
  return [
    ["Settlement", `until ${Number(facts.grace) / 3600} h after the end`],
    ["Commit slack", `${facts.commitSlack} s`],
    ["Rules version", String(facts.rulesVersion)],
  ];
}
