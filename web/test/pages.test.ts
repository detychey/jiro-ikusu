// The nine pages, written by hand (docs/STYLE_GUIDE.md §8, §16): the header bar's nav, Challenge,
// Training, Season's Ranking, How it works and Feedback, marks the page's own link current; every
// footer opens with the Tools line, Replay and Editor, marking its own; each page carries the head
// tags of the identity and a region labeled by its h1, and Training's h1 is the banner. Challenge is
// the site's home (plan M5.22), linked as ./ so that the site also serves under /archive/; the nav and
// the Tools line are plan M5.33's.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The header bar's nav, in order: each link and its name (plan M5.33). */
const NAV = [
  ["./", "Challenge"],
  ["training.html", "Training"],
  ["season.html", "Season's Ranking"],
  ["about.html", "How it works"],
  ["feedback.html", "Feedback"],
] as const;

/** The footer's Tools line, in order: each link and its name (plan M5.33). */
const TOOLS = [
  ["replay.html", "Replay"],
  ["editor.html", "Editor"],
] as const;

/** Every page, and the link of the nav or the Tools line that names it, if any. */
const PAGES = [
  ["index.html", "./"],
  ["training.html", "training.html"],
  ["season.html", "season.html"],
  ["about.html", "about.html"],
  ["feedback.html", "feedback.html"],
  ["replay.html", "replay.html"],
  ["editor.html", "editor.html"],
  ["probe.html", undefined],
  ["vectors.html", undefined],
] as const;

/** The pages of the site, without the previews' probe and vectors, whose heads differ. */
const SITE_PAGES = PAGES.filter(([page]) => page !== "probe.html" && page !== "vectors.html");

const SITE_DESCRIPTION =
  "Draw the line. Claim the field. A territory-capture arcade game in the browser, where every Challenge run that scores is proven onchain.";
const TRAINING_DESCRIPTION =
  "Draw the line. Claim the field. Practice Jiro-ikusu's 16 levels for free in the browser, with no wallet: Training scores them as a season does.";

/** Each page's head, in order, but for its <title>, og:title and descriptions (docs/STYLE_GUIDE.md §16). */
const SHARED_HEAD = [
  '<meta charset="utf-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1" />',
  '<link rel="icon" href="/favicon.ico" sizes="48x48" />',
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml" />',
  '<link rel="stylesheet" href="/src/style.css" />',
  '<link rel="preload" href="/fonts/jiro-pixel-12.woff2" as="font" type="font/woff2" crossorigin />',
  '<meta name="theme-color" content="#000000" />',
  '<meta name="description" />',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
  '<link rel="manifest" href="/site.webmanifest" />',
  '<meta property="og:type" content="website" />',
  '<meta property="og:description" />',
  '<meta property="og:image" content="https://jiro-ikusu.win/archive/brand/social-card-1200x630.png" />',
  '<meta property="og:image:width" content="1200" />',
  '<meta property="og:image:height" content="630" />',
  '<meta property="og:image:alt" content="Jiro-ikusu (ジロイクス, 极络益克司): a red cut about to close around the name. Cut. Claim. Commit." />',
  '<meta name="twitter:card" content="summary_large_image" />',
];

const source = (page: string) => readFileSync(new URL(`../${page}`, import.meta.url), "utf8");

/** The links of `html` between `open` and `close`, as [href, name, current]. */
function links(html: string, region: RegExp): [string, string, boolean][] {
  const inner = region.exec(html)?.[1] ?? "";
  return Array.from(inner.matchAll(/<a href="([^"]*)"( aria-current="page")?>([^<]*)<\/a>/g), ([, href, current, name]) => [
    href ?? "",
    name ?? "",
    current !== undefined,
  ]);
}

const NAV_REGION = /<header class="bar">[\s\S]*?<nav>([\s\S]*?)<\/nav>/;
const TOOLS_REGION = /<footer id="footer">\s*<p class="tools">Tools: ([^\n]*)<\/p>\s*<\/footer>/;

describe("each page", () => {
  it.each(PAGES)("%s marks its own nav link current, and no other", (page, own) => {
    expect(links(source(page), NAV_REGION)).toEqual(NAV.map(([href, name]) => [href, name, href === own]));
  });

  it.each(PAGES)("%s ends with the footer's Tools line, marking its own link", (page, own) => {
    expect(links(source(page), TOOLS_REGION)).toEqual(TOOLS.map(([href, name]) => [href, name, href === own]));
  });

  it.each(PAGES)("%s gives og:title the text of its <title>", (page) => {
    const html = source(page);
    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
    expect(html).toContain(`<meta property="og:title" content="${title}" />`);
  });

  it.each(SITE_PAGES)("%s carries the shared head, in order", (page) => {
    const head = /<head>([\s\S]*)<\/head>/.exec(source(page))?.[1] ?? "";
    const lines = head.split("\n").map((line) => line.trim());
    const shared = lines.filter((line) => line !== "" && !/^<title>|^<meta property="og:title" /.test(line));
    expect(shared.map((line) => line.replace(/^(<meta (?:name="description"|property="og:description")) content="[^"]*"/, "$1"))).toEqual(SHARED_HEAD);
  });

  it.each(PAGES)("%s gives description and og:description the same text, its own on Training only", (page) => {
    const html = source(page);
    const contents = ['name="description"', 'property="og:description"'].map((key) => new RegExp(`<meta ${key} content="([^"]*)" />`).exec(html)?.[1]);
    const description = page === "training.html" ? TRAINING_DESCRIPTION : SITE_DESCRIPTION;
    expect(contents).toEqual([description, description]);
  });

  it.each(PAGES)("%s opens its body with the header bar, the wordmark linked to Challenge", (page) => {
    expect(source(page)).toContain(
      '<body>\n    <header class="bar">\n      <a href="./"><img src="/brand/wordmark.svg" width="368" height="44" alt="Jiro-ikusu" /></a>\n      <nav>',
    );
  });

  it.each(PAGES)("%s opens its intro region with the h1 that labels it", (page) => {
    expect(source(page)).toMatch(/<section class="intro" aria-labelledby="page-title">\s*<h1 id="page-title"[ >]/);
  });
});

describe("Training", () => {
  it("has the banner as its h1: the stacked lockup below 512 px, and the name in three scripts as its text", () => {
    expect(source("training.html")).toContain(
      [
        '<h1 id="page-title" class="banner">',
        "        <picture>",
        '          <source media="(min-width: 512px)" srcset="/brand/banner.svg" />',
        '          <img src="/brand/lockup-stacked.svg" width="196" height="220" alt="" />',
        "        </picture>",
        '        <span class="visually-hidden">Jiro-ikusu <span lang="ja">ジロイクス</span> <span lang="zh-Hans">极络益克司</span></span>',
        "      </h1>",
      ].join("\n"),
    );
  });
});
