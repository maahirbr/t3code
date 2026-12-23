import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
  RunId,
} from "@t3tools/contracts";
import { commandItemOutput } from "@t3tools/shared/commandOutput";
import { terminalOutputSpans } from "@t3tools/shared/terminalOutput";
import { commandIndicatesFailure } from "@t3tools/shared/toolOutput";

type CommandItem = Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;

export interface ReviewCheck {
  readonly row: OrchestrationV2ProjectedTurnItem;
  readonly item: CommandItem;
  /** Only the test, check or build parts of the command, without the shell around them. */
  readonly label: string;
  /** False when a pipe or a later command decides the exit status, as in `vp test | tail`. */
  readonly ownsExit: boolean;
  /** True when only the check and plain filters print, so a summary in the output is the check's. */
  readonly ownsOutput: boolean;
  /** False when the command chains several checks, so one summary line can't speak for all. */
  readonly single: boolean;
}

export type CheckVerdict = "passed" | "failed" | "running" | "stopped" | "unclear";

interface Segment {
  readonly text: string;
  readonly words: ReadonlyArray<string>;
  readonly before: string;
  readonly after: string;
}

/** Splits a script at its shell operators. Quotes, comments and heredoc bodies never split it. */
function shellSegments(script: string): ReadonlyArray<Segment> {
  const segments: Segment[] = [];
  const heredocs: string[] = [];
  let words: string[] = [];
  let word: string | null = null;
  let start = 0;
  let before = "";
  let i = 0;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endSegment = (operator: string) => {
    endWord();
    segments.push({ text: script.slice(start, i).trim(), words, before, after: operator });
    words = [];
    before = operator;
    i += operator.length;
    start = i;
  };
  while (i < script.length) {
    const char = script[i]!;
    const next = script[i + 1];
    if (char === "\\") {
      if (next !== "\n") word = (word ?? "") + (next ?? "");
      i += 2;
    } else if (char === "'" || char === '"' || char === "`") {
      let end = i + 1;
      while (end < script.length && script[end] !== char) {
        end += char !== "'" && script[end] === "\\" ? 2 : 1;
      }
      word = (word ?? "") + script.slice(i + 1, end);
      i = end + 1;
    } else if (char === "$" && next === "(") {
      let depth = 1;
      i += 2;
      for (; i < script.length && depth > 0; i += 1) {
        if (script[i] === "(") depth += 1;
        else if (script[i] === ")") depth -= 1;
      }
      word = (word ?? "") + "$()";
    } else if (char === "#" && word === null) {
      const newline = script.indexOf("\n", i);
      const end = newline === -1 ? script.length : newline;
      if (words.length === 0) start = end;
      i = end;
    } else if (char === "<" && next === "<" && script[i + 2] !== "<") {
      endWord();
      const tag = /^<<-?\s*(['"]?)([^\s'";|&<>]+)\1/u.exec(script.slice(i, i + 200));
      if (tag) heredocs.push(tag[2]!);
      i += tag ? tag[0].length : 2;
    } else if (char === "<" && script.startsWith("<<<", i)) {
      i += 3;
    } else if (char === "\n") {
      endSegment("\n");
      for (const tag of heredocs.splice(0)) {
        while (i < script.length) {
          const newline = script.indexOf("\n", i);
          const end = newline === -1 ? script.length : newline;
          const line = script.slice(i, end).trim();
          i = Math.min(end + 1, script.length);
          if (line === tag) break;
        }
      }
      start = i;
    } else if (script.startsWith("&&", i) || script.startsWith("||", i)) {
      endSegment(char + char);
    } else if (char === "&" && (next === ">" || script[i - 1] === ">")) {
      word = (word ?? "") + char;
      i += 1;
    } else if (char === ";" || char === "|" || char === "&" || char === ")") {
      endSegment(char);
    } else if (char === "(" && word === null) {
      endSegment(char);
    } else if (/\s/u.test(char)) {
      endWord();
      i += 1;
    } else {
      word = (word ?? "") + char;
      i += 1;
    }
  }
  endSegment("");
  return segments;
}

const CHECK_PROGRAMS = new Set(
  "vitest jest mocha ava playwright cypress pytest unittest tox nox rspec phpunit ctest tsc vue-tsc tsgo eslint oxlint biome stylelint ruff mypy pyright flake8 pylint golangci-lint swiftlint shellcheck clippy knip".split(
    " ",
  ),
);
const CHECK_WORDS = new Set(
  "test tests check checks lint build typecheck typechecks tsc verify clippy vet".split(" "),
);
const RUNNERS = new Set(
  "npm pnpm yarn bun vp vpr npx pnpx bunx uvx uv poetry bundle deno nx cargo go swift dotnet mix".split(
    " ",
  ),
);
/** These take several targets at once, as in `make clean test`. */
const TARGET_RUNNERS = new Set(
  "make just rake turbo gradle gradlew mvn mvnw xcodebuild".split(" "),
);
const INTERPRETERS = new Set("node bun deno tsx python python3 ruby bash sh zsh".split(" "));
const RUN_WORDS = new Set(["run", "run-script", "exec", "dlx", "x"]);
const VALUE_FLAGS = new Set(
  "--filter -F -C --dir --prefix --cwd --workspace --project --package -p --with".split(" "),
);
const LEADING_WORDS = new Set("time then do else if { nohup exec command env sudo".split(" "));
const NOT_A_RUN = new Set(["--help", "-h", "--version", "--show-bin-path"]);

/** Print nothing of their own, or only pass on what a check printed. */
const QUIET_PROGRAMS = new Set(
  "cd export set source . mkdir rm sleep echo printf exit true tail head grep rg sed awk cut tr tee".split(
    " ",
  ),
);

const isCheckName = (name: string) =>
  name.split(":").some((part) => CHECK_WORDS.has(part) || /[-_](?:check|tests?|lint)$/u.test(part));

function positionals(words: ReadonlyArray<string>): string[] {
  const found: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    if (VALUE_FLAGS.has(word)) index += 1;
    else if (!word.startsWith("-")) found.push(word);
  }
  return found;
}

function isCheckScript(path: string): boolean {
  const parts = path.split("/");
  const stem = parts.at(-1)!.replace(/\.\w+$/u, "");
  const folder = parts.at(-2) ?? "";
  return isCheckName(stem) || (/^tests?$/u.test(folder) && /^(?:run|index|main|all)$/u.test(stem));
}

function isCheckCommand(input: ReadonlyArray<string>): boolean {
  let words = [...input];
  while (words[0] !== undefined) {
    if (LEADING_WORDS.has(words[0]) || /^\w+=/u.test(words[0])) words = words.slice(1);
    else if (words[0] === "timeout") {
      const duration = words.findIndex((word, index) => index > 0 && /^\d/u.test(word));
      words = duration === -1 ? [] : words.slice(duration + 1);
    } else break;
  }
  const [command, ...rest] = words;
  if (command === undefined || rest.some((word) => NOT_A_RUN.has(word))) return false;
  const program = command.split("/").at(-1)!;
  if (CHECK_PROGRAMS.has(program)) return true;
  if (program === "prettier" || program === "oxfmt") return rest.includes("--check");
  const args = positionals(rest);
  if (TARGET_RUNNERS.has(program)) return args.some(isCheckName);
  if (RUNNERS.has(program)) {
    if (args[0] === "workspace") args.splice(0, 2);
    while (args[0] !== undefined && RUN_WORDS.has(args[0])) args.shift();
    if (args[0] !== undefined && (isCheckName(args[0]) || isCheckCommand(args))) return true;
  }
  if (INTERPRETERS.has(program)) {
    const module = rest.indexOf("-m");
    if (module !== -1) return isCheckCommand(rest.slice(module + 1));
    if (program === "node" && rest.includes("--test")) return true;
    // `-c` and `-e` take code, not a script path.
    return rest[0] !== "-c" && rest[0] !== "-e" && args[0] !== undefined && isCheckScript(args[0]);
  }
  return command.includes("/") && isCheckScript(command);
}

/** The checks a command runs, or null. A command can chain several: they share one exit status. */
export function readCheckCommand(
  command: string,
): Pick<ReviewCheck, "label" | "ownsExit" | "ownsOutput" | "single"> | null {
  const segments = shellSegments(commandDisplayText(command));
  const first = segments.findIndex((segment) => isCheckCommand(segment.words));
  if (first === -1) return null;
  const checks = segments.filter((segment) => isCheckCommand(segment.words));
  const last = segments.findLastIndex((segment) => segment.words.length > 0);
  const operators = segments.slice(first, last).map((segment) => segment.after);
  // A pipe or `&` can follow the closing bracket of a group, with no command of its own.
  const background = segments[last]?.after === "&";
  return {
    label: checks
      .map((segment) => segment.text.replace(/^\{\s*/u, "").replace(/\s+/gu, " "))
      .join(", "),
    single: checks.length === 1,
    ownsOutput: segments.every(
      ({ words }) =>
        words.every((word) => /^\w+=/u.test(word)) ||
        QUIET_PROGRAMS.has(words[0]!) ||
        isCheckCommand(words),
    ),
    ownsExit:
      !background &&
      segments[first]!.before !== "||" &&
      operators.every((operator) => operator === "&&" || operator === ")"),
  };
}

/** The reviewed turn's checks, oldest first. A command run again keeps only its latest run. */
export function reviewChecks(
  rows: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  runId: RunId,
): ReadonlyArray<ReviewCheck> {
  const checks = new Map<string, ReviewCheck>();
  for (const row of rows) {
    const { item } = row;
    if (item.type !== "command_execution" || item.runId !== runId) continue;
    // Declined commands never ran.
    if (item.toolNonExecutionKind !== undefined) continue;
    const check = readCheckCommand(item.input);
    if (check === null) continue;
    const key = item.input.trim();
    checks.delete(key);
    checks.set(key, { row, item, ...check });
  }
  return [...checks.values()];
}

/** Work the server left out of a long turn, so its commands must load before they can be read. */
export function deferredRunWork(
  rows: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  runId: RunId,
) {
  return rows.flatMap(({ item, sourceItemId }) =>
    item.runId === runId && item.deferredWork !== undefined
      ? [{ anchorId: sourceItemId, cursor: item.deferredWork.cursor }]
      : [],
  );
}

const TAIL_CHARS = 4_000;

/** The end of the output, without colour codes. */
function outputTail(item: CommandItem): string {
  const tail = (commandItemOutput(item) ?? "").trimEnd().slice(-TAIL_CHARS);
  return terminalOutputSpans(tail, [])
    .map((span) => span.text)
    .join("");
}

// Summary lines of the common runners, and the `exit 1` agents echo after a piped check.
const REPORTS_FAILURE =
  /\b[1-9]\d* (?:of \d+ )?(?:(?:tests?|checks?|suites?) )?(?:failed|failures?|errors?)\b|\berror TS\d+|\bBUILD FAILED\b|\bexit(?:ed)?(?: with)?(?: code)?[ =:]+[1-9]\d*\b/iu;
const REPORTS_PASS =
  /\b[1-9]\d* (?:(?:tests?|checks?) )?pass(?:ed|ing)?\b|\ball checks passed\b|\bfound no (?:warnings|errors)|\b0 errors\b|\bbuild (?:complete|succeeded|successful)\b|\bexit(?:ed)?(?: with)?(?: code)?[ =:]+0\b/iu;

/**
 * The exit status decides when it belongs to the check; otherwise the tool's own summary does.
 * With neither, the result stays unclear, never passed. Claude reports no exit code, and a command
 * it moves to the background completes at once, which only the output tells.
 */
export function checkVerdict(
  item: CommandItem,
  check: Pick<ReviewCheck, "ownsExit" | "ownsOutput" | "single">,
): CheckVerdict {
  switch (item.status) {
    case "idle":
    case "pending":
    case "running":
    case "waiting":
      return "running";
    case "cancelled":
    case "interrupted":
      return "stopped";
    case "completed":
    case "failed":
      break;
  }
  if (check.ownsExit) {
    if (item.status === "failed") return "failed";
    if (item.exitCode !== undefined) return item.exitCode === 0 ? "passed" : "failed";
  }
  if (item.outputOmitted === true) return "unclear";
  // Claude opens a failed command's output with the whole command's exit code, not the check's.
  const output = outputTail(item).replace(/^Exit code \d+\n/u, "");
  if (/^Command running in background\b/u.test(item.output ?? "")) return "unclear";
  if (check.ownsExit && !commandIndicatesFailure(item)) return "passed";
  if (!check.ownsOutput) return "unclear";
  if (REPORTS_FAILURE.test(output)) return "failed";
  return check.single && REPORTS_PASS.test(output) ? "passed" : "unclear";
}

const SNIPPET_LINES = 6;

/** The last lines of the output, where tests and builds print their summary. */
export function checkOutputSnippet(item: CommandItem): string {
  return outputTail(item)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .slice(-SNIPPET_LINES)
    .join("\n");
}
