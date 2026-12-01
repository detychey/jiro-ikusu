// What the pages of the site share: their elements by id, the engine, the field's size, the HUD
// and its cues, lists of facts, a gate for actions that must not overlap, a button's pending
// action, error messages with their technical details, claims in percent, and downloads.

import { Core, type Snapshot } from "./core";
import { causesOf } from "./errors";
import type { Renderer } from "./render";

const WASM_URL = new URL("../../target/wasm32-unknown-unknown/release/jiro_wasm.wasm", import.meta.url);

export function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`#${id} is missing from the page`);
  return found as T;
}

/** The game engine's wasm module. */
export async function engineBytes(): Promise<ArrayBuffer> {
  const response = await fetch(WASM_URL);
  if (!response.ok) throw new Error(`could not load the game engine (${response.status})`);
  return response.arrayBuffer();
}

export async function loadCore(): Promise<Core> {
  return Core.load(await engineBytes());
}

/** Sizes the field to the largest integer scale that fits the window, less the page's padding
 *  and header. */
export function fitField(renderer: Renderer): void {
  renderer.fit(Math.min(window.innerWidth - 32, 960), window.innerHeight - 160);
}

/** The ticks of the last 10 s of a level, when the time label warns (docs/STYLE_GUIDE.md §8). */
export const LAST_SECONDS_TICKS = 150;

/** A HUD cell's text: its label and value as the wide HUD shows them, and the parts that only
 *  the wide HUD or only the compact one shows (docs/PHONE.md §4.2): the compact HUD puts the
 *  target and the warnings in the label, to keep its one row short. */
export interface HudCell {
  label: string;
  /** A unit after the label, kept in lower case: the labels are upper case. */
  labelUnit?: string;
  compactLabel: string;
  value: string;
  wideValue: string;
}

/** What the HUD shows of `snapshot` (docs/STYLE_GUIDE.md §8): the claim against the target, or
 *  at stake on the last life; the lives, in danger while the player is invulnerable; the time
 *  left, with a warning in its last 10 s; and on a level with two bosses, the note on splitting
 *  them, or once `apart`, on the claim that then clears (README §4.8, R4.8-6). */
export function hudCells({ claimBp, targetBp, lives, invulnerable, bosses, ticksLeft }: Snapshot, apart = false) {
  const lastLife = lives === 1;
  const floor = percent(Math.floor(targetBp / 2));
  const time: HudCell = { label: "Time", compactLabel: "", value: `${Math.ceil(ticksLeft / 15)} s`, wideValue: "" };
  const claim: HudCell = lastLife
    ? { label: "Claim", compactLabel: " at stake", value: percent(claimBp), wideValue: " at stake" }
    : { label: "Claim", compactLabel: ` · ${percent(targetBp)}`, value: percent(claimBp), wideValue: ` of ${percent(targetBp)}` };
  return {
    claim,
    lives: { label: "Lives", compactLabel: lastLife ? " · last life" : "", value: String(lives), wideValue: lastLife ? " · LAST LIFE" : "" },
    time: ticksLeft <= LAST_SECONDS_TICKS ? { ...time, label: "Last 10", labelUnit: " s" } : time,
    livesInDanger: invulnerable > 0,
    note: bosses.length < 2 ? "" : apart ? `Bosses apart: reach ${floor} to clear` : `or split the bosses at ${floor}+`,
  };
}

/** Fills the HUD cell whose value is the element `id`: its label, the `dt` before it, and its value. */
function showHudCell(id: string, { label, labelUnit = "", compactLabel, value, wideValue }: HudCell): HTMLElement {
  const valueElement = element(id);
  const span = (className: string, text: string) => Object.assign(document.createElement("span"), { className, textContent: text });
  valueElement.previousElementSibling?.replaceChildren(label, span("unit", labelUnit), span("hud-compact", compactLabel));
  valueElement.replaceChildren(value, span("hud-wide", wideValue));
  return valueElement;
}

/** The HUD's note under the claim, a `dd` made on first use: the claim's second value. */
function hudNote(): HTMLElement {
  const found = document.getElementById("hud-note");
  if (found !== null) return found;
  const note = document.createElement("dd");
  note.id = "hud-note";
  element("hud-claim").after(note);
  return note;
}

/** The HUD of the level in play, as `hudCells` gives it. */
export function showHud(snapshot: Snapshot, apart = false): void {
  const cells = hudCells(snapshot, apart);
  showHudCell("hud-claim", cells.claim);
  showHudCell("hud-lives", cells.lives).classList.toggle("danger", cells.livesInDanger);
  showHudCell("hud-time", cells.time);
  const note = hudNote();
  note.textContent = cells.note;
  note.hidden = cells.note === "";
}

/** A fact a page lists: its label, its text, and where the text links to, if anywhere. */
export interface Fact {
  label: string;
  text: string;
  href?: string;
}

/** Fills the description list `list` with `facts`, as label and value. */
export function showFacts(list: HTMLElement, facts: readonly Fact[]): void {
  list.replaceChildren(
    ...facts.flatMap(({ label, text, href }) => {
      const term = document.createElement("dt");
      term.textContent = label;
      const value = document.createElement("dd");
      if (href === undefined) {
        value.textContent = text;
      } else {
        const link = document.createElement("a");
        link.href = href;
        link.textContent = text;
        value.append(link);
      }
      return [term, value];
    }),
  );
}

/** A gate for actions that must not overlap, such as two resumes of one run: a call claims it
 *  before its first await, and returns false, without running its action, while another holds it. */
export function exclusive(): (action: () => Promise<void>) => Promise<boolean> {
  let held = false;
  return async (action) => {
    if (held) return false;
    held = true;
    try {
      await action();
      return true;
    } finally {
      held = false;
    }
  };
}

/** Runs `action` with `button` disabled until it settles, showing its error in the element `errorId`. */
export async function pending(button: HTMLButtonElement, action: () => Promise<void>, errorId: string): Promise<void> {
  button.disabled = true;
  clearError(errorId);
  try {
    await action();
  } catch (error) {
    showError(errorId, error);
  } finally {
    button.disabled = false;
  }
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The "Technical details" after the error element `shown`, closed, made on first use. */
function technicalDetails(shown: HTMLElement): HTMLDetailsElement {
  const id = `${shown.id}-details`;
  const found = document.getElementById(id);
  if (found !== null) return found as HTMLDetailsElement;
  const details = document.createElement("details");
  details.id = id;
  details.className = "technical";
  const summary = document.createElement("summary");
  summary.textContent = "Technical details";
  details.append(summary, document.createElement("code"));
  shown.after(details);
  return details;
}

/** Shows `error`'s message in the element `id`, and the raw errors it wraps under a closed
 *  "Technical details" after it, so that the message stays plain (plan M5.31). */
export function showError(id: string, error: unknown): void {
  const shown = element(id);
  shown.textContent = messageOf(error);
  shown.hidden = false;
  const wrapped = causesOf(error).slice(1).map(messageOf);
  const details = technicalDetails(shown);
  details.open = false;
  details.hidden = wrapped.length === 0;
  (details.lastElementChild as HTMLElement).textContent = wrapped.join("\n");
}

/** Clears the error element `id` and its technical details. */
export function clearError(id: string): void {
  element(id).textContent = "";
  const details = document.getElementById(`${id}-details`);
  if (details !== null) details.hidden = true;
}

export function percent(bp: number): string {
  return `${(bp / 100).toFixed(2)} %`;
}

/** Offers `value` as a JSON file named `name`. */
export function downloadJson(name: string, value: unknown): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Points the header bar's Feedback link at the Feedback page with this page and, where it knows
 *  them, its season and run, so that the form starts filled in (plan M5.23). */
export function linkFeedback(context: { season?: bigint | string; run?: bigint | string }): void {
  const link = document.querySelector<HTMLAnchorElement>('header.bar nav a[href^="feedback.html"]');
  if (link === null) throw new Error("the header bar has no Feedback link");
  const query = new URLSearchParams({ page: location.pathname + location.search });
  if (context.season !== undefined) query.set("season", String(context.season));
  if (context.run !== undefined) query.set("run", String(context.run));
  link.setAttribute("href", `feedback.html?${query}`);
}
