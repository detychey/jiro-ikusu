// The replay viewer (plan M2.3): watch and audit any journal; the bytes are the match. A journal
// alone is enough for a level the site ships: its header names the level by id. The core replays
// the level and the journal as the referee does, and gives the Outcome and the state hash of every
// tick. The view then plays the journal's masks through the engine one tick at a time,
// to show each tick, and a seek plays them again from tick 0. Nothing here decides an outcome.
// A committed Challenge run's journals load from its commit transaction (plan M5.3), through the
// public RPC of the network `?network=<name>` names, Arbitrum Sepolia by default: no wallet.

import calibration from "../../../seasons/calibration-2.json";
import { type CommittedRun, committedRun } from "../chain/calldata";
import { connectContracts } from "../chain/contracts";
import { bundledDeployment, openBlockOf } from "../chain/deployments";
import { networkOfPage, readOnlyProvider } from "../chain/networks";
import { type Core, CoreError, fromHex, HASH_LEN, hex, type Outcome } from "../core";
import { describeError } from "../errors";
import { controlsOf } from "../input";
import { type JournalEvent, journalEvents, journalLevelId } from "../journal";
import { createLoop, type Loop } from "../loop";
import { element, fitField, loadCore, messageOf, percent } from "../page";
import { Renderer } from "../render";
import { paidLevels, shippedLevels, TEST_LEVELS, type TrainingLevel, trainingLevels } from "../shipped";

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

/** Runs the page: replay.html. */
export function mount(): void {
  const fieldView = element<HTMLElement>("field-view");
  const loadError = element<HTMLParagraphElement>("load-error");
  const player = element<HTMLDivElement>("player");
  const scrub = element<HTMLInputElement>("scrub");
  const playPause = element<HTMLButtonElement>("play-pause");
  const vectorFiles = element<HTMLInputElement>("vector-files");
  const weightField = element<HTMLInputElement>("weight");
  const runIdField = element<HTMLInputElement>("run-id");
  const runLevel = element<HTMLSelectElement>("run-level");
  const runSource = element<HTMLParagraphElement>("run-source");
  const committedRuns = new Map<string, CommittedRun>();
  const part = (name: "level" | "journal") => ({
    name,
    file: element<HTMLInputElement>(`${name}-file`),
    hex: element<HTMLTextAreaElement>(`${name}-hex`),
  });
  const levelPart = part("level");
  const journalPart = part("journal");
  const parts = [levelPart, journalPart];
  const renderer = new Renderer(element<HTMLCanvasElement>("field"));
  let core: Core;
  /** The 16 levels with their weights, loaded with the first journal that needs them. */
  let scored: TrainingLevel[] | undefined;
  /** Their 16 paid copies, loaded with the first journal that needs them. */
  let paid: Uint8Array[] | undefined;
  let view: ReplayView | undefined;
  let expected: Uint8Array | undefined;
  let loop: Loop<true> | undefined;

  /** One source at a time: choosing a vector clears the level, the journal and the run id;
   *  choosing a file or typing hex for one of them clears the vector, the run id and that part's
   *  other input; typing a run id clears the vector, the level and the journal. */
  function keepOneSource(): void {
    const clearParts = () => {
      for (const part of parts) {
        part.file.value = "";
        part.hex.value = "";
      }
    };
    vectorFiles.addEventListener("change", () => {
      clearParts();
      runIdField.value = "";
    });
    for (const part of parts) {
      part.file.addEventListener("change", () => {
        vectorFiles.value = "";
        part.hex.value = "";
        runIdField.value = "";
      });
      part.hex.addEventListener("input", () => {
        vectorFiles.value = "";
        part.file.value = "";
        runIdField.value = "";
      });
    }
    weightField.addEventListener("input", () => {
      vectorFiles.value = "";
      runIdField.value = "";
    });
    runIdField.addEventListener("input", () => {
      vectorFiles.value = "";
      clearParts();
    });
  }

  /** Run `runId`, read from the chain once, and kept for the page. */
  async function committed(runId: string): Promise<CommittedRun> {
    if (!/^[1-9][0-9]*$/.test(runId)) throw new Error("a run id is a whole number from 1");
    const kept = committedRuns.get(runId);
    if (kept !== undefined) return kept;
    const deployment = bundledDeployment(networkOfPage(window.location.search));
    const provider = readOnlyProvider(deployment.network);
    const levels = (await paidLevels()).map(([, level]) => level);
    const run = await committedRun(connectContracts(deployment, provider), provider, core, levels, BigInt(runId), {
      openBlockOf: (season) => openBlockOf(deployment, season),
    });
    committedRuns.set(runId, run);
    return run;
  }

  /** The chosen level of a committed run, with its season's weight. */
  async function committedRecording(runId: string): Promise<Recording> {
    const { file, weightsBp, source, transaction } = await committed(runId);
    const i = Number(runLevel.value) - 1;
    const slot = file.drawSlots[i] as number;
    runSource.textContent = `Level ${i + 1} of run ${runId}, slot ${slot}: its journal is read from ${source}, transaction ${transaction}.`;
    return { level: fromHex(file.levels[i] as string), journal: fromHex(file.journals[i] as string), weightBp: weight(weightsBp[slot], "the season") };
  }

  const given = ({ file, hex: hexField }: ReturnType<typeof part>) => file.files?.[0] !== undefined || hexField.value.trim() !== "";

  async function bytesOf({ name, file, hex: hexField }: ReturnType<typeof part>): Promise<Uint8Array> {
    const chosenFile = file.files?.[0];
    if (chosenFile !== undefined) return new Uint8Array(await chosenFile.arrayBuffer());
    const text = hexField.value.trim();
    if (text === "") throw new Error(`give the ${name} as a file or as hex`);
    return fromHex(text);
  }

  /** The recording and the trace to compare with: a game vector and its .trace file, a committed
   *  run's level, or else a journal, from its file or its hex field, with the level it names or
   *  the level given, and the weight given, if any. */
  async function chosen(): Promise<[Recording, Uint8Array | undefined]> {
    const files = Array.from(vectorFiles.files ?? []);
    if (files.length > 0) {
      const vectorFile = files.find((file) => file.name.endsWith(".json"));
      const traceFile = files.find((file) => file.name.endsWith(".trace"));
      if (vectorFile === undefined || files.length > (traceFile === undefined ? 1 : 2)) {
        throw new Error("choose one game vector's .json file, with its .trace file to compare");
      }
      const trace = traceFile === undefined ? undefined : new Uint8Array(await traceFile.arrayBuffer());
      return [vectorRecording(await vectorFile.text(), vectorFile.name), trace];
    }
    const runId = runIdField.value.trim();
    if (runId !== "") return [await committedRecording(runId), undefined];
    const journal = await bytesOf(journalPart);
    const weightBp = weightField.value === "" ? undefined : weight(weightField.valueAsNumber, "Weight");
    if (given(levelPart)) return [{ level: await bytesOf(levelPart), journal, weightBp: weightBp ?? CLAIM_WEIGHT_BP }, undefined];
    scored ??= trainingLevels(core, calibration, await shippedLevels());
    paid ??= (await paidLevels()).map(([, level]) => level);
    const found = journalRecording(core, journal, scored, paid);
    if (found === undefined) throw new Error("the site ships no level with the id this journal names: give its level as a file or as hex");
    return [weightBp === undefined ? found : { ...found, weightBp }, undefined];
  }

  async function load(): Promise<void> {
    pause();
    loadError.textContent = "";
    runSource.textContent = "";
    fieldView.hidden = true;
    player.hidden = true;
    view = undefined;
    try {
      const [recording, trace] = await chosen();
      const opened = ReplayView.open(core, recording);
      if ("code" in opened) {
        loadError.textContent = `The core rejects these bytes: ${describeError(opened.code)}.`;
        return;
      }
      view = opened;
      expected = trace;
    } catch (error) {
      loadError.textContent = messageOf(error);
      return;
    }
    scrub.max = String(view.ticks);
    showOutcome(view.outcome);
    showCompare();
    fieldView.hidden = false;
    player.hidden = false;
    show();
  }

  function show(): void {
    if (view === undefined) return;
    renderer.drawCells(core.grid(), core.dirtyCells());
    renderer.frame(core.snapshot());
    scrub.value = String(view.tick);
    element("tick").textContent = `${view.tick} of ${view.ticks}`;
    element("held").textContent = view.tick > 0 ? heldControls(view.held(view.tick - 1)) : "–";
    element("hash").textContent = hex(view.hash());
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

  function showCompare(): void {
    const compare = element("compare");
    const goTo = element<HTMLButtonElement>("go-to-mismatch");
    goTo.hidden = true;
    if (view === undefined || expected === undefined) {
      compare.textContent = "no trace to compare: load a vector with its .trace file";
      return;
    }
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
    show();
  }

  function play(): void {
    if (view === undefined) return;
    if (view.tick >= view.ticks) view.seek(0);
    const playing = view;
    loop = createLoop({
      now: () => performance.now(),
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

  function frame(): void {
    if (loop === undefined) return;
    const end = loop.pump();
    show();
    if (end === undefined) requestAnimationFrame(frame);
    else pause();
  }

  async function start(): Promise<void> {
    core = await loadCore();
    fitField(renderer);
    window.addEventListener("resize", () => fitField(renderer));
    keepOneSource();
    element<HTMLFormElement>("load").addEventListener("submit", (event) => {
      event.preventDefault();
      void load();
    });
    playPause.addEventListener("click", () => (loop === undefined ? play() : pause()));
    element("step").addEventListener("click", () => {
      pause();
      view?.step();
      show();
    });
    scrub.addEventListener("input", () => seek(Number(scrub.value)));
  }

  start().catch((error: unknown) => {
    loadError.textContent = messageOf(error);
  });
}
