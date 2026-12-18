<p align="center">
  <a href="https://mocha.kagaz.page">
    <img src="./.github/mocha/mocha-lockup.svg" width="240" alt="Mocha paw mark and wordmark" />
  </a>
</p>

<h1 align="center">Mocha</h1>

<p align="center">A custom frontend for running a lot of coding agent threads at once.</p>

<p align="center">
  <a href="https://mocha.kagaz.page"><strong>Site</strong></a> ·
  <a href="https://github.com/maahirbr/t3code/releases/latest">Download</a> ·
  <a href="#install">Install</a>
</p>

> **Unofficial.** Mocha is an unofficial custom frontend and fork based on the MIT-licensed [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. See [TRADEMARK.md](./TRADEMARK.md).

<p align="center">
  <img src="./.github/mocha/mocha-home.webp" width="100%" alt="Mocha Home with two running threads, the Launch deck, today's momentum and quota bars in the sidebar" />
</p>

## What it adds

- **Mocha Home.** One desk for every thread. Needs You lists threads waiting on you, sorted by urgent, newest or oldest, with approve, reply, mute and settle right on the card. Ready to Review holds finished work. Running shows a striped bar per live thread, and Momentum counts what closed today.
- **Suggested.** Up to three rows under Needs You, each with its reason: a reminder that is due, a flight while a project still has unpushed work, a quota window that came back, a thread near its context limit, an email that may need a reply. Fixed rules, no AI. A row opens something or fills a draft. It never sends, commits or runs anything. Mark a kind Not useful twice and it ranks lower for 14 days. Reset that in Sections. The flight row reads the project cards, so it needs the Projects section shown.
- **Reminders.** Remind yourself about a thread or any text from Home (`T`), a thread's right-click menu, Scratch or the command palette. They are kept in `state/mocha-reminders.json` in the Mocha project, or in the browser when there is none. A thread reminder does not snooze or mute the thread.
- **Quick Launch.** Start a thread from Home with a project and model picker. Chat is pinned, and a Chat prompt goes to the open thread it matches instead of starting a new one.
- **Launch deck.** A grid of your apps with their own SVG icons. Edit it from Home.
- **Per-thread mute.** Silence one noisy thread: just its sound, until it needs you, until it is done, or fully.
- **Quota bars.** The sidebar shows how much of each provider's window you have used and when it resets.
- **Subagent branch.** A thread's subagents open inline from its sidebar row.
- **Ambient Glance.** GitHub pushes and CI, mail and calendar, and Mac health, read from local JSON feeds.
- **Keybinds.** See and change Mocha's shortcuts with `Cmd+Option+K` or `?`.
- **Look.** The dark Mocha look, with a one-click `Mocha / T3` switch back to the stock look. An optional Fleet skin is also included.

<p align="center">
  <img src="./.github/mocha/mocha-triage.webp" width="100%" alt="Mocha Home with one thread in Needs You, showing reply, mute and open on the card" />
</p>

## Install

Mocha runs inside the T3 Code desktop app as a custom frontend. Install T3 Code first.

### Pre-built download (30 seconds)

1. Download `mocha-frontend.tar.gz` from the [latest release](https://github.com/maahirbr/t3code/releases/latest).
2. Unpack it:

   ```bash
   mkdir -p ~/.t3/frontends/mocha && tar -xzf mocha-frontend.tar.gz -C ~/.t3/frontends/mocha
   ```

3. In T3 Code, open the **View** menu and choose **Use Custom Frontend**. Enter the full path to that folder, then choose **Trust and Use**.

To go back, open the **View** menu and choose **Restore Bundled Frontend**.

### Build from source

```bash
git clone -b mocha https://github.com/maahirbr/t3code mocha-t3 && cd mocha-t3
vp i
(cd apps/web && vp build)
node scripts/mocha-build.cjs
```

This installs to `~/.t3/frontends/mocha`. If you also use Fleet, run `node scripts/mocha-fleet-build.cjs` after it.

## Optional live feeds

Mocha Home and Ambient Glance read JSON files from `~/Code/mocha/state/`. Each panel stays quiet until its file exists. Run these by hand or on a schedule:

```bash
node scripts/mocha-mac-health.mjs     # disk, launchd jobs, Tailscale, battery, memory
node scripts/mocha-github-feed.mjs    # recent pushes and CI runs, needs the gh CLI
```

Both take `--dry-run` to print instead of write.

Mail and calendar come from `~/Code/mocha/state/workspace-feed.json`. Write it from any tool you like, in this shape:

```json
{
  "mail": [
    {
      "id": "m1",
      "subject": "Invoice for December",
      "from": "Accounts",
      "time": "2026-12-14T09:30:00Z",
      "url": "https://mail.example.com/m1"
    }
  ],
  "events": [
    {
      "id": "e1",
      "title": "Design review",
      "startsAt": "2026-12-14T15:00:00Z",
      "endsAt": "2026-12-14T15:30:00Z",
      "joinUrl": "https://meet.example.com/e1"
    }
  ]
}
```

`url`, `endsAt` and `joinUrl` are optional. A bad row is skipped and the rest still show.

Suggested can also show a morning brief from `~/Code/mocha/state/morning-brief.json`:

```json
{
  "version": 1,
  "generatedAt": "2026-12-14T07:00:00Z",
  "items": [
    {
      "id": "b1",
      "text": "Send the invoice",
      "why": "It is due on Friday",
      "kind": "money",
      "url": "https://example.com/invoice"
    }
  ]
}
```

Use at most 3 items, and at most 160 characters in `text` and `why`. `url` is optional and must be https. So is `threadId`, which must be the id of a thread on Home. A brief older than 20 hours is ignored, and so is a file that breaks this shape.

## License

Mocha's source code is MIT licensed, like the [T3 Code](https://github.com/pingdotgg/t3code) source it is built on. The MIT license does not cover T3 Tools, Inc.'s names or logos. See [LICENSE](./LICENSE) and [TRADEMARK.md](./TRADEMARK.md).
