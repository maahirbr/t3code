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
  <img src="./.github/mocha/mocha-home.webp" width="100%" alt="Mocha Home with one approval card under Needs You, three suggestions below it, and last week, today, the Launch deck and the vault on the right" />
</p>

## What it adds

The [Features page](https://mocha.kagaz.page/features.html) has the shortcut and the limits of each one.

**Answer what is waiting**

- **Needs You.** Every thread that waits on you is a card on Mocha Home. You can approve, answer, reply, settle or mute from the card. A card shows what you asked for above what the agent asks, so you can tell when it is on the wrong track. It also shows your last reply. **Wrong question** makes the agent restate your goal, list what it assumed and ask again. **Decline with reason** tells it why. The first card is the one where waiting costs the most. Urgent, newest and oldest are the other orders.
- **Suggested.** Up to three rows under Needs You, each with its reason: a reminder that is due, a trip while a project still has unpushed work, a usage limit that came back, a thread near its context limit, an email that may need a reply, a thread that went quiet. Fixed rules, no AI. A row opens something or fills a draft. It never sends, commits or runs anything. Mark a kind Not useful twice and it ranks lower for 14 days. Reset that in Sections. The trip row reads the project cards, so it needs the Projects section shown.
- **Reminders.** Remind yourself about a thread or any text from Home (`T`), a thread's right-click menu, a Needs You card, Scratch or the command palette. They are kept in `state/mocha-reminders.json` in the Mocha project, or in the browser when there is none. A thread reminder does not snooze or mute the thread.
- **Approve alike.** Approve the same command in several threads at once, after a list of each one.
- **Decided.** Your last ten decisions, and what came of the newest answer to each thread. A settle, a mute or a planned resume can be undone.
- **Interrupts.** A small notice at the top right when a thread asks or fails while you are away from Home. Click it to open its card.

**Start work**

- **Quick Launch.** Start a thread from Home with a project and model picker. Chat is pinned, and a Chat prompt goes to the open thread it matches instead of starting a new one. Jev can pick the chat when the match is not sure. It is off by default and needs your own TypeSafe key. You turn it on in Settings, Appearance.
- **Quota warning and run at reset.** Quick Launch tells you when a model is nearly out, and a prompt can wait for the limit to reset.

**Keep the noise down**

- **Focus.** Leaves the waiting cards, a due reminder and the running threads, and mutes the rest until they need you.
- **Per-thread mute.** Silence one noisy thread: just its sound, until it needs you, until it finishes, or fully.
- **Subagent branch.** A thread's subagents open inline from its sidebar row.
- **Idle threads.** Open threads that nobody has touched for two days.

**Share your screen**

- **Broadcast.** The same switch as Broadcast mode in T3 Code, which masks common secrets and amounts of money. Mocha also masks home folder names, and blurs mail, machine names, quota and cost numbers, notes and links. It is a privacy aid and not a security boundary.

**Check the work**

- **Ready to Review and guided review.** Finished threads, with a long diff split into sections you read in order.
- **Held comments and settle notes.** A count of the comments that go out with your next message, and a note on what is left when you settle a thread.

**Watch limits and projects**

- **Quota bars.** How much of each Claude and Antigravity limit is used, when it resets, and when it is likely to run out.
- **Today, the 14 day strip and the weekly receipt.** Events, resets and releases ahead, and a summary of last week.
- **Project cards and worktree cleanup.** Running threads and unpushed work for each project, and a list of idle worktrees you can remove.

**Keep things close**

- **Links, Scratch, Vault and Launch deck.** Web links, a scratch pad, notes from an Obsidian vault, and buttons for your apps.
- **Ambient Glance.** GitHub pushes and CI, mail and calendar, read from local JSON feeds.

**Make it yours**

- **Keybinds.** See and change Mocha's shortcuts with `Cmd+Option+K` or `?`.
- **Look.** A one-click `Mocha / T3` switch on Home, where T3 is the stock look. Mocha has three skins. Default is flat and neutral, with a floor plan drawn around Home and the chat. Chrome is polished metal, silver in light mode and titanium in dark mode. Ink is a folded paper sheet with punched slots that count state, quota and minutes waited. Each has a light and a dark mode, with a button for it on Home. Sections hides what you do not use on Home. An optional Fleet skin can be built from source.

<p align="center">
  <img src="./.github/mocha/mocha-triage.webp" width="100%" alt="Mocha Home with Focus on: one approval card, a reminder that is due and two running threads" />
</p>

## Install

Mocha runs inside the T3 Code desktop app as a custom frontend. You need T3 Code 0.1.17 or later.

### Pre-built download (30 seconds)

1. Download `mocha-frontend.tar.gz` from the [latest release](https://github.com/maahirbr/t3code/releases/latest).
2. Unpack it:

   ```bash
   mkdir -p ~/.t3/frontends/mocha && tar -xzf mocha-frontend.tar.gz -C ~/.t3/frontends/mocha
   ```

3. In T3 Code, open the **View** menu and choose **Use Custom Frontend**. Enter the full path to that folder, then choose **Trust and Use**. A custom frontend can run commands with your permissions, so only use one you trust.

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
