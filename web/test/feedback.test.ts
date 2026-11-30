// The feedback form's checks and the feedback Worker's handler (plan M5.23), with the email
// binding and the rate limiter stubbed: what is refused, with which status, and that no answer
// and no header of the email carries the inbox or what the sender wrote.

import { describe, expect, it, vi } from "vitest";
import { emailText, FeedbackError, LIMITS, parseFeedback } from "../feedback/form";
import { type FeedbackEnv, handleFeedback, MAX_BODY_BYTES, mimeMessage, SENDER, type SendMail } from "../feedback/handler";
import { failureOf, pageOf } from "../src/pages/feedback";

const ORIGIN = "https://jiro-ikusu.win";
const INBOX = "inbox@example.test";
const NOW = new Date("2026-11-30T18:00:00Z");
const VALID = { message: "The boss went through my trail.", contact: "", page: "/challenge.html", season: "1", run: "7", website: "" };

function env(overrides: Partial<FeedbackEnv> = {}, allowed = true): FeedbackEnv {
  return { FEEDBACK_TO: INBOX, ALLOWED_ORIGIN: ORIGIN, RATE_LIMIT: { limit: async () => ({ success: allowed }) }, ...overrides };
}

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request("https://jiro-ikusu.win/api/feedback", {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9", ...headers },
    body,
  });
}

const sent = () => vi.fn<SendMail>(async () => undefined);

describe("parseFeedback", () => {
  it("keeps the fields of a valid submission, trimmed", () => {
    expect(parseFeedback({ ...VALID, message: "  hello  " })).toEqual({ message: "hello", contact: "", page: "/challenge.html", season: "1", run: "7" });
  });

  it("takes missing optional fields as empty", () => {
    expect(parseFeedback({ message: "hello" })).toEqual({ message: "hello", contact: "", page: "", season: "", run: "" });
  });

  it("keeps the message's newlines and tabs, CRLF made LF", () => {
    expect(parseFeedback({ message: "one\r\ntwo\tthree" }).message).toBe("one\ntwo\tthree");
  });

  it.each([
    ["a message that is not there", { message: "   " }, "write a message"],
    ["the honeypot filled in", { ...VALID, website: "https://spam.example" }, "the form was filled in by a bot"],
    ["an unknown field", { ...VALID, subject: "x" }, "unknown fields: subject"],
    ["a field that is not text", { ...VALID, run: 7 }, "run is not text"],
    ["a message over its limit", { message: "x".repeat(LIMITS.message + 1) }, `message is longer than ${LIMITS.message} characters`],
    ["a contact over its limit", { ...VALID, contact: "x".repeat(LIMITS.contact + 1) }, `contact is longer than ${LIMITS.contact} characters`],
    ["a newline in a single-line field, as in a header injection", { ...VALID, contact: "a@b.test\nBcc: c@d.test" }, "contact contains a control character"],
    ["a control character in the message", { message: "hello\u0007" }, "message contains a control character"],
    ["an HTML tag in the message", { message: 'see <a href="x">this</a>' }, "message contains HTML: write plain text"],
    ["an HTML comment in the page", { ...VALID, page: "<!-- x -->" }, "page contains HTML: write plain text"],
  ])("refuses %s", (_, input, message) => {
    expect(() => parseFeedback(input)).toThrow(new FeedbackError(message));
  });

  it("refuses a body that is not an object", () => {
    expect(() => parseFeedback(["hello"])).toThrow(new FeedbackError("the feedback is not a JSON object"));
  });

  it("takes a less-than sign that opens no tag", () => {
    expect(parseFeedback({ message: "claim < 50 % and lives <3" }).message).toBe("claim < 50 % and lives <3");
  });
});

describe("emailText", () => {
  it("lists the context, then the message, with (none) for an empty field", () => {
    expect(emailText(parseFeedback(VALID), NOW)).toBe(
      [
        "Feedback from jiro-ikusu.win, received 2026-11-30T18:00:00.000Z.",
        "",
        "Page: /challenge.html",
        "Season: 1",
        "Run: 7",
        "Contact: (none)",
        "",
        "The boss went through my trail.",
        "",
      ].join("\n"),
    );
  });
});

describe("mimeMessage", () => {
  it("carries the body in base64 under fixed headers", () => {
    const raw = mimeMessage(INBOX, "héllo", NOW, "id-1");
    const [headers, body] = raw.split("\r\n\r\n");
    expect(headers?.split("\r\n")).toEqual([
      `From: Jiro-ikusu feedback <${SENDER}>`,
      `To: <${INBOX}>`,
      "Subject: Jiro-ikusu feedback",
      "Date: Mon, 30 Nov 2026 18:00:00 GMT",
      "Message-ID: <id-1@jiro-ikusu.win>",
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: base64",
    ]);
    expect(Buffer.from(body ?? "", "base64").toString("utf8")).toBe("héllo");
  });

  it("wraps the base64 body at 76 characters", () => {
    const body = mimeMessage(INBOX, "x".repeat(400), NOW, "id-1").split("\r\n\r\n")[1] ?? "";
    expect(body.trimEnd().split("\r\n").every((line) => line.length <= 76)).toBe(true);
  });
});

describe("handleFeedback", () => {
  it("mails a valid submission from the sender to the inbox, and answers ok", async () => {
    const send = sent();
    const response = await handleFeedback(post(JSON.stringify(VALID)), env(), send, NOW);
    expect([response.status, await response.json()]).toEqual([200, { ok: true }]);
    expect(send.mock.calls.map(([from, to]) => [from, to])).toEqual([[SENDER, INBOX]]);
  });

  it("puts nothing the sender wrote in the email's headers", async () => {
    const send = sent();
    await handleFeedback(post(JSON.stringify({ ...VALID, contact: "Bcc: spam@example.test" })), env(), send, NOW);
    const raw = send.mock.calls[0]?.[2] ?? "";
    expect(raw.split("\r\n\r\n")[0]).not.toContain("spam@example.test");
  });

  it.each([
    ["a GET", new Request("https://jiro-ikusu.win/api/feedback"), env(), 405],
    ["another origin", post(JSON.stringify(VALID), { Origin: "https://evil.example" }), env(), 403],
    ["a form body", post("message=hi", { "Content-Type": "application/x-www-form-urlencoded" }), env(), 415],
    ["an unset inbox", post(JSON.stringify(VALID)), env({ FEEDBACK_TO: undefined }), 500],
    ["an address over its rate", post(JSON.stringify(VALID)), env({}, false), 429],
    ["a body over its size", post(JSON.stringify({ message: "x".repeat(MAX_BODY_BYTES) })), env(), 413],
    ["a body that is not JSON", post("{"), env(), 400],
    ["a submission the form refuses", post(JSON.stringify({ ...VALID, website: "x" })), env(), 400],
  ])("refuses %s without sending", async (_, request, environment, status) => {
    const send = sent();
    const response = await handleFeedback(request, environment, send, NOW);
    expect([response.status, send.mock.calls.length]).toEqual([status, 0]);
  });

  it("answers 502 with the binding's error code alone when the email fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing: SendMail = async () => {
      throw Object.assign(new Error(`recipient ${INBOX} is not allowed`), { code: "E_RECIPIENT_NOT_ALLOWED" });
    };
    const response = await handleFeedback(post(JSON.stringify(VALID)), env(), failing, NOW);
    const text = await response.text();
    expect([response.status, text.includes("E_RECIPIENT_NOT_ALLOWED"), text.includes(INBOX)]).toEqual([502, true, false]);
  });
});

describe("the Feedback page", () => {
  it("takes the page from its page parameter", () => {
    expect(pageOf(new URLSearchParams("page=/season.html"), "https://jiro-ikusu.win/about.html", ORIGIN)).toBe("/season.html");
  });

  it("falls back to the referring page of the site", () => {
    expect(pageOf(new URLSearchParams(), "https://jiro-ikusu.win/replay.html?run=3", ORIGIN)).toBe("/replay.html?run=3");
  });

  it("ignores a referrer from another site", () => {
    expect(pageOf(new URLSearchParams(), "https://elsewhere.example/", ORIGIN)).toBe("");
  });

  it("shows the Worker's error", () => {
    expect(failureOf(429, JSON.stringify({ error: "too many messages" }))).toBe("too many messages");
  });

  it("says where the service runs when the answer is not the Worker's", () => {
    expect(failureOf(405, "<html>Method Not Allowed</html>")).toBe("the feedback service did not answer (HTTP 405): it runs on jiro-ikusu.win only");
  });
});
