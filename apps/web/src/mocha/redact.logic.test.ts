import { describe, expect, it } from "vite-plus/test";

import { REDACT_MASK, redactSensitiveText, redactSensitiveTextCached } from "./redact.logic";

describe("redactSensitiveText", () => {
  it("returns empty strings unchanged", () => {
    expect(redactSensitiveText("")).toBe("");
  });

  it("masks email addresses completely without partial reveals", () => {
    expect(redactSensitiveText("Contact alice@example.com for access")).toBe(
      `Contact ${REDACT_MASK} for access`,
    );
    expect(redactSensitiveText("mailto:first.last+ops@sub.acme-corp.co.uk")).toBe(
      `mailto:${REDACT_MASK}`,
    );
    expect(redactSensitiveText("Users: [bob@corp.io](mailto:bob@corp.io)")).toBe(
      `Users: [${REDACT_MASK}](mailto:${REDACT_MASK})`,
    );
    expect(redactSensitiveText("Contact alex.morgan@acme-example.org.")).toBe(
      `Contact ${REDACT_MASK}.`,
    );
    expect(redactSensitiveText("Email a@b.co.uk, b@c.io.")).toBe(
      `Email ${REDACT_MASK}, ${REDACT_MASK}.`,
    );
  });

  it("leaves npm scopes and versioned package strings alone", () => {
    expect(redactSensitiveText("Install @t3tools/contracts and react@19.0.0")).toBe(
      "Install @t3tools/contracts and react@19.0.0",
    );
  });

  it("masks IPv4 addresses while sparing version numbers and invalid octets", () => {
    expect(redactSensitiveText("Connect to 192.168.1.42:8080 or 10.0.0.1/24")).toBe(
      `Connect to ${REDACT_MASK}:8080 or ${REDACT_MASK}/24`,
    );
    expect(redactSensitiveText("https://100.64.0.12/health")).toBe(`https://${REDACT_MASK}/health`);
    expect(redactSensitiveText("v1.2.3.4 1.2.3 1.2.3.4.5 999.1.1.1")).toBe(
      "v1.2.3.4 1.2.3 1.2.3.4.5 999.1.1.1",
    );
  });

  it("masks IPv6 addresses while sparing timestamps, CSS pseudo-elements, and namespaces", () => {
    expect(redactSensitiveText("2001:0db8:85a3:0000:0000:8a2e:0370:7334")).toBe(REDACT_MASK);
    expect(redactSensitiveText("Host [2001:db8::1]:443 and ::1 and fe80::1%en0")).toBe(
      `Host [${REDACT_MASK}]:443 and ${REDACT_MASK} and ${REDACT_MASK}`,
    );
    expect(redactSensitiveText("Mapped ::ffff:192.0.2.128")).toBe(`Mapped ${REDACT_MASK}`);
    expect(redactSensitiveText("12:34:56 ::before std::vec::Vec a::b aa:bb:cc:dd:ee:ff")).toBe(
      "12:34:56 ::before std::vec::Vec a::b aa:bb:cc:dd:ee:ff",
    );
  });

  it("masks API keys, JWTs, and Bearer headers without leaving prefixes or suffixes", () => {
    const inputs = [
      "OPENAI_API_KEY=sk-proj-1234567890abcdef1234",
      "ANTHROPIC_API_KEY=sk-ant-api03-abcdef1234567890",
      "STRIPE=sk_live_51AbCdEfGhIjKlMnOp",
      "GH=ghp_1234567890abcdef1234567890abcdef",
      "PAT=github_pat_11ABCDEF0123456789_xyz",
      "AWS=AKIAIOSFODNN7EXAMPLE",
      "SLACK=xoxb-1234567890-1234567890-abcdefgh",
      "SLACK_USER=xoxp-1234567890-1234567890-abcdefgh",
      "JWT=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQ",
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig12345",
      "Authorization: Bearer secret_token_998877",
    ];
    for (const line of inputs) {
      const masked = redactSensitiveText(line);
      expect(masked).toContain(REDACT_MASK);
      expect(masked).not.toContain("sk-");
      expect(masked).not.toContain("sk_live_");
      expect(masked).not.toContain("ghp_");
      expect(masked).not.toContain("github_pat_");
      expect(masked).not.toContain("AKIA");
      expect(masked).not.toContain("xoxb-");
      expect(masked).not.toContain("xoxp-");
      expect(masked).not.toContain("eyJ");
      expect(masked).not.toContain("Bearer");
    }
    expect(redactSensitiveText("Use Bearer authentication or a bearer token.")).toBe(
      "Use Bearer authentication or a bearer token.",
    );
  });

  it("rewrites absolute home-folder paths to ~ without touching URLs", () => {
    expect(redactSensitiveText("Read `/Users/maahirbr/Code/t3/src/main.ts`")).toBe(
      "Read `~/Code/t3/src/main.ts`",
    );
    expect(redactSensitiveText("/Users/maahirbr/ and PATH=/Users/a/bin:/Users/b/bin")).toBe(
      "~/ and PATH=~/bin:~/bin",
    );
    expect(redactSensitiveText("C:\\Users\\alice\\repo\\file.ts")).toBe("~\\repo\\file.ts");
    expect(redactSensitiveText("https://example.com/Users/alice/profile")).toBe(
      "https://example.com/Users/alice/profile",
    );
  });

  it("redacts a combined realistic assistant message", () => {
    const raw = [
      "User bob@acme.io ran from /Users/bob/project on 10.20.30.40.",
      "Header: Bearer sk-ant-api03-1234567890abcdef",
    ].join("\n");
    expect(redactSensitiveText(raw)).toBe(
      [`User ${REDACT_MASK} ran from ~/project on ${REDACT_MASK}.`, `Header: ${REDACT_MASK}`].join(
        "\n",
      ),
    );
  });
});

describe("redactSensitiveTextCached", () => {
  it("memoises results and handles eviction beyond cache capacity", () => {
    expect(redactSensitiveTextCached("ping alice@example.com")).toBe(`ping ${REDACT_MASK}`);
    expect(redactSensitiveTextCached("ping alice@example.com")).toBe(`ping ${REDACT_MASK}`);
    for (let i = 0; i < 600; i += 1) {
      expect(redactSensitiveTextCached(`user${i}@example.com`)).toBe(REDACT_MASK);
    }
  });
});
