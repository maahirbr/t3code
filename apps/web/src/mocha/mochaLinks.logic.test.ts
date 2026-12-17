import { describe, expect, it } from "vite-plus/test";

import { addLink, orderLinks, type MochaLink } from "./mochaLinks.logic";

const link = (label: string, overrides: Partial<MochaLink> = {}): MochaLink => ({
  url: `https://${label}.com/`,
  label,
  pinned: false,
  clicks: 0,
  ...overrides,
});

describe("addLink", () => {
  it("reads a bare host as https and names it after the host", () => {
    expect(addLink([], "www.figma.com/files", " ")).toEqual({
      links: [{ url: "https://www.figma.com/files", label: "figma.com", pinned: true, clicks: 0 }],
    });
  });

  it.each([
    "",
    "http://example.com",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "data:text/html,x",
  ])("refuses %j", (url) => {
    expect(addLink([], url, "x")).toEqual({ error: "url" });
  });

  it("refuses a link that is already there", () => {
    expect(addLink([link("figma")], "figma.com", "again")).toEqual({ error: "duplicate" });
  });
});

describe("orderLinks", () => {
  it("keeps pins first in their own order, then the most clicked, and drops unsafe rows", () => {
    const ordered = orderLinks([
      link("rare", { clicks: 1 }),
      link("second", { pinned: true }),
      link("often", { clicks: 9 }),
      link("first", { pinned: true, clicks: 50 }),
      link("bad", { url: "javascript:alert(1)", pinned: true }),
    ]);
    expect(ordered.map((item) => item.label)).toEqual(["second", "first", "often", "rare"]);
  });
});
