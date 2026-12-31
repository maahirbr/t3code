#!/usr/bin/env node
// Builds one custom frontend with Fleet on top of this fork's web client.
// Fleet's own build.cjs only reads the signed app's bundled client, so this
// mirrors its steps over `vp build` output and reuses Fleet's bridge.cjs as-is.
// Fleet's source folder is only read: its updater refuses local changes.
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
  if (!["--source", "--out", "--fleet"].includes(key)) {
    console.error(
      "Usage: node scripts/mocha-fleet-build.cjs [--source DIR] [--out DIR] [--fleet DIR] [--allow-stale]",
    );
    process.exit(2);
  }
  flags[key.slice(2)] = inline ?? process.argv[++i];
}
const home = (p) => path.resolve(p.replace(/^~(?=\/|$)/, os.homedir()));
const source = home(
  flags.source ?? process.env.MOCHA_FLEET_SOURCE ?? path.join(__dirname, "../apps/web/dist"),
);
const target = home(flags.out ?? process.env.MOCHA_FLEET_OUT ?? "~/.t3/frontends/mocha-fleet");
const fleet = home(flags.fleet ?? process.env.FLEET_SRC ?? "~/.t3/frontend-src/fleet");
const marker = ".mocha-fleet-build";
const lookTheme = path.join(__dirname, "../apps/web/src/mocha/mochaFleetLook.css");

// The target may not exist yet, so this follows links and letter case as far as the path does exist.
function realPath(p) {
  return fs.existsSync(p)
    ? fs.realpathSync.native(p)
    : path.join(realPath(path.dirname(p)), path.basename(p));
}
const realTarget = realPath(target);
const realFleet = realPath(fleet);
if (realTarget === realPath(home("~/.t3/frontends/t3-fleet")))
  throw Error("Refusing to write Fleet's own folder");
if (realTarget.startsWith(realFleet + path.sep) || realTarget === realFleet)
  throw Error("Refusing to write inside Fleet's source");
if (!fs.existsSync(path.join(fleet, "fleet.js"))) throw Error("Fleet's source is not in " + fleet);
if (!fs.existsSync(path.join(fleet, "ink.js")))
  throw Error("Fleet 1.6 or newer is needed, found an older one in " + fleet);
// Fleet's own build.cjs reads its version from the same line.
const installer = path.join(fleet, "install.sh");
const fleetVersion =
  (fs.existsSync(installer) &&
    fs.readFileSync(installer, "utf8").match(/^version=\$\{FLEET_VERSION:-(v[\w.-]+)\}$/m)?.[1]) ||
  "unknown";
if (!fleetVersion.startsWith("v1.6."))
  console.warn(
    `Mocha's look is made for Fleet 1.6, this is ${fleetVersion}. Check how it renders.`,
  );
const html = fs.readFileSync(path.join(source, "index.html"), "utf8");
if (!html.includes("</head>") || !html.includes('id="root"'))
  throw Error("Unexpected client layout in " + source);

// A build older than the last web or package commit would ship old code under a new commit label.
function refuseStaleBuild(dist) {
  if (flags["allow-stale"]) return;
  const repo = path.join(__dirname, "..");
  if (path.resolve(dist) !== path.join(repo, "apps/web/dist")) return;
  const { execFileSync } = require("node:child_process");
  // This script reads the look from source, so the web build never holds it.
  const sources = ["apps/web", "packages", ":(exclude)apps/web/src/mocha/mochaFleetLook.css"];
  const committed = Number(
    execFileSync("git", ["-C", repo, "log", "-1", "--format=%ct", "--", ...sources], {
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
if (fs.existsSync(target) && !fs.existsSync(path.join(target, marker))) {
  throw Error("Refusing to replace an unknown folder at " + target);
}

// Source maps are about 250 MB of the web build and the desktop app does not need them.
function copyAssets(from, to) {
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name);
    const dst = path.join(to, name);
    if (fs.statSync(src).isDirectory()) {
      fs.mkdirSync(dst);
      copyAssets(src, dst);
    } else if (src !== path.join(source, "index.html") && !name.endsWith(".map")) {
      fs.copyFileSync(src, dst);
    }
  }
}

// Fleet draws wires and far-out cards on a canvas, where the look's CSS cannot reach. This gives its
// fixed colours the look's roles while the Mocha look is on.
function mochaCanvas(code) {
  const edits = [
    [
      'const fg = (c) => (light ? toLight(c, "fg") : c)',
      'const fg = (c) => mochaPaint(c) ?? (light ? toLight(c, "fg") : c)',
    ],
    [
      'bg = (c) => (light ? toLight(c, "bg") : c)',
      'bg = (c) => mochaPaint(c) ?? (light ? toLight(c, "bg") : c)',
    ],
    [
      'const tone = fg(remote ? "#ff9c6e" : tones[p.color]);',
      'const tone = mochaPaint(remote ? "remote" : p.active ? "live" : "wire") ?? fg(remote ? "#ff9c6e" : tones[p.color]);',
    ],
    [
      "const tone = tones[n.color] || tones[0];",
      "const tone = mochaPaint(tones[n.color] || tones[0]) ?? (tones[n.color] || tones[0]);",
    ],
    [
      'ctx.fillStyle = look.state === "Failed" ? "#ff8284" : "#6fd39c";',
      'ctx.fillStyle = mochaPaint(look.state === "Failed" ? "#ff8284" : "#6fd39c") ?? (look.state === "Failed" ? "#ff8284" : "#6fd39c");',
    ],
    [
      'ctx.strokeStyle = look.state === "Failed" ? "#2a0f10" : "#0f1a14";',
      'ctx.strokeStyle = mochaPaint("ink") ?? (look.state === "Failed" ? "#2a0f10" : "#0f1a14");',
    ],
    [
      "ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 16);",
      'ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, mochaPaint("ink") ? 4 : 16);',
    ],
  ];
  const missing = edits.find(([from]) => code.split(from).length !== 2);
  if (missing) {
    console.warn("Fleet's canvas changed, so it keeps stock colours: " + missing[0]);
    return code;
  }
  for (const [from, to] of edits) code = code.replace(from, () => to);
  return `${code}
const mochaRoles = {
  wire: "--muted", live: "--mocha-live", remote: "--mocha-remote", ink: "--mocha-ink",
  "#8fb6ff": "--mocha-news", "#c0a3ff": "--mocha-remote", "#62deba": "--fleet-tone-2", "#f7b478": "--fg",
  "#ff9974": "--mocha-live", "#8fb8ff": "--mocha-attention", "#f4ce79": "--mocha-attention",
  "#ff8284": "--mocha-danger", "#8dceaa": "--fg", "#a2a5a1": "--faint", "#6fd39c": "--mocha-news",
  "#ff915549": "--mocha-live 45%", "#8fb8ffa0": "--mocha-attention 45%", "#ffd35b60": "--mocha-attention 45%",
  "#f5757560": "--mocha-danger 50%", "#ffffff20": "--edge-line",
  "#ff8284aa": "--mocha-danger 60%", "#6fd39c90": "--mocha-news 55%",
  "#1f2736": "--panel", "#212221": "--panel", "#242524": "--panel", "#161716": "--bg",
  "#f4f4ef": "--fg", "#c9cac5": "--muted", "#a6a6a1": "--muted", "#acafa9": "--muted",
  "#abaeaa": "--muted", "#b6b8b5": "--muted", "#aaaaaa": "--muted", "#ffffff10": "--line",
};
let mochaLook = "", mochaPainted = {};
function mochaPaint(colour) {
  const root = document.documentElement;
  if (root.dataset.mochaLook !== "mocha" || !mochaRoles[colour]) return null;
  const look = [root.className, root.dataset.mochaSkin, root.dataset.themeId].join("|");
  if (look !== mochaLook) (mochaLook = look), (mochaPainted = {});
  return (mochaPainted[colour] ??= (() => {
    const [role, share] = mochaRoles[colour].split(" ");
    const value = getComputedStyle(document.getElementById("t3-fleet")).getPropertyValue(role).trim();
    return share && value ? \`color-mix(in srgb, \${value} \${share}, transparent)\` : value || null;
  })());
}
`;
}

// 0.1.18 moved the device registry out of main into a chunk it shares with the device stream. Fleet
// reads the registry, the access renewal and the scratch action from one module, so this writes a
// module under the name Fleet looks for that re-exports all three. The comments are the call shapes
// Fleet's bridge matches.
function bindSharedDevices(assets, mainChunk, devicePath) {
  const registry =
    /let [\w$]+=([\w$]+)\.state\(\{environmentId:[\w$]+,input:\{\}\}\);return [\w$]+\.getNodes\(\)\.has/;
  const names = fs.readdirSync(assets).filter((name) => name.endsWith(".js"));
  if (names.some((name) => name.startsWith("ServerUpdateAction-"))) return;
  const read = (name) => fs.readFileSync(path.join(assets, name), "utf8");
  const main = read(mainChunk);
  if (registry.test(main)) return;
  const shared = names.find((name) => registry.test(read(name)));
  if (!shared) throw Error("T3 device registry not found");
  const exportOf = (code, local) => {
    const block = code.slice(code.lastIndexOf("export{"));
    return block.match(new RegExp(`[,{]${local.replaceAll("$", "\\$")} as ([\\w$]+)[,}]`))?.[1];
  };
  const sharedCode = read(shared);
  const devices = exportOf(sharedCode, sharedCode.match(registry)[1]);
  const device = fs.readFileSync(devicePath, "utf8");
  const renew = device.match(/return\(\)=>([\w$]+)\([\w$]+\.environmentId,[\w$]+\.hostId\)/)?.[1];
  const access =
    renew &&
    device
      .match(new RegExp(`import\\{([^}]*)\\}from"\\./${shared.replaceAll(".", "\\.")}"`))?.[1]
      .split(",")
      .map((pair) => pair.split(" as "))
      .find(([exported, local = exported]) => local === renew)?.[0];
  if (!devices || !access) throw Error("T3 device bindings changed");
  const scratch = /[,{][\w$]+ as mochaScratch[,}]/.test(main);
  fs.writeFileSync(
    path.join(assets, "ServerUpdateAction-mocha.js"),
    `/*let a=mochaDevices.state({environmentId:e,input:{}});return r.getNodes().has*/
${scratch ? "/*function mochaScratch(registry startScratchThread:async*/\n" : ""}import{${devices} as mochaDevices,${access} as mochaAccess}from"./${shared}";
${scratch ? `import{mochaScratch}from"./${mainChunk}";\n` : ""}export{mochaDevices as mochaDevices,mochaAccess as mochaAccess${scratch ? ",mochaScratch as mochaScratch" : ""}};
`,
  );
  fs.writeFileSync(
    devicePath,
    `/*{mochaAccess as mochaAccess} renewAccess:()=>mochaAccess(e.environmentId,e.hostId)*/\n${device}`,
  );
}

const root = path.dirname(target);
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
const stage = fs.mkdtempSync(path.join(root, ".mocha-fleet-"));
const previous = stage + "-previous";
try {
  copyAssets(source, stage);
  const revision = Date.now().toString(36);
  const assets = path.join(stage, "assets");
  const chunks = fs.readdirSync(assets);
  const mainChunk = chunks.find((name) => /^main-[\w-]+\.js$/.test(name));
  // Since 0.1.17 the bundler can fold ServerUpdateAction into main.
  if (!chunks.some((name) => /^ServerUpdateAction-.*\.js$/.test(name))) {
    const staged = path.join(assets, mainChunk);
    let code = fs.readFileSync(staged, "utf8");
    // Main does not export the scratch project action, and Fleet drops the feature without it.
    const scratch = code
      .slice(code.lastIndexOf("function ", code.indexOf("startScratchThread:async")))
      .match(/^function ([\w$]+)\(/)?.[1];
    const exportAt = code.lastIndexOf("export{") + "export{".length;
    if (scratch)
      code = `${code.slice(0, exportAt)}${scratch} as mochaScratch,${code.slice(exportAt)}`;
    fs.writeFileSync(staged, code);
  }
  // The chat loads with the first thread, so the bundler names its chunk after the thread route.
  // Fleet looks for `ChatView`.
  const threadChunk = chunks.find((name) => /^ThreadRouteView-[\w-]+\.js$/.test(name));
  if (threadChunk && !chunks.some((name) => /^ChatView-[\w-]+\.js$/.test(name))) {
    const chatChunk = threadChunk.replace("ThreadRouteView", "ChatView");
    fs.renameSync(path.join(assets, threadChunk), path.join(assets, chatChunk));
    for (const name of fs.readdirSync(assets).filter((file) => file.endsWith(".js"))) {
      const code = fs.readFileSync(path.join(assets, name), "utf8");
      if (code.includes(threadChunk))
        fs.writeFileSync(path.join(assets, name), code.replaceAll(threadChunk, chatChunk));
    }
  }
  // 0.1.18 put a `div` between T3's embedded side chat and its contexts. The comment is the call
  // shape Fleet's bridge looks for, with this build's names in it.
  const chatPath = path.join(
    assets,
    fs.readdirSync(assets).find((name) => /^ChatView-[\w-]+\.js$/.test(name)),
  );
  const chatCode = fs.readFileSync(chatPath, "utf8");
  const wrapped = chatCode.match(
    /(\([\w$]+,\{value:!0,children:\(0,[\w$]+\.jsx\)\([\w$]+,\{value:null,children:)\(0,[\w$]+\.jsx\)\(`div`,\{ref:[\w$]+,className:`contents`,children:(\(0,[\w$]+\.jsx\)\([\w$]+,\{environmentId:[\w$]+\.environmentId,threadId:[\w$]+,routeKind:`server`,embedded:)/,
  );
  if (wrapped) fs.writeFileSync(chatPath, `/*${wrapped[1]}${wrapped[2]}*/\n${chatCode}`);
  // Since 0.1.17 a device stream needs a `resolve` for its messages, which Fleet does not pass.
  // The comment is the call shape Fleet's bridge looks for, so it binds this wrapper instead.
  const devicePath = path.join(
    assets,
    chunks.find((name) => /^DeviceStreamView-[\w-]+\.js$/.test(name)),
  );
  const deviceCode = fs.readFileSync(devicePath, "utf8");
  const streamAtom = deviceCode.match(
    /([\w$]+)\(\{resolve:[\w$]+,environmentId:[\w$]+\.environmentId,hostId:/,
  )?.[1];
  if (streamAtom) {
    fs.writeFileSync(
      devicePath,
      `/*mochaStream({environmentId:e.environmentId,hostId:e.hostId,platform:e.platform,deviceId:e.deviceId,access:*/
const mochaText = (m) => typeof m === "string" ? m : Array.isArray(m) ? m.map(mochaText).join("") : mochaText(m?.$_tree ?? "");
const mochaStream = (key) => ${streamAtom}({ resolve: mochaText, ...key });
${deviceCode}`,
    );
  }
  bindSharedDevices(assets, mainChunk, devicePath);
  // No version is passed on purpose: it turns on Fleet's GitHub update check and its button, which
  // installs stock Fleet instead of this build.
  const { chatFiles, importMap, entry, revisedEntry, revisedMain } = require(
    path.join(fleet, "bridge.cjs"),
  )(stage, revision, html);
  // Fleet's bridge.cjs looks for `local as export` anywhere in its shared chunk, so an inner
  // `import{local as cssVar}` before the bottom `export{...}` can hijack `detail` or `terminal`.
  const mainPath = path.join(stage, "assets", revisedMain);
  const mainCode = fs.readFileSync(mainPath, "utf8");
  const tailStart = mainCode.lastIndexOf('Promise.all([import("/board-');
  if (tailStart < 0) throw Error(`Missing Fleet bootstrapper in ${revisedMain}`);
  let tail = mainCode.slice(tailStart);
  const chunkMatch = tail.match(/import\("\/board-[^"]+"\), import\("\.\/([\w-]+\.js)"\)/);
  if (!chunkMatch) throw Error(`Missing Fleet shared chunk in ${revisedMain}`);
  {
    const depsCode = fs.readFileSync(path.join(stage, "assets", chunkMatch[1]), "utf8");
    const exportAt = depsCode.lastIndexOf("export{");
    if (exportAt < 0) throw Error(`Missing export block in ${chunkMatch[1]}`);
    const exportBlock = depsCode.slice(exportAt);
    const escapeRx = (value) => value.replaceAll("$", "\\$");
    const findExport = (local) => {
      const esc = escapeRx(local);
      return (
        exportBlock.match(new RegExp(`[,{]${esc}\\s+as\\s+([\\w$]+)[,}]`))?.[1] ??
        (new RegExp(`[,{]${esc}[,}]`).test(exportBlock) ? local : null)
      );
    };
    const detailLocal = depsCode.match(
      /([\w$]+)\.quietThreadAtom\([\w$]+\)\)\?\.projection\.subagents/,
    )?.[1];
    if (detailLocal) {
      const detailExport = findExport(detailLocal);
      if (!detailExport) throw Error(`Missing Fleet detail export for ${detailLocal}`);
      tail = tail.replace(/detail:\s*deps\.[\w$]+/, `detail: deps.${detailExport}`);
    }
    const termMarker = depsCode.indexOf("environment-data:terminal:observe");
    const terminalFactory =
      termMarker < 0
        ? null
        : [...depsCode.slice(0, termMarker).matchAll(/function ([\w$]+)\([\w$]+\)\{/g)].at(-1)?.[1];
    const localTerminal =
      terminalFactory &&
      depsCode.match(new RegExp(`[, ]([\\w$]+)=${escapeRx(terminalFactory)}\\([\\w$]+\\),`))?.[1];
    const terminalExport = localTerminal ? findExport(localTerminal) : null;
    if (terminalExport && /terminal:\s*deps\.[\w$]+/.test(tail)) {
      tail = tail.replace(/terminal:\s*deps\.[\w$]+/, `terminal: deps.${terminalExport}`);
    }
    for (const [, alias] of tail.matchAll(/\bdeps\.([\w$]+)/g)) {
      if (!new RegExp(`[,{](?:[\\w$]+\\s+as\\s+)?${escapeRx(alias)}[,}]`).test(exportBlock)) {
        throw Error(`Fleet binding deps.${alias} is missing from ${chunkMatch[1]} export block`);
      }
    }
    fs.writeFileSync(mainPath, mainCode.slice(0, tailStart) + tail);
  }
  // Same module list and import check as Fleet's build.cjs.
  const modules = [
    "inlineChat",
    "drawing",
    "ink",
    "inkstore",
    "freehand",
    "rough",
    "graph",
    "canvas",
    "panels",
    "resources",
    "usage",
    "screens",
    "shell",
    "update",
    "lod",
    "theme",
    "worktree",
  ];
  for (const id of ["fleet", ...modules]) {
    const code = fs.readFileSync(path.join(fleet, id + ".js"), "utf8");
    for (const [, dep] of code.matchAll(/from "\.\/([\w-]+)\.js"/g))
      if (!modules.includes(dep))
        throw Error(id + ".js imports ./" + dep + ".js, which this build omits");
  }
  const hasLookTheme = fs.existsSync(lookTheme);
  const local = new RegExp('"\\./(' + modules.join("|") + ')\\.js"', "g");
  for (const [file, name] of [
    ["fleet.js", "board-" + revision + ".js"],
    ["fleet.css", "board-" + revision + ".css"],
    ...modules.map((id) => [id + ".js", id + "-" + revision + ".js"]),
  ]) {
    const source = fs.readFileSync(path.join(fleet, file), "utf8");
    const content = file === "lod.js" && hasLookTheme ? mochaCanvas(source) : source;
    fs.writeFileSync(path.join(stage, name), content.replace(local, '"./$1-' + revision + '.js"'));
  }
  // The handwritten font for labels in drawings.
  fs.mkdirSync(path.join(stage, "fonts"), { recursive: true });
  fs.copyFileSync(
    path.join(fleet, "fonts/shantell-sans.woff2"),
    path.join(stage, "fonts/shantell-sans.woff2"),
  );
  // Loaded after Fleet's CSS so the Mocha look wins on equal cascade terms. The scope is Fleet's own:
  // it keeps board rules out of the T3 chat that a card can hold. Inside it only `:scope` can
  // match the root, so the `html` in each rule is rewritten.
  if (hasLookTheme)
    fs.writeFileSync(
      path.join(stage, `mocha-fleet-look-${revision}.css`),
      `@scope (:root) to (.fleet-chat) {\n${fs.readFileSync(lookTheme, "utf8").replace(/\bhtml(?=\[data-mocha)/g, ":scope")}\n}\n`,
    );
  let commit = "unknown";
  try {
    const git = (...args) =>
      execFileSync("git", ["-C", source, ...args], { encoding: "utf8" }).trim();
    commit = git("rev-parse", "--short", "HEAD");
    if (git("status", "--porcelain", "--untracked-files=no")) commit += "-dirty";
  } catch {}
  fs.writeFileSync(path.join(stage, marker), `${commit} ${revision} fleet-${fleetVersion}\n`);
  if (!html.includes("<head>")) throw Error("T3 index.html has no <head> for the import map");
  fs.writeFileSync(
    path.join(stage, "index.html"),
    html
      .replaceAll(entry, revisedEntry)
      // Before any module or modulepreload, so every import resolves through it.
      .replace("<head>", () => `<head>\n    <script type="importmap">${importMap}</script>`)
      .replace(
        "</head>",
        `    <link rel="stylesheet" href="/board-${revision}.css">\n` +
          (hasLookTheme
            ? `    <link rel="stylesheet" href="/mocha-fleet-look-${revision}.css">\n`
            : "") +
          "  </head>",
      ),
  );
  // Fleet hides these without a word when it cannot find them in a new T3 version.
  for (const feature of [
    "terminal",
    "threadCommands",
    "loadTerminal",
    "newThread",
    "scratch",
    "loadShell",
    "composerDrafts",
  ])
    if (!new RegExp(`\\b${feature}:`).test(tail)) console.warn(`Fleet lost its ${feature} feature`);
  for (const name of [
    "assets/" + revisedEntry,
    "assets/" + revisedMain,
    ...chatFiles.map((name) => "assets/" + name),
    "assets/" + path.basename(devicePath),
    "board-" + revision + ".js",
    ...modules.map((id) => id + "-" + revision + ".js"),
  ]) {
    execFileSync(process.execPath, ["--input-type=module", "--check"], {
      input: fs.readFileSync(path.join(stage, name)),
      stdio: ["pipe", "ignore", "inherit"],
    });
  }
  // Publish only the finished build. T3 watches the selected directory for changes.
  if (fs.existsSync(target)) fs.renameSync(target, previous);
  try {
    fs.renameSync(stage, target);
  } catch (error) {
    if (fs.existsSync(previous)) fs.renameSync(previous, target);
    throw error;
  }
  if (fs.existsSync(previous)) fs.rmSync(previous, { recursive: true });
  console.log(`Mocha fork (${commit}) with Fleet\n${target}`);
} finally {
  if (fs.existsSync(stage)) fs.rmSync(stage, { recursive: true });
}
