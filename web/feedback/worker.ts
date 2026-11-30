// The feedback Worker (plan M5.23), on the route jiro-ikusu.win/api/feedback: wrangler.toml binds
// EMAIL, Email Routing's send_email, which on the Workers Free plan sends only to the account's
// verified destination addresses, and RATE_LIMIT; the owner sets FEEDBACK_TO.

import { EmailMessage } from "cloudflare:email";
import { type FeedbackEnv, handleFeedback } from "./handler";

interface Env extends FeedbackEnv {
  EMAIL: { send(message: EmailMessage): Promise<unknown> };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleFeedback(request, env, async (from, to, raw) => void (await env.EMAIL.send(new EmailMessage(from, to, raw))), new Date());
  },
};
