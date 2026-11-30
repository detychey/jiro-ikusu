// The feedback form's fields and their checks (plan M5.23), shared by the Feedback page, which
// checks them before it sends, and the feedback Worker, which checks them again and mails them.
// Everything is plain text: a single-line field takes no control character, the message takes
// none but newlines and tabs, and neither takes HTML.

/** The longest each field may be, in UTF-16 code units. */
export const LIMITS = { message: 4000, contact: 200, page: 200, season: 40, run: 40 } as const;

/** The honeypot: a field hidden from people, which only a bot fills. */
export const HONEYPOT = "website";

const FIELDS: readonly string[] = [...Object.keys(LIMITS), HONEYPOT];

export interface Feedback {
  message: string;
  contact: string;
  page: string;
  season: string;
  run: string;
}

/** A submission that the form refuses, with a message meant for the person who sent it. */
export class FeedbackError extends Error {}

const SINGLE_LINE_FORBIDDEN = /[\p{Cc}\u2028\u2029]/u;
const MESSAGE_FORBIDDEN = /[^\P{Cc}\t\n]|[\u2028\u2029]/u;
const HTML = /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>|<!--|<!doctype/i;

function text(fields: Record<string, unknown>, name: keyof Feedback | typeof HONEYPOT): string {
  const value = fields[name] ?? "";
  if (typeof value !== "string") throw new FeedbackError(`${name} is not text`);
  return value.trim();
}

function checked(value: string, name: keyof Feedback, forbidden: RegExp): string {
  if (value.length > LIMITS[name]) throw new FeedbackError(`${name} is longer than ${LIMITS[name]} characters`);
  if (forbidden.test(value)) throw new FeedbackError(`${name} contains a control character`);
  if (HTML.test(value)) throw new FeedbackError(`${name} contains HTML: write plain text`);
  return value;
}

/** The feedback in `input`, a parsed JSON body, or a FeedbackError that says what is wrong. */
export function parseFeedback(input: unknown): Feedback {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new FeedbackError("the feedback is not a JSON object");
  const fields = input as Record<string, unknown>;
  const unknown = Object.keys(fields).filter((name) => !FIELDS.includes(name));
  if (unknown.length > 0) throw new FeedbackError(`unknown fields: ${unknown.join(", ")}`);
  if (text(fields, HONEYPOT) !== "") throw new FeedbackError("the form was filled in by a bot");
  const message = checked(text(fields, "message").replace(/\r\n?/g, "\n"), "message", MESSAGE_FORBIDDEN);
  if (message === "") throw new FeedbackError("write a message");
  const line = (name: Exclude<keyof Feedback, "message">) => checked(text(fields, name), name, SINGLE_LINE_FORBIDDEN);
  return { message, contact: line("contact"), page: line("page"), season: line("season"), run: line("run") };
}

/** The plain-text body of the email that carries `feedback`, received at `receivedAt`. */
export function emailText(feedback: Feedback, receivedAt: Date): string {
  const or = (value: string) => (value === "" ? "(none)" : value);
  return [
    `Feedback from jiro-ikusu.win, received ${receivedAt.toISOString()}.`,
    "",
    `Page: ${or(feedback.page)}`,
    `Season: ${or(feedback.season)}`,
    `Run: ${or(feedback.run)}`,
    `Contact: ${or(feedback.contact)}`,
    "",
    feedback.message,
    "",
  ].join("\n");
}
