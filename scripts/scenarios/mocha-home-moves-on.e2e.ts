/// <reference lib="dom" />
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "Mocha Home is cleared from the keyboard, through a thread and back to the start box",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const setRuntimeMode = (mode: RuntimeMode) =>
      runPromise(
        Effect.gen(function* () {
          const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
          const previous = (yield* client["server.getSettings"]({})).defaultRuntimeMode;
          yield* client["server.updateSettings"]({ patch: { defaultRuntimeMode: mode } });
          return previous;
        }).pipe(Effect.scoped),
      );
    const previousMode = await setRuntimeMode("approval-required");
    try {
      const project = await t3.project("demo");
      await t3.thread({ project, title: "Older result", messages: ["first"] });
      await t3.thread({ project, title: "Newer result", messages: ["second"] });
      for (const title of ["Asks one", "Asks two"]) {
        await t3.thread({ project, title, messages: ["Edit it"], model: "approval" });
      }

      await t3.open("/mocha");
      const home = (selector: string) =>
        browser.locator(`[data-workspace-area="mocha-home"] ${selector}`);
      const current = home('[aria-current="true"]');
      const bar = browser.locator('section[aria-label="Next thread from Home"]');
      const press = (key: string) => browser.keyboard.press(key);
      await expect(current).toContainText("Asks", { timeout: 60_000 });

      // One queue: past the last card comes Done, and `s` settles there.
      await press("j");
      await press("j");
      await expect(current).toContainText("Newer result");
      await app.screenshot("done-row-selected");
      await press("s");
      await expect(current).toContainText("Older result");
      await press("s");
      await expect(home("#mocha-done")).toHaveCount(0);
      // One press too many must not reach a card nobody picked.
      await press("s");
      await expect(current).toHaveCount(0);
      await expect(home("[data-mocha-card]")).toHaveCount(2);
      await press("j");
      await press("Enter");

      const approve = screen.getByRole("button", "Approve", { exact: true });
      const answer = async () => {
        await expect(home("h1")).toHaveCount(0);
        await expect(approve).toBeVisible();
        await expect(bar).toBeHidden();
        // The thread still scrolls into place just after it opens, so the first tap can miss.
        await expect
          .poll(async () => {
            if (await approve.isVisible()) await approve.tap();
            return bar.isVisible();
          })
          .toBe(true);
        // Read to its end here, so it does not come back as Done.
        await expect(screen.getByText("Created the requested probe file.")).toBeVisible({
          timeout: 60_000,
        });
      };
      await answer();
      await expect(bar).toContainText("Asks");
      await app.screenshot("next-bar");
      await press("ControlOrMeta+Alt+j");
      await answer();
      await expect(bar).toContainText("Nothing else needs you");

      await press("ControlOrMeta+Alt+j");
      await expect(home("#mocha-needs-you")).toContainText("NOTHING NEEDS YOU");
      await expect(home("textarea")).toBeVisible();
      await app.screenshot("finish-line");
    } finally {
      await setRuntimeMode(previousMode);
    }
  },
);
