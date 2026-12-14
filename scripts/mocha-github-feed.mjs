#!/usr/bin/env node
// Writes the Mocha ambient glance GitHub feed (state/github-feed.json) from `gh api`.
// Usage: node scripts/mocha-github-feed.mjs [--dry-run] [--out <path>] [--hours <n>]
// Push colour comes from a `Co-Authored-By: Claude <Model>` trailer or a model name in the
// head commit message; pushes without one stay neutral.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
};

const DRY_RUN = flag("--dry-run");
const OUT = NodePath.resolve(
  option("--out", NodePath.join(NodeOS.homedir(), "Code/mocha/state/github-feed.json")),
);
const HOURS = Number(option("--hours", "24"));
const MAX_PUSHES = 10;
const MAX_RUNS_PER_REPO = 2;
const MODELS = ["fable", "opus", "sonnet", "neon"];

function gh(path) {
  const out = NodeChildProcess.execFileSync(
    "gh",
    ["api", "-H", "Accept: application/vnd.github+json", path],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  return JSON.parse(out);
}

function modelOf(message) {
  const text = String(message ?? "").toLowerCase();
  return MODELS.find((model) => text.includes(model));
}

function ciStatus(run) {
  if (run.status !== "completed") return "running";
  return run.conclusion === "success" || run.conclusion === "skipped" ? "passed" : "failed";
}

const since = Date.now() - HOURS * 3_600_000;
const login = gh("/user").login;
const events = gh(`/users/${login}/events?per_page=100`);

const pushes = events
  .filter((event) => event.type === "PushEvent" && Date.parse(event.created_at) >= since)
  .slice(0, MAX_PUSHES)
  .flatMap((event) => {
    const repo = event.repo.name;
    const { before, head } = event.payload;
    const branch = String(event.payload.ref ?? "").replace(/^refs\/heads\//, "");
    // The events API no longer lists a push's commits, so ask compare (or the head commit for a
    // new branch) for the count and messages.
    let messages = [];
    let count = 0;
    let url = `https://github.com/${repo}/commits/${branch}`;
    try {
      if (/^0+$/.test(String(before))) {
        messages = [gh(`/repos/${repo}/commits/${head}`).commit.message];
        count = 1;
      } else {
        const compare = gh(`/repos/${repo}/compare/${before}...${head}`);
        messages = compare.commits.map((commit) => commit.commit.message);
        count = compare.total_commits;
        url = compare.html_url;
      }
    } catch {
      return [];
    }
    if (count === 0) return [];
    const model = modelOf(messages.join("\n"));
    return [
      {
        id: String(event.id),
        repo,
        branch,
        commits: count,
        summary: String(messages.at(-1)).split("\n")[0],
        ...(model ? { model } : {}),
        ts: event.created_at,
        url,
      },
    ];
  });

const ci = [];
for (const repo of new Set(pushes.map((push) => push.repo))) {
  try {
    const { workflow_runs: runs = [] } = gh(
      `/repos/${repo}/actions/runs?actor=${login}&per_page=${MAX_RUNS_PER_REPO}`,
    );
    for (const run of runs) {
      ci.push({
        id: String(run.id),
        repo,
        workflow: run.name,
        status: ciStatus(run),
        ts: run.updated_at,
        url: run.html_url,
      });
    }
  } catch {
    // Repos without Actions (or without access) simply have no CI rows.
  }
}

const feed = { updatedAt: new Date().toISOString(), pushes, ci };
const json = `${JSON.stringify(feed, null, 2)}\n`;

if (DRY_RUN) {
  process.stdout.write(json);
} else {
  NodeFS.mkdirSync(NodePath.dirname(OUT), { recursive: true });
  const temp = `${OUT}.${process.pid}.tmp`;
  NodeFS.writeFileSync(temp, json);
  NodeFS.renameSync(temp, OUT);
  console.log(`Wrote ${pushes.length} pushes and ${ci.length} CI runs to ${OUT}`);
}
