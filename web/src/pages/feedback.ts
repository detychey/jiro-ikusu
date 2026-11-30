// The Feedback page (plan M5.23): a short form whose fields the page checks as the feedback
// Worker does (web/feedback/form.ts), then posts to /api/feedback, the Worker's route on
// jiro-ikusu.win, which mails it to the team's inbox. The page, season and run are hidden fields
// (owner, 2026-11-30) that start from the link that led here: the header bar's Feedback link carries them from the Challenge and
// Season pages (linkFeedback in src/page.ts), and the page falls back to the referring page of this
// site. Only production has the Worker: elsewhere the post fails, and the page says so.

import { type Feedback, HONEYPOT, parseFeedback } from "../../feedback/form";
import { element, pending } from "../page";

export const ENDPOINT = "/api/feedback";

type Field = keyof Feedback | typeof HONEYPOT;
const FIELDS: readonly Field[] = ["message", "contact", "page", "season", "run", HONEYPOT];

const input = (field: Field) => element<HTMLInputElement | HTMLTextAreaElement>(`feedback-${field}`);

/** The page the feedback is about: the `page` parameter, or else the referring page of this site. */
export function pageOf(params: URLSearchParams, referrer: string, origin: string): string {
  const named = params.get("page");
  if (named !== null) return named;
  if (referrer === "") return "";
  const from = new URL(referrer);
  return from.origin === origin ? from.pathname + from.search : "";
}

/** The error text of a response that is not the Worker's `{ ok: true }`. */
export function failureOf(status: number, body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return `the feedback service did not answer (HTTP ${status}): it runs on jiro-ikusu.win only`;
  }
  const error = (parsed as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error : `the feedback service answered HTTP ${status}`;
}

async function send(): Promise<void> {
  element("feedback-status").textContent = "";
  const fields = Object.fromEntries(FIELDS.map((field) => [field, input(field).value]));
  parseFeedback(fields);
  const response = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) });
  const body = await response.text();
  if (!response.ok) throw new Error(failureOf(response.status, body));
  input("message").value = "";
  element("feedback-status").textContent = "Sent. Thank you for your feedback.";
}

export function mount(): void {
  const params = new URLSearchParams(location.search);
  input("page").value = pageOf(params, document.referrer, location.origin);
  input("season").value = params.get("season") ?? "";
  input("run").value = params.get("run") ?? "";
  const button = element<HTMLButtonElement>("feedback-send");
  element<HTMLFormElement>("feedback-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void pending(button, send, "feedback-error");
  });
}
