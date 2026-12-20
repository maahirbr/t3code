import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as DesktopIpc from "../DesktopIpc.ts";
import {
  CLOSE_NOTIFICATION_CHANNEL,
  NOTIFICATION_CLICK_CHANNEL,
  SHOW_NOTIFICATION_CHANNEL,
} from "../channels.ts";

const ShowNotification = Schema.Struct({
  tag: Schema.String.check(Schema.isMaxLength(256)),
  title: Schema.String.check(Schema.isMaxLength(256)),
  subtitle: Schema.String.check(Schema.isMaxLength(256)),
});

// Keyed by tag so a later alert for the same thread replaces the earlier one.
const alerts = new Map<string, Electron.Notification>();

function closeAlert(tag: string): void {
  alerts.get(tag)?.close();
  alerts.delete(tag);
}

export const installNotifications = Effect.fn("desktop.ipc.installNotifications")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: SHOW_NOTIFICATION_CHANNEL,
      payload: ShowNotification,
      result: Schema.Void,
      handler: ({ tag, title, subtitle }) =>
        Effect.sync(() => {
          if (!Electron.Notification.isSupported()) return;
          closeAlert(tag);
          const alert = new Electron.Notification({ id: tag, title, subtitle, silent: true });
          alerts.set(tag, alert);
          alert.on("click", () => {
            closeAlert(tag);
            for (const window of Electron.BrowserWindow.getAllWindows()) {
              if (!window.isDestroyed()) window.webContents.send(NOTIFICATION_CLICK_CHANNEL, tag);
            }
          });
          alert.on("close", () => {
            if (alerts.get(tag) === alert) alerts.delete(tag);
          });
          alert.show();
        }),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: CLOSE_NOTIFICATION_CHANNEL,
      payload: Schema.String,
      result: Schema.Void,
      handler: (tag) => Effect.sync(() => closeAlert(tag)),
    }),
  );
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const tag of alerts.keys()) closeAlert(tag);
    }),
  );
});
