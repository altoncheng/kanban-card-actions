# Kanban Card Actions

An Obsidian plugin that adds Trello-style card actions to the **Bases Kanban** view.

The goal is to bring Obsidian's built-in Kanban up to what modern board apps offer (a board in one step, archiving, drag to reorder, colored labels, priorities, due dates, estimates, repeating cards, card history and dependencies) while every card stays a plain note in your vault.

**[Kanban Card Actions on Obsidian's plugin directory](https://community.obsidian.md/plugins/kanban-card-actions)**, or in Obsidian: Settings → Community plugins → Browse, search for **Kanban Card Actions**.

![Adding a card with a priority, an estimate and a label](docs/demo-new-card.gif)

## A quick look

**Make a board** in one step: a name, its columns, and it opens ready for cards.

![Making a board with the New Kanban board form](docs/demo-new-board.gif)

**Drag to reorder** within a column or move a card to another one; the order is kept.

![Dragging a card to another column, then to the top of its own](docs/demo-drag.gif)

**Archive with undo**, and bring older cards back from the Archived panel.

![Archiving a card, undoing it, and restoring another from the Archived panel](docs/demo-archive.gif)

**Labels**: pick a color, or rename a label on every card at once.

![Coloring one label and renaming another in Manage labels](docs/demo-labels.gif)

**Repeating cards**: a copy lands on the board on its day.

![Adding a weekly repeat; its first copy appears on the board](docs/demo-repeats.gif)

**The card bar and dependencies**: a card shows what it waits on, and an open card's bar sets its due date, priority, estimate and labels in a click.

![Hovering a blocked card's chip, then changing a due date from the card bar](docs/demo-card.gif)

## Requirements

Obsidian 1.14 or later with the **Bases** core plugin on (it provides the Kanban view). Works on desktop and mobile.

## Make a board

Click the Kanban icon in the left ribbon (or run **New Kanban board…**, or right-click a folder → **New Kanban board here**). Give the board a name, list its columns, and press **Create board**. The board opens, ready for its first card: press **+ New** in a column.

A board is a `.base` file beside a folder of the same name, one note per card. The base shows only notes whose `board` property matches its name, so a board never fills up with the rest of your vault; the column is the card's `status`.

<details>
<summary>What the command writes (or how to make a board by hand)</summary>

`Projects.base`:

```yaml
filters:
  and:
    - board == "Projects"
formulas:
  order: if(position.isType("number"), position, 1000000)
views:
  - type: kanban
    name: Board
    filters:
      and:
        - status != "Archive"
    groupBy:
      property: status
      direction: ASC
    groupOrder:
      - "To do"
      - "Doing"
      - "Done"
    order:
      - file.name
      - labels
    sort:
      - property: formula.order
        direction: ASC
      - property: file.ctime
        direction: ASC
newItemFolder: "Projects"
```

Listing `labels` in `order` is what gives each card its chip row. The sort keeps cards where you drop them, and puts cards without a `position` last. The plugin works on any Kanban view whose cards have a `board` property, so you can add views or change this one in the base's own settings.

A card is an ordinary note; the plugin only ever edits its frontmatter:

```yaml
---
board: Projects
status: To do
position: 3
labels: [Launch]
priority: high
due: 2026-12-10T17:00
estimate: 1h30m
blocked_by:
  - "[[Record the demo video]]"
---
```

Everything after `status` is optional.

</details>

## Features

- **New Kanban board**: a short form (name, columns, folder) makes a board that shows only its own cards. See [Make a board](#make-a-board).
- **Archive / Restore**: one-tap button on each card. Archiving remembers the column (`archived_from`) and the date (`archived_on`); restoring puts the card back. Each archive shows **Undo** for 5 seconds, which puts the card back exactly where it was.
- **Celebrations** (on by default): a little confetti when you archive a card that's been on the board 90 days or more (adjustable). CSS only, about a second, and skipped when your system's Reduce motion setting is on.
- **Archive folders**: an archived card moves into an `Archive` folder next to it, and back out when restored, so old cards stop crowding your file list. Boards don't change, because a base finds cards by `board`, not by folder. On by default; it only moves cards you archive from then on, and the command "Move archived cards into Archive folders" sorts older ones.
- **Archived button**: in the board's toolbar, next to Labels. It lists the board's archived cards with a search box; open a card, restore it, or mark it Keep. The archive options below are there too, so you don't need the settings tab.
- **Hide archived cards from search** (off by default): adds the Archive folders to Obsidian's Excluded files, so archived cards leave search, the graph and link suggestions. Bases leave out excluded notes, so the board's own Archive view goes empty; use the Archived button instead.
- **Delete long-archived cards** (off by default): choose 7 to 365 days and archived cards older than that go to the trash, where you can recover them. Cards in an `Archive/Keep` folder are never deleted; "Keep (never auto-delete)" in an archived card's menu moves one there.
- **Move to column…**: from the card's right-click menu or the command palette.
- **Labels**: colored chips and a colored stripe on the card. A **Labels** button in the board's toolbar (also in the card menu and the new-card form) opens Manage labels, where one click picks a label's color, the star keeps a label on offer on that board even when no card has it, and the pencil renames a label on every card and repeat (typing another label's name merges the two). Pickers list starred labels first, then the board's most used.
- **Drag to reorder**: drop a card anywhere in a column and it stays there. Commands (assign hotkeys if you like) move the current card up, down, to the top or to the bottom.
- **Priority, due date, estimate**: drawn as one compact strip at the start of the labels row, so cards don't grow a row for each:
  - priority is a red, orange or blue flag (High, Medium, Low);
  - due date is a countdown (`3d`, `today`, `5h`, `2d late`) colored by urgency; hover for the full date;
  - estimate is how long a card should take (`30m`, `2h`, `1h30m`, `1d` = 8h), with a clock.
- **Dependencies**: "Blocked by…" in the card menu picks the cards (on any board) this one waits on, saved as links in `blocked_by`. A small link icon shows while any of them is unfinished; hover for their names, click to list and open them. Nothing is enforced. A blocker counts as finished in Archive or in the columns named in settings (default `Done`).
- **Repeating cards**: "Repeat…" in a card's menu, or the **Repeats** button in the board's toolbar, sets a card to come back daily, on weekdays, weekly on a chosen day, monthly on a chosen date (or the last day), or every few days. On its day a copy appears on top of the column you pick, with the card's labels, priority, estimate and notes. By default a new copy waits while the last one is still open, so nothing piles up; turn on **Pile up** for a repeat where every copy counts. Missed days aren't made up. The Repeats panel lists each repeat with its next date, and pauses, changes, copies now or stops one. The repeat itself is a note in the board folder's `Repeats` folder, off the board. Any device can add copies; each copy's file name carries its date, a device waits for its first check (10 minutes after opening) before adding one, and a copy made twice is archived.
- **Card history**: each card records when it was made (`created`), when it last changed column (`moved_on`), and its last 20 column changes (`history`, like `2026-12-08 09:12 · To do → Doing`), however the change was made. "History" in the card's menu shows them with the time spent in each column. `archived_on` keeps the archive date. Can be turned off in settings.
- **Card bar**: an open card note gets a thin bar above it with its priority, due date, estimate and labels. Click one to set or change it with the same quick pickers the board uses; unset ones show a faint "+ Due" and so on. The due-date picker has Today, Tomorrow and Next week buttons. It can be turned off in settings.
- **"+ New" form**: title, notes, and optional priority, due date, estimate and labels. It writes the finished card in one go, so sync services don't split it into duplicate notes.
- **Card name checks**: a card's title is its file name, and file names have limits that differ between Windows, Android, iOS and macOS. A small warning icon shows on cards that break one: red for a name some system can't store (`* ? < > " | : \`, a trailing dot or space, a reserved name like `CON`, over 240 bytes), orange for characters that break links to the card (`# ^ [ ]`). Hover for the reasons; click to rename it to a safe name. Length alone shows no icon. The "+ New" form shows the same reasons as you type, and warns as a title nears the file-name limit (past 180 of 240 bytes) so you can move details to Notes; a title too long for a file name is shortened, with the full title at the top of the note. On desktop, cards with characters iOS or Windows can't use are still renamed to lookalikes automatically.

Every action edits the card's frontmatter; archiving can also move the note, as above.

Don't add a board's main card folder to Excluded files yourself: Bases leave out excluded notes, so the board would empty. "Hide archived cards from search" excludes only the Archive folders.

The strip is drawn in the labels row, so a board shows priority, due date and estimate when its Kanban view lists `labels` as a property. The values are read straight from each card's note; the view doesn't need to list them.

### Commands

New Kanban board…, Archive, Restore, Move to column…, Toggle a label…, Set priority…, Set due date…, Set estimate…, Set blockers…, Repeat…, Show history (each for the open card), Show repeats of current board…, Make repeats from a habit list…, Move card up / down / to top / to bottom, Manage label colors…, Show archived cards of current board…, and Move archived cards into / out of Archive folders. Archive is offered only for a card on the board, and Restore only for an archived one. None has a default hotkey.

### Settings

- **Phone drag hold**: how long to hold a card on a phone or tablet before it drags (default 200 ms).
- **Columns that count as finished**: a blocker in one of these columns no longer counts (default `Done`; Archive always counts).
- **Show the card bar in card notes**: on by default.
- **Celebrations**: on by default. **Confetti for cards older than**: 90 days (30 to 365).
- **Record card history**: on by default. Off stops new entries; nothing is removed.
- **Make repeat copies on this device**: on by default. Turn it off on all but one device if your sync is slow and copies come out twice.
- **Move archived cards into an Archive folder**: on by default.
- **Hide archived cards from search**: off by default. Turning it off removes only the Excluded files entries it added.
- **Delete archived cards after**: Off (default), or 7 to 365 days. Cards archived before you turn it on count from that day, so nothing old is deleted at once.
- **Label colors**: the same choice as the Manage labels window.

## Privacy

The plugin works only inside your vault and makes no network requests. To find cards, labels and blockers it reads the frontmatter of your notes through Obsidian's metadata cache, which is why it lists every note's path. It only changes card notes (notes with a `board` property): it edits their frontmatter, creates a note when you add a card, moves archived cards into and out of Archive folders, renames a card when you choose "Fix name", and on desktop renames a card whose file name iOS or Windows can't open. Besides cards, it creates only what you ask for with **Create board**: that board's new `.base` file and empty folder; it never edits an existing `.base`. Repeating cards add copies to their board on schedule (create only, never overwriting), and keep their schedule in a note in the board's `Repeats` folder. It never deletes notes unless you turn on "Delete archived cards after", and then only sends archived cards past your limit to the trash.

Release files are built by GitHub Actions with a signed provenance attestation, so you can check they came from this repo:

```sh
gh attestation verify main.js --repo altoncheng/kanban-card-actions
```

See [SECURITY.md](SECURITY.md) for what the plugin promises never to do, how CI checks it, and how to report a problem.

## Install

In Obsidian: Settings → Community plugins → Browse, search for **Kanban Card Actions**, then Install and Enable. Or open its [page in Obsidian's plugin directory](https://community.obsidian.md/plugins/kanban-card-actions) and press **Add to Obsidian**.

Or by hand: download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/altoncheng/kanban-card-actions/releases/latest) into `<vault>/.obsidian/plugins/kanban-card-actions/`, then turn the plugin on in Settings → Community plugins.

## Development

The plugin source is in `src/`: one `.js` file per feature (history, repeats, labels, archive and so on) and `plugin.css`. Obsidian loads a single `main.js`, so `npm run build` copies the `.js` files into it one after another, in the order `src/build-order.txt` lists, each under a `// ---- src/<file> ----` line; `styles.css` is `plugin.css`. Each gets one "built from" header line and nothing else changes. There is no bundler and no dependency, so the released files are the source, and Obsidian's build verification can rebuild and compare them.

```sh
npm run check                          # syntax check, tests and build (Node 20+)
npm run deploy -- "/path/to/vault"     # copy into the vault's plugin folder(s)
```

Features start as a spec in `specs/`. See `AGENTS.md`.

## License

MIT
