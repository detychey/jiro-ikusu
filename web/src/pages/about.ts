// The About page (plan M5.21): the game and the rules a season pays by, in plain words for players
// (README §2, §4 to §8). The prose states only numbers that test/about.test.ts checks against their
// owners. Beside it, the page shows the terms of its network's season, read through the public RPC:
// the newest season onchain, or, before the first opens, the season file that awaits its open,
// whose `referee` is still null (README §8.4); and the zk referee its runs settle through, with
// the image id, rules version and verifier it pins.

import type { Provider } from "ethers";
import type { Season } from "../chain/bindings/Season";
import { connectZkReferee } from "../chain/bindings/ZkReferee";
import { connectContracts } from "../chain/contracts";
import { bundledDeployment, type Deployment } from "../chain/deployments";
import { footerEntries, renderFooter } from "../chain/footer";
import { type Network, networkOfPage, readOnlyProvider } from "../chain/networks";
import { formatEth, formatEthApprox } from "../chain/wallet";
import { RUN_LEVELS } from "../core";
import { element, type Fact, messageOf, showFacts } from "../page";
import { countdown, settlementEntries } from "../run/season";
import { phaseClock } from "./season";

export const SEASON_FILES: Record<string, unknown> = import.meta.glob("../../../seasons/testnet-*.json", { eager: true, import: "default" });

/** The parameters of a season that the page explains (README §8.4). */
export interface SeasonTerms {
  runFee: bigint;
  rakeBp: bigint;
  length: bigint;
  grace: bigint;
  commitSlack: bigint;
  rulesVersion: bigint;
}

/** A season onchain, as the page shows it. */
export interface LiveSeason {
  number: bigint;
  terms: SeasonTerms;
  end: bigint;
  settlementEnd: bigint;
  closed: boolean;
  referee: string;
}

/** What the referee a season settles through pins (README §7.3, referee/zk/README.md). */
export interface RefereePins {
  address: string;
  imageId: string;
  rulesVersion: bigint;
  verifier: string;
}

/** The terms of a parsed season file named `name`, checked for the fields the page reads. */
export function seasonFileTerms(file: unknown, name: string): SeasonTerms {
  const where = `seasons/${name}.json`;
  if (file === null || typeof file !== "object") throw new Error(`${where} is not a season file`);
  const fields = file as Record<string, unknown>;
  if (typeof fields.runFee !== "string" || !/^[1-9][0-9]*$/.test(fields.runFee)) throw new Error(`${where}: runFee is not a wei amount`);
  const integer = (key: string): bigint => {
    const value = fields[key];
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${where}: ${key} is not a whole number`);
    return BigInt(value as number);
  };
  return {
    runFee: BigInt(fields.runFee),
    rakeBp: integer("rakeBp"),
    length: integer("length"),
    grace: integer("grace"),
    commitSlack: integer("commitSlack"),
    rulesVersion: integer("rulesVersion"),
  };
}

/** The season file of `network` that awaits its open, by name, if any: `open` writes the referee
 *  into the file it opens, so the one whose referee is still null comes next. */
export function awaitingOpen(files: Record<string, unknown>, network: string): { name: string; terms: SeasonTerms } | undefined {
  const awaiting = Object.entries(files)
    .map(([path, file]) => ({ name: path.replace(/^.*\//, "").replace(/\.json$/, ""), file: file as Record<string, unknown> }))
    .filter(({ file }) => file.network === network && file.referee === null);
  if (awaiting.length > 1) throw new Error(`several season files await their open on ${network}: ${awaiting.map(({ name }) => name).join(", ")}`);
  const [next] = awaiting;
  return next === undefined ? undefined : { name: next.name, terms: seasonFileTerms(next.file, next.name) };
}

/** The season's terms as the page lists them, with what follows from them: the fee per game f,
 *  the average prize (1 − r) × f, and the average ticket from which the plain pot pays (README §8.4). */
export function termsFacts(terms: SeasonTerms): Fact[] {
  const games = BigInt(RUN_LEVELS);
  const keptBp = 10_000n - terms.rakeBp;
  return [
    { label: "Run fee", text: formatEth(terms.runFee) },
    { label: "Fee per game", text: `${formatEthApprox(terms.runFee, games)}: f, the run fee / ${RUN_LEVELS}` },
    { label: "Rake", text: `${Number(terms.rakeBp) / 100} %: r, to the treasury` },
    { label: "Average prize", text: `${formatEthApprox(terms.runFee * keptBp, games * 10_000n)} a game: (1 − r) × f` },
    { label: "Plain pot", text: `from an average ticket of ${Number(keptBp) / 10_000}: 1 − r` },
    { label: "Length", text: countdown(terms.length) },
    ...settlementEntries(terms).map(([label, text]) => ({ label, text })),
  ];
}

/** The pins of `referee`. On a public network, one with an explorer, each address links to the
 *  explorer, and the referee to its verified source on Sourcify. */
export function refereeFacts(network: Network, referee: RefereePins): Fact[] {
  const explorer = network.blockExplorerUrls[0];
  const linked = (address: string) => (explorer === undefined ? {} : { href: `${explorer}/address/${address}` });
  const source = { label: "Source", text: "verified on Sourcify", href: `https://repo.sourcify.dev/${network.chainId}/${referee.address}` };
  return [
    { label: "ZkReferee", text: referee.address, ...linked(referee.address) },
    ...(explorer === undefined ? [] : [source]),
    { label: "Image id", text: referee.imageId },
    { label: "Rules version", text: String(referee.rulesVersion) },
    { label: "Verifier", text: `${referee.verifier}, RISC Zero's emergency stop`, ...linked(referee.verifier) },
  ];
}

/** Season `number` of `season`, at the latest block. */
export async function readLiveSeason(season: Pick<Season, "paramsOf" | "seasons" | "endOf" | "settlementEndOf">, number: bigint): Promise<LiveSeason> {
  const [params, state, end, settlementEnd] = await Promise.all([
    season.paramsOf(number),
    season.seasons(number),
    season.endOf(number),
    season.settlementEndOf(number),
  ]);
  const { runFee, rakeBp, grace, commitSlack, rulesVersion, referee } = params;
  return { number, terms: { runFee, rakeBp, length: end - state.start, grace, commitSlack, rulesVersion }, end, settlementEnd, closed: state.closed, referee };
}

async function readReferee(address: string, provider: Provider): Promise<RefereePins> {
  const referee = connectZkReferee(address, provider);
  const [imageId, rulesVersion, verifier] = await Promise.all([referee.imageId(), referee.rulesVersion(), referee.verifier()]);
  return { address, imageId, rulesVersion, verifier };
}

/** "Season n", with the label `open` gave it in the deployment record, if any. */
export function seasonName(deployment: Pick<Deployment, "seasons">, number: bigint): string {
  const label = Object.entries(deployment.seasons).find(([, value]) => BigInt(value) === number)?.[0];
  return label === undefined ? `Season ${number}` : `Season ${number} (${label})`;
}

/** Shows the season, and returns the referee its runs settle through. */
async function showSeason(deployment: Deployment, provider: Provider): Promise<string> {
  const { chainName } = deployment.network;
  const { season } = connectContracts(deployment, provider);
  const number = await season.currentSeason();
  if (number === 0n) {
    const next = awaitingOpen(SEASON_FILES, deployment.network.name);
    element("season-status").textContent =
      next === undefined
        ? `No season has opened on ${chainName} yet.`
        : `No season has opened on ${chainName} yet. The next, ${next.name}, opens with these terms, from its season file.`;
    if (next !== undefined) showFacts(element("season-facts"), termsFacts(next.terms));
    return deployment.addresses.Referee;
  }
  const [live, latest, lastClosed] = await Promise.all([readLiveSeason(season, number), provider.getBlock("latest"), season.lastClosedSeason()]);
  if (latest === null) throw new Error("the node returned no latest block");
  const chainOffsetMs = latest.timestamp * 1000 - Date.now();
  showFacts(element("season-facts"), [
    { label: "Season", text: `${seasonName(deployment, number)}, on ${chainName}` },
    { label: "Ends", text: new Date(Number(live.end) * 1000).toISOString() },
    ...termsFacts(live.terms),
  ]);
  const view = { facts: { end: live.end }, settlementEnd: live.settlementEnd, closed: live.closed, closesNext: number === lastClosed + 1n };
  const tick = phaseClock(() => view, () => BigInt(Math.floor((Date.now() + chainOffsetMs) / 1000)), {
    status: element("season-status"),
    left: element("season-left"),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    here: false,
  });
  tick();
  setInterval(tick, 1_000);
  return live.referee;
}

async function showReferee(deployment: Deployment, provider: Provider, address: string): Promise<void> {
  if (deployment.backend !== "zk") {
    element("referee-status").textContent = `${deployment.network.chainName} runs a ${deployment.backend} referee, which checks no zk proof.`;
    return;
  }
  showFacts(element("referee-facts"), refereeFacts(deployment.network, await readReferee(address, provider)));
}

/** Runs the page: about.html. */
export function mount(): void {
  let deployment: Deployment;
  try {
    deployment = bundledDeployment(networkOfPage(window.location.search));
  } catch (error) {
    renderFooter(element("footer"), footerEntries(undefined, __GIT_SHA__));
    for (const id of ["season-error", "referee-error"]) element(id).textContent = messageOf(error);
    return;
  }
  renderFooter(element("footer"), footerEntries(deployment, __GIT_SHA__));
  const provider = readOnlyProvider(deployment.network);
  const showError = (id: string) => (error: unknown) => (element(id).textContent = messageOf(error));
  showSeason(deployment, provider).then(
    (referee) => showReferee(deployment, provider, referee).catch(showError("referee-error")),
    (error: unknown) => {
      showError("season-error")(error);
      element("referee-error").textContent = "the referee is the season's, and the season did not load";
    },
  );
}
