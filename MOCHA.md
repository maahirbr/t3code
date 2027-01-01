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
  <img src="./.github/mocha/mocha-home.webp" width="100%" alt="Mocha Home: the threads that need you as cards, with one approval open, and the finished threads, the running threads and the suggestions on the right" />
</p>

## What it adds

The [Features page](https://mocha.kagaz.page/features.html) has the shortcut and the limits of each one.

**Answer what is waiting**

- **Needs you.** Every thread that waits on you is a card on Home. A card says what kind of answer it wants, how long it has waited, what you asked for, what the agent said and the exact thing it wants to do. You can approve, answer, reply, settle or mute from the card. **What it did last** shows the last changes. **Ask it to rephrase** makes the agent restate your goal, list what it assumed and ask again. **Decline with a reason** tells it why. A finished thread that ends on a question is a card here too, until you answer it or open the thread. You can press Yes or No, pick one of its options, or write a reply. A mark shows when the question is about a commit, a push, a merge, a release or a deploy. When the card leaves out part of the message, the buttons end in three dots: the first press opens the message, and the second sends the answer. After an answer, one line says what came of it. The first card is the one where waiting costs the most. You can also sort by newest or oldest. A request with several questions is one card: it steps through them, and sends the answers together from the last one.
- **Close and move on.** `J` and `K` go through the cards and then the finished threads. `S` settles and `Enter` opens. When you open a thread from Home and it needs nothing more from you, a bar above the message box offers the next one (`Cmd+Option+J`) and the way back Home. Nothing opens until you press it.
- **Review before you approve.** A card you have not opened, and a notice, can approve only a request that fits on it in full. Anything longer, a file change, or a request with a note says **Review** and opens first.
- **Suggested.** Until you turn it on under More, Sections, it shows only reminders that are due. Up to three rows, each with its reason: a reminder that is due, a trip while a project still has unpushed work, a usage limit that came back, a thread near its context limit, an email that may need a reply, a thread that went quiet. Fixed rules, no AI. A row about a thread also says what its last turn came to and what it asks. The row's own button opens something or fills a draft. Only an answer you press goes to the thread. Mark a kind Not useful twice and it ranks lower for 14 days. You can reset that in Sections. The trip row reads the project cards, so it needs the Projects section shown.
- **Reminders.** Remind yourself about a thread or any text from Home (`T`), a thread's right-click menu, a Needs you card, Scratch or the command palette. They are kept in `state/mocha-reminders.json` in the Mocha project, or in the browser when there is none. A thread reminder does not snooze or mute the thread.
- **Approve alike.** Approve the same command in several threads at once, after a list of each one.
- **Undo.** `U` takes back your last settle, mute or planned resume, for up to an hour.
- **Interrupts.** A small notice at the top right when a thread asks or fails while you are away from Home. Click it to open its card.

**Start work**

- **Start box.** Pick a project and a model, write the prompt and press Start. It sits under the threads that need you and the ones that run. Chat is pinned, and a Chat prompt goes to the open thread it matches instead of starting a new one. Jev can pick the chat when the match is not sure. It is off by default and needs your own TypeSafe key. You turn it on in Settings, Appearance.
- **Quota warning and run at reset.** The start box tells you when a model is nearly out, and a prompt can wait for the limit to reset.

- **Side by side.** Drag a thread from the sidebar onto the right half of a chat to open it next to that chat. **Open beside** in the thread's right-click menu does the same. So does `Cmd+Option+O`: it opens the thread whose sidebar row has keyboard focus, or a list to pick from.
- **Floating windows.** Drag a tab out of the right panel's tab strip, right-click it and pick **Float in a window**, or run **Float the active panel tab** from the command palette. The tab leaves the panel and stays on screen while you move between threads and projects. Up to 3 windows can be open, and a fourth tab joins the front one. Drop a tab on a window to add it there. Drag a window by its title bar, resize it from any edge, or shrink it to a pill. To put a tab back, drag it or its window onto its own thread's panel, or press **Move back to the panel**. When that panel is closed, drop it on the right edge of the app. `Esc` cancels a drag.
- **Cancelled messages.** When you remove a queued message, its text goes back to the message box. If you have already typed something there, your draft stays and a notice offers to restore the text. In an empty box, `Up` also brings back cancelled messages.

**Keep the noise down**

- **Focus.** Leaves the waiting cards, a due reminder and the running threads, and mutes the rest until they need you.
- **Per-thread mute.** Silence one noisy thread: just its sound, until it needs you, until it finishes, or fully.
- **What a thread waits for.** While a thread needs you, its sidebar row shows the command, the file or the question under the title. Broadcast hides it.
- **Subagent branch.** A thread's subagents open inline from its sidebar row.
- **Idle threads.** Open threads that nobody has touched for two days.

**Share your screen**

- **Broadcast.** The same switch as Broadcast mode in T3 Code, which masks common secrets and amounts of money. Mocha also masks home folder names, and blurs mail, machine names, quota and cost numbers, notes, links, attachment names and small image thumbnails. It hides larger images and videos in messages, agent replies, tool output, the full-size view and the file panel, and drawings in Fleet. Terminals, in Fleet too, and diffs stay covered until you hold them. The file panel still shows file names, and the content of text files and documents. It is a privacy aid and not a security boundary.

**Check the work**

- **Done.** Finished threads that ask nothing and that you have not opened yet. They are under the start box, or at the top of the right column when a side section is on in a wide window. The Home row in the sidebar counts them. Each one shows the first line of its answer. One that ends on a question moves up to Needs you. In the sidebar and in alerts, it says **Question**.
- **Guided review.** A long diff, split into sections you read in order. You can mark each file as read, and the marks are still there when you open the review again. **Checks** lists the tests and checks that the agent ran in that turn, with their results.
- **Clashes.** Home warns you when two threads change the same lines or the same file in separate worktrees, or work in one folder at the same time. You can open both threads side by side, send both a warning that you can edit first, or dismiss it. It is hidden while nothing clashes.
- **Held comments and settle notes.** A count of the comments that go out with your next message, and a note on what is left when you settle a thread.

**Watch limits and projects**

- **Quota bars.** How much of each Claude and Antigravity limit is used, when it resets, and when it is likely to run out.
- **Today, the next 14 days and last week.** Events, resets and releases ahead, and a summary of the week before.
- **Project cards and worktree cleanup.** Running threads and unpushed work for each project, and a list of idle worktrees you can remove.

**Keep things close**

- **Links, Scratch, Vault and Apps.** Web links, a scratch pad, notes from an Obsidian vault, and buttons for your apps.
- **Updates.** GitHub pushes and CI, mail and calendar, read from local JSON feeds.

**Make it yours**

- **Keybinds.** See and change Mocha's shortcuts with `Cmd+Option+K` or `?`.
- **Sections.** Home opens with what needs you, the start box, what is done, what runs and your projects. It also warns you about clashes and shows reminders that are due. You turn on the rest under More, Sections, and **Core only** there takes you back.
- **Look.** More on Home has the skin, the light or dark mode and a switch to T3 Code's own look. Mocha has three skins. Default is flat and neutral. Chrome is polished metal, silver in light mode and titanium in dark mode. Ink is a folded paper sheet, and its slots count state, quota and minutes waited. An optional Fleet skin can be built from source.
- **Version.** Settings, About shows Mocha's version and build.

<p align="center">
  <img src="./.github/mocha/mocha-triage.webp" width="100%" alt="Mocha Home with Focus on: only the cards that wait for an answer, and a sidebar with one project" />
</p>

## Install

Mocha runs inside the T3 Code desktop app as a custom frontend. You need T3 Code 0.1.18 or later. It changes only the window of the desktop app. The T3 Code phone apps, and a browser that connects to your computer, keep T3 Code's own frontend.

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

Mocha Home and Updates read JSON files from `~/Code/mocha/state/`. Each panel stays quiet until its file exists. Run these by hand or on a schedule:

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
