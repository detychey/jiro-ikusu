// The feedback Worker's request handler (plan M5.23): it takes a POST of the Feedback page from the
// site's own origin, at most a few per minute from one address, checks its fields, and mails them
// as plain text to the inbox in the FEEDBACK_TO secret. No header of the email carries what the
// sender wrote, and no answer names the inbox.

import { emailText, FeedbackError, parseFeedback } from "./form";

export const SENDER = "feedback@jiro-ikusu.win";
export const SUBJECT = "Jiro-ikusu feedback";
/** The largest body the handler reads: the form's fields at their limits, JSON-escaped, fit. */
export const MAX_BODY_BYTES = 32_768;

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface FeedbackEnv {
  /** The inbox, a secret the owner sets on the Worker; never in the repository. */
  FEEDBACK_TO?: string;
  /** The one origin whose pages may post, from wrangler.toml. */
  ALLOWED_ORIGIN: string;
  RATE_LIMIT: RateLimiter;
}

/** Sends the raw MIME message `raw` from `from` to `to`: the send_email binding, in the Worker. */
export type SendMail = (from: string, to: string, raw: string) => Promise<void>;

function answer(status: number, body: { ok: true } | { error: string }, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function base64Lines(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return (btoa(binary).match(/.{1,76}/g) ?? []).join("\r\n");
}

/** A plain-text message whose headers are all fixed but its date and id, the body in base64. */
export function mimeMessage(to: string, body: string, sentAt: Date, id: string): string {
  return [
    `From: Jiro-ikusu feedback <${SENDER}>`,
    `To: <${to}>`,
    `Subject: ${SUBJECT}`,
    `Date: ${sentAt.toUTCString()}`,
    `Message-ID: <${id}@jiro-ikusu.win>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(body),
    "",
  ].join("\r\n");
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^E_[A-Z_]+$/.test(code) ? code : "unknown error";
}

export async function handleFeedback(request: Request, env: FeedbackEnv, send: SendMail, now: Date): Promise<Response> {
  if (request.method !== "POST") return answer(405, { error: "send the feedback with POST" }, { Allow: "POST" });
  if (request.headers.get("Origin") !== env.ALLOWED_ORIGIN) return answer(403, { error: "feedback is taken only from the Feedback page" });
  if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) return answer(415, { error: "the feedback must be JSON" });
  const to = env.FEEDBACK_TO?.trim() ?? "";
  if (to === "") return answer(500, { error: "the feedback inbox is not configured on the server" });
  const address = request.headers.get("CF-Connecting-IP");
  if (address === null) return answer(400, { error: "the request has no client address" });
  if (!(await env.RATE_LIMIT.limit({ key: address })).success) return answer(429, { error: "too many messages from your address: wait a minute and send again" });

  const body = await request.text();
  if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) return answer(413, { error: "the feedback is too large" });
  let feedback;
  try {
    feedback = parseFeedback(JSON.parse(body));
  } catch (error) {
    if (error instanceof SyntaxError) return answer(400, { error: "the feedback is not valid JSON" });
    if (error instanceof FeedbackError) return answer(400, { error: error.message });
    throw error;
  }

  try {
    await send(SENDER, to, mimeMessage(to, emailText(feedback, now), now, crypto.randomUUID()));
  } catch (error) {
    // The owner reads this in the Worker's logs; the sender gets only the error's code.
    console.error("feedback: the email could not be sent", error);
    return answer(502, { error: `the email could not be sent (${errorCode(error)}): try again later, or open a GitHub issue` });
  }
  return answer(200, { ok: true });
}
