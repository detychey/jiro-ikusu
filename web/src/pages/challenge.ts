// The Challenge page (README §8.2): the player's wallet on the network of the page's deployment,
// with a switch to that network, the ETH balance and a faucet link, and, when the balance cannot
// pay one run, a panel of faucets (plan M5.26); the season accepting runs,
// its price, pot and parameters; and the run flow of src/run, from the purchase to the commit,
// with the field, the deadline countdown and the run file. A run this browser holds and has not
// committed resumes when the wallet connects. The footer lists the contract addresses and the
// build. Training never loads this page's chain code.

import type { JsonRpcApiProvider } from "ethers";
import { bundledDeployment, type Deployment } from "../chain/deployments";
import { type AcceptingSeason, acceptingSeason, connectContracts, type Contracts } from "../chain/contracts";
import { footerEntries, renderFooter } from "../chain/footer";
import { fundingNeed, fundingPanel, type FundingPanel, runCost } from "../chain/funding";
import type { Faucet } from "../chain/faucets";
import { networkOfPage } from "../chain/networks";
import {
  type Connection,
  connect,
  formatEth,
  injectedWallet,
  onNetwork,
  sharedConnection,
  signerOf,
  switchNetwork,
  type Wallet,
  WALLET_EVENTS,
} from "../chain/wallet";
import { type Core, hex } from "../core";
import { CaptureEffects } from "../effects";
import { CONTROLS, HeldKeys, loadBindings } from "../input";
import { downloadJson, element, exclusive, fitField, linkFeedback, loadCore, messageOf, pending, percent, showFacts, showHud } from "../page";
import { Renderer } from "../render";
import { buyRun, continueRun, playUnfinished, type RunEnv, SeasonChanged } from "../run/flow";
import type { Margin } from "../run/play";
import { replayRunFile, runFileOf } from "../run/runfile";
import { checkSeason, seasonEntries } from "../run/season";
import { openRunStore, type RunRecord, type RunStore, withRunLock } from "../run/store";
import { paidLevels } from "../shipped";
import { browserStorage } from "../storage";
import { awaitingOpen, SEASON_FILES } from "./about";
import { type FundingView, mountFundingPanel } from "./funding";

const WALLET_ERROR = "wallet-error";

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
 *  is on the page's network. */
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
  const signer = await signerOf(wallet, connection, network);
  const balance = await signer.provider.getBalance(connection.account);
  show("balance", `Balance: ${formatEth(balance)}`);
  if (network.faucetUrl !== undefined) showFaucets(network.faucetUrl, network.featuredFaucet);
  try {
    funding.show(await fundingPanelOf(deployment, signer.provider, balance));
  } catch (error) {
    // The check only guides the player: a run can still be bought without it.
    funding.show(undefined);
    show(WALLET_ERROR, `Could not check whether this wallet can pay a run: ${messageOf(error)}`);
  }
  return true;
}

/** The wallet panel's line: Arbitrum's list of faucets, and the featured one when there is one. */
function showFaucets(listUrl: string, featured: Faucet | undefined): void {
  element<HTMLAnchorElement>("faucet-list").href = listUrl;
  element("faucet-featured").hidden = featured === undefined;
  if (featured !== undefined) {
    const link = element<HTMLAnchorElement>("faucet-featured-link");
    link.href = featured.url;
    link.textContent = `${featured.name} faucet`;
  }
  element("faucet").hidden = false;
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
    element("wallet-error").textContent = messageOf(error);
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
  /** The season the page shows, which Buy pays into. */
  let shown: AcceptingSeason | undefined;
  /** The run in play, while one is. */
  let active: RunRecord | undefined;
  /** Held while a run is bought, resumed or played: one at a time, on the one Core. */
  const exclusively = exclusive();
  let stopRequested = false;
  let hiddenDuringRun = false;

  const now = () => performance.timeOrigin + performance.now();

  async function runEnv(connection: Connection): Promise<{ env: RunEnv; contracts: Contracts }> {
    if (wallet === undefined) throw new Error("connect the wallet first");
    const loaded = await (engine ??= loadEngine());
    const signer = await signerOf(wallet, connection, deployment.network);
    const contracts = connectContracts(deployment, signer);
    const env: RunEnv = {
      ...loaded,
      input: keys,
      contracts,
      provider: signer.provider,
      chainId: deployment.network.chainId,
      now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      frame: () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
      stopRequested: () => stopRequested,
      view: {
        status: (text) => show("run-status", text),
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
    return { env, contracts };
  }

  /** Shows the season accepting runs, and whether this page can play it. */
  async function showSeason(env: RunEnv, contracts: Contracts): Promise<void> {
    const accepting = await acceptingSeason(contracts.season, env.provider);
    const state = await contracts.season.seasons(accepting.number);
    const { number, runFee, end, params } = accepting;
    if (active === undefined) linkFeedback({ season: number });
    const { rulesVersion, rakeBp, grace, commitSlack } = params;
    const facts = { number, runFee, end, rulesVersion, rakeBp, grace, commitSlack, fees: state.fees, games: state.games, tickets: state.tickets };
    showFacts(
      element("season-facts"),
      seasonEntries(facts, formatEth).map(([label, text]) => ({ label, text })),
    );
    element("season").hidden = false;
    try {
      checkSeason(env.core.rulesVersion, env.levelIds, params);
      shown = accepting;
      buyButton.disabled = false;
    } catch (error) {
      shown = undefined;
      buyButton.disabled = true;
      show("season-error", messageOf(error));
    }
  }

  /** Plays `record` from the step it reached to its commit, then shows its Outcomes, unless
   *  another tab plays it. Returns whether to go on to the player's next unfinished run. */
  async function play(env: RunEnv, record: RunRecord): Promise<boolean> {
    let failed = false;
    const locked = await withRunLock(navigator.locks, record.key, async () => {
      active = record;
      stopRequested = false;
      hiddenDuringRun = document.hidden;
      element("run").hidden = false;
      element("hidden-warning").hidden = !hiddenDuringRun;
      element("run-outcomes").hidden = true;
      element<HTMLButtonElement>("run-file").hidden = true;
      resumeButton.hidden = true;
      buyButton.hidden = true;
      keys.clear();
      show("run-error", "");
      show("run-status", `Run ${record.runId} of season ${record.season}`);
      linkFeedback({ season: record.season, run: record.runId });
      try {
        const done = await continueRun(env, record);
        if (done.commit !== undefined) showOutcomes(env, done);
        await showSeason(env, env.contracts);
      } catch (error) {
        failed = true;
        show("run-error", `Run ${record.runId}: ${messageOf(error)}`);
        show("resume", "Continue the unfinished runs");
      } finally {
        active = undefined;
        stopButton.hidden = true;
        buyButton.hidden = false;
        document.title = pageTitle;
      }
    });
    if (!locked) show("season-error", `Run ${record.runId} is open in another tab: it plays there.`);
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

  /** Shows the season, and resumes the runs this browser holds and has not committed, unless a
   *  run is already bought, resumed or played in this tab. */
  async function onConnected(connection: Connection): Promise<void> {
    const { env, contracts } = await runEnv(connection);
    await showSeason(env, contracts);
    await exclusively(() => resumeRuns(env, connection.account));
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
    void pending(
      buyButton,
      async () => {
        const connection = await connected();
        const { env, contracts } = await runEnv(connection);
        const buy = async (): Promise<void> => {
          if (shown === undefined) throw new Error("no season the page can play accepts runs");
          const record = await buyRun(env, shown, connection.account).catch(async (error: unknown) => {
            if (error instanceof SeasonChanged) await showSeason(env, contracts);
            throw error;
          });
          if (await play(env, record)) await resumeRuns(env, connection.account);
        };
        if (!(await exclusively(buy))) throw new Error("a run is already in play in this tab");
      },
      "season-error",
    );
  });
  resumeButton.addEventListener("click", () => {
    void pending(
      resumeButton,
      async () => {
        const connection = await connected();
        const { env } = await runEnv(connection);
        if (!(await exclusively(() => resumeRuns(env, connection.account)))) throw new Error("a run is already in play in this tab");
      },
      "run-error",
    );
  });
  stopButton.addEventListener("click", () => {
    stopRequested = true;
    stopButton.hidden = true;
  });

  window.addEventListener("resize", () => fitField(renderer));
  window.addEventListener("keydown", (event) => {
    // Bound keys belong to the game only during a run.
    if (active !== undefined && CONTROLS.some((control) => bindings[control] === event.code)) event.preventDefault();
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
}
