# Spec: card history (created, moves, archived)

- **Status:** Draft
- **Date:** 2026-12-06

## Why

A card can't tell you when it was made, how long it sat in a column, or when it
moved. File dates aren't reliable for this: sync services reset them. Recording
a few dates in the card makes them survive sync and makes later views possible
(time in column, how often a repeat gets done).

## What

Three things, all in the card's frontmatter, all written by the plugin:

```yaml
created: 2026-12-06T14:03
moved_on: 2026-12-08T09:12        # last time the column changed
history:
  - "2026-12-06 14:03 · To do"
  - "2026-12-08 09:12 · To do → Doing"
  - "2026-12-10 17:40 · Doing → Archive"
archived_on: 2026-12-10            # already written today
```

- **`created`**: set when the plugin makes the card ("+ New", repeat copies).
  Cards made some other way get it the first time the plugin moves them, from
  the file's creation date, marked approximate in history (`~2026-12-01`).
- **`history`**: one line per column change, newest last, kept to the last 20
  moves so the properties panel stays short. Archive and restore are moves.
- **`moved_on`**: the time of the last move, so a base can sort or filter on it
  (e.g. "in Doing for more than a week").
- **`archived_on`** stays as it is.

**Which moves are recorded.** Moves made on this device through the board: a
drag between columns, Move to column, Archive, Restore, and status changes made
in the card bar or menu. A status changed by typing in the properties panel, by
another device or by a script isn't seen as a move here, so it isn't recorded
(the other device records its own if the plugin runs there). This keeps two
devices from both logging the same move when it syncs.

**Showing it.** The card's menu gets "History", a small window listing created,
each move, and how long the card spent in each column. The card bar shows
nothing new, so it stays light.

**Setting:** "Record card history" (on by default). Off stops new entries; it
never removes what's there.

## Non-goals

- Back-filling history for existing cards from file dates or git.
- Recording edits other than column changes (title, labels, due dates).
- Board-wide reports (cycle time charts). Possible later; the data supports them.

## Acceptance criteria

- [ ] A move appends "date time · From → To" and sets `moved_on`; history keeps the last 20 lines.
- [ ] A card without `created` gets it from the file's creation date marked approximate on its first recorded move.
- [ ] "+ New" and repeat copies write `created` and a first history line.
- [ ] Moving to the same column records nothing.
- [ ] Time-in-column for the History window is computed from the lines (last open line counts to now).
- [ ] Setting off: no writes to `created`, `moved_on` or `history`.
- [ ] (manual) Drag between columns, Move to column, Archive and Restore each add one line; a change synced from another device adds none.

## Open questions

- None yet.
