// Training (README §8.1, plan M2.10, M5.34), the game page: picks a level, shows its starting field
// and its card, plays it in Training mode on the tick clock by key or touch from the first
// direction pressed, draws the field and the HUD with its cues, and ends on the outcome, the
// score or the ticket, the next level to play, and under Details the state hash and the journal
// download. The 16 Training levels are scored as a season scores them (README §8.4): the core
// replays the attempt's journal with the level's weight from seasons/calibration-2.json. Their
// paid copies, the season's Challenge levels, are scored by the ticket a paid game earns, with
// the weights of seasons/testnet-1.json. Each level's best and whether it was cleared stay in
// localStorage, as does whether the "How to play" card was seen. Other levels play unscored. Once
// the engine and the levels have loaded, the page makes no network call. The canvas exposes the
// state hash, the ticks used and the end reason in data attributes, for the smoke test.

import calibration from "../../../seasons/calibration-2.json";
import season from "../../../seasons/testnet-1.json";
import { type Boss, type Core, CoreError, END_TITLES, type EndReason, fromHex, hex, type Outcome } from "../core";
import { CaptureEffects } from "../effects";
import { describeError } from "../errors";
import {
  type Bindings,
  combined,
  type Control,
  CONTROLS,
  DEFAULT_BINDINGS,
  HeldKeys,
  type KeyboardLayout,
  keyboardLayout,
  keyLabel,
  loadBindings,
  rebind,
  saveBindings,
} from "../input";
import { FIELD_CELLS, hasSecondBoss, type Level } from "../level";
import { type Loop, TICK_HZ } from "../loop";
import { element, type Fact, fitField, loadCore, messageOf, percent, showFacts, showHud } from "../page";
import { Renderer, touchCell } from "../render";
import { ticketOf } from "../run/score";
import { runNonce, startSession, TRAINING } from "../session";
import { levelTitle, paidLevels, shippedLevels, TEST_LEVELS, type TrainingLevel, trainingLevels } from "../shipped";
import { browserStorage, load, save, type Storage } from "../storage";
import { loadTouchSetting, mountTouchControls, saveTouchSetting, showTouchSetting, TOUCH_SETTINGS } from "../touch";
import { overlay, startCells } from "./editor";

/** An attempt's Outcome (README §7.3), as the referee computes it: the core replays its journal
 *  with the level's weight. The page recorded the journal, so a rejection throws. */
export function attemptOutcome(core: Core, level: Uint8Array, journal: Uint8Array, weightBp: number): Outcome {
  const replayed = core.replay(level, journal, weightBp);
  if ("code" in replayed) throw new CoreError("replay", replayed.code);
  return replayed.outcome;
}

/** An attempt's level score (README §8.4), as the referee computes it. */
export function attemptScore(core: Core, level: Uint8Array, journal: Uint8Array, weightBp: number): number {
  return attemptOutcome(core, level, journal, weightBp).levelScore;
}

/** The best of each level, by `bestKey`, and the marks of `ticketKey` and `clearedKey`. */
export type Bests = Record<string, number>;

const BESTS_KEY = "jiro-ikusu.training-bests";
const HOW_TO_KEY = "jiro-ikusu.how-to-seen";

/** A best counts only under the scoring it was made with: the rules version, the level id and
 *  the weight, so a new calibration or rules version starts every level afresh. */
export function bestKey(rulesVersion: number, levelId: string, weightBp: number): string {
  return `${rulesVersion}/${levelId}/${weightBp}`;
}

/** The key of a Challenge level's best ticket, kept apart from any level score. */
export function ticketKey(key: string): string {
  return `${key}/ticket`;
}

/** The key that marks a level cleared under the scoring of `key`. */
export function clearedKey(key: string): string {
  return `${key}/cleared`;
}

function isBests(value: unknown): value is Bests {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((score) => Number.isInteger(score) && score >= 0);
}

/** The stored bests, or none when storage is missing, unreadable or invalid. */
export function loadBests(storage: Storage | undefined): Bests {
  return load(storage, BESTS_KEY, isBests, () => ({}));
}

/** Stores the bests; returns false when storage is missing or refuses, which keeps them for this
 *  page only. */
export function saveBests(storage: Storage | undefined, bests: Bests): boolean {
  return save(storage, BESTS_KEY, bests);
}

/** Whether `score` is a new best: it beats `best`, or is the level's first score. */
export function beats(score: number, best: number | undefined): boolean {
  return best === undefined || score > best;
}

/** The bests of both, with the higher score of each level. */
export function mergeBests(bests: Bests, others: Bests): Bests {
  const merged = { ...bests };
  for (const [key, score] of Object.entries(others)) {
    if (beats(score, merged[key])) merged[key] = score;
  }
  return merged;
}

/** The end screen's score line: the level score, against the best before the attempt. */
export function scoreLine(score: number, best: number | undefined): string {
  if (best === undefined) return `Score ${score}, the first on this level.`;
  return beats(score, best) ? `Score ${score}, a new best (was ${best}).` : `Score ${score}. Best ${best}.`;
}

/** A ticket in basis points as a share of 1 with two decimals, rounded down, so that only a
 *  full ticket reads 1.00. */
export function formatTicket(ticketBp: number): string {
  return (Math.floor(ticketBp / 100) / 100).toFixed(2);
}

/** A Challenge level's end line (README §8.4): the ticket a paid game would have earned, what it
 *  means, and the best ticket before the attempt. */
export function ticketLine(ticketBp: number, outOfLives: boolean, best: number | undefined): string {
  const ticket = `Ticket ${formatTicket(ticketBp)}`;
  const headline =
    ticketBp === 10_000
      ? `${ticket}: a full ticket, the most a Challenge game earns.`
      : outOfLives
        ? `${ticket}: a Challenge game that runs out of lives earns none.`
        : `${ticket}: the share of the target this game reached.`;
  if (best === undefined) return `${headline} The first on this level.`;
  return beats(ticketBp, best) ? `${headline} A new best (was ${formatTicket(best)}).` : `${headline} Best ${formatTicket(best)}.`;
}

/** `ticks` as a time, m:ss, rounded down to the second. */
export function clock(ticks: number): string {
  const seconds = Math.floor(ticks / TICK_HZ);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Whether the bosses are in different regions of `grid` (README §4.8, R4.8-5): the open cells
 *  4-connected to boss 0's top-left cell do not reach boss 1's. Presentation only: between
 *  captures the trail is a wall too, so the page asks only after a capture. */
export function bossesApart(grid: ArrayLike<number>, bosses: readonly Boss[]): boolean {
  const [first, second] = bosses;
  if (first === undefined || second === undefined) return false;
  const reached = new Uint8Array(FIELD_CELLS * FIELD_CELLS);
  const stack = [first.y * FIELD_CELLS + first.x];
  reached[stack[0] as number] = 1;
  for (let cell = stack.pop(); cell !== undefined; cell = stack.pop()) {
    const [x, y] = [cell % FIELD_CELLS, Math.floor(cell / FIELD_CELLS)];
    const neighbours = [x > 0 && cell - 1, x < FIELD_CELLS - 1 && cell + 1, y > 0 && cell - FIELD_CELLS, y < FIELD_CELLS - 1 && cell + FIELD_CELLS];
    for (const next of neighbours) {
      if (next === false || reached[next] === 1 || grid[next] !== 0) continue;
      reached[next] = 1;
      stack.push(next);
    }
  }
  return reached[second.y * FIELD_CELLS + second.x] !== 1;
}

/** The end screen's title: the end reason's, or a clear by separation (README §4.8, R4.8-6). */
export function endTitle(end: EndReason, apart: boolean): string {
  return end === "Cleared" && apart ? "Cleared: bosses apart" : END_TITLES[end];
}

/** The end screen's detail: the claim and the time, or on Out of lives the claim it lost. */
export function endDetail(end: EndReason, claimBp: number, ticksUsed: number): string {
  if (end === "Out of lives") return `Your last life was lost, so this level scores 0: its ${percent(claimBp)} claim is gone.`;
  return `Claim ${percent(claimBp)} after ${clock(ticksUsed)}.`;
}

/** The level card (README §4, §5): what a level asks and gives, and the player's best. */
export function levelFacts(level: Level, best: string): Fact[] {
  const twoBosses = hasSecondBoss(level);
  return [
    { label: "Target", text: percent(level.targetBp) },
    { label: "Lives", text: String(level.lives) },
    { label: "Time", text: clock(level.timeLimit) },
    { label: "Bosses", text: twoBosses ? `Two: split them at ${percent(Math.floor(level.targetBp / 2))}+ to clear` : "One" },
    { label: "Minions", text: level.minionCount === 0 ? "None" : String(level.minionCount) },
    { label: "Best", text: best },
  ];
}

/** The level before and after `key` in `keys`, the levels of its picker group. */
export function neighbours(keys: readonly string[], key: string): { previous?: string; next?: string } {
  const at = keys.indexOf(key);
  if (at < 0) return {};
  return { previous: keys[at - 1], next: keys[at + 1] };
}

/** What a key does while a control waits for its new key: Escape cancels, Tab is refused, so
 *  that it keeps moving focus, and any other key binds. */
export function rebindAction(code: string): "cancel" | "refuse" | "bind" {
  return code === "Escape" ? "cancel" : code === "Tab" ? "refuse" : "bind";
}

const CONTROL_NAMES: Record<Control, string> = {
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
};

/** The controls panel's note on how it names the keys. */
function layoutNote(layout: KeyboardLayout | undefined): string {
  if (layout !== undefined) return "Keys are named as your keyboard layout prints them.";
  return "Your browser doesn't tell the page your keyboard layout, so keys are named by their place on a QWERTY keyboard: on AZERTY, A (QWERTY) is the key marked Q. Rebind any control below.";
}

/** The picker's name for the level of the `hex` parameter, which the editor's Play button sets. */
const EDITED_LEVEL = "Edited level";

/** The picker's groups: the 16 Training levels, their paid copies that Challenge draws, and the
 *  unscored levels. */
type Group = "training" | "challenge" | "other";

const GROUP_LABELS: Record<Group, string> = {
  training: "Training levels",
  challenge: "Challenge levels (50 % target, +3 lives)",
  other: "Other levels",
};

/** A level to play: its picker value (none for a file of no group), its name, its group, its
 *  bytes and id, and its weight if it is scored. */
interface Choice {
  key: string;
  name: string;
  group: Group;
  level: Uint8Array;
  levelId: string;
  weightBp: number | undefined;
}

/** Where the page is: no level loaded, a level waiting for its first direction, one in play, or
 *  one that ended. */
type Phase = "idle" | "ready" | "running" | "ended";

const TICK_MS = 1000 / TICK_HZ;

/** Runs the page: training.html. */
export function mount(): void {
  const page = element("training");
  const canvas = element<HTMLCanvasElement>("field");
  const levelSelect = element<HTMLSelectElement>("level");
  const levelFile = element<HTMLInputElement>("level-file");
  const playButton = element<HTMLButtonElement>("play");
  const setupError = element<HTMLParagraphElement>("setup-error");
  const endScreen = element<HTMLDivElement>("end");
  const howTo = element<HTMLDivElement>("how-to");
  const startPrompt = element<HTMLParagraphElement>("start-prompt");

  const params = new URLSearchParams(location.search);
  const storage = browserStorage();
  const coarse = window.matchMedia("(pointer: coarse)");

  let bindings: Bindings = loadBindings(storage);
  const keys = new HeldKeys(bindings);
  const controls = combined(keys, mountTouchControls());
  showTouchSetting(loadTouchSetting(storage));
  for (const setting of TOUCH_SETTINGS) {
    element(`touch-${setting}`).addEventListener("change", () => {
      showTouchSetting(setting);
      element("touch-message").textContent = saveTouchSetting(storage, setting) ? "" : "Setting kept for this page only.";
    });
  }
  /** The layout the browser reports, or else what the keys pressed on this page printed. */
  let layout: KeyboardLayout | undefined;
  const printedHere = new Map<string, string>();
  const renderer = new Renderer(canvas);
  const effects = new CaptureEffects(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  /** The picker's levels by value, and the values of each group in picker order. */
  const choices = new Map<string, Choice>();
  const groups: Record<Group, string[]> = { training: [], challenge: [], other: [] };
  let bests = loadBests(storage);
  let core: Core;
  let fixedNonce: Uint8Array | undefined;
  let phase: Phase = "idle";
  let loop: Loop<EndReason> | undefined;
  /** The level in play: its choice, its nonce, and whether its bosses are apart. */
  let attempt: { choice: Choice; nonce: Uint8Array; twoBosses: boolean; apart: boolean; claimBp: number } | undefined;
  /** Counts the attempts, so that the end of one never shows over the next. */
  let serial = 0;
  let journal = new Uint8Array();
  let rebinding: Control | undefined;

  async function main(): Promise<void> {
    const nonce = params.get("nonce");
    if (nonce !== null) fixedNonce = fromHex(nonce);
    core = await loadCore();
    await listLevels();
    layout = await keyboardLayout();
    element("layout-note").textContent = layoutNote(layout);
    showBindings();
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", (event) => keys.up(event.code));
    window.addEventListener("blur", () => keys.clear());
    element("touch").addEventListener("pointerdown", go);
    levelSelect.addEventListener("change", () => {
      levelFile.value = "";
      void showChosen(true);
    });
    levelFile.addEventListener("change", () => void showChosen(true));
    element<HTMLFormElement>("setup").addEventListener("submit", (event) => {
      event.preventDefault();
      void play(false);
    });
    element("how-to-close").addEventListener("click", closeHowTo);
    element("how-to-open").addEventListener("click", () => {
      howTo.hidden = false;
      element("how-to-close").focus();
    });
    element("bindings-reset").addEventListener("click", resetBindings);
    element("end-again").addEventListener("click", () => void play(false));
    element("download").addEventListener("click", downloadJournal);
    howTo.hidden = load(storage, HOW_TO_KEY, (value): value is boolean => value === true, () => false);
    await showChosen(true);
    if (params.has("autoplay")) await play(true);
  }

  /** Lists the 16 Training levels, checked against the calibration, then their paid copies,
   *  checked against the season, then the other levels, which play unscored. */
  async function listLevels(): Promise<void> {
    const scored = (group: Group, levels: TrainingLevel[]) =>
      levels.map(({ name, level, levelId, weightBp }): Choice => ({ key: group === "challenge" ? `paid/${name}` : name, name, group, level, levelId, weightBp }));
    const others: Choice[] = [];
    const other = (name: string, input: string) => {
      const level = fromHex(input);
      others.push({ key: name, name, group: "other", level, levelId: hex(core.levelId(level)), weightBp: undefined });
    };
    const edited = params.get("hex");
    if (edited !== null) {
      other(EDITED_LEVEL, edited);
      showBackToEditor(edited);
    }
    for (const [name, input] of TEST_LEVELS) other(name, input);
    const listed: [Group, Choice[]][] = [
      ["training", scored("training", trainingLevels(core, calibration, await shippedLevels()))],
      ["challenge", scored("challenge", trainingLevels(core, season, await paidLevels()))],
      ["other", others],
    ];
    for (const [group, list] of listed) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = GROUP_LABELS[group];
      for (const choice of list) {
        choices.set(choice.key, choice);
        groups[group].push(choice.key);
        optgroup.append(new Option(levelTitle(choice.name), choice.key));
      }
      levelSelect.append(optgroup);
    }
    showBests();
    const asked = edited !== null ? EDITED_LEVEL : params.get("level");
    if (asked !== null && choices.has(asked)) levelSelect.value = asked;
  }

  /** Links back to the level editor with the edited level, which it reads from its URL's
   *  fragment, `editor.html#hex=…`. */
  function showBackToEditor(edited: string): void {
    const link = element<HTMLAnchorElement>("back-to-editor");
    link.href = `editor.html#hex=${edited.replace(/^0x/, "")}`;
    link.hidden = false;
  }

  /** The key of a scored choice's best under the current scoring: its score's, or for a
   *  Challenge level its ticket's. */
  function keyOf({ group, levelId, weightBp }: Choice): string | undefined {
    if (weightBp === undefined) return undefined;
    const key = bestKey(core.rulesVersion, levelId, weightBp);
    return group === "challenge" ? ticketKey(key) : key;
  }

  /** The best of `choice` as the picker and the card show it, if it has one. */
  function bestText(choice: Choice): string | undefined {
    const key = keyOf(choice);
    const best = key === undefined ? undefined : bests[key];
    if (best === undefined) return undefined;
    return choice.group === "challenge" ? `ticket ${formatTicket(best)}` : String(best);
  }

  /** Each scored level in the picker, marked when cleared, with its best under the current scoring. */
  function showBests(): void {
    for (const option of levelSelect.options) {
      const choice = choices.get(option.value);
      const key = choice === undefined ? undefined : keyOf(choice);
      if (choice === undefined || key === undefined) continue;
      const best = bestText(choice);
      option.text = `${levelTitle(choice.name)}${bests[clearedKey(key)] === 1 ? " ✓" : ""}${best === undefined ? "" : ` (best ${best})`}`;
    }
  }

  /** The level of the file, if one is chosen, or else the picker's. */
  async function chosenLevel(): Promise<Choice> {
    const file = levelFile.files?.[0];
    if (file === undefined) {
      const choice = choices.get(levelSelect.value);
      if (choice === undefined) throw new Error("choose a level");
      return choice;
    }
    const level = new Uint8Array(await file.arrayBuffer());
    const levelId = hex(core.levelId(level));
    const name = file.name.replace(/\.bin$/, "");
    const known = [...choices.values()].find((choice) => choice.group !== "other" && choice.levelId === levelId);
    return known === undefined ? { key: "", name, group: "other", level, levelId, weightBp: undefined } : { ...known, name, level };
  }

  /** Shows the chosen level's card and, when `preview` and no level is in play, its starting
   *  field in place of the last level's. */
  async function showChosen(preview: boolean): Promise<void> {
    setupError.textContent = "";
    try {
      const choice = await chosenLevel();
      const decoded = core.decodeLevel(choice.level);
      if ("code" in decoded) throw new Error(`this level is not valid: ${describeError(decoded.code)}`);
      const best = choice.weightBp === undefined ? "Not scored" : (bestText(choice) ?? "None yet");
      showFacts(element("level-card"), levelFacts(decoded, best.charAt(0).toUpperCase() + best.slice(1)));
      if (!preview || phase === "ready" || phase === "running") return;
      setPhase("idle");
      serial += 1;
      endScreen.hidden = true;
      const cells = startCells(decoded);
      renderer.drawCells(cells, cells.keys());
      renderer.show(overlay(decoded));
      fit();
    } catch (error) {
      setupError.textContent = messageOf(error);
    }
  }

  function setPhase(next: Phase): void {
    phase = next;
    page.classList.toggle("playing", next !== "idle");
    playButton.textContent = next === "ready" || next === "running" ? "Restart" : "Play";
  }

  /** Sizes the field: in whole cells in the play view on a phone (docs/PHONE.md §4.1), and as
   *  every page does on a desktop. */
  function fit(): void {
    if (!coarse.matches) {
      fitField(renderer);
      return;
    }
    renderer.fitCells(touchCell(window.innerWidth, window.innerHeight, attempt?.twoBosses ?? false));
  }

  /** Closes the "How to play" card, which then stays closed on the next visits. */
  function closeHowTo(): void {
    if (howTo.hidden) return;
    howTo.hidden = true;
    save(storage, HOW_TO_KEY, true);
  }

  /** Loads the chosen level and shows its first state; it starts at the first direction, or at
   *  once when `now`, as the `autoplay` parameter asks. */
  async function play(now: boolean): Promise<void> {
    setupError.textContent = "";
    try {
      const choice = await chosenLevel();
      const nonce = runNonce(fixedNonce);
      const code = core.loadLevel(choice.level);
      if (code !== 0) throw new CoreError("load_level", code);
      core.start(nonce, TRAINING, 0);
      attempt = { choice, nonce, twoBosses: core.snapshot().bosses.length === 2, apart: false, claimBp: 0 };
    } catch (error) {
      setupError.textContent = messageOf(error);
      return;
    }
    serial += 1;
    loop = undefined;
    closeHowTo();
    endScreen.hidden = true;
    effects.reset();
    controls.clear();
    canvas.dataset.ticksUsed = "0";
    delete canvas.dataset.endReason;
    setPhase("ready");
    fit();
    renderer.drawCells(core.grid(), core.dirtyCells());
    const snapshot = core.snapshot();
    renderer.frame(snapshot);
    showHud(snapshot);
    canvas.focus();
    // focus() only brings the field's bottom into view: Play puts its top at the top of the
    // viewport, past the banner, with no animation (docs/STYLE_GUIDE.md §8, §10); on a phone, the
    // top of the play view, its HUD (docs/PHONE.md §4.4).
    (coarse.matches ? page : canvas).scrollIntoView({ block: "start", behavior: "instant" });
    if (now) {
      go();
    } else {
      startPrompt.hidden = false;
    }
  }

  /** Starts the level that waits for its first direction: its tick 0 is due now. */
  function go(): void {
    if (phase !== "ready" || attempt === undefined) return;
    startPrompt.hidden = true;
    loop = startSession(core, attempt.choice.level, attempt.nonce, controls, () => performance.now());
    setPhase("running");
    const own = serial;
    requestAnimationFrame(() => frame(own));
  }

  /** Runs the ticks due and draws them, while the attempt `own` is the one in play. */
  function frame(own: number): void {
    if (own !== serial || loop === undefined || attempt === undefined) return;
    const ranBefore = loop.ticksRun;
    const end = loop.pump();
    if (loop.ticksRun !== ranBefore) {
      const changed = core.dirtyCells();
      renderer.drawCells(core.grid(), changed);
      const snapshot = core.snapshot();
      if (snapshot.claimBp !== attempt.claimBp) {
        attempt.claimBp = snapshot.claimBp;
        attempt.apart ||= bossesApart(core.grid(), snapshot.bosses);
      }
      effects.observe(snapshot, changed);
      renderer.frame(snapshot, effects);
      showHud(snapshot, attempt.apart);
      canvas.dataset.stateHash = hex(core.stateHash());
      canvas.dataset.ticksUsed = String(snapshot.ticksUsed);
    }
    if (end === undefined) {
      requestAnimationFrame(() => frame(own));
    } else {
      ended(end);
    }
  }

  /** Scores the level that ended, then shows its end once the effect of its last tick has run (§10). */
  function ended(end: EndReason): void {
    if (attempt === undefined) return;
    loop = undefined;
    setPhase("ended");
    journal = core.journal();
    canvas.dataset.endReason = end;
    const snapshot = core.snapshot();
    const stateHash = hex(core.stateHash());
    const { choice, apart } = attempt;
    const outcome = choice.weightBp === undefined ? undefined : attemptOutcome(core, choice.level, journal, choice.weightBp);
    const score = outcome === undefined ? "Not one of the scored levels, so not scored." : record(choice, outcome);
    const show = () => {
      element("end-title").textContent = endTitle(end, apart);
      element("end-detail").textContent = endDetail(end, snapshot.claimBp, snapshot.ticksUsed);
      element("end-score").textContent = score;
      element("end-hash").textContent = stateHash.slice(0, 18);
      element("end-hash").title = stateHash;
      showActions(choice, end === "Cleared");
      endScreen.hidden = false;
      element("end-primary").focus();
    };
    const shown = serial;
    let last = performance.now();
    const afterglow = () => {
      if (shown !== serial) return;
      const ticks = Math.floor((performance.now() - last) / TICK_MS);
      if (ticks > 0) {
        last += ticks * TICK_MS;
        effects.advance(ticks);
        renderer.frame(snapshot, effects);
      }
      if (effects.active) requestAnimationFrame(afterglow);
      else show();
    };
    afterglow();
  }

  /** The end screen's buttons: after a clear, the next level first; otherwise Try again, with
   *  the previous and the next level of the same group. */
  function showActions(choice: Choice, cleared: boolean): void {
    const { previous, next } = neighbours(groups[choice.group], choice.key);
    const primary = element<HTMLButtonElement>("end-primary");
    const goTo = (key: string) => () => {
      levelSelect.value = key;
      levelFile.value = "";
      void showChosen(true).then(() => play(false));
    };
    const titled = (key: string | undefined) => (key === undefined ? "" : levelTitle(choices.get(key)?.name ?? key));
    const nextFirst = cleared && next !== undefined;
    primary.textContent = nextFirst ? `Next level: ${titled(next)}` : "Try again";
    primary.onclick = nextFirst ? goTo(next) : () => void play(false);
    element("end-again").hidden = !nextFirst;
    for (const [id, key, label] of [
      ["end-previous", previous, "Previous"],
      ["end-next", nextFirst ? undefined : next, "Next"],
    ] as const) {
      const button = element<HTMLButtonElement>(id);
      button.hidden = key === undefined;
      button.textContent = `${label}: ${titled(key)}`;
      if (key !== undefined) button.onclick = goTo(key);
    }
  }

  /** Keeps a new best of the scored attempt that just ended, and whether it cleared; returns its
   *  end line: the score of a Training level, the ticket of a Challenge level. */
  function record(choice: Choice, outcome: Outcome): string {
    const key = keyOf(choice) as string;
    const result = choice.group === "challenge" ? ticketOf(outcome, choice.level) : outcome.levelScore;
    // Another tab may have stored bests since this page loaded them.
    bests = mergeBests(bests, loadBests(storage));
    const best = bests[key];
    const line = choice.group === "challenge" ? ticketLine(result, outcome.endReason === "Out of lives", best) : scoreLine(result, best);
    const isBest = beats(result, best);
    const cleared = outcome.endReason === "Cleared" && bests[clearedKey(key)] !== 1;
    if (isBest) bests = { ...bests, [key]: result };
    if (cleared) bests = { ...bests, [clearedKey(key)]: 1 };
    showBests();
    void showChosen(false);
    return (!isBest && !cleared) || saveBests(storage, bests) ? line : `${line} Best kept for this page only.`;
  }

  function downloadJournal(): void {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([journal], { type: "application/octet-stream" }));
    link.download = `${attempt?.choice.name ?? "level"}.jrn`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key.length === 1) printedHere.set(event.code, event.key);
    if (rebinding !== undefined) {
      event.preventDefault();
      whileRebinding(rebinding, event.code);
      return;
    }
    const bound = CONTROLS.some((control) => bindings[control] === event.code);
    // Bound keys belong to the game only during play, so the form stays usable between games.
    if ((phase === "ready" || phase === "running") && bound) event.preventDefault();
    keys.down(event.code);
    if (bound) go();
  }

  function showBindings(): void {
    const table = element<HTMLTableElement>("bindings");
    table.replaceChildren();
    const header = table.createTHead().insertRow();
    for (const name of ["Control", "Key", "Change"]) header.append(Object.assign(document.createElement("th"), { scope: "col", textContent: name }));
    const body = table.createTBody();
    for (const control of CONTROLS) {
      const row = body.insertRow();
      row.insertCell().textContent = CONTROL_NAMES[control];
      row.insertCell().textContent = keyLabel(bindings[control], layout ?? printedHere);
      const button = document.createElement("button");
      button.type = "button";
      button.id = `rebind-${control}`;
      button.textContent = rebinding === control ? "Press a key…" : "Rebind";
      button.setAttribute("aria-label", rebinding === control ? `Press a key for ${CONTROL_NAMES[control]}, or Escape to cancel` : `Rebind ${CONTROL_NAMES[control]}`);
      button.addEventListener("click", () => {
        rebinding = control;
        showBindings();
        element(`rebind-${control}`).focus();
      });
      row.insertCell().append(button);
    }
  }

  /** Handles a key pressed while `control` waits for its new key. */
  function whileRebinding(control: Control, code: string): void {
    const message = element("bindings-message");
    const action = rebindAction(code);
    if (action === "refuse") {
      message.textContent = "Tab moves between controls, so it can't be bound. Press another key, or Escape to cancel.";
      return;
    }
    rebinding = undefined;
    if (action === "cancel") {
      message.textContent = `${CONTROL_NAMES[control]} is still ${keyLabel(bindings[control], layout ?? printedHere)}.`;
    } else {
      const name = keyLabel(code, layout ?? printedHere);
      const result = rebind(bindings, control, code, name);
      if (typeof result === "string") {
        message.textContent = `${result}.`;
      } else {
        useBindings(result, `${CONTROL_NAMES[control]} is now ${name}.`);
      }
    }
    showBindings();
    element(`rebind-${control}`).focus();
  }

  function resetBindings(): void {
    rebinding = undefined;
    useBindings(DEFAULT_BINDINGS, "Controls reset to the arrow keys.");
    showBindings();
  }

  function useBindings(next: Bindings, done: string): void {
    bindings = next;
    keys.setBindings(bindings);
    element("bindings-message").textContent = saveBindings(storage, bindings) ? done : `${done} Bindings kept for this page only.`;
  }

  main().catch((error: unknown) => {
    setupError.textContent = messageOf(error);
  });
}

