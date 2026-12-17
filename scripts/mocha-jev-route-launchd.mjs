#!/usr/bin/env node
// Fork-only (Mocha layer): the launchd job com.mocha.jev-route runs a copy of scripts/mocha-jev-route.mjs
// in ~/Library/Application Support, never the agent-editable checkout; re-run install after it changes.
// The plist holds no key or env: the helper reads the Keychain item "typesafe" itself.
// Usage: node scripts/mocha-jev-route-launchd.mjs install|uninstall|status [--helper|--node <abs>]
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const LABEL = "com.mocha.jev-route";
const PORT = 4387;
const LOG = NodePath.join(NodeOS.homedir(), "Library/Logs/mocha-jev-route.log");
const PLIST = NodePath.join(NodeOS.homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const INSTALL_DIR = NodePath.join(NodeOS.homedir(), "Library/Application Support/mocha/jev-route");
const INSTALLED_HELPER = NodePath.join(INSTALL_DIR, "mocha-jev-route.mjs");
const DOMAIN = `gui/${process.getuid()}`;

const [command, ...rest] = process.argv.slice(2);
function flag(name, fallback) {
  const index = rest.indexOf(name);
  if (index === -1) return fallback;
  const value = rest[index + 1];
  if (!value || !NodePath.isAbsolute(value)) {
    console.error(`${name} needs an absolute path`);
    process.exit(2);
  }
  return value;
}
const helper = flag(
  "--helper",
  NodePath.join(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "mocha-jev-route.mjs"),
);
const node = flag("--node", process.execPath);

function launchctl(...args) {
  return NodeChildProcess.spawnSync("launchctl", args, { encoding: "utf8" });
}
const loaded = () => launchctl("print", `${DOMAIN}/${LABEL}`).status === 0;

function escapeXml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function plist() {
  const string = (value) => `<string>${escapeXml(value)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(LABEL)}
  <key>ProgramArguments</key>
  <array>${string(node)}${string(INSTALLED_HELPER)}<string>--port</string><string>${PORT}</string></array>
  <key>WorkingDirectory</key>${string(INSTALL_DIR)}
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key>${string(LOG)}
  <key>StandardErrorPath</key>${string(LOG)}
</dict>
</plist>
`;
}

function bootout() {
  if (!loaded()) return;
  const result = launchctl("bootout", `${DOMAIN}/${LABEL}`);
  if (result.status !== 0) {
    console.error(`launchctl bootout failed: ${result.stderr.trim()}`);
    process.exit(1);
  }
  // bootout returns before the job is gone; bootstrapping too soon fails with "5: Input/output error".
  for (let tries = 0; loaded() && tries < 50; tries++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}

async function install() {
  for (const [name, path] of [
    ["helper", helper],
    ["node", node],
  ]) {
    if (!NodeFS.existsSync(path)) {
      console.error(`${name} not found: ${path}`);
      process.exit(1);
    }
  }
  const repo = NodePath.dirname(NodePath.dirname(helper));
  // A linked worktree has a .git file, not a folder. Install landed code from the main checkout.
  if (NodeFS.statSync(NodePath.join(repo, ".git"), { throwIfNoEntry: false })?.isFile()) {
    console.error(`refusing ${helper}: ${repo} is a linked git worktree. Use the main checkout.`);
    process.exit(1);
  }
  if (/[/.](nvm|fnm|volta|asdf|mise)\b/.test(node)) {
    console.warn(`warning: ${node} looks version-managed; a version switch can break the job.`);
  }
  const source = NodeFS.readFileSync(helper);
  NodeFS.mkdirSync(INSTALL_DIR, { recursive: true, mode: 0o700 });
  NodeFS.chmodSync(INSTALL_DIR, 0o700);
  const staged = `${INSTALLED_HELPER}.${process.pid}.tmp`;
  NodeFS.writeFileSync(staged, source, { mode: 0o600 });
  NodeFS.chmodSync(staged, 0o600);
  NodeFS.renameSync(staged, INSTALLED_HELPER);
  const sha256 = NodeCrypto.createHash("sha256").update(source).digest("hex");
  bootout();
  NodeFS.mkdirSync(NodePath.dirname(PLIST), { recursive: true });
  NodeFS.writeFileSync(PLIST, plist());
  const result = launchctl("bootstrap", DOMAIN, PLIST);
  if (result.status !== 0) {
    console.error(`launchctl bootstrap failed: ${result.stderr.trim()}`);
    process.exit(1);
  }
  console.log(
    `installed ${LABEL}: ${node} ${INSTALLED_HELPER}\ncopied from ${helper}\nsha256 ${sha256}\nplist ${PLIST}\nlog ${LOG}`,
  );
  const deadline = Date.now() + 5000;
  let answer = await probe();
  while (answer !== "HTTP 405" && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    answer = await probe();
  }
  if (answer !== "HTTP 405") {
    console.error(`FAILED: the helper did not answer within 5 s (${answer}). See ${LOG}.`);
    process.exit(1);
  }
  console.log(`helper answered on 127.0.0.1:${PORT}`);
}

function uninstall() {
  bootout();
  NodeFS.rmSync(PLIST, { force: true });
  NodeFS.rmSync(INSTALL_DIR, { recursive: true, force: true });
  console.log(`removed ${LABEL}, ${PLIST} and ${INSTALL_DIR}`);
}

/** GET /route from an allowed origin; a live helper answers 405. */
function probe() {
  return new Promise((resolve) => {
    const req = NodeHttp.request(
      {
        host: "127.0.0.1",
        port: PORT,
        path: "/route",
        method: "GET",
        headers: { Origin: "http://127.0.0.1:3773" },
        timeout: 2000,
      },
      (res) => {
        res.resume();
        resolve(`HTTP ${res.statusCode}`);
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (error) => resolve(`not listening (${error.message})`));
    req.end();
  });
}

async function status() {
  console.log(`plist: ${NodeFS.existsSync(PLIST) ? PLIST : "missing"}`);
  const result = launchctl("print", `${DOMAIN}/${LABEL}`);
  let running = false;
  if (result.status === 0) {
    const fields = result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^(state|pid|last exit code|runs) = /.test(line));
    running = fields.includes("state = running");
    console.log(`launchd: loaded, ${[...new Set(fields)].join(", ")}`);
  } else {
    console.log("launchd: not loaded");
  }
  const answer = await probe();
  console.log(
    `GET http://127.0.0.1:${PORT}/route: ${answer}${answer === "HTTP 405" ? " (ok)" : ""}`,
  );
  // A probe answer without a running job means something else (a hand-started helper) holds the port.
  if (answer !== "HTTP 405" || !running) process.exitCode = 1;
}

if (command === "install") await install();
else if (command === "uninstall") uninstall();
else if (command === "status") await status();
else {
  console.error(
    "usage: mocha-jev-route-launchd.mjs install|uninstall|status [--helper <path>] [--node <path>]",
  );
  process.exit(2);
}
