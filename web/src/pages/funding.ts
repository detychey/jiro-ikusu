// The Challenge page's funding panel (plan M5.26): shown when the wallet cannot pay one run, with
// the amount a run needs and where to get test ETH; its button checks the balance again.

import type { FundingPanel } from "../chain/funding";

function newTabLink(name: string, url: string): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noreferrer";
  link.textContent = name;
  return link;
}

export interface FundingView {
  show(panel: FundingPanel | undefined): void;
}

/** Adds the hidden panel after `anchor`, its button calling `recheck`. */
export function mountFundingPanel(anchor: HTMLElement, recheck: (button: HTMLButtonElement) => void): FundingView {
  const section = document.createElement("section");
  section.id = "funding";
  section.className = "wallet funding";
  section.setAttribute("aria-labelledby", "funding-title");
  section.hidden = true;
  const title = document.createElement("h2");
  title.id = "funding-title";
  const amount = document.createElement("p");
  const options = document.createElement("ul");
  const checked = document.createElement("p");
  checked.className = "muted";
  const button = document.createElement("button");
  button.type = "button";
  button.id = "funding-recheck";
  button.textContent = "I've got funds";
  button.addEventListener("click", () => recheck(button));
  section.append(title, amount, options, checked, button);
  anchor.after(section);
  return {
    show(panel) {
      section.hidden = panel === undefined;
      if (panel === undefined) return;
      title.textContent = panel.title;
      amount.textContent = panel.amount;
      checked.textContent = panel.checked;
      options.replaceChildren(
        ...panel.options.map(({ name, url, label, text, route }) => {
          const item = document.createElement("li");
          item.append(newTabLink(name, url), ` (${label}): ${text}`);
          if (route !== undefined) item.append(" Deposit it on ", newTabLink(route.name, route.url), ".");
          return item;
        }),
      );
    },
  };
}
