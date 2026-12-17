#!/usr/bin/env node
// Fork-only (Mocha layer): a 127.0.0.1 helper that holds the TypeSafe key (env, else Keychain item
// "typesafe"; never logged) and sends only a draft and thread titles to Jev for POST /route.
// Usage: node scripts/mocha-jev-route.mjs [--port 4387]. Env: MOCHA_JEV_ORIGINS (extra origins),
// MOCHA_JEV_USAGE_LOG ("" turns it off), MOCHA_JEV_API_URL (a fake API for tests).

// On the owner's Mac it runs as the launchd job com.mocha.jev-route (log ~/Library/Logs/mocha-jev-route.log):
// `node scripts/mocha-jev-route-launchd.mjs install|status|uninstall`; uninstall turns it off.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const args = process.argv.slice(2);
const portIndex = args.indexOf("--port");
const PORT = Number(portIndex === -1 ? "4387" : args[portIndex + 1]);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) {
  console.error("--port needs a number from 1024 to 65535");
  process.exit(2);
}

// Pinned, never an alias: the web client's thresholds are tuned on this one.
const MODEL = "jev-1.16.0";
const API_URL = process.env.MOCHA_JEV_API_URL || "https://api.typesafe.ai/v1/systemone";
const UPSTREAM_TIMEOUT_MS = 1800;
const BODY_LIMIT = 16 * 1024;
const PROMPT_LIMIT = 1000;
const TITLE_LIMIT = 200;
const MAX_THREADS = 6;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
// Ids only key a local map and never reach Jev, so any printable ASCII is safe.
const ID_PATTERN = /^[\x21-\x7e]{1,128}$/;
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
// Desktop app (production and dev) and the local `t3` web server on its default port.
const ORIGINS = new Set([
  "t3code://app",
  "t3code-dev://app",
  "http://localhost:3773",
  "http://127.0.0.1:3773",
  ...String(process.env.MOCHA_JEV_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
]);
const USAGE_LOG =
  process.env.MOCHA_JEV_USAGE_LOG ??
  NodePath.join(NodeOS.homedir(), "Code/mocha/state/jev-usage.jsonl");

let cachedKey = null;
function apiKey() {
  if (cachedKey) return cachedKey;
  if (process.env.TYPESAFE_API_KEY) {
    cachedKey = process.env.TYPESAFE_API_KEY;
    return cachedKey;
  }
  try {
    const out = NodeChildProcess.execFileSync(
      "security",
      ["find-generic-password", "-s", "typesafe", "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 },
    ).trim();
    cachedKey = out || null;
  } catch {
    cachedKey = null;
  }
  return cachedKey;
}

const hits = [];
function overRateLimit(now) {
  while (hits.length > 0 && now - hits[0] > RATE_WINDOW_MS) hits.shift();
  if (hits.length >= RATE_LIMIT) return true;
  hits.push(now);
  return false;
}

/** The request body, or a reason it is refused. Extra fields are dropped. */
function validate(body) {
  if (typeof body !== "object" || body === null) return { error: "body" };
  const { prompt, threads } = body;
  if (typeof prompt !== "string" || prompt.trim() === "" || prompt.length > PROMPT_LIMIT) {
    return { error: "prompt" };
  }
  if (!Array.isArray(threads) || threads.length === 0 || threads.length > MAX_THREADS) {
    return { error: "threads" };
  }
  const seen = new Set();
  const clean = [];
  for (const thread of threads) {
    if (typeof thread !== "object" || thread === null) return { error: "thread" };
    const { id, title } = thread;
    if (typeof id !== "string" || !ID_PATTERN.test(id) || seen.has(id)) return { error: "id" };
    if (typeof title !== "string" || title.length > TITLE_LIMIT) return { error: "title" };
    seen.add(id);
    // A client clip can split a surrogate pair; the upstream JSON must stay valid UTF-16.
    clean.push({ id, title: title.toWellFormed() });
  }
  return { value: { prompt: prompt.toWellFormed(), threads: clean } };
}

function usdPerMtok() {
  // docs.typesafe.ai/models, checked 17 Dec 2026: half price until 1 Jan 2027 UTC. Output is free.
  return Date.now() < Date.UTC(2027, 0, 1) ? 0.021 : 0.042;
}

function logUsage(row) {
  if (!USAGE_LOG) return;
  try {
    NodeFS.mkdirSync(NodePath.dirname(USAGE_LOG), { recursive: true });
    NodeFS.appendFileSync(USAGE_LOG, `${JSON.stringify(row)}\n`);
  } catch {
    // A usage row must never fail a route.
  }
}

/** One Choice question: each option is a thread, plus a new thread. Option keys map back to ids. */
async function askJev({ prompt, threads }) {
  const key = apiKey();
  if (!key) return { status: 503, body: { error: "no-key" } };
  const optionIds = new Map(threads.map((thread, index) => [`thread_${index + 1}`, thread.id]));
  const criteria = Object.fromEntries(
    threads.map((thread, index) => [
      `thread_${index + 1}`,
      `The conversation titled "${thread.title}".`,
    ]),
  );
  criteria.new_thread = "None of these: the message starts a topic no open conversation covers.";
  const started = Date.now();
  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        state: { new_message: prompt },
        questions: {
          route: {
            type: "choice",
            instructions:
              "Someone typed `new_message` into a chat app that keeps several open conversations. " +
              "Which open conversation does it continue? Pick a new conversation when it starts " +
              "a different topic.",
            criteria,
          },
        },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError";
    console.error(`jev: ${timedOut ? "timed out" : "unreachable"}`);
    return { status: timedOut ? 504 : 502, body: { error: timedOut ? "timeout" : "upstream" } };
  }
  if (response.status === 401 || response.status === 403) cachedKey = null;
  if (!response.ok) {
    console.error(`jev: HTTP ${response.status}`);
    return { status: 502, body: { error: "upstream" } };
  }
  let answer;
  let data;
  try {
    data = await response.json();
    answer = data?.answers?.route;
  } catch {
    answer = undefined;
  }
  const choice = answer?.choice;
  const p = answer?.probabilities?.[choice];
  const pick = choice === "new_thread" ? "new" : optionIds.get(choice);
  if (
    answer?.type !== "choice" ||
    pick === undefined ||
    typeof p !== "number" ||
    !(p >= 0 && p <= 1)
  ) {
    console.error("jev: answer outside the options");
    return { status: 502, body: { error: "answer" } };
  }
  const tokens = Number(data?.usage?.input_tokens) || 0;
  logUsage({
    ts: new Date().toISOString().replace(/\.\d+Z$/, "+00:00"),
    tool: "mocha-chat-route",
    model: String(data?.model ?? MODEL),
    requests: 1,
    input_tokens: tokens,
    usd: Math.round(tokens * usdPerMtok()) / 1e6,
    seconds: Math.round((Date.now() - started) / 100) / 10,
  });
  return { status: 200, body: { pick, p, model: String(data?.model ?? MODEL) } };
}

function send(res, status, body, origin) {
  const headers = { "Cache-Control": "no-store", Vary: "Origin" };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  if (body === null) {
    res.writeHead(status, headers).end();
    return;
  }
  headers["Content-Type"] = "application/json";
  res.writeHead(status, headers).end(JSON.stringify(body));
}

function handle(req, res) {
  // A rebinding page reaches 127.0.0.1 under its own host name; only these two are ours.
  if (!HOSTS.has(String(req.headers.host ?? ""))) return send(res, 421, { error: "host" });
  const isRoute = req.url === "/route";
  // The packaged desktop app strips Origin from its main-window requests
  // (apps/desktop/src/window/RemoteRequestHeaders.ts). A browser always sends Origin on a
  // cross-origin POST and its preflight, so a web page cannot omit it to pass as the app.
  const desktopWithoutOrigin =
    req.headers.origin === undefined &&
    isRoute &&
    (req.method === "POST" || req.method === "OPTIONS");
  const origin = desktopWithoutOrigin ? "t3code://app" : String(req.headers.origin ?? "");
  if (!ORIGINS.has(origin)) return send(res, 403, { error: "origin" });
  if (!isRoute) return send(res, 404, { error: "path" }, origin);
  if (req.method === "OPTIONS") {
    res
      .writeHead(204, {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Private-Network": "true",
        "Access-Control-Max-Age": "600",
        Vary: "Origin",
      })
      .end();
    return;
  }
  if (req.method !== "POST") return send(res, 405, { error: "method" }, origin);
  // JSON forces a CORS preflight, so a page cannot fire this as a simple cross-site request.
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) {
    return send(res, 415, { error: "type" }, origin);
  }
  if (overRateLimit(Date.now())) return send(res, 429, { error: "rate" }, origin);

  let size = 0;
  const chunks = [];
  req.on("error", () => {});
  req.on(
    "data",
    guard(res, (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        send(res, 413, { error: "size" }, origin);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    }),
  );
  req.on(
    "end",
    guard(res, () => {
      if (res.headersSent) return;
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return send(res, 400, { error: "json" }, origin);
      }
      const checked = validate(parsed);
      if (checked.error) return send(res, 400, { error: checked.error }, origin);
      askJev(checked.value).then(
        guard(res, (result) => send(res, result.status, result.body, origin)),
        guard(res, () => send(res, 500, { error: "internal" }, origin)),
      );
    }),
  );
}

/** Runs `fn`, and answers 500 instead of letting a thrown error end the process. */
function guard(res, fn) {
  return (...callArgs) => {
    try {
      fn(...callArgs);
    } catch {
      console.error("mocha-jev-route: request failed");
      try {
        if (!res.headersSent) send(res, 500, { error: "internal" });
        else res.destroy();
      } catch {}
    }
  };
}

const server = NodeHttp.createServer(
  // Slow or stalled clients are cut off after 5 s; the check runs every second.
  { requestTimeout: 5000, headersTimeout: 5000, connectionsCheckingInterval: 1000 },
  (req, res) => guard(res, handle)(req, res),
);
server.on("clientError", (_error, socket) => socket.destroy());

const startupKey = apiKey();
server.listen(PORT, "127.0.0.1", () => {
  const source = process.env.TYPESAFE_API_KEY ? "env" : "Keychain item 'typesafe'";
  const state = startupKey ? "found" : "missing, answering 503";
  console.error(
    `mocha-jev-route: http://127.0.0.1:${PORT}/route, ${MODEL}, key from ${source}: ${state}`,
  );
});
