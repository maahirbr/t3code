#!/usr/bin/env node
// Installs the Mocha web client as a T3 Code custom frontend, or packs it as a release tarball.
// Usage: node scripts/mocha-build.cjs [--source DIR] [--out DIR] [--tarball FILE.tar.gz]
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const flags = {};
for (let i = 2; i < process.argv.length; i++) {
  const [key, inline] = process.argv[i].split("=", 2);
  if (key === "--allow-stale") {
    flags["allow-stale"] = true;
    continue;
  }
  const value = inline ?? process.argv[++i];
  if (!["--source", "--out", "--tarball"].includes(key) || !value) {
    console.error(
      "Usage: node scripts/mocha-build.cjs [--source DIR] [--out DIR] [--tarball FILE.tar.gz] [--allow-stale]",
    );
    process.exit(2);
  }
  flags[key.slice(2)] = value;
}
const home = (p) => path.resolve(p.replace(/^~(?=\/|$)/, os.homedir()));
const source = home(flags.source ?? path.join(__dirname, "../apps/web/dist"));
const target = home(flags.out ?? "~/.t3/frontends/mocha");
const marker = ".mocha-build";

if (!fs.existsSync(path.join(source, "index.html"))) {
  console.error(`No web build at ${source}.\nRun (cd apps/web && vp build) first.`);
  process.exit(1);
}

// A build older than the last web or package commit would ship old code under a new commit label.
function refuseStaleBuild(dist) {
  if (flags["allow-stale"]) return;
  const repo = path.join(__dirname, "..");
  if (path.resolve(dist) !== path.join(repo, "apps/web/dist")) return;
  const { execFileSync } = require("node:child_process");
  const committed = Number(
    execFileSync("git", ["-C", repo, "log", "-1", "--format=%ct", "--", "apps/web", "packages"], {
      encoding: "utf8",
    }).trim(),
  );
  const built = fs.statSync(path.join(dist, "index.html")).mtimeMs / 1000;
  if (built < committed) {
    console.error(
      "The web build is older than the last commit to apps/web or packages.\n" +
        "Run (cd apps/web && vp build) first, or pass --allow-stale.",
    );
    process.exit(1);
  }
}
refuseStaleBuild(source);
const unknownTarget =
  fs.existsSync(target) &&
  fs.readdirSync(target).length > 0 &&
  !fs.existsSync(path.join(target, marker));
if (!flags.tarball && unknownTarget) {
  console.error(`Refusing to replace ${target}: it was not made by this script.`);
  process.exit(1);
}

// Source maps are most of the web build and the desktop app does not need them.
function copyAssets(from, to) {
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name);
    const dst = path.join(to, name);
    if (fs.statSync(src).isDirectory()) {
      fs.mkdirSync(dst);
      copyAssets(src, dst);
    } else if (!name.endsWith(".map")) {
      fs.copyFileSync(src, dst);
    }
  }
}

let commit = "unknown";
try {
  commit = execFileSync("git", ["-C", __dirname, "rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
} catch {}
const revision = Date.now().toString(36);

const root = flags.tarball ? os.tmpdir() : path.dirname(target);
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
const stage = fs.mkdtempSync(path.join(root, ".mocha-build-"));
try {
  copyAssets(source, stage);
  fs.writeFileSync(path.join(stage, marker), `${commit} ${revision}\n`);

  if (flags.tarball) {
    const tarball = home(flags.tarball);
    fs.mkdirSync(path.dirname(tarball), { recursive: true });
    execFileSync("tar", ["-czf", tarball, "-C", stage, "."], { stdio: "inherit" });
    console.log(`Mocha (${commit}) packed\n${tarball}\n`);
    console.log(
      "Install: mkdir -p ~/.t3/frontends/mocha && tar -xzf <file> -C ~/.t3/frontends/mocha",
    );
  } else {
    // Publish only the finished build: T3 Code watches the selected folder for changes.
    const previous = stage + "-previous";
    if (fs.existsSync(target)) fs.renameSync(target, previous);
    try {
      fs.renameSync(stage, target);
    } catch (error) {
      if (fs.existsSync(previous)) fs.renameSync(previous, target);
      throw error;
    }
    if (fs.existsSync(previous)) fs.rmSync(previous, { recursive: true });
    console.log(`Mocha (${commit}) installed\n${target}\n`);
  }
  console.log(
    `Open T3 Code -> View -> Use Custom Frontend -> ${flags.tarball ? "~/.t3/frontends/mocha" : target}`,
  );
} finally {
  if (fs.existsSync(stage)) fs.rmSync(stage, { recursive: true });
}
