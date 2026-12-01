// How the Challenge page says a run's times, claims and tickets (plan M5.32): a clock as m:ss, a
// duration as "3 min 45 s", a claim as "40.0 % of 50 %" and a ticket as "0.80". Claims and tickets are rounded down, so that a level short of its target never
// reads as reaching it.

/** `ms` as a clock, m:ss, rounded up to the whole second; 0:00 once it has run out. */
export function clockText(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** `seconds` as minutes and seconds: "3 min 45 s", "2 min", "45 s". */
export function durationText(seconds: bigint): string {
  const [minutes, rest] = [seconds / 60n, seconds % 60n];
  if (minutes === 0n) return `${rest} s`;
  return rest === 0n ? `${minutes} min` : `${minutes} min ${rest} s`;
}


/** A claim against its target, in basis points: "40.0 % of 50 %", the claim rounded down to a tenth. */
export function claimText(claimBp: number, targetBp: number): string {
  return `${(Math.floor(claimBp / 10) / 10).toFixed(1)} % of ${targetBp / 100} %`;
}

/** Tickets in basis points, as a number of tickets rounded down to two places: 8,000 is "0.80". */
export function ticketText(ticketBp: number): string {
  return (Math.floor(ticketBp / 100) / 100).toFixed(2);
}
