// Keeps an operator's RPC URL, which embeds a provider key, out of everything this process prints
// (plan M5.27). ethers puts a failed request's URL into its error messages, and errors are printed
// whole, so the redaction sits on the output streams themselves, and on the uncaught error a
// script ends with, which Node would otherwise print past them.

const REPLACEMENTS = new Map();
let installed = false;

/** `text` with every secret registered by redactFromOutput replaced by its label. */
export function redacted(text) {
  let result = text;
  for (const [secret, label] of REPLACEMENTS) result = result.replaceAll(secret, label);
  return result;
}

function install() {
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    stream.write = (chunk, ...rest) => write(typeof chunk === "string" ? redacted(chunk) : redacted(Buffer.from(chunk).toString("utf8")), ...rest);
  }
  const fatal = (error) => {
    console.error(error);
    process.exit(1);
  };
  process.on("uncaughtException", fatal);
  process.on("unhandledRejection", fatal);
  installed = true;
}

/** From now on, this process prints `url` as `label`, and its key part as well wherever it appears alone. */
export function redactFromOutput(url, label) {
  if (!installed) install();
  REPLACEMENTS.set(url, `<${label}>`);
  const { username, password, pathname, search } = new URL(url);
  // The key alone: a query, a path or credentials an error may quote without the rest of the URL.
  for (const part of [`${pathname}${search}`, search, pathname, password, username]) {
    if (part.length >= 8) REPLACEMENTS.set(part, `<key of ${label}>`);
  }
}
