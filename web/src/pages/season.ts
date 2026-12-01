// The Season's Ranking page (README §8.4; plan M5.3, M5.15, M5.33): a season's parameters and
// players' pot, where it stands, its players ranked by projected prize (ranking.ts), the
// permissionless close once its settlement has ended, the player's prize to collect once it has
// closed, and the settlement of the player's scoring runs (settle.ts). Reads go through the
// network's public RPC, so the page shows the season without a wallet; closing, collecting and
// settling go through the player's wallet. The players and the season's commits come from the
// season index when it checks out against Season, and from the chain's logs otherwise
// (seasonIndex.ts, plan M5.28). `?season=<n>` picks a season; by default it is the newest.

import type { Provider } from "ethers";
import { claim, closeSeason, connectContracts, type Contracts, playerRunner } from "../chain/contracts";
import { bundledDeployment, type Deployment, openBlockOf } from "../chain/deployments";
import { footerEntries, renderFooter } from "../chain/footer";
import { firstBlockAt } from "../chain/logs";
import { HOUSE_BOTS, shortAddress } from "../chain/players";
import { networkOfPage, readOnlyProvider } from "../chain/networks";
import { chainCommits, type CommitOf, projectedRanking, type Ranking, type RankedRow, type ReplayCache, standingRanking } from "../chain/ranking";
import { indexedCommits, indexFailure, type SeasonIndex, seasonPlayersIndexFirst } from "../chain/seasonIndex";
import { connect, formatEth, formatEthApprox, injectedWallet, onNetwork, signerOf, switchNetwork, type Wallet } from "../chain/wallet";
import { type Core, hex } from "../core";
import { element, linkFeedback, loadCore, messageOf, pending, showFacts } from "../page";
import { checkSeason, countdown, localAndUtcMinute, projectedPlayersPot, type SeasonFacts, seasonEntries, utcMinute } from "../run/season";
import { openRunStore } from "../run/store";
import { paidLevels } from "../shipped";
import { formatTickets, showSettlement } from "./settle";

export interface SeasonView {
  facts: SeasonFacts;
  /** end + grace: the last second at which the season's runs settle. */
  settlementEnd: bigint;
  closed: boolean;
  /** Whether closeSeason closes this season: the oldest season not yet closed. */
  closesNext: boolean;
  /** The players' pot the prizes share: the contract's once closed, projected before. */
  playersPot: bigint;
  /** The players, by projected prize, and how many scoring runs are settled. */
  ranking: Ranking;
  /** Whether no run settles any more: the season is closed, or its settlement has ended. */
  final: boolean;
  /** Whether the prizes are projected, or Season's own: once final, or when the replays failed. */
  projected: boolean;
  /** Where the players came from: the season index, or the chain's logs and why. */
  playersSource: string;
}

/** What projecting the prizes needs: the core, the 16 shipped paid levels, and the replays kept so far. */
export interface Replays {
  core: Core;
  levels: readonly Uint8Array[];
  cache: ReplayCache;
}

/** The season's commits from the index when the players came from it, from the chain's logs otherwise. */
async function seasonCommits(
  contracts: Pick<Contracts, "season" | "challenge">,
  provider: Provider,
  number: bigint,
  { fromIndex, index, openBlock, latest, start }: { fromIndex: boolean; index?: SeasonIndex; openBlock?: number; latest: number; start: bigint },
): Promise<{ commits: CommitOf[]; notes: string[] }> {
  const fromChain = async () => chainCommits(contracts, provider, openBlock ?? (await firstBlockAt(provider, start)), latest);
  if (!fromIndex || index === undefined) return { commits: await fromChain(), notes: [] };
  try {
    return { commits: await indexedCommits(index, await contracts.challenge.getAddress(), number), notes: [] };
  } catch (error) {
    return { commits: await fromChain(), notes: [`Commits read from the chain's logs: ${indexFailure(error)}.`] };
  }
}

/** Season `number` as the page shows it: its players from `index` when there is one and it checks out,
 *  otherwise from its logs, read from `openBlock` when the deployment records it, ranked by the
 *  prizes `replays` project while its runs still settle. */
export async function readSeason(
  contracts: Pick<Contracts, "season" | "challenge">,
  provider: Provider,
  number: bigint,
  { openBlock, index, replays }: { openBlock?: number; index?: SeasonIndex; replays?: Replays } = {},
): Promise<SeasonView> {
  const { season } = contracts;
  const latest = await provider.getBlock("latest");
  if (latest === null) throw new Error("the node returned no latest block");
  const at = { blockTag: latest.number };
  const [params, state, end, settlementEnd, lastClosed] = await Promise.all([
    season.paramsOf(number, at),
    season.seasons(number, at),
    season.endOf(number, at),
    season.settlementEndOf(number, at),
    season.lastClosedSeason(at),
  ]);
  const { runFee, rulesVersion, rakeBp, grace, commitSlack } = params;
  const players = await seasonPlayersIndexFirst(contracts, provider, number, { latest: latest.number, openBlock }, index);
  const facts = { number, runFee, end, rulesVersion, rakeBp, grace, commitSlack, fees: state.fees, games: state.games, tickets: state.tickets };
  const final = state.closed || BigInt(latest.timestamp) > settlementEnd;
  let projected = replays !== undefined && !final;
  let ranking = standingRanking(players.rows);
  if (replays !== undefined && projected) {
    try {
      const { core, levels, cache } = replays;
      checkSeason(core.rulesVersion, levels.map((level) => hex(core.levelId(level))), params);
      const { commits, notes } = await seasonCommits(contracts, provider, number, { ...players, index, openBlock, latest: latest.number, start: state.start });
      const { fees, games, tickets } = await season.seasons(number, { blockTag: players.blockTag });
      const { chainId } = await provider.getNetwork();
      const env = { core, levels, cache, weightsBp: params.weightsBp.map(Number), commitSlack, chainId: Number(chainId) };
      ranking = await projectedRanking(contracts, env, number, players.blockTag, { fees, games, tickets, rakeBp }, players.rows, commits);
      ranking.notes.unshift(...notes);
    } catch (error) {
      projected = false;
      ranking = standingRanking(players.rows, [`Prizes could not be projected (${messageOf(error)}): they are what Season would pay if the season closed now.`]);
    }
  }
  return {
    facts,
    settlementEnd,
    closed: state.closed,
    closesNext: number === lastClosed + 1n,
    playersPot: state.closed ? state.playersPot : projectedPlayersPot(facts),
    ranking,
    final,
    projected,
    playersSource: players.source,
  };
}

export type Phase = "open" | "ended" | "closable" | "waiting" | "closed";

type PhaseView = Pick<SeasonView, "settlementEnd" | "closed" | "closesNext"> & { facts: Pick<SeasonFacts, "end"> };

/** Where the season stands at block.timestamp `now`. */
export function phaseOf(view: PhaseView, now: bigint): Phase {
  if (view.closed) return "closed";
  if (now < view.facts.end) return "open";
  if (now <= view.settlementEnd) return "ended";
  return view.closesNext ? "closable" : "waiting";
}

/** What the page says of `phase`, announced when the phase changes; `timeZone` is the reader's.
 *  `here` says that the close's button follows the text. */
export function phaseText(phase: Phase, view: PhaseView, timeZone: string, here = true): string {
  switch (phase) {
    case "open":
      return `Open: runs on sale until ${localAndUtcMinute(view.facts.end, timeZone)}`;
    case "ended":
      return `Ended ${utcMinute(view.facts.end)}. The operator is settling runs until ${utcMinute(view.settlementEnd)}; prizes can be collected after that.`;
    case "closable":
      return `Settlement is over. Prizes open once the season is closed; anyone can close it${here ? ":" : " on the Season's Ranking page."}`;
    case "waiting":
      return "Settlement is over. Prizes open once the season is closed, after the seasons before it.";
    case "closed":
      return "Closed: prizes never expire.";
  }
}

/** The time left that follows the phase's text, rewritten outside the live region: ", 2 d 22 h left." while open. */
export function timeLeftText(phase: Phase, view: PhaseView, now: bigint): string {
  return phase === "open" ? `, ${countdown(view.facts.end - now)} left.` : "";
}

export function closable(view: PhaseView, now: bigint): boolean {
  return phaseOf(view, now) === "closable";
}

/**
 * Keeps `status`, a live region, on the season's phase, rewritten only when the phase changes, and
 * `left`, outside it, on the time left, rewritten only when its text changes, at most once a minute
 * above an hour. `chainNow` gives block.timestamp; `onPhase` runs on each change of phase.
 */
export function phaseClock(
  view: () => PhaseView | undefined,
  chainNow: () => bigint,
  { status, left, timeZone, here = true, onPhase = () => {} }: { status: HTMLElement; left: HTMLElement; timeZone: string; here?: boolean; onPhase?: (phase: Phase) => void },
): () => void {
  let shown: Phase | undefined;
  const tick = (): void => {
    const current = view();
    if (current === undefined) return;
    const now = chainNow();
    const phase = phaseOf(current, now);
    if (phase !== shown) {
      shown = phase;
      status.textContent = phaseText(phase, current, timeZone, here);
      onPhase(phase);
    }
    const text = timeLeftText(phase, current, now);
    if (left.textContent !== text) left.textContent = text;
  };
  return tick;
}

/** The season `?season=<n>` names, if any. */
function seasonOfPage(search: string): bigint | undefined {
  const named = new URLSearchParams(search).get("season");
  if (named === null) return undefined;
  if (!/^[1-9][0-9]*$/.test(named)) throw new Error(`?season=${named} is not a season number`);
  return BigInt(named);
}

/** A prize and its share of the fees paid, as "≈ 0.0001622 ETH (92 %)". */
export function prizeText(prize: bigint, feesPaid: bigint): string {
  if (feesPaid <= 0n) throw new Error(`${feesPaid} wei of fees paid`);
  return `${formatEthApprox(prize, 1n)} (${(prize * 100n) / feesPaid} %)`;
}

/** A ranked row's cells, as [label, text], for the table and its stacked form below 512 px. */
export function rankedCells(row: RankedRow, rank: number, runFee: bigint, projected: boolean): [string, string][] {
  const prize = `${prizeText(row.projectedPrize, BigInt(row.runs) * runFee)}${row.claimed === undefined ? "" : ", collected"}`;
  return [
    ["#", String(rank)],
    ["Player", shortAddress(row.player)],
    [projected ? "Projected prize" : "Prize", prize],
    [projected ? "Tickets (projected · settled)" : "Tickets", projected ? `${formatTickets(row.projectedTickets)}\u00a0·\u00a0${formatTickets(row.tickets)}` : formatTickets(row.tickets)],
    ["Games", String(row.games)],
  ];
}

/** Who a row's player is to the reader: "You", "House bot", or no one in particular. */
export function playerTag(player: string, account: string | undefined, chainId: number): string | undefined {
  if (account !== undefined && player.toLowerCase() === account.toLowerCase()) return "You";
  if (HOUSE_BOTS[chainId]?.toLowerCase() === player.toLowerCase()) return "House bot";
  return undefined;
}

/** The note under the table: how far the projection's runs have settled, or why the prizes are Season's. */
export function projectionNote(view: Pick<SeasonView, "final" | "projected" | "closed" | "settlementEnd" | "ranking">): string {
  if (view.closed) return "These are the prizes Season pays.";
  if (view.final) return "Settlement is over: these are the prizes Season pays once the season is closed.";
  if (!view.projected) return "";
  return `Projected: every run with a ticket above 0 is settled by ${utcMinute(view.settlementEnd)}. Settled so far: ${view.ranking.settled} of ${view.ranking.scoring}.`;
}

function renderRanking(view: SeasonView, account: string | undefined, chainId: number): void {
  const table = element<HTMLTableElement>("players");
  const fullAddresses = new Map<string, string>();
  table.replaceChildren();
  table.createCaption().textContent = `Season ${view.facts.number}'s players, by ${view.projected ? "projected " : ""}prize`;
  element("players-empty").hidden = view.ranking.rows.length > 0;
  if (view.ranking.rows.length > 0) {
    const head = table.createTHead().insertRow();
    for (const [label] of rankedCells(view.ranking.rows[0] as RankedRow, 1, view.facts.runFee, view.projected)) {
      const cell = document.createElement("th");
      cell.scope = "col";
      cell.textContent = label;
      head.append(cell);
    }
    const body = table.createTBody();
    view.ranking.rows.forEach((ranked, i) => {
      const row = body.insertRow();
      const tag = playerTag(ranked.player, account, chainId);
      if (tag === "You") row.className = "you";
      for (const [label, text] of rankedCells(ranked, i + 1, view.facts.runFee, view.projected)) {
        const cell = row.insertCell();
        cell.dataset.label = label;
        if (label !== "Player") {
          cell.textContent = text;
          continue;
        }
        const value = document.createElement("span");
        const address = document.createElement("span");
        address.title = ranked.player;
        address.textContent = text;
        fullAddresses.set(text, ranked.player);
        value.append(address);
        if (tag !== undefined) {
          const mark = document.createElement("strong");
          mark.className = "tag";
          mark.textContent = tag;
          value.append(" ", mark);
        }
        cell.append(value);
      }
    });
  }
  table.oncopy = (event) => {
    let text = window.getSelection()?.toString() ?? "";
    for (const [short, full] of fullAddresses) text = text.replaceAll(short, full);
    event.clipboardData?.setData("text/plain", text);
    event.preventDefault();
  };
  element("projection-note").textContent = projectionNote(view);
  element("players-source").textContent = [view.playersSource, ...view.ranking.notes].join(" ");
}

/** Runs the page: season.html. */
export function mount(): void {
  const closeButton = element<HTMLButtonElement>("close");
  const connectButton = element<HTMLButtonElement>("connect");
  const collectButton = element<HTMLButtonElement>("collect");
  let deployment: Deployment;
  let number: bigint | undefined;
  try {
    deployment = bundledDeployment(networkOfPage(window.location.search));
    number = seasonOfPage(window.location.search);
  } catch (error) {
    renderFooter(element("footer"), footerEntries(undefined, __GIT_SHA__));
    element("season-error").textContent = messageOf(error);
    connectButton.disabled = true;
    return;
  }
  renderFooter(element("footer"), footerEntries(deployment, __GIT_SHA__));
  const provider = readOnlyProvider(deployment.network);
  const reader = connectContracts(deployment, provider);
  const { seasonIndexUrl, chainId } = deployment.network;
  const index: SeasonIndex | undefined = seasonIndexUrl === undefined ? undefined : { url: seasonIndexUrl, fetch: (url) => window.fetch(url) };
  const cache: ReplayCache = new Map();
  let replays: Promise<Replays> | undefined;
  let view: SeasonView | undefined;
  /** The chain's clock minus the page's, in milliseconds. */
  let chainOffsetMs = 0;
  let player: { account: string; contracts: Contracts } | undefined;

  const chainNow = (): bigint => BigInt(Math.floor((Date.now() + chainOffsetMs) / 1000));
  const loadReplays = async (): Promise<Replays> => ({ core: await loadCore(), levels: (await paidLevels()).map(([, level]) => level), cache });

  function showCollect(): void {
    const row = view?.ranking.rows.find(({ player: account }) => account.toLowerCase() === player?.account.toLowerCase());
    collectButton.hidden = !(view?.closed && row !== undefined && row.claimed === undefined && row.prize > 0n);
    if (row !== undefined) collectButton.textContent = `Collect your prize (${formatEthApprox(row.prize, 1n)})`;
  }

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tick = phaseClock(() => view, chainNow, {
    status: element("season-phase"),
    left: element("season-left"),
    timeZone,
    onPhase: (phase) => {
      closeButton.hidden = phase !== "closable";
      showCollect();
    },
  });

  async function load(): Promise<void> {
    number ??= await reader.season.currentSeason();
    if (number === 0n) throw new Error("no season has opened yet");
    linkFeedback({ season: number });
    replays ??= loadReplays();
    const [shown, latest] = await Promise.all([
      readSeason(reader, provider, number, { openBlock: openBlockOf(deployment, number), index, replays: await replays }),
      provider.getBlock("latest"),
    ]);
    if (latest === null) throw new Error("the node returned no latest block");
    chainOffsetMs = latest.timestamp * 1000 - Date.now();
    view = shown;
    const { closed, playersPot } = view;
    showFacts(
      element("season-facts"),
      seasonEntries(view.facts, formatEth).map(([label, text]) => {
        if (label === "Players' pot" && closed) return { label, text: formatEth(playersPot) };
        if (label === "Ends") return { label, text: localAndUtcMinute(shown.facts.end, timeZone) };
        return { label, text };
      }),
    );
    renderRanking(view, player?.account, chainId);
    showCollect();
    tick();
  }

  async function connectPlayer(): Promise<void> {
    const wallet = injectedWallet(window as { ethereum?: Wallet });
    let connection = await connect(wallet);
    if (!onNetwork(connection, deployment.network)) {
      await switchNetwork(wallet, deployment.network);
      connection = await connect(wallet);
    }
    const signer = await signerOf(wallet, connection, deployment.network);
    const contracts = connectContracts(deployment, playerRunner(signer, provider));
    player = { account: connection.account, contracts };
    connectButton.hidden = true;
    if (view === undefined || number === undefined) await load();
    if (view === undefined || number === undefined) throw new Error("the season did not load");
    const hasRuns = view.ranking.rows.some(({ player: account }) => account.toLowerCase() === connection.account.toLowerCase());
    element("wallet-status").textContent = `Connected as ${connection.account}, on ${deployment.network.chainName}.${hasRuns ? "" : ` You have no runs in season ${number} yet.`}`;
    renderRanking(view, connection.account, chainId);
    showCollect();
    const { core, levels } = await (replays ??= loadReplays());
    const store = await openRunStore(window.indexedDB);
    await showSettlement({
      core,
      levels,
      store,
      contracts,
      deployment,
      player: connection.account,
      season: number,
      settled: load,
    });
  }

  connectButton.addEventListener("click", () => void pending(connectButton, connectPlayer, "wallet-error"));
  closeButton.addEventListener("click", () => {
    void pending(
      closeButton,
      async () => {
        if (player === undefined) await connectPlayer();
        if (player === undefined) throw new Error("the wallet did not connect");
        await closeSeason(player.contracts);
        await load();
      },
      "season-error",
    );
  });
  collectButton.addEventListener("click", () => {
    void pending(
      collectButton,
      async () => {
        if (player === undefined || number === undefined) throw new Error("connect the wallet first");
        const amount = await claim(player.contracts, number);
        element("wallet-status").textContent = `Collected ${formatEth(amount)} of season ${number}.`;
        await load();
      },
      "season-error",
    );
  });
  load().catch((error: unknown) => (element("season-error").textContent = messageOf(error)));
  setInterval(tick, 1_000);
}
