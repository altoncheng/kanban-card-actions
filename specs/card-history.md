# Spec: card history (created, moves, archived)

- **Status:** Verified (two-device check open)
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

**Which changes are recorded.** Every status change, however it happened (board,
menu, properties panel, another device, a script). The rule is simple: the last
line of `history` always names the card's current status. When the plugin sees a
card whose status differs from that line, it adds one line. A device that
receives the change by sync usually receives the new line with it, sees they
already match, and adds nothing, so two devices don't log the same change.
The time on the line is when the file was last changed, so a change made while
the plugin wasn't running still gets roughly the right time. Reordering cards
within a column is not a status change and is never recorded.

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

- [x] A move appends "date time · From → To" and sets `moved_on`; history keeps the last 20 lines.
- [x] A card without `created` gets it from the file's creation date marked approximate on its first recorded move.
- [x] "+ New" and repeat copies write `created` and a first history line.
- [x] A card whose status matches the last history line gets nothing added (no duplicate after sync); reordering within a column adds nothing.
- [x] (manual) A status changed outside the board (properties panel, script) gets one line, timed from the file's last change.
- [x] Time-in-column for the History window is computed from the lines (last open line counts to now).
- [x] (manual) Setting off: no writes to `created`, `moved_on` or `history`.
- [x] (manual) A status change on the board (Move to column, a drag of a card with no history, which got the approximate first line) and a file edit each add one line; an Archive adds one. With Mac and iPhone both open: not yet tried.

## Test mapping

| Criterion | Test file / case |
|---|---|
| line format, last status | `tests/history.test.js` "stamps and lines" |
| one line per change, no duplicate | `tests/history.test.js` "a status change adds one line" |
| older cards | `tests/history.test.js` "first recorded move of an older card" |
| 20-line cap | `tests/history.test.js` "history keeps the last 20 lines" |
| time in column | `tests/history.test.js` "time in each column" |
| new cards | `tests/history.test.js` "new cards get created and a first line" |

## Open questions

- None yet.
