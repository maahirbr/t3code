export const REDACT_MASK = "•••••";

const BEARER_PATTERN =
  /(?<![A-Za-z0-9_-])Bearer[ \t]+(?=[A-Za-z0-9._~+/=-]*[0-9._~+/=-]|[A-Za-z0-9]{16,})[A-Za-z0-9._~+/=-]{8,}/g;
const JWT_PATTERN =
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{4,}\.(?:[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}|eyJ[A-Za-z0-9_-]{4,}\.?)(?![A-Za-z0-9_-])/g;
const API_KEY_PATTERN =
  /(?<![A-Za-z0-9_-])(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,}|sk_(?:live|test)_[A-Za-z0-9]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|xox[bpoas]-[A-Za-z0-9-]{10,})(?![A-Za-z0-9_-])/g;
const EMAIL_PATTERN =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}(?![A-Za-z0-9-]|\.[A-Za-z0-9])/g;
const IPV6_CANDIDATE_PATTERN =
  /(?<![0-9A-Za-z:])(?:[0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){0,3}(?:%[A-Za-z0-9._-]+)?(?![0-9A-Za-z:])/g;
const IPV4_PATTERN =
  /(?<![0-9A-Za-z.])(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(?![0-9A-Za-z]|\.[0-9A-Za-z])/g;
const MAC_HOME_PATTERN =
  /(?<![A-Za-z0-9._-])\/Users\/[^/\s"'`<>()[\]{},;:]+(?=\/|[\s"'`<>()[\]{},;:]|$)/g;
const WIN_HOME_PATTERN =
  /(?<![A-Za-z0-9._\\-])[A-Za-z]:\\Users\\[^\\\s"'`<>()[\]{},;:]+(?=\\|[\s"'`<>()[\]{},;:]|$)/g;

const HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;
const IPV4_TAIL =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

function isValidIpv6(candidate: string): boolean {
  const zoneIndex = candidate.indexOf("%");
  const addr = zoneIndex >= 0 ? candidate.slice(0, zoneIndex) : candidate;
  if (addr.includes(":::")) return false;
  const parts = addr.split("::");
  if (parts.length > 2) return false;

  const hasCompression = parts.length === 2;
  const left = parts[0] ? parts[0].split(":") : [];
  const right = hasCompression && parts[1] ? parts[1].split(":") : [];

  const tailSource = hasCompression ? right : left;
  let ipv4Groups = 0;
  const last = tailSource[tailSource.length - 1];
  if (last !== undefined && last.includes(".")) {
    if (!IPV4_TAIL.test(last)) return false;
    tailSource.pop();
    ipv4Groups = 2;
  }

  for (const group of left) if (!HEX_GROUP.test(group)) return false;
  for (const group of right) if (!HEX_GROUP.test(group)) return false;

  const totalGroups = left.length + right.length + ipv4Groups;
  if (!hasCompression) return totalGroups === 8;
  if (totalGroups < 1 || totalGroups >= 8) return false;
  if (
    ipv4Groups === 0 &&
    left.length === 1 &&
    right.length === 1 &&
    left[0]!.length === 1 &&
    right[0]!.length === 1
  ) {
    return false;
  }
  return true;
}

/**
 * Replaces emails, IPv4/IPv6 addresses, common API keys/JWTs/Bearer tokens with a fixed-width
 * block, and collapses absolute `/Users/<name>` home paths to `~`.
 */
export function redactSensitiveText(text: string): string {
  if (text.length === 0) return text;
  return text
    .replace(BEARER_PATTERN, REDACT_MASK)
    .replace(JWT_PATTERN, REDACT_MASK)
    .replace(API_KEY_PATTERN, REDACT_MASK)
    .replace(EMAIL_PATTERN, REDACT_MASK)
    .replace(IPV6_CANDIDATE_PATTERN, (match) => (isValidIpv6(match) ? REDACT_MASK : match))
    .replace(IPV4_PATTERN, REDACT_MASK)
    .replace(MAC_HOME_PATTERN, "~")
    .replace(WIN_HOME_PATTERN, "~");
}

const CACHE_LIMIT = 512;
const redactedCache = new Map<string, string>();

/** Bounded memoised wrapper so repeated chat message renders stay O(1) while Broadcast is on. */
export function redactSensitiveTextCached(text: string): string {
  const hit = redactedCache.get(text);
  if (hit !== undefined) return hit;
  const next = redactSensitiveText(text);
  if (redactedCache.size >= CACHE_LIMIT) {
    const oldest = redactedCache.keys().next().value;
    if (oldest !== undefined) redactedCache.delete(oldest);
  }
  redactedCache.set(text, next);
  return next;
}
