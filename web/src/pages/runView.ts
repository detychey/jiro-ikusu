// The Challenge page's run view (plan M5.32): the run clock, a one-second countdown on the page's
// clock, which the run flow sets on chain time; the field's overlay, Training's end overlay, for
// "Get ready", a level's end and the countdown that names the next level; a question with two
// answers in the run panel; and the results of a committed run, one row per level with its ticket.

import { END_TITLES, type EndReason, RUN_LEVELS } from "../core";
import { element } from "../page";
import type { RunClock } from "../run/flow";
import { utcMinute } from "../run/season";
import type { RunRecord } from "../run/store";
import { claimText, clockText, ticketText } from "../run/text";

/** Below this, the run clock turns red. */
export const URGENT_MS = 30_000;

/** The run clock's line, with `leftMs` to go: "Drawing your levels: ~12 s", "Confirm the reveal
 *  within 0:52", "Time to spare 1:44", "Confirm the commit within 1:52", or, past an on-time
 *  deadline, "Late: this run earns no tickets". */
export function clockLine({ phase }: RunClock, leftMs: number): string {
  if (phase === "draw") return `Drawing your levels: ~${Math.max(1, Math.ceil(leftMs / 1000))} s`;
  if (phase === "reveal") return leftMs > 0 ? `Confirm the reveal within ${clockText(leftMs)}` : "The reveal window has closed.";
  if (leftMs <= 0) return "Late: this run earns no tickets";
  return phase === "play" ? `Time to spare ${clockText(leftMs)}` : `Confirm the commit within ${clockText(leftMs)}`;
}

/** The run clock in the element `id`, redrawn every second while a clock is set. */
export class RunClockLine {
  private clock: RunClock | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly id: string,
    private readonly now: () => number,
  ) {}

  set(clock: RunClock | undefined): void {
    this.clock = clock;
    if (clock === undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    } else {
      this.timer ??= setInterval(() => this.draw(), 1_000);
    }
    this.draw();
  }

  private draw(): void {
    const line = element(this.id);
    line.hidden = this.clock === undefined;
    if (this.clock === undefined) return;
    const left = this.clock.until - this.now();
    line.textContent = clockLine(this.clock, left);
    line.classList.toggle("urgent", this.clock.phase !== "draw" && left <= URGENT_MS);
  }
}

/** "Level 3 of 6 · 12 · Ring". */
export function levelLine(levelIndex: number, label: string): string {
  return `Level ${levelIndex + 1} of 6 · ${label}`;
}

/** The countdown to `level`, a line of `levelLine`, with `secondsLeft` of `from` seconds to go:
 *  "Level 3 of 6 · 12 · Ring · 3", then "· 3 · 2", then "· 3 · 2 · 1". */
export function countdownLine(level: string, secondsLeft: number, from: number): string {
  const counted = Array.from({ length: from - secondsLeft + 1 }, (_, i) => from - i);
  return [level, ...counted].join(" · ");
}

/** What a level's end says under its title: its claim and ticket, or that running out of lives
 *  scores 0 (README §8.4). */
export function levelEndDetail(end: EndReason, claimBp: number, targetBp: number, ticketBp: number): string {
  if (end === "Out of lives") return "Your last life was lost, so this level scores 0.";
  return `Claim ${claimText(claimBp, targetBp)} · ticket ${ticketText(ticketBp)}`;
}

/** The field's overlay: Training's `.end`, its title in red for Out of lives. */
export class FieldOverlay {
  constructor(private readonly canvas: HTMLCanvasElement) {}

  show(title: string, detail: string, next: string, end?: EndReason): void {
    if (end === undefined) delete this.canvas.dataset.endReason;
    else this.canvas.dataset.endReason = end;
    element("end-title").textContent = title;
    element("end-detail").textContent = detail;
    this.next(next);
    element("end").hidden = false;
  }

  next(text: string): void {
    const next = element("end-countdown");
    next.textContent = text;
    next.hidden = text === "";
  }

  hide(): void {
    delete this.canvas.dataset.endReason;
    element("end").hidden = true;
  }
}

/** Asks `question` in the run panel, with the answers `yes` and `no`; resolves with the answer. */
export function ask(question: string, yes: string, no: string): Promise<boolean> {
  const panel = element("run-ask");
  const [yesButton, noButton] = [element<HTMLButtonElement>("run-ask-yes"), element<HTMLButtonElement>("run-ask-no")];
  element("run-ask-text").textContent = question;
  yesButton.textContent = yes;
  noButton.textContent = no;
  panel.hidden = false;
  yesButton.focus();
  return new Promise((resolve) => {
    const answer = (value: boolean) => () => {
      panel.hidden = true;
      resolve(value);
    };
    yesButton.onclick = answer(true);
    noButton.onclick = answer(false);
  });
}

/** One level of a committed run, as the results show it. */
export interface LevelResult {
  label: string;
  end: EndReason;
  claimBp: number;
  targetBp: number;
  ticketBp: number;
  /** The replay of the level. */
  watch: string;
}

/** A level's result in the results: "Cleared · 52.3 % of 50 % · ticket 1.00", "Time's up · …". */
export function resultText(end: EndReason, claimBp: number, targetBp: number, ticketBp: number): string {
  return `${END_TITLES[end]} · ${claimText(claimBp, targetBp)} · ticket ${ticketText(ticketBp)}`;
}

/** The tickets line: "Tickets 4.62 of 6", or 0 for a run committed late (README §7.2). */
export function ticketsLine(ticketsBp: number, onTime: boolean): string {
  if (onTime) return `Tickets ${ticketText(ticketsBp)} of 6`;
  return `Tickets 0.00 of 6: the run was committed late, so every game's ticket is 0 (on time, they would have made ${ticketText(ticketsBp)}).`;
}

/** What happens next to a run of the season that ends at `end`, settled for `grace` seconds after. */
export function nextText(end: bigint, grace: bigint): string {
  return `What's next: runs are settled after the season ends (${utcMinute(end)}); collect your prize from ${utcMinute(end + grace)} on `;
}

/** Fills the results: a row per level, the tickets, what's next and the score. */
export function showResults(levels: readonly LevelResult[], ticketsBp: number, onTime: boolean, next: string, seasonPage: string, score: number): void {
  const body = element<HTMLTableElement>("run-outcomes").tBodies[0];
  if (body === undefined) throw new Error("#run-outcomes has no tbody");
  body.replaceChildren(
    ...levels.map(({ label, end, claimBp, targetBp, ticketBp, watch }) => {
      const row = document.createElement("tr");
      const level = document.createElement("th");
      level.scope = "row";
      level.textContent = label;
      const link = document.createElement("a");
      link.href = watch;
      link.textContent = "Watch";
      const result = document.createElement("td");
      result.textContent = resultText(end, claimBp, targetBp, onTime ? ticketBp : 0);
      const watchCell = document.createElement("td");
      watchCell.append(link);
      row.append(level, result, watchCell);
      return row;
    }),
  );
  element("run-tickets").textContent = ticketsLine(ticketsBp, onTime);
  const ranking = document.createElement("a");
  ranking.href = seasonPage;
  ranking.textContent = "Season's Ranking";
  element("run-next").replaceChildren(next, ranking, ".");
  element("run-score").textContent = `Score (record): ${score.toLocaleString("en-US")}`;
  element("run-results").hidden = false;
}

/** What the page says on load of an unfinished run this browser holds, before any wallet connects
 *  (plan M5.32): where it stands, and that its clock runs. */
export function storedRunText(record: Pick<RunRecord, "runId" | "reveal" | "journals" | "live">): string {
  if (record.reveal === undefined) return `Run ${record.runId} is bought and waits for its reveal, within about a minute of its purchase.`;
  if (record.journals.length === RUN_LEVELS) return `Run ${record.runId} has played its six levels and waits for its commit. Its clock is running.`;
  return `Run ${record.runId} is in progress (level ${(record.live?.levelIndex ?? record.journals.length) + 1} of 6). Its clock is running.`;
}
