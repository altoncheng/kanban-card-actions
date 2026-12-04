# Kanban Card Actions

An Obsidian plugin that adds Trello-style card actions to the **Bases Kanban** view.

## How boards are set up

A board is a `.base` file whose filter is `board == "<Board name>"`, with a Kanban view grouped by `status`. Each card is a note with frontmatter like:

```yaml
---
board: Goals
status: Next actions
position: 3
labels: [health]
---
```

Sort the Kanban view by `position` (ascending) so card order is kept.

## Features

- **Archive / Restore**: one-tap button on each card. Archiving remembers the column (`archived_from`), restoring puts the card back.
- **Move to column…**: from the card's right-click menu or the command palette.
- **Labels**: colored chips and a colored stripe on the card. Pick colors in the plugin settings.
- **Safe "+ New" form**: writes the card in one go, so sync services don't split it into duplicate notes.
- **File name fixes**: on desktop, cards named with characters iOS or Windows can't use are renamed to lookalikes.

Every action only edits the card's frontmatter.

## Development

No build step: `main.js`, `manifest.json` and `styles.css` are the plugin.

```sh
npm run check                          # syntax check + tests (Node 20+)
npm run deploy -- "/path/to/vault"     # copy into the vault's plugin folder(s)
```

Features start as a spec in `specs/`. See `AGENTS.md`.
