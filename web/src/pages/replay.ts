// The replay viewer (plan M2.3): watch and audit any journal; the bytes are the match. A journal
// alone is enough for a level the site ships: its header names the level by id. The core replays
// the level and the journal as the referee does, and gives the Outcome and the state hash of every
// tick. The view then plays the journal's masks through the engine one tick at a time,
// to show each tick, and a seek plays them again from tick 0. Nothing here decides an outcome.
// A committed Challenge run's journals load from its commit transaction (plan M5.3), through the
// public RPC of the network `?network=<name>` names, Arbitrum Sepolia by default: no wallet.
// `?run=2&level=1` loads a run's level at once (plan M5.35), and the transport bar under the
// field plays it at five speeds, steps both ways and seeks, by its buttons or by keys.

import calibration from "../../../seasons/calibration-2.json";
import { type CommittedRun, committedRun } from "../chain/calldata";
import { connectContracts } from "../chain/contracts";
import { bundledDeployment, openBlockOf } from "../chain/deployments";
import { networkOfPage, readOnlyProvider } from "../chain/networks";
import { type Core, CoreError, fromHex, HASH_LEN, hex, type Outcome, RUN_LEVELS } from "../core";
import { CaptureEffects } from "../effects";
import { describeError } from "../errors";
import { controlsOf } from "../input";
import { type JournalEvent, journalEvents, journalLevelId } from "../journal";
import { createLoop, type Loop, TICK_HZ } from "../loop";
import { element, exclusive, fitField, loadCore, pending, percent, showError, showFacts, showHud } from "../page";
import { Renderer } from "../render";
import { ticketOf } from "../run/score";
import { levelTitle, paidLevels, shippedLevels, TEST_LEVELS, type TrainingLevel, trainingLevels } from "../shipped";

/** README §8.4: level_score = claim_bp × weight_bp / 10,000, so this weight scores the claim. */
const CLAIM_WEIGHT_BP = 10_000;

/** The bytes a replay takes (README §7.3). */
export interface Recording {
  level: Uint8Array;
  journal: Uint8Array;
  weightBp: number;
}

export class ReplayView {
  private played = 0;

  private constructor(
    private readonly core: Core,
    private readonly level: Uint8Array,
    readonly outcome: Outcome,
    /** The state hash of every tick, from the core's replay. */
    readonly trace: Uint8Array,
    /** The mask held on each tick (README §6.2). */
    private readonly masks: number[],
  ) {}

  /** The view of `recording` at tick 0, or the code of the first rule it breaks (README §6.3). */
  static open(core: Core, recording: Recording): ReplayView | { code: number } {
    const replayed = core.replay(recording.level, recording.journal, recording.weightBp);
    if ("code" in replayed) return { code: replayed.code };
    const { outcome, trace } = replayed;
    const masks = heldMasks(journalEvents(recording.journal), outcome.ticksUsed);
    const view = new ReplayView(core, recording.level, outcome, trace, masks);
    view.seek(0);
    return view;
  }

  /** The ticks the level lasted. */
  get ticks(): number {
    return this.outcome.ticksUsed;
  }

  /** The ticks played so far, 0 to `ticks`. */
  get tick(): number {
    return this.played;
  }

  /** The mask held on tick `tick`. */
  held(tick: number): number {
    return this.masks[tick] ?? 0;
  }

  /** Plays the journal again from tick 0 until `tick` ticks, kept within 0 to `ticks`, have been
   *  played. */
  seek(tick: number): void {
    const code = this.core.loadLevel(this.level);
    if (code !== 0) throw new CoreError("load_level", code);
    this.core.start(fromHex(this.outcome.runNonce), this.outcome.mode, this.outcome.levelIndex);
    this.played = 0;
    const target = Math.max(0, Math.min(this.ticks, Math.trunc(tick)));
    while (this.played < target) this.step();
  }

  /** Plays the next tick, unless the level has ended. */
  step(): void {
    if (this.played >= this.ticks) return;
    this.core.tick(this.held(this.played));
    this.played += 1;
  }

  /** The state hash after the ticks played so far. */
  hash(): Uint8Array {
    return this.core.stateHash();
  }
}

/** The mask held on each of the first `ticks` ticks: an event's mask holds from its tick until
 *  the next event's, and 0 before the first (README §6.2). */
function heldMasks(events: JournalEvent[], ticks: number): number[] {
  const masks: number[] = [];
  let mask = 0;
  let next = 0;
  for (let tick = 0; tick < ticks; tick += 1) {
    const event = events[next];
    if (event?.tick === tick) {
      mask = event.mask;
      next += 1;
    }
    masks.push(mask);
  }
  return masks;
}

/** The first tick whose state hash differs between `trace` and `expected`, or undefined when
 *  they are equal. A trace that stops early, or goes on, differs at its end. */
export function firstMismatch(trace: Uint8Array, expected: Uint8Array): number | undefined {
  const hashAt = (bytes: Uint8Array, tick: number) => bytes.subarray(tick * HASH_LEN, (tick + 1) * HASH_LEN);
  for (let tick = 0; tick * HASH_LEN < Math.max(trace.length, expected.length); tick += 1) {
    const [ours, theirs] = [hashAt(trace, tick), hashAt(expected, tick)];
    if (ours.length !== HASH_LEN || theirs.length !== HASH_LEN || ours.some((byte, i) => byte !== theirs[i])) {
      return tick;
    }
  }
  return undefined;
}

/** The controls a mask holds, by name, or "none". */
export function heldControls(mask: number): string {
  const held = controlsOf(mask);
  return held.length === 0 ? "none" : held.join(" ");
}

/**
 * The recording of `journal` alone, from the level id its header names (README §6.3): one of the
 * 16 levels, with the weight Training scores it with (`scored`), or one of their paid copies
 * (`paid`) or of Training's test levels, scored at its claim, as a season of the v1 payout weighs
 * every level (README §8.4, D18). Undefined for any other level.
 */
export function journalRecording(core: Core, journal: Uint8Array, scored: TrainingLevel[], paid: Uint8Array[]): Recording | undefined {
  const named = journalLevelId(journal);
  if (named === undefined) throw new Error("the journal ends before its header names its level");
  const levelId = hex(named);
  const shipped = scored.find((candidate) => candidate.levelId === levelId);
  if (shipped !== undefined) return { level: shipped.level, journal, weightBp: shipped.weightBp };
  const atClaim = [...paid, ...TEST_LEVELS.map(([, input]) => fromHex(input))].find((level) => hex(core.levelId(level)) === levelId);
  return atClaim === undefined ? undefined : { level: atClaim, journal, weightBp: CLAIM_WEIGHT_BP };
}

/** The recording of a game vector (README §6.6), from its JSON text. */
function vectorRecording(text: string, file: string): Recording {
  const vector: unknown = JSON.parse(text);
  const { level, journal, weightBp } = (vector ?? {}) as Record<string, unknown>;
  if (typeof level !== "string" || typeof journal !== "string") {
    throw new Error(`${file} is not a game vector: it has no level and journal`);
  }
  return { level: fromHex(level), journal: fromHex(journal), weightBp: weight(weightBp, file) };
}

/** A weight in basis points, a whole number from 0 to 65,535: the referee's uint16 weightBp
 *  (README §7.3). */
function weight(value: unknown, source: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`${source}: the weight is a whole number of basis points from 0 to 65,535`);
  }
  return value;
}

/** The speeds the transport bar offers, in ticks played per tick of the clock. */
export const SPEEDS = [0.5, 1, 2, 4, 8] as const;

/** Where the view stands: "12.4 s of 14.1 s · tick 186 of 212". */
export function positionLabel(tick: number, ticks: number): string {
  const seconds = (count: number) => (count / TICK_HZ).toFixed(1);
  return `${seconds(tick)} s of ${seconds(ticks)} s · tick ${tick} of ${ticks}`;
}

/** What a key does to a view at `tick` of `ticks`: play or pause, or seek to a tick, or nothing.
 *  ← and → step a tick, a second with Shift; Home and End go to the ends. */
export function keyAction(key: { key: string; shiftKey: boolean }, tick: number, ticks: number): "toggle" | { seek: number } | undefined {
  const stride = key.shiftKey ? TICK_HZ : 1;
  const seek = (target: number) => ({ seek: Math.max(0, Math.min(ticks, target)) });
  switch (key.key) {
    case " ":
      return "toggle";
    case "ArrowLeft":
      return seek(tick - stride);
    case "ArrowRight":
      return seek(tick + stride);
    case "Home":
      return seek(0);
    case "End":
      return seek(ticks);
    default:
      return undefined;
  }
}

/** A committed run's level that a link names: `?run=2&level=1`, the level 1 by default. */
export interface RunLink {
  runId: string;
  level: number;
}

/** The run and level of the page's query, if it names a run. */
export function runLinkOf(search: string): RunLink | undefined {
  const query = new URLSearchParams(search);
  const runId = query.get("run");
  if (runId === null) return undefined;
  const level = Number(query.get("level") ?? "1");
  if (!Number.isInteger(level) || level < 1 || level > RUN_LEVELS) throw new Error(`a run has levels 1 to ${RUN_LEVELS}: ?level=${query.get("level")} names none`);
  return { runId: runId.trim(), level };
}

/** The page's query for `link`, keeping its other parameters, such as `network`; with no link, the
 *  query without a run. */
export function querySearch(search: string, link: RunLink | undefined): string {
  const query = new URLSearchParams(search);
  query.delete("run");
  query.delete("level");
  if (link !== undefined) {
    query.set("run", link.runId);
    query.set("level", String(link.level));
  }
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}

/** A transaction hash or an address, short enough for a phone: "0x555e…". */
export function shortHex(value: string): string {
  return `${value.slice(0, 6)}…`;
}

/** A link of the explorer `explorer` to `path`, its text `value` short in code, its title the
 *  whole value; plain code where the network has no explorer. */
function explorerLink(explorer: string | undefined, path: string, value: string): HTMLElement {
  const code = document.createElement("code");
  code.textContent = shortHex(value);
  code.title = value;
  if (explorer === undefined) return code;
  const link = document.createElement("a");
  link.href = `${explorer}/${path}/${value}`;
  link.append(code);
  return link;
}

/** A recording, and what the page says about where it came from. */
interface Loaded {
  recording: Recording;
  /** The trace of a game vector, to compare. */
  trace?: Uint8Array;
  /** The one line the sources collapse to once it loads. */
  name: string;
  /** A committed run's level, read from the chain. */
  run?: { link: RunLink; committed: CommittedRun; levelName: string; slot: number; level: Uint8Array };
}

/** Runs the page: replay.html. */
export function mount(): void {
  const canvas = element<HTMLCanvasElement>("field");
  const fieldView = element<HTMLElement>("field-view");
  const scrub = element<HTMLInputElement>("scrub");
  const playPause = element<HTMLButtonElement>("play-pause");
  const speed = element<HTMLSelectElement>("speed");
  const sources = element<HTMLDivElement>("sources");
  const loadedLine = element<HTMLDivElement>("loaded");
  const loadStatus = element<HTMLParagraphElement>("load-status");
  const runForm = element<HTMLFormElement>("run-form");
  const runIdField = element<HTMLInputElement>("run-id");
  const result = element<HTMLDetailsElement>("result");
  const audit = element<HTMLDetailsElement>("audit");
  const referee = element<HTMLElement>("referee");
  const vectorFiles = element<HTMLInputElement>("vector-files");
  const weightField = element<HTMLInputElement>("weight");
  const levelButtons = Array.from(runForm.querySelectorAll<HTMLButtonElement>("button[type=submit]"));
  const network = networkOfPage(window.location.search);
  const explorer = network.blockExplorerUrls[0];
  const committedRuns = new Map<string, CommittedRun>();
  const part = (name: "level" | "journal") => ({
    name,
    file: element<HTMLInputElement>(`${name}-file`),
    hex: element<HTMLTextAreaElement>(`${name}-hex`),
  });
  const levelPart = part("level");
  const journalPart = part("journal");
  const parts = [levelPart, journalPart];
  const renderer = new Renderer(canvas);
  const effects = new CaptureEffects(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const loading = exclusive();
  let core: Core;
  /** The 16 levels with their weights, loaded with the first journal that needs them. */
  let scored: TrainingLevel[] | undefined;
  /** Their 16 paid copies by name, loaded with the first journal or run that needs them. */
  let paid: [string, Uint8Array][] | undefined;
  let view: ReplayView | undefined;
  let expected: Uint8Array | undefined;
  let loop: Loop<true> | undefined;

  const paidCopies = async () => (paid ??= await paidLevels());

  /** One source at a time: choosing a vector clears the level and the journal; choosing a file or
   *  typing hex for one of them clears the vector and that part's other input. */
  function keepOneSource(): void {
    vectorFiles.addEventListener("change", () => {
      for (const { file, hex: hexField } of parts) {
        file.value = "";
        hexField.value = "";
      }
    });
    for (const { file, hex: hexField } of parts) {
      file.addEventListener("change", () => {
        vectorFiles.value = "";
        hexField.value = "";
      });
      hexField.addEventListener("input", () => {
        vectorFiles.value = "";
        file.value = "";
      });
    }
    weightField.addEventListener("input", () => {
      vectorFiles.value = "";
    });
  }

  /** Run `runId`, read from the chain once, and kept for the page. */
  async function committed(runId: string): Promise<CommittedRun> {
    if (!/^[1-9][0-9]*$/.test(runId)) throw new Error("A run id is a whole number from 1.");
    const kept = committedRuns.get(runId);
    if (kept !== undefined) return kept;
    const deployment = bundledDeployment(network);
    const provider = readOnlyProvider(deployment.network);
    const levels = (await paidCopies()).map(([, level]) => level);
    const run = await committedRun(connectContracts(deployment, provider), provider, core, levels, BigInt(runId), {
      openBlockOf: (season) => openBlockOf(deployment, season),
    });
    committedRuns.set(runId, run);
    return run;
  }

  /** Level `link.level` of a committed run, with its season's weight. */
  async function committedLevel(link: RunLink): Promise<Loaded> {
    const run = await committed(link.runId);
    const i = link.level - 1;
    const slot = run.file.drawSlots[i] as number;
    const level = fromHex(run.file.levels[i] as string);
    const [name] = (await paidCopies())[slot] ?? [`slot ${slot}`];
    return {
      recording: { level, journal: fromHex(run.file.journals[i] as string), weightBp: weight(run.weightsBp[slot], "the season") },
      name: `Run ${link.runId} · level ${link.level} of ${RUN_LEVELS}`,
      run: { link, committed: run, levelName: levelTitle(name), slot, level },
    };
  }

  const given = ({ file, hex: hexField }: ReturnType<typeof part>) => file.files?.[0] !== undefined || hexField.value.trim() !== "";

  async function bytesOf({ name, file, hex: hexField }: ReturnType<typeof part>): Promise<Uint8Array> {
    const chosenFile = file.files?.[0];
    if (chosenFile !== undefined) return new Uint8Array(await chosenFile.arrayBuffer());
    const text = hexField.value.trim();
    if (text === "") throw new Error(`Give the ${name} as a file or as hex.`);
    return fromHex(text);
  }

  /** The recording of the advanced sources: a game vector and its .trace file, or else a journal,
   *  from its file or its hex field, with the level it names or the level given, and the weight
   *  given, if any. */
  async function chosenFiles(): Promise<Loaded> {
    const files = Array.from(vectorFiles.files ?? []);
    if (files.length > 0) {
      const vectorFile = files.find((file) => file.name.endsWith(".json"));
      const traceFile = files.find((file) => file.name.endsWith(".trace"));
      if (vectorFile === undefined || files.length > (traceFile === undefined ? 1 : 2)) {
        throw new Error("Choose one game vector's .json file, with its .trace file to compare.");
      }
      const trace = traceFile === undefined ? undefined : new Uint8Array(await traceFile.arrayBuffer());
      return { recording: vectorRecording(await vectorFile.text(), vectorFile.name), trace, name: `Game vector ${vectorFile.name}` };
    }
    const journal = await bytesOf(journalPart);
    const name = `Journal ${journalPart.file.files?.[0]?.name ?? "from hex"}`;
    const weightBp = weightField.value === "" ? undefined : weight(weightField.valueAsNumber, "Weight");
    if (given(levelPart)) return { recording: { level: await bytesOf(levelPart), journal, weightBp: weightBp ?? CLAIM_WEIGHT_BP }, name };
    scored ??= trainingLevels(core, calibration, await shippedLevels());
    const found = journalRecording(core, journal, scored, (await paidCopies()).map(([, level]) => level));
    if (found === undefined) throw new Error("The site ships no level with the id this journal names: give its level as a file or as hex.");
    return { recording: weightBp === undefined ? found : { ...found, weightBp }, name };
  }

  /** Loads what `source` gives, shows it at tick 0 and collapses the sources to one line. */
  async function load(source: () => Promise<Loaded>): Promise<void> {
    pause();
    const loaded = await source();
    const opened = ReplayView.open(core, loaded.recording);
    if ("code" in opened) throw new Error(`The core rejects these bytes: ${describeError(opened.code)}.`);
    view = opened;
    expected = loaded.trace;
    scrub.max = String(view.ticks);
    element("loaded-name").textContent = loaded.name;
    showOutcome(view.outcome);
    showCompare();
    showReferee(loaded, view.outcome);
    history.replaceState(null, "", `${location.pathname}${querySearch(location.search, loaded.run?.link)}`);
    for (const shown of [fieldView, loadedLine, element("hud"), result, audit]) shown.hidden = false;
    sources.hidden = true;
    result.open = false;
    draw(true);
    canvas.focus({ preventScroll: true });
  }

  /** Loads level `link.level` of run `link.runId`, saying so while the chain answers. */
  function loadRun(link: RunLink): Promise<boolean> {
    const button = levelButtons[link.level - 1] as HTMLButtonElement;
    runIdField.value = link.runId;
    return loading(() =>
      pending(
        button,
        async () => {
          loadStatus.textContent = committedRuns.has(link.runId) ? "" : `Loading run ${link.runId} from ${network.chainName}…`;
          try {
            await load(() => committedLevel(link));
          } finally {
            loadStatus.textContent = "";
          }
        },
        "load-error",
      ),
    );
  }

  /** For a committed run, what the referee saw: the journals match the run's commitment on
   *  Challenge, in the transaction that committed them, and the level's draw, rules and ticket. */
  function showReferee(loaded: Loaded, outcome: Outcome): void {
    referee.hidden = loaded.run === undefined;
    if (loaded.run === undefined) return;
    const { link, committed: run, levelName, slot, level } = loaded.run;
    element("referee-check").replaceChildren(
      `✓ These six journals hash to run ${link.runId}'s commitment on Challenge `,
      explorerLink(explorer, "address", run.file.challenge),
    );
    const ticketBp = ticketOf(outcome, level);
    const facts = element("referee-facts");
    showFacts(facts, [
      { label: "Level", text: `${levelName}, slot ${slot}` },
      { label: "Rules version", text: String(outcome.rulesVersion) },
      { label: "Ticket", text: `${(ticketBp / 10_000).toFixed(2)} (${ticketBp.toLocaleString("en-US")} bp)` },
      { label: "Journals", text: `read from ${run.source}` },
    ]);
    const term = document.createElement("dt");
    term.textContent = "Commit";
    const value = document.createElement("dd");
    value.append(explorerLink(explorer, "tx", run.transaction));
    facts.prepend(term, value);
  }

  /** Shows the view's tick: after a seek, the capture effects start again from it; after a step or
   *  play, they show the captures of the ticks just played. */
  function draw(afterSeek: boolean): void {
    if (view === undefined) return;
    const changed = core.dirtyCells();
    renderer.drawCells(core.grid(), changed);
    const snapshot = core.snapshot();
    if (afterSeek) effects.reset();
    effects.observe(snapshot, afterSeek ? [] : changed);
    renderer.frame(snapshot, effects);
    showHud(snapshot);
    scrub.value = String(view.tick);
    element("position").textContent = positionLabel(view.tick, view.ticks);
    element("tick").textContent = `${view.tick} of ${view.ticks}`;
    element("held").textContent = view.tick > 0 ? heldControls(view.held(view.tick - 1)) : "–";
    element("hash").textContent = hex(view.hash());
    if (view.tick === view.ticks) result.open = true;
  }

  function showOutcome(outcome: Outcome): void {
    const table = element<HTMLTableElement>("outcome");
    table.replaceChildren();
    const rows: [string, string][] = [
      ["End", outcome.endReason],
      ["Claim", percent(outcome.claimBp)],
      ["Ticks used", String(outcome.ticksUsed)],
      ["Level score", String(outcome.levelScore)],
      ["Mode", outcome.mode === 0 ? "Training" : "Challenge"],
      ["Level index", String(outcome.levelIndex)],
      ["Draw slot", String(outcome.drawSlot)],
      ["Rules version", String(outcome.rulesVersion)],
      ["Level id", outcome.levelId],
      ["Run nonce", outcome.runNonce],
      ["Journal hash", outcome.journalHash],
    ];
    for (const [name, value] of rows) {
      const row = table.insertRow();
      row.insertCell().textContent = name;
      row.insertCell().textContent = value;
    }
  }

  /** The trace row, shown only with a game vector's trace to compare. */
  function showCompare(): void {
    const compare = element("compare");
    const goTo = element<HTMLButtonElement>("go-to-mismatch");
    goTo.hidden = true;
    element("trace-term").hidden = expected === undefined;
    element("trace-value").hidden = expected === undefined;
    if (view === undefined || expected === undefined) return;
    const mismatch = firstMismatch(view.trace, expected);
    if (mismatch === undefined) {
      compare.textContent = `matches the vector's trace, ${view.ticks} ticks`;
      return;
    }
    compare.textContent = `first differs from the vector's trace at tick ${mismatch}`;
    goTo.hidden = false;
    goTo.onclick = () => seek(mismatch + 1);
  }

  function seek(tick: number): void {
    pause();
    view?.seek(tick);
    draw(true);
  }

  function step(): void {
    pause();
    view?.step();
    draw(false);
  }

  function play(): void {
    if (view === undefined) return;
    if (view.tick >= view.ticks) seek(0);
    const playing = view;
    const rate = Number(speed.value);
    const t0 = performance.now();
    loop = createLoop({
      now: () => t0 + (performance.now() - t0) * rate,
      sample: () => 0,
      tick: () => {
        playing.step();
        return playing.tick >= playing.ticks ? true : undefined;
      },
    });
    playPause.textContent = "Pause";
    requestAnimationFrame(frame);
  }

  function pause(): void {
    loop = undefined;
    playPause.textContent = "Play";
  }

  function toggle(): void {
    if (loop === undefined) play();
    else pause();
  }

  function frame(): void {
    if (loop === undefined) return;
    const end = loop.pump();
    draw(false);
    if (end === undefined) requestAnimationFrame(frame);
    else pause();
  }

  /** The transport's keys, wherever the focus is but in a field that takes text, and for Space, on
   *  a control that Space already presses. */
  function onKey(event: KeyboardEvent): void {
    if (view === undefined || fieldView.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.matches("textarea, select, input:not([type=range])")) return;
    if (event.key === " " && target.matches("button, a, summary")) return;
    const action = keyAction(event, view.tick, view.ticks);
    if (action === undefined) return;
    event.preventDefault();
    if (action === "toggle") toggle();
    else if (action.seek === view.tick + 1) step();
    else seek(action.seek);
  }

  function change(): void {
    pause();
    sources.hidden = false;
    loadedLine.hidden = true;
    runIdField.focus();
  }

  async function start(): Promise<void> {
    core = await loadCore();
    fitField(renderer);
    window.addEventListener("resize", () => fitField(renderer));
    keepOneSource();
    runForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const level = Number((event.submitter as HTMLButtonElement | null)?.value ?? "1");
      void loadRun({ runId: runIdField.value.trim(), level });
    });
    const fileForm = element<HTMLFormElement>("file-form");
    fileForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void loading(() => pending(element("replay-files"), () => load(chosenFiles), "load-error"));
    });
    element("change").addEventListener("click", change);
    playPause.addEventListener("click", toggle);
    element("step").addEventListener("click", step);
    element("step-back").addEventListener("click", () => seek((view?.tick ?? 0) - 1));
    speed.addEventListener("change", () => {
      if (loop !== undefined) play();
    });
    scrub.addEventListener("input", () => seek(Number(scrub.value)));
    window.addEventListener("keydown", onKey);
    const link = runLinkOf(location.search);
    if (link !== undefined) await loadRun(link);
  }

  start().catch((error: unknown) => showError("load-error", error));
}
