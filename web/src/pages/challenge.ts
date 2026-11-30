// The Challenge page (README §8.2): the player's wallet on the network of the page's deployment,
// with a switch to that network, the ETH balance and a faucet link, and, when the balance cannot
// pay one run, a panel of faucets (plan M5.26); the newest season, its price, pot and parameters,
// and whether it accepts runs; and the run flow of src/run, from the purchase to the commit, with
// the field, the deadline countdown and the run file. When the wallet connects, the page looks for
// the runs it lost track of and resumes the runs this browser holds and has not committed, the
// season's end notwithstanding (plan M5.31). The footer lists the contract addresses and the
// build. Training never loads this page's chain code.

import type { JsonRpcApiProvider } from "ethers";
import { bundledDeployment, type Deployment } from "../chain/deployments";
import { type AcceptingSeason, connectContracts, newestSeason, playerRunner } from "../chain/contracts";
import { footerEntries, renderFooter } from "../chain/footer";
import { fundingNeed, fundingPanel, type FundingPanel, runCost } from "../chain/funding";
import { logChunkBlocksOf } from "../chain/logs";
import { networkOfPage, publicRpcOf, readOnlyProvider } from "../chain/networks";
import { readWithRetry } from "../chain/retry";
import {
  type Connection,
  connect,
  formatEth,
  injectedWallet,
  onNetwork,
  requireNetwork,
  sharedConnection,
  signerOf,
  switchNetwork,
  type Wallet,
  WALLET_EVENTS,
  WrongNetwork,
} from "../chain/wallet";
import { type Core, hex } from "../core";
import { CaptureEffects } from "../effects";
import { CONTROLS, HeldKeys, loadBindings } from "../input";
import { clearError, downloadJson, element, exclusive, fitField, linkFeedback, loadCore, pending, percent, showError, showFacts, showHud } from "../page";
import { Renderer } from "../render";
import { buyRun, continueRun, findLostRuns, playUnfinished, READ_RETRY_MS, RETRYING, type RunEnv, SeasonChanged } from "../run/flow";
import { RunFailure } from "../run/failure";
import type { Margin } from "../run/play";
import { replayRunFile, runFileOf } from "../run/runfile";
import { checkSeason, noSeasonText, seasonEntries } from "../run/season";
import { openRunStore, type RunRecord, type RunStore, withRunLock } from "../run/store";
import { paidLevels } from "../shipped";
import { browserStorage } from "../storage";
import { awaitingOpen, SEASON_FILES } from "./about";
import { type FundingView, mountFundingPanel } from "./funding";
import { KeyboardGate, SecondClick, touchOnly } from "./guards";

const WALLET_ERROR = "wallet-error";
const BUY_LABEL = "Buy a run";
const STOP_LABEL = "End the run early";
/** How long the first click on "End the run early" waits for the second (plan M5.31). */
const STOP_CONFIRM_MS = 4_000;

function show(id: string, text: string): void {
  const shown = element(id);
  shown.textContent = text;
  shown.hidden = text === "";
}

/** The fee of a run in the newest season, or, before the first opens, in the season file that
 *  awaits its open; undefined when there is neither. */
async function runFeeOf(deployment: Deployment, provider: JsonRpcApiProvider): Promise<bigint | undefined> {
  const { season } = connectContracts(deployment, provider);
  const number = await season.currentSeason();
  if (number !== 0n) return (await season.paramsOf(number)).runFee;
  return awaitingOpen(SEASON_FILES, deployment.network.name)?.terms.runFee;
}

/** The funding panel for a wallet holding `balance`, or undefined when it can pay a run. */
async function fundingPanelOf(deployment: Deployment, provider: JsonRpcApiProvider, balance: bigint): Promise<FundingPanel | undefined> {
  const { network } = deployment;
  const runFee = await runFeeOf(deployment, provider);
  if (runFee === undefined) return undefined;
  const gasPrice = BigInt(String(await provider.send("eth_gasPrice", [])));
  const need = fundingNeed(network, balance, runCost(runFee, gasPrice));
  return need === undefined ? undefined : fundingPanel(network, need, balance);
}

/** Shows the wallet's account, network and balance, offering the switch when it is on another
 *  network, and the funding panel when the balance cannot pay a run; returns whether the wallet
 *  is on the page's network. A balance the network does not give is shown as such: it does not
 *  keep the runs from resuming. */
async function refresh(wallet: Wallet, deployment: Deployment, connection: Connection, funding: FundingView): Promise<boolean> {
  const { network } = deployment;
  const switchButton = element<HTMLButtonElement>("switch");
  const faucet = element("faucet");
  if (!onNetwork(connection, network)) {
    const status = `Connected as ${connection.account}, on chain ${connection.chainId}: Challenge runs play on ${network.chainName}.`;
    show("wallet-status", status);
    show("switch", `Switch to ${network.chainName}`);
    show("balance", "");
    faucet.hidden = true;
    funding.show(undefined);
    return false;
  }
  switchButton.hidden = true;
  show("wallet-status", `Connected as ${connection.account}, on ${network.chainName}.`);
  await signerOf(wallet, connection, network);
  if (network.faucetUrl !== undefined) {
    element<HTMLAnchorElement>("faucet-link").href = network.faucetUrl;
    faucet.hidden = false;
  }
  const reader = readOnlyProvider(network);
  try {
    const balance = await reader.getBalance(connection.account);
    show("balance", `Balance: ${formatEth(balance)}`);
    funding.show(await fundingPanelOf(deployment, reader, balance));
  } catch (error) {
    // The balance only guides the player: a run can still be bought without it.
    funding.show(undefined);
    showError(WALLET_ERROR, new Error("Could not check whether this wallet can pay a run.", { cause: error }));
  }
  return true;
}

/** Clears the wallet's account, network and balance, and offers Connect again. */
function showDisconnected(funding: FundingView): void {
  funding.show(undefined);
  for (const id of ["wallet-status", "switch", "balance"]) show(id, "");
  element("faucet").hidden = true;
  element<HTMLButtonElement>("connect").hidden = false;
  element("season").hidden = true;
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

function marginText({ onTime, commitBound }: Margin): string {
  return `Deadline: ${onTime} s of slack left, if the run were committed now (commitRun refuses it in ${commitBound} s).`;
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
  const found = deploymentOfPage();
  renderFooter(element("footer"), footerEntries(found, __GIT_SHA__));
  if (found === undefined) {
    connectButton.disabled = true;
    return;
  }
  const deployment: Deployment = found;
  let wallet: Wallet | undefined;
  const walletSection = connectButton.closest("section");
  if (walletSection === null) throw new Error("#connect is outside the wallet section");
  const funding = mountFundingPanel(walletSection, (button) => {
    void pending(button, async () => {
      if (wallet === undefined) throw new Error("connect the wallet first");
      await refreshShared(wallet);
    }, WALLET_ERROR);
  });
  let engine: Promise<Engine> | undefined;
  /** The season the page shows, which Buy pays into, while it accepts runs and the page can play it. */
  let shown: AcceptingSeason | undefined;
  /** The run in play, while one is. */
  let active: RunRecord | undefined;
  /** Held while a run is bought, resumed or played: one at a time, on the one Core. */
  const exclusively = exclusive();
  /** Whether the page is looking for the player's runs after Connect (plan M5.31). */
  let scanning = false;
  /** Whether a purchase is under way. */
  let buying = false;
  let stopRequested = false;
  let hiddenDuringRun = false;

  const now = () => performance.timeOrigin + performance.now();

  /** Shows Buy as the page's state allows (plan M5.31): hidden during a run, or, on a touch-only
   *  device, replaced by the keyboard notice; enabled only once the season shown accepts runs, the
   *  page has looked for the player's runs, and no purchase is under way. */
  function updateBuy(): void {
    const inRun = active !== undefined;
    buyButton.hidden = inRun || keyboard.needed;
    element("keyboard-notice").hidden = inRun || !keyboard.needed;
    buyButton.disabled = shown === undefined || scanning || buying;
    buyButton.textContent = scanning ? "Checking for unfinished runs…" : BUY_LABEL;
  }

  /** The run flow's environment for `connection`, its statuses shown in the element `statusId`;
   *  `action` names what the wallet's network is checked for first. */
  async function runEnv(connection: Connection, statusId: "run-status" | "buy-status", action = "play"): Promise<RunEnv> {
    if (wallet === undefined) throw new Error("connect the wallet first");
    const injected = wallet;
    const loaded = await (engine ??= loadEngine());
    const { network } = deployment;
    const signer = await signerOf(injected, connection, network, action);
    const reader = readOnlyProvider(network);
    const status = (text: string) => show(statusId, text);
    return {
      ...loaded,
      input: keys,
      contracts: connectContracts(deployment, playerRunner(signer, reader, () => status(RETRYING))),
      provider: reader,
      logChunkBlocks: logChunkBlocksOf(publicRpcOf(network)),
      chainId: network.chainId,
      requireNetwork: (needed) => requireNetwork(injected, network, needed),
      now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      frame: () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
      stopRequested: () => stopRequested,
      view: {
        status,
        levelStarted: (levelIndex, slot) => {
          show("run-status", `Run ${active?.runId ?? ""}: playing. It commits by itself after the sixth level.`);
          show("run-level", `Level ${levelIndex + 1} of 6: ${loaded.names[slot] ?? `slot ${slot}`}`);
          effects.reset();
          element("field-section").hidden = false;
          stopButton.hidden = false;
          fitField(renderer);
          canvas.focus();
        },
        ticked: (core) => {
          const changed = core.dirtyCells();
          renderer.drawCells(core.grid(), changed);
          const snapshot = core.snapshot();
          effects.observe(snapshot, changed);
          renderer.frame(snapshot, effects);
          showHud(snapshot);
        },
        levelEnded: (levelIndex, end) => show("run-level", `Level ${levelIndex + 1} of 6: ${end}.${levelIndex < 5 ? " The next level starts in 3 s." : ""}`),
        margin: (margin) => show("run-margin", marginText(margin)),
      },
    };
  }

  /** Shows the newest season, and whether Buy can pay into it: not before the first season opens,
   *  nor after the newest ended, nor in a season the page cannot play. Its reads are retried. */
  async function showSeason(env: RunEnv): Promise<void> {
    const deadline = env.now() + READ_RETRY_MS;
    const read = <T>(what: () => Promise<T>) => readWithRetry(what, deadline, () => show("season-status", RETRYING), env);
    const { season } = env.contracts;
    const newest = await read(() => newestSeason(season, env.provider));
    shown = undefined;
    element("season").hidden = false;
    if (newest === undefined) {
      element("season-facts").replaceChildren();
      show("season-status", noSeasonText(undefined));
      return;
    }
    const state = await read(() => season.seasons(newest.number));
    const { number, runFee, end, params } = newest;
    if (active === undefined) linkFeedback({ season: number });
    const { rulesVersion, rakeBp, grace, commitSlack } = params;
    const facts = { number, runFee, end, rulesVersion, rakeBp, grace, commitSlack, fees: state.fees, games: state.games, tickets: state.tickets };
    showFacts(
      element("season-facts"),
      seasonEntries(facts, formatEth).map(([label, text]) => ({ label, text })),
    );
    show("season-status", newest.accepting ? "" : noSeasonText(newest));
    if (!newest.accepting) return;
    checkSeason(env.core.rulesVersion, env.levelIds, params);
    shown = newest;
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

  /** After a prompt the page did not send, the wallet being on another network, the wallet panel
   *  shows that network and the switch to the page's (plan M5.31). */
  function offerSwitch(error: unknown): void {
    if (error instanceof WrongNetwork && wallet !== undefined) {
      const injected = wallet;
      void pending(connectButton, () => refreshShared(injected), WALLET_ERROR);
    }
  }

  /** Plays `record` from the step it reached to its commit, then shows its Outcomes, unless
   *  another tab plays it. Returns whether to go on to the player's next unfinished run. */
  async function play(env: RunEnv, record: RunRecord): Promise<boolean> {
    let failed = false;
    const locked = await withRunLock(navigator.locks, record.key, async () => {
      active = record;
      updateBuy();
      stopRequested = false;
      stopClicks.reset();
      stopButton.textContent = STOP_LABEL;
      hiddenDuringRun = document.hidden;
      element("run").hidden = false;
      element("hidden-warning").hidden = !hiddenDuringRun;
      element("run-outcomes").hidden = true;
      element<HTMLButtonElement>("run-file").hidden = true;
      resumeButton.hidden = true;
      keys.clear();
      clearError("run-error");
      show("run-status", `Run ${record.runId} of season ${record.season}`);
      linkFeedback({ season: record.season, run: record.runId });
      try {
        const done = await continueRun(env, record);
        if (done.commit !== undefined) showOutcomes(env, done);
      } catch (error) {
        failed = true;
        showError("run-error", error);
        show("resume", "Continue the unfinished runs");
        offerSwitch(error);
      } finally {
        active = undefined;
        stopButton.hidden = true;
        updateBuy();
        document.title = pageTitle;
      }
    });
    if (!locked) {
      showError("season-error", new Error(`Run ${record.runId} is open in another tab: it plays there.`));
      return true;
    }
    // The run moved the season's fees and games; a failure to read them is the season's, never the run's.
    void refreshSeason(env);
    return !failed;
  }

  function showOutcomes(env: RunEnv, record: RunRecord): void {
    show("run-level", "");
    show("run-margin", "");
    const file = runFileOf(record, env.levels);
    const outcomes = replayRunFile(env.core, file, record.weightsBp);
    const table = element<HTMLTableElement>("run-outcomes");
    table.replaceChildren();
    for (const [i, { endReason, claimBp, ticksUsed, levelScore }] of outcomes.entries()) {
      const row = table.insertRow();
      row.insertCell().textContent = `Level ${i + 1}`;
      row.insertCell().textContent = `${endReason}, ${percent(claimBp)}, ${ticksUsed} ticks, score ${levelScore}`;
    }
    const score = outcomes.reduce((sum, { levelScore }) => sum + levelScore, 0);
    table.insertRow().insertCell().textContent = `Score ${score}`;
    table.hidden = false;
    const download = element<HTMLButtonElement>("run-file");
    download.hidden = false;
    download.onclick = () => downloadJson(`jiro-run-${file.chainId}-${file.runId}.json`, file);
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

  /** Plays the player's unfinished runs, oldest first, until none is left or one fails. */
  function resumeRuns(env: RunEnv, player: string): Promise<void> {
    return playUnfinished(env, player, (record) => play(env, record));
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
    if (connection === undefined) showDisconnected(funding);
    else if (await refresh(injected, deployment, connection, funding)) await onConnected(connection);
  }

  /** Buys a run in the season shown and plays it, then the player's other unfinished runs. */
  async function buy(): Promise<void> {
    const connection = await connected();
    const buyEnv = await runEnv(connection, "buy-status", "buy a run");
    if (shown === undefined) throw new Error("no season the page can play accepts runs");
    const record = await buyRun(buyEnv, shown, connection.account).catch(async (error: unknown) => {
      if (error instanceof SeasonChanged || error instanceof RunFailure) await refreshSeason(buyEnv);
      throw error;
    });
    const env = await runEnv(connection, "run-status");
    if (await play(env, record)) await resumeRuns(env, connection.account);
  }

  connectButton.addEventListener("click", () => {
    void pending(connectButton, async () => {
      const injected = wallet ?? injectedWallet(window as { ethereum?: Wallet });
      const connection = await connect(injected);
      const onPageNetwork = await refresh(injected, deployment, connection, funding);
      connectButton.hidden = true;
      if (wallet === undefined) {
        wallet = injected;
        // A wallet event never prompts: a locked or disconnected wallet shows Connect again.
        const onChange = (): void => void pending(connectButton, () => refreshShared(injected), WALLET_ERROR);
        for (const event of WALLET_EVENTS) injected.on?.(event, onChange);
      }
      if (onPageNetwork) await onConnected(connection);
    }, WALLET_ERROR);
  });
  switchButton.addEventListener("click", () => {
    void pending(switchButton, async () => {
      if (wallet === undefined) throw new Error("connect the wallet first");
      await switchNetwork(wallet, deployment.network);
      await refreshShared(wallet);
    }, WALLET_ERROR);
  });
  buyButton.addEventListener("click", () => {
    buying = true;
    updateBuy();
    clearError("season-error");
    show("buy-status", "");
    void (async () => {
      try {
        if (!(await exclusively(buy))) throw new Error("a run is already in play in this tab");
      } catch (error) {
        show("buy-status", "");
        showError("season-error", error);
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
        if (!(await exclusively(() => resumeRuns(env, connection.account)))) throw new Error("a run is already in play in this tab");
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
}
