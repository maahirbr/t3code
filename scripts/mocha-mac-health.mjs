#!/usr/bin/env node
// Fork-only (Mocha layer): writes ~/Code/mocha/state/mac-health.json for Mocha Home's Mac panel.
// Reads free disk on / and the exit status of every com.mocha.* launchd job, plus fail-soft
// Tailscale, battery and memory probes that are left out when absent. Zero dependencies.
// Usage: node scripts/mocha-mac-health.mjs [--dry-run] [--out <path>]
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const outIndex = args.indexOf("--out");
const out =
  outIndex === -1
    ? NodePath.join(NodeOS.homedir(), "Code/mocha/state/mac-health.json")
    : args[outIndex + 1];
if (!out) {
  console.error("--out needs a path");
  process.exit(2);
}

const GB = 1024 * 1024 * 1024;
const PROBE_TIMEOUT_MS = 3000;
const round1 = (value) => Math.round(value * 10) / 10;

/** `df -k /`: the last line's columns 2 and 4 are total and available 1K blocks. */
function readDisk() {
  const lines = NodeChildProcess.execFileSync("df", ["-k", "/"], { encoding: "utf8" })
    .trim()
    .split("\n");
  const columns = lines.at(-1).trim().split(/\s+/);
  const totalKb = Number(columns[1]);
  const availableKb = Number(columns[3]);
  if (!Number.isFinite(totalKb) || !Number.isFinite(availableKb)) {
    throw new Error(`Unexpected df output: ${lines.at(-1)}`);
  }
  return {
    diskFreeGb: round1((availableKb * 1024) / GB),
    diskTotalGb: round1((totalKb * 1024) / GB),
  };
}

/** `launchctl list` rows are `PID\tStatus\tLabel`; a PID means the job runs now. */
function readJobs() {
  const text = NodeChildProcess.execFileSync("launchctl", ["list"], { encoding: "utf8" });
  const jobs = [];
  for (const line of text.split("\n").slice(1)) {
    const [pid, status, label] = line.split("\t");
    if (!label?.startsWith("com.mocha.")) continue;
    const exitCode = Number(status);
    jobs.push({
      label,
      exitCode: Number.isFinite(exitCode) ? exitCode : 0,
      ...(pid !== "-" ? { running: true } : {}),
    });
  }
  return jobs.toSorted((a, b) => a.label.localeCompare(b.label));
}

/** Stdout of a probe, or null when the tool is missing, fails or times out. */
function probe(command, commandArgs) {
  return new Promise((resolve) => {
    NodeChildProcess.execFile(
      command,
      commandArgs,
      { encoding: "utf8", timeout: PROBE_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : stdout),
    );
  });
}

/** `tailscale status --json`: backend state, short version, online peers and health notes. */
function parseTailscale(text) {
  if (text === null) return null;
  try {
    const status = JSON.parse(text);
    if (typeof status.BackendState !== "string") return null;
    const peers = Object.values(status.Peer ?? {});
    const health = Array.isArray(status.Health)
      ? status.Health.filter((entry) => typeof entry === "string")
      : [];
    return {
      state: status.BackendState,
      ...(typeof status.Version === "string"
        ? { version: status.Version.replace(/-t.*$/, "") }
        : {}),
      onlinePeers: peers.filter((peer) => peer?.Online === true).length,
      totalPeers: peers.length,
      health,
      updateAvailable: health.some((entry) => /update|upgrade/i.test(entry)),
    };
  } catch {
    return null;
  }
}

/** `pmset -g batt`: `…\t87%; charging; …`. Desktops without a battery print no percentage. */
function parseBattery(text) {
  const match = text?.match(/(\d+)%;\s*([^;]+);/);
  if (!match) return null;
  const state = match[2].trim().toLowerCase();
  return {
    percent: Number(match[1]),
    charging: state === "charging" || state === "charged" || state === "finishing charge",
  };
}

/** `memory_pressure -Q`: `System-wide memory free percentage: 40%`. */
function parseMemoryFree(text) {
  const match = text?.match(/free percentage:\s*(\d+)%/i);
  return match ? Number(match[1]) : null;
}

const [tailscale, battery, memoryFreePercent] = await Promise.all([
  probe("tailscale", ["status", "--json"]).then(parseTailscale),
  probe("pmset", ["-g", "batt"]).then(parseBattery),
  probe("memory_pressure", ["-Q"]).then(parseMemoryFree),
]);

const report = {
  updatedAt: new Date().toISOString(),
  ...readDisk(),
  jobs: readJobs(),
  ...(tailscale ? { tailscale } : {}),
  ...(battery ? { battery } : {}),
  ...(memoryFreePercent !== null ? { memoryFreePercent } : {}),
};
const json = `${JSON.stringify(report, null, 2)}\n`;

if (dryRun) {
  process.stdout.write(json);
} else {
  // Write beside the target, then rename, so a reader never sees half a file.
  NodeFS.mkdirSync(NodePath.dirname(out), { recursive: true });
  const temporary = `${out}.${process.pid}.tmp`;
  NodeFS.writeFileSync(temporary, json);
  NodeFS.renameSync(temporary, out);
  console.log(`wrote ${out}`);
}
