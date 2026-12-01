// The Challenge page (README §8.2), the site's landing page (plans M5.22, M5.32). Without a
// wallet it shows the newest season, read through the page's own RPC, a paid level's starting
// field, and Training as the primary action when the browser has no wallet. A wallet the page was
// connected to before reconnects without a prompt; once connected, the page shows the wallet's
// network, with a switch, its balance and, when it cannot pay a run, the faucets (plan M5.26) and
// a disabled Buy. A run plays in the run view of runView.ts: the run panel beside the field, or
// above it on a phone, with the step, the run clock, the HUD and one action, the levels' ends on
// the field, and the results with tickets. On load the page shows the unfinished runs this
// browser holds; once the wallet connects, it looks for the runs it lost track of and resumes the
// others, the season's end notwithstanding (plan M5.31), but never prompts again by itself for a
// step the player cancelled. The footer lists the contract addresses and the build. Training
// never loads this page's chain code.

import type { JsonRpcApiProvider } from "ethers";
import { bundledDeployment, type Deployment } from "../chain/deployments";
import { type AcceptingSeason, connectContracts, type Contracts, newestSeason, type NewestSeason, playerRunner } from "../chain/contracts";
import { footerEntries, renderFooter } from "../chain/footer";
import { canPayRun, fundingNeed, fundingPanel, type RunCost, runCost } from "../chain/funding";
import { logChunkBlocksOf } from "../chain/logs";
import { networkOfPage, publicRpcOf, readOnlyProvider } from "../chain/networks";
import { readWithRetry } from "../chain/retry";
import {
  type Connection,
  connect,
  formatEth,
  formatEthApprox,
  onNetwork,
  requireNetwork,
  sharedConnection,
  signerOf,
  switchNetwork,
  type Wallet,
  WALLET_EVENTS,
  WrongNetwork,
} from "../chain/wallet";
import { type Core, END_TITLES, fromHex, hex } from "../core";
import { CaptureEffects } from "../effects";
import { CONTROLS, HeldKeys, loadBindings } from "../input";
import { clearError, downloadJson, element, exclusive, fitField, linkFeedback, loadCore, pending, showError, showFacts, showHud } from "../page";
import { Renderer } from "../render";
import { isOnTime } from "../run/deadline";
import { isRejection, RunFailure, walletRpcOf } from "../run/failure";
import {
  buyRun,
  continueRun,
  findLostRuns,
  GET_READY_MS,
  playUnfinished,
  READ_RETRY_MS,
  RETRYING,
  type RunEnv,
  SeasonChanged,
} from "../run/flow";
import { revealOf, runLevels, TRANSITION_MS } from "../run/play";
import { runFileOf } from "../run/runfile";
import { scoreRun, targetBpOf, ticketOf } from "../run/score";
import { checkSeason, noSeasonText, seasonEntries } from "../run/season";
import { openRunStore, type RunRecord, type RunStore, withRunLock } from "../run/store";
import { levelTitle, paidLevels } from "../shipped";
import { browserStorage } from "../storage";
import { mountFundingPanel } from "./funding";
import { KeyboardGate, SecondClick, touchOnly } from "./guards";
import { detectWallet, drawLevelStart, type SeasonCard, seasonCardText } from "./landing";
import { ask, countdownLine, FieldOverlay, levelEndDetail, levelLine, nextText, RunClockLine, showResults, storedRunText } from "./runView";

const WALLET_ERROR = "wallet-error";
const STOP_LABEL = "End the run early";
/** How long the first click on "End the run early" waits for the second (plan M5.31). */
const STOP_CONFIRM_MS = 4_000;
/** The paid level the field shows before a run (docs/STYLE_GUIDE.md §6). */
const LANDING_LEVEL = "12-ring";
/** How often the season card's time left is redrawn. */
const SEASON_CARD_MS = 60_000;

function show(id: string, text: string): void {
  const shown = element(id);
  shown.textContent = text;
  shown.hidden = text === "";
}

/** The newest deployment on the page's network, or undefined, with the reason shown. */
function deploymentOfPage(): Deployment | undefined {
  try {
    return bundledDeployment(networkOfPage(window.location.search));
  } catch (error) {
    showError(WALLET_ERROR, error);
    return undefined;
  }
}

/** The engine, the 16 paid levels and the run store, loaded once. */
interface Engine {
  core: Core;
  names: string[];
  levels: Uint8Array[];
  levelIds: string[];
  store: RunStore;
}

async function loadEngine(): Promise<Engine> {
  const core = await loadCore();
  const shipped = await paidLevels();
  const levels = shipped.map(([, level]) => level);
  return {
    core,
    names: shipped.map(([name]) => name),
    levels,
    levelIds: levels.map((level) => hex(core.levelId(level))),
    store: await openRunStore(window.indexedDB),
  };
}

/** The newest season and its fees, as the season card and the season panel show them. */
interface SeasonRead {
  newest: NewestSeason | undefined;
  card: SeasonCard | undefined;
  /** The season's fees, games and tickets so far. */
  state: Awaited<ReturnType<Contracts["season"]["seasons"]>> | undefined;
}

async function readSeason(contracts: Contracts, provider: JsonRpcApiProvider, read: <T>(what: () => Promise<T>) => Promise<T>): Promise<SeasonRead> {
  const newest = await read(() => newestSeason(contracts.season, provider));
  if (newest === undefined) return { newest, card: undefined, state: undefined };
  const state = await read(() => contracts.season.seasons(newest.number));
  const { number, accepting, runFee, end, params } = newest;
  return { newest, state, card: { number, accepting, runFee, end, fees: state.fees, rakeBp: params.rakeBp } };
}

/** The replay of level `level`, 1 to 6, of run `runId`, on the page's network (plan M5.35). */
function replayLink(runId: string, level: number): string {
  const query = new URLSearchParams({ run: runId, level: String(level) });
  const network = new URLSearchParams(window.location.search).get("network");
  if (network !== null) query.set("network", network);
  return `replay.html?${query}`;
}

export function mount(): void {
  const connectButton = element<HTMLButtonElement>("connect");
  const switchButton = element<HTMLButtonElement>("switch");
  const buyButton = element<HTMLButtonElement>("buy");
  const resumeButton = element<HTMLButtonElement>("resume");
  const stopButton = element<HTMLButtonElement>("stop");
  const canvas = element<HTMLCanvasElement>("field");
  const renderer = new Renderer(canvas);
  const effects = new CaptureEffects(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const storage = browserStorage();
  const pageTitle = document.title;
  const bindings = loadBindings(storage);
  const keys = new HeldKeys(bindings);
  const keyboard = new KeyboardGate(touchOnly((query) => window.matchMedia(query).matches));
  const stopClicks = new SecondClick(STOP_CONFIRM_MS);
  const now = () => performance.timeOrigin + performance.now();
  const runClock = new RunClockLine("run-clock", now);
  const overlay = new FieldOverlay(canvas);
  const found = deploymentOfPage();
  renderFooter(element("footer"), footerEntries(found, __GIT_SHA__));
  fitField(renderer);
  if (found === undefined) return;
  const deployment: Deployment = found;
  const { network } = deployment;
  // A network with faucets is a testnet, whose ETH has no value (plan M5.26).
  const testnet = (network.faucets?.length ?? 0) > 0;
  const testEth = (amount: string) => (testnet ? amount.replace(/ ETH$/, " test ETH") : amount);
  element("testnet-chain").textContent = network.chainName;
  element("testnet").hidden = !testnet;
  let wallet: Wallet | undefined;
  const funding = mountFundingPanel(element("wallet"), (button) => {
    void pending(button, async () => {
      if (wallet === undefined) throw new Error("connect the wallet first");
      await refreshShared(wallet);
    }, WALLET_ERROR);
  });
  const engine: Promise<Engine> = loadEngine();
  /** The season the page shows, which Buy pays into, while it accepts runs and the page can play it. */
  let shown: AcceptingSeason | undefined;
  /** The newest season, as last read. */
  let newest: NewestSeason | undefined;
  /** The season card, as last read. */
  let card: SeasonCard | undefined;
  /** The run in play, while one is. */
  let active: RunRecord | undefined;
  /** The run that failed and can still be saved, which the run panel's action continues. */
  let unfinished: RunRecord | undefined;
  /** The runs whose prompt the player cancelled: the page continues them only when asked to. */
  const declined = new Set<string>();
  /** What a run costs, while the wallet cannot pay it. */
  let cannotPay: RunCost | undefined;
  /** Held while a run is bought, resumed or played: one at a time, on the one Core. */
  const exclusively = exclusive();
  /** Whether the page is looking for the player's runs after Connect (plan M5.31). */
  let scanning = false;
  /** Whether a purchase is under way. */
  let buying = false;
  let stopRequested = false;
  let hiddenDuringRun = false;

  /** Shows Buy as the page's state allows (plans M5.31, M5.32): hidden during a run, or, on a
   *  touch-only device, replaced by the keyboard notice; enabled only once the season shown
   *  accepts runs, the page has looked for the player's runs, the wallet can pay a run, and no
   *  purchase is under way. During a purchase or a run, the page shows only the run and the field. */
  function updateBuy(): void {
    const inRun = active !== undefined || buying;
    document.body.classList.toggle("in-run", inRun);
    buyButton.hidden = inRun || keyboard.needed;
    element("keyboard-notice").hidden = inRun || !keyboard.needed;
    buyButton.disabled = shown === undefined || scanning || buying || cannotPay !== undefined;
    if (scanning) buyButton.textContent = "Checking for unfinished runs…";
    else if (cannotPay !== undefined) buyButton.textContent = `Buy a run (needs ${testEth(formatEthApprox(cannotPay.total, 1n))})`;
    else buyButton.textContent = shown === undefined ? "Buy a run" : `Buy a run · ${formatEth(shown.runFee)}`;
  }

  /** The title of a run's level in draw slot `slot`: "03 · Heavy". */
  const labelOf = (loaded: Engine, slot: number) => levelTitle(loaded.names[slot] ?? `slot ${slot}`);

  /** The level line of `record`'s level at `levelIndex`. */
  function levelLineOf(loaded: Engine, record: RunRecord, levelIndex: number): string {
    return levelLine(levelIndex, labelOf(loaded, revealOf(record).drawSlots[levelIndex] as number));
  }

  /** Puts the run panel, then the field, at the top of the viewport (docs/STYLE_GUIDE.md §8). */
  function scrollToRun(): void {
    element("run").scrollIntoView({ block: "start", behavior: "instant" });
  }

  /** The run flow's environment for `connection`, its statuses shown in the element `statusId`;
   *  `action` names what the wallet's network is checked for first. */
  async function runEnv(connection: Connection, statusId: "run-status" | "buy-status", action = "play"): Promise<RunEnv> {
    if (wallet === undefined) throw new Error("connect the wallet first");
    const injected = wallet;
    const loaded = await engine;
    const signer = await signerOf(injected, connection, network, action);
    const reader = readOnlyProvider(network);
    const status = (text: string) => show(statusId, text);
    const running = (): RunRecord => {
      if (active === undefined) throw new Error("no run is in play");
      return active;
    };
    return {
      ...loaded,
      input: keys,
      contracts: connectContracts(deployment, playerRunner(signer, reader, () => status(RETRYING))),
      provider: reader,
      logChunkBlocks: logChunkBlocksOf(publicRpcOf(network)),
      chainId: network.chainId,
      requireNetwork: (needed) => requireNetwork(injected, network, needed),
      walletRpc: walletRpcOf(network),
      now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      frame: () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
      stopRequested: () => stopRequested,
      view: {
        status,
        clock: (clock) => {
          runClock.set(clock);
          // The commit follows the last level: its HUD and "End the run early" are done with.
          if (clock?.phase === "commit") {
            element("run-hud").hidden = true;
            stopButton.hidden = true;
          }
        },
        getReady: (secondsLeft) => {
          const countdown = countdownLine(levelLineOf(loaded, running(), 0), secondsLeft, GET_READY_MS / 1000);
          if (element("end").hidden) {
            const { runNonce, drawSlots } = revealOf(running());
            drawLevelStart(loaded.core, renderer, loaded.levels[drawSlots[0] as number] as Uint8Array, fromHex(runNonce));
            status(`Run ${running().runId} is revealed: get ready.`);
            runClock.set(undefined);
            overlay.show("Get ready", "", countdown);
            scrollToRun();
          } else {
            overlay.next(countdown);
          }
        },
        commitLate: (runId) => ask(`Run ${runId} is late, so its games earn no tickets. Commit anyway to publish them (costs gas), or skip.`, "Commit anyway", "Skip"),
        levelStarted: (levelIndex) => {
          overlay.hide();
          show("run-status", levelLineOf(loaded, running(), levelIndex));
          effects.reset();
          element("run-hud").hidden = false;
          stopButton.hidden = false;
          fitField(renderer);
          canvas.focus();
          scrollToRun();
        },
        ticked: (core) => {
          const changed = core.dirtyCells();
          renderer.drawCells(core.grid(), changed);
          const snapshot = core.snapshot();
          effects.observe(snapshot, changed);
          renderer.frame(snapshot, effects);
          showHud(snapshot);
        },
        levelEnded: (levelIndex, end) => {
          const { claimBp, targetBp } = loaded.core.snapshot();
          const level = loaded.levels[revealOf(running()).drawSlots[levelIndex] as number] as Uint8Array;
          const last = levelIndex === 5 ? "That was level 6: the run commits next." : "";
          overlay.show(END_TITLES[end], levelEndDetail(end, claimBp, targetBp, ticketOf({ endReason: end, claimBp }, level)), last, end);
        },
        transition: (nextLevelIndex, secondsLeft) => overlay.next(countdownLine(levelLineOf(loaded, running(), nextLevelIndex), secondsLeft, TRANSITION_MS / 1000)),
        margin: ({ onTime }) => {
          // The run's deadline, closed now, on chain time, as the page's clock reads it.
          const { chainOffsetMs } = revealOf(running());
          const deadline = Number(onTime) + Math.floor((now() + chainOffsetMs) / 1000);
          runClock.set({ phase: "play", until: (deadline + 1) * 1000 - chainOffsetMs });
        },
      },
    };
  }

  /** Shows `read`: the season card, and the season panel's facts and fee. */
  function showSeasonRead({ newest: read, card: readCard, state }: SeasonRead): void {
    newest = read;
    card = readCard;
    drawSeasonCard();
    element("season-card-error").hidden = true;
    if (read === undefined || state === undefined) {
      element("season-facts").replaceChildren();
      return;
    }
    const { number, runFee, end, params } = read;
    const { rulesVersion, rakeBp, grace, commitSlack } = params;
    const facts = { number, runFee, end, rulesVersion, rakeBp, grace, commitSlack, fees: state.fees, games: state.games, tickets: state.tickets };
    showFacts(
      element("season-facts"),
      seasonEntries(facts, formatEth).map(([label, text]) => ({ label, text })),
    );
    element("how-fee").textContent = testEth(formatEth(runFee));
  }

  function drawSeasonCard(): void {
    const text = card === undefined ? noSeasonText(undefined) : seasonCardText(card, BigInt(Math.floor(Date.now() / 1000)), (wei) => testEth(formatEth(wei)));
    element("season-card-text").textContent = text;
  }

  /** Reads the season through the page's RPC, with no wallet, for the season card. */
  async function showSeasonCard(): Promise<void> {
    const reader = readOnlyProvider(network);
    const deadline = now() + READ_RETRY_MS;
    const retrying = () => (element("season-card-text").textContent = RETRYING);
    try {
      showSeasonRead(await readSeason(connectContracts(deployment, reader), reader, (what) => readWithRetry(what, deadline, retrying)));
    } catch (error) {
      element("season-card-text").textContent = "The season could not be read.";
      showError("season-card-error", error);
    }
    setInterval(drawSeasonCard, SEASON_CARD_MS);
  }

  /** Shows the newest season, and whether Buy can pay into it: not before the first season opens,
   *  nor after the newest ended, nor in a season the page cannot play. Its reads are retried. */
  async function showSeason(env: RunEnv): Promise<void> {
    const deadline = env.now() + READ_RETRY_MS;
    const read = <T>(what: () => Promise<T>) => readWithRetry(what, deadline, () => show("season-status", RETRYING), env);
    const season = await readSeason(env.contracts, env.provider as JsonRpcApiProvider, read);
    shown = undefined;
    element("season").hidden = false;
    showSeasonRead(season);
    const latest = season.newest;
    if (latest === undefined) {
      show("season-status", noSeasonText(undefined));
      return;
    }
    if (active === undefined) linkFeedback({ season: latest.number });
    show("season-status", latest.accepting ? "" : noSeasonText(latest));
    if (!latest.accepting) return;
    checkSeason(env.core.rulesVersion, env.levelIds, latest.params);
    shown = latest;
  }

  /** showSeason, with its failure shown under the season: it never keeps the runs from resuming
   *  (plan M5.31). */
  async function refreshSeason(env: RunEnv): Promise<void> {
    clearError("season-error");
    try {
      await showSeason(env);
    } catch (error) {
      shown = undefined;
      show("season-status", "");
      showError("season-error", error);
    }
    updateBuy();
  }

  /** Shows the wallet's account, network and balance, offering the switch when it is on another
   *  network, and the funding panel and a disabled Buy when the balance cannot pay a run; returns
   *  whether the wallet is on the page's network. A balance the network does not give is shown as
   *  such: it does not keep the runs from resuming. */
  async function refresh(injected: Wallet, connection: Connection): Promise<boolean> {
    const faucet = element("faucet");
    if (!onNetwork(connection, network)) {
      show("wallet-status", `Connected as ${connection.account}, on chain ${connection.chainId}: Challenge runs play on ${network.chainName}.`);
      show("switch", `Switch to ${network.chainName}`);
      show("balance", "");
      faucet.hidden = true;
      funding.show(undefined);
      return false;
    }
    switchButton.hidden = true;
    show("wallet-status", `Connected as ${connection.account}, on ${network.chainName}.`);
    await signerOf(injected, connection, network);
    if (network.faucetUrl !== undefined) {
      element<HTMLAnchorElement>("faucet-link").href = network.faucetUrl;
      faucet.hidden = false;
    }
    const reader = readOnlyProvider(network);
    try {
      const balance = await reader.getBalance(connection.account);
      show("balance", `Balance: ${testEth(formatEth(balance))}`);
      const cost = await runCostOf(reader);
      cannotPay = cost !== undefined && !canPayRun(balance, cost) ? cost : undefined;
      const need = cost === undefined ? undefined : fundingNeed(network, balance, cost);
      funding.show(need === undefined ? undefined : fundingPanel(network, need, balance));
    } catch (error) {
      // The balance only guides the player: a run can still be bought without it.
      cannotPay = undefined;
      funding.show(undefined);
      showError(WALLET_ERROR, new Error("Could not check whether this wallet can pay a run.", { cause: error }));
    }
    updateBuy();
    return true;
  }

  /** What a run of the newest season costs at the network's gas price now, or undefined before
   *  the first season opens. */
  async function runCostOf(reader: JsonRpcApiProvider): Promise<RunCost | undefined> {
    const { season } = connectContracts(deployment, reader);
    const number = await season.currentSeason();
    if (number === 0n) return undefined;
    const runFee = (await season.paramsOf(number)).runFee;
    return runCost(runFee, BigInt(String(await reader.send("eth_gasPrice", []))));
  }

  /** Clears the wallet's account, network and balance, and offers Connect again. */
  function showDisconnected(): void {
    funding.show(undefined);
    cannotPay = undefined;
    for (const id of ["switch", "balance"]) show(id, "");
    show("wallet-status", "Not connected.");
    element("faucet").hidden = true;
    connectButton.hidden = false;
    element("season").hidden = true;
  }

  /** After a prompt the page did not send, the wallet being on another network, the wallet panel
   *  shows that network and the switch to the page's (plan M5.31). */
  function offerSwitch(error: unknown): void {
    if (error instanceof WrongNetwork && wallet !== undefined) {
      const injected = wallet;
      void pending(connectButton, () => refreshShared(injected), WALLET_ERROR);
    }
  }

  /** Opens the run panel on a run, or on a purchase while `title` names none. */
  function openRunPanel(title: string): void {
    element("run").hidden = false;
    element("run-title").textContent = title;
    element("run-results").hidden = true;
    element("run-ask").hidden = true;
    resumeButton.hidden = true;
    clearError("run-error");
  }

  /** The run panel's one action for `record`, which failed: continue it from the step it reached,
   *  unless it can never be committed (plan M5.32). */
  function offerAction(record: RunRecord): void {
    unfinished = record.forfeited === undefined && record.commit === undefined ? record : undefined;
    if (unfinished === undefined) return;
    if (record.reveal === undefined) show("resume", `Reveal run ${record.runId} now`);
    else if (record.journals.length === 6) show("resume", `Commit run ${record.runId} now`);
    else show("resume", `Continue run ${record.runId}`);
  }

  /** Plays `record` from the step it reached to its commit, then shows its results, unless
   *  another tab plays it. Returns whether to go on to the player's next unfinished run. */
  async function play(env: RunEnv, record: RunRecord): Promise<boolean> {
    let failed = false;
    const locked = await withRunLock(navigator.locks, record.key, async () => {
      active = record;
      unfinished = undefined;
      overlay.hide();
      openRunPanel(`Run ${record.runId}`);
      updateBuy();
      stopRequested = false;
      stopClicks.reset();
      stopButton.textContent = STOP_LABEL;
      hiddenDuringRun = document.hidden;
      element("hidden-warning").hidden = !hiddenDuringRun;
      keys.clear();
      show("run-status", "");
      linkFeedback({ season: record.season, run: record.runId });
      try {
        const done = await continueRun(env, record);
        if (done.commit !== undefined) await showOutcomes(env, done).catch((error: unknown) => showError("run-error", error));
      } catch (error) {
        failed = true;
        // A cancelled prompt is never prompted again but by the player (plan M5.32).
        if (isRejection(error)) declined.add(record.key);
        overlay.hide();
        show("run-status", "");
        showError("run-error", error);
        offerAction(record);
        offerSwitch(error);
      } finally {
        active = undefined;
        stopButton.hidden = true;
        element("run-hud").hidden = true;
        updateBuy();
        document.title = pageTitle;
      }
    });
    if (!locked) {
      openRunPanel(`Run ${record.runId}`);
      showError("run-error", new Error(`Run ${record.runId} is open in another tab: it plays there.`));
      return true;
    }
    // The run moved the season's fees and games; a failure to read them is the season's, never the run's.
    void refreshSeason(env);
    return !failed;
  }

  /** The end and settlement grace of season `number`. */
  async function seasonTermsOf(env: RunEnv, number: bigint): Promise<{ end: bigint; grace: bigint }> {
    if (newest?.number === number) return { end: newest.end, grace: newest.params.grace };
    const [end, params] = await Promise.all([env.contracts.season.endOf(number), env.contracts.season.paramsOf(number)]);
    return { end, grace: params.grace };
  }

  /** The results of committed `record`: a row per level with its ticket, the run's tickets, what
   *  comes next, and its score, as settlement scores them (README §8.4). */
  async function showOutcomes(env: RunEnv, record: RunRecord): Promise<void> {
    overlay.hide();
    const commit = record.commit;
    if (commit === undefined) throw new Error(`run ${record.runId} is not committed`);
    const loaded = await engine;
    const file = runFileOf(record, env.levels);
    const scored = scoreRun(env.core, file, record.weightsBp);
    const levels = runLevels(record, env.levels);
    const ticks = scored.outcomes.map(({ ticksUsed }) => ticksUsed);
    const onTime = isOnTime(BigInt(commit.committedAt), BigInt(revealOf(record).revealedAt), ticks, BigInt(record.commitSlack));
    const rows = scored.outcomes.map((outcome, i) => {
      const level = levels[i] as Uint8Array;
      return {
        label: levelLine(i, labelOf(loaded, outcome.drawSlot)).replace(" of 6", ""),
        end: outcome.endReason,
        claimBp: outcome.claimBp,
        targetBp: targetBpOf(level),
        ticketBp: ticketOf(outcome, level),
        watch: replayLink(record.runId, i + 1),
      };
    });
    const { end, grace } = await seasonTermsOf(env, BigInt(record.season));
    showResults(rows, scored.tickets, onTime, nextText(end, grace), `season.html?season=${record.season}`, scored.score);
    const download = element<HTMLButtonElement>("run-file");
    download.onclick = () => downloadJson(`jiro-run-${file.chainId}-${file.runId}.json`, file);
    scrollToRun();
  }

  /** Tells the player what became of the purchases whose run the page lost and of the runs whose
   *  reveal lapsed unseen; a failure to look is shown, and the runs resume anyway. */
  async function reportLostRuns(connection: Connection): Promise<void> {
    try {
      const notes = await findLostRuns(await runEnv(connection, "buy-status"), connection.account);
      show("buy-status", notes.join(" "));
    } catch (error) {
      show("buy-status", "");
      showError("season-error", error);
    }
  }

  /** Shows the season, looks for the runs the page lost track of, then resumes the runs this
   *  browser holds and has not committed, unless a run is already bought, resumed or played in
   *  this tab. Buy waits for the scan (plan M5.31); the season's end stops no resume. */
  async function onConnected(connection: Connection): Promise<void> {
    const env = await runEnv(connection, "run-status");
    const seasonShown = refreshSeason(env);
    await exclusively(async () => {
      scanning = true;
      updateBuy();
      try {
        await reportLostRuns(connection);
        await resumeRuns(env, connection.account);
      } finally {
        scanning = false;
        updateBuy();
      }
    });
    await seasonShown;
  }

  /** Plays the player's unfinished runs, oldest first, until none is left or one fails; a run whose
   *  prompt the player cancelled waits for the run panel's action. */
  function resumeRuns(env: RunEnv, player: string): Promise<void> {
    return playUnfinished(env, player, async (record) => {
      if (!declined.has(record.key)) return play(env, record);
      offerAction(record);
      return false;
    });
  }

  async function connected(): Promise<Connection> {
    if (wallet === undefined) throw new Error("connect the wallet first");
    const connection = await sharedConnection(wallet);
    if (connection === undefined) throw new Error("the wallet shares no account: connect it again");
    return connection;
  }

  /** Shows the connection the wallet shares, without prompting, or that it shares none. */
  async function refreshShared(injected: Wallet): Promise<void> {
    const connection = await sharedConnection(injected);
    if (connection === undefined) showDisconnected();
    else if (await refresh(injected, connection)) await onConnected(connection);
  }

  /** Shows `connection` of `injected`, which follows its events from then on, and, on the page's
   *  network, the season and the player's runs. */
  async function connectWith(injected: Wallet, connection: Connection): Promise<void> {
    const onPageNetwork = await refresh(injected, connection);
    connectButton.hidden = true;
    if (wallet === undefined) {
      wallet = injected;
      // A wallet event never prompts: a locked or disconnected wallet shows Connect again.
      const onChange = (): void => void pending(connectButton, () => refreshShared(injected), WALLET_ERROR);
      for (const event of WALLET_EVENTS) injected.on?.(event, onChange);
    }
    if (onPageNetwork) await onConnected(connection);
  }

  /** Buys a run in the season shown and plays it, then the player's other unfinished runs. */
  async function buy(): Promise<void> {
    const connection = await connected();
    const buyEnv = await runEnv(connection, "run-status", "buy a run");
    if (shown === undefined) throw new Error("no season the page can play accepts runs");
    const record = await buyRun(buyEnv, shown, connection.account).catch(async (error: unknown) => {
      if (error instanceof SeasonChanged || error instanceof RunFailure) await refreshSeason(buyEnv);
      throw error;
    });
    const env = await runEnv(connection, "run-status");
    if (await play(env, record)) await resumeRuns(env, connection.account);
  }

  /** The unfinished runs this browser holds, shown on load, before any wallet connects (plan
   *  M5.32): the oldest, whose clock runs first. */
  async function showStoredRuns(): Promise<void> {
    const { store } = await engine;
    const runs = await store.runsOf(network.chainId, deployment.addresses.Challenge);
    const [oldest] = runs.filter((record) => record.commit === undefined && record.forfeited === undefined);
    if (oldest === undefined || active !== undefined) return;
    openRunPanel(`Run ${oldest.runId}`);
    show("run-status", `${storedRunText(oldest)}${wallet === undefined ? " Connect your wallet to continue it." : ""}`);
  }

  /** The path the page offers by whether the browser has a wallet; a wallet that shares an account
   *  already reconnects without a prompt (plan M5.32). */
  async function start(): Promise<void> {
    const detected = await detectWallet(window as Window & { ethereum?: Wallet });
    if (detected === undefined) {
      show("wallet-status", "");
      for (const id of ["no-wallet", "play-training", "get-wallet"]) element(id).hidden = false;
      return;
    }
    show("wallet-status", "Not connected.");
    connectButton.hidden = false;
    connectButton.onclick = () => void pending(connectButton, async () => connectWith(detected, await connect(detected)), WALLET_ERROR);
    const connection = await sharedConnection(detected);
    if (connection !== undefined) await pending(connectButton, () => connectWith(detected, connection), WALLET_ERROR);
  }

  switchButton.addEventListener("click", () => {
    void pending(switchButton, async () => {
      if (wallet === undefined) throw new Error("connect the wallet first");
      await switchNetwork(wallet, network);
      await refreshShared(wallet);
    }, WALLET_ERROR);
  });
  buyButton.addEventListener("click", () => {
    void (async () => {
      if (unfinished !== undefined && !(await ask(`Run ${unfinished.runId} is unfinished. Buy another anyway?`, "Buy another", "Not now"))) return;
      buying = true;
      openRunPanel("Buying a run");
      show("run-status", "");
      runClock.set(undefined);
      updateBuy();
      clearError("season-error");
      show("buy-status", "");
      try {
        if (!(await exclusively(buy))) throw new Error("a run is already in play in this tab");
      } catch (error) {
        show("run-status", "");
        showError("run-error", error);
        offerSwitch(error);
      } finally {
        buying = false;
        updateBuy();
      }
    })();
  });
  resumeButton.addEventListener("click", () => {
    void pending(
      resumeButton,
      async () => {
        const connection = await connected();
        const env = await runEnv(connection, "run-status");
        const record = unfinished;
        const resumed = await exclusively(async () => {
          if (record !== undefined) {
            declined.delete(record.key);
            if (!(await play(env, (await env.store.get(record.key)) ?? record))) return;
          }
          await resumeRuns(env, connection.account);
        });
        if (!resumed) throw new Error("a run is already in play in this tab");
      },
      "run-error",
    );
  });
  // Ending a run closes the level in play and every later one, which play on without the player
  // and usually run out of lives (README §7.2): a first click only asks for a second (plan M5.31).
  stopButton.addEventListener("click", () => {
    if (active === undefined) return;
    if (stopClicks.click(now())) {
      stopRequested = true;
      stopButton.hidden = true;
      stopButton.textContent = STOP_LABEL;
      return;
    }
    stopButton.textContent = `Click again to end run ${active.runId}: the level in play and the levels left play on without you and usually score 0`;
    setTimeout(() => {
      if (!stopClicks.armed(now())) stopButton.textContent = STOP_LABEL;
    }, STOP_CONFIRM_MS);
  });
  element("keyboard-connected").addEventListener("click", () => {
    keyboard.listen();
    element("keyboard-hint").hidden = false;
  });

  window.addEventListener("resize", () => fitField(renderer));
  window.addEventListener("keydown", (event) => {
    const bound = CONTROLS.some((control) => bindings[control] === event.code);
    // Bound keys belong to the game only during a run.
    if (active !== undefined && bound) event.preventDefault();
    if (keyboard.keyDown(bound)) updateBuy();
    keys.down(event.code);
  });
  window.addEventListener("keyup", (event) => keys.up(event.code));
  window.addEventListener("blur", () => keys.clear());
  // Browsers throttle the timers of a hidden tab, and stop its animation frames: the game stops
  // while the deadline runs on.
  document.addEventListener("visibilitychange", () => {
    if (active === undefined) return;
    if (document.hidden) {
      hiddenDuringRun = true;
      document.title = "Run in progress: come back - Jiro-ikusu Challenge";
    } else {
      document.title = pageTitle;
    }
    element("hidden-warning").hidden = !hiddenDuringRun;
  });
  updateBuy();
  void showSeasonCard();
  engine.then(
    (loaded) => {
      const landing = loaded.names.indexOf(LANDING_LEVEL);
      if (active === undefined && landing >= 0) drawLevelStart(loaded.core, renderer, loaded.levels[landing] as Uint8Array);
      return showStoredRuns();
    },
    (error: unknown) => showError(WALLET_ERROR, error),
  );
  start().catch((error: unknown) => showError(WALLET_ERROR, error));
}
