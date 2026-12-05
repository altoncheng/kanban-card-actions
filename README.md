# Kanban Card Actions

An Obsidian plugin that adds Trello-style card actions to the **Bases Kanban** view.

![Demo: card chips, dependencies, one-tap archive, drag to reorder, the new-card form and label colors](docs/demo.gif)

## How boards are set up

A board is a `.base` file whose filter is `board == "<Board name>"`, with a Kanban view grouped by `status`. Each card is a note with frontmatter like:

```yaml
---
board: Goals
status: Next actions
position: 3
labels: [health]
priority: high
due: 2026-12-10T17:00
estimate: 1h30m
---
```

Sort the Kanban view so cards without a `position` go last, then by creation time. In the `.base` file:

```yaml
formulas:
  order: if(position.isType("number"), position, 1000000)
views:
  - type: kanban
    sort:
      - property: formula.order
        direction: ASC
      - property: file.ctime
        direction: ASC
```

## Features

- **Archive / Restore**: one-tap button on each card. Archiving remembers the column (`archived_from`), restoring puts the card back.
- **Move to column…**: from the card's right-click menu or the command palette.
- **Labels**: colored chips and a colored stripe on the card. A **Labels** button in the board's toolbar (also in the card menu and the new-card form) opens Manage labels, where one click picks a label's color.
- **Drag to reorder**: drop a card anywhere in a column and it stays there. Commands (assign hotkeys if you like) move the current card up, down, to the top or to the bottom.
- **Priority, due date, estimate**: drawn as one compact strip at the start of the labels row, so cards don't grow a row for each:
  - priority is a red, orange or blue flag (High, Medium, Low);
  - due date is a countdown (`3d`, `today`, `5h`, `2d late`) colored by urgency; hover for the full date;
  - estimate is how long a card should take (`30m`, `2h`, `1h30m`, `1d` = 8h), with a clock.
- **Dependencies**: "Blocked by…" in the card menu picks the cards (on any board) this one waits on, saved as links in `blocked_by`. A small link icon shows while any of them is unfinished; hover for their names, click to list and open them. Nothing is enforced. A blocker counts as finished in Archive or in the columns named in settings (default `Done`).
- **"+ New" form**: title, notes, and optional priority, due date, estimate and labels. It writes the finished card in one go, so sync services don't split it into duplicate notes.
- **File name fixes**: on desktop, cards named with characters iOS or Windows can't use are renamed to lookalikes.

Every action only edits the card's frontmatter.

The strip is drawn in the labels row, so a board shows priority, due date and estimate when its Kanban view lists `labels` as a property. The values are read straight from each card's note; the view doesn't need to list them.

## Install

Until it's in Obsidian's community plugin list: download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/altoncheng/kanban-card-actions/releases/latest) into `<vault>/.obsidian/plugins/kanban-card-actions/`, then turn the plugin on in Settings → Community plugins. Needs Obsidian 1.14 or later (Bases with the Kanban view).

## Development

No build step: `main.js`, `manifest.json` and `styles.css` are the plugin.

```sh
npm run check                          # syntax check + tests (Node 20+)
npm run deploy -- "/path/to/vault"     # copy into the vault's plugin folder(s)
```

Features start as a spec in `specs/`. See `AGENTS.md`.

## License

MIT
