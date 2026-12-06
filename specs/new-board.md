# Spec: make a Kanban board in one step

- **Status:** Verified
- **Date:** 2026-12-06

## Why

Today a new board takes Obsidian know-how: find Bases, make a base, add a Kanban
view, group it by a property, and write a filter, or the base shows every file in
the vault (Obsidian's default). Most people stop at "every file". The README's
setup section is a YAML file to copy, which is the same problem in text form.

## What

**"New Kanban board…"** opens a small form:

- **Name** (required), e.g. "Projects". It names the board, its `.base` file and
  its card folder. The same name checks as card titles apply (no `? : *` etc.),
  and a name already used by a board or file is refused with the reason shown.
- **Columns**, one per line, prefilled with `To do`, `Doing`, `Done`. Blank lines
  and repeats are dropped; at least one column is needed. `Archive` is not
  allowed as a column (the plugin uses it).
- **Where**: a folder, prefilled with the folder you started from, else the
  vault root.

**Create board** writes two things and opens the board in a new tab:

1. `<Where>/<Name>.base`: filter `board == "<Name>"` (so only this board's
   cards show, never every file), one Kanban view named Board grouped by
   `status` in the chosen column order, archived cards left out, the
   drag-order sort, and new cards saved into the card folder. It is the README
   template, filled in.
2. `<Where>/<Name>/`: the empty card folder.

Nothing else in the vault changes. The board starts empty; "+ New" in a column
adds the first card.

**Where to find it:**
- Command palette: "New Kanban board…".
- Right-click a folder in the file list: "New Kanban board here".
- A ribbon icon (the Kanban icon), so people who never open the command palette
  see it. Obsidian lets users hide ribbon icons they don't want.

**README:** the setup section leads with the command; the YAML stays as
"what the command writes, if you'd rather do it by hand".

## Security promise change (needs your OK)

SECURITY.md says the plugin only changes card notes. This adds one exception:
when you press Create board, it creates that board's `.base` file and empty
folder. It never edits or deletes an existing `.base`. The security test gains
a check that `.base` files are written only by the board-creation method.

## Non-goals (possible later)

- Turning an existing folder of notes into a board (it would edit many notes).
- Editing columns after creation (rename, reorder, add). Today that is the
  base's own settings.
- Board templates (GTD, sprint, and so on).
- Extra views (a table of all cards, an Archive view): the Archived button
  covers archived cards.

## Open questions

- None. Empty columns: checked live on 2026-12-06, a new board's Kanban view
  shows every column in `groupOrder` with its "+ New" button even with no cards,
  so no starter card is needed.

## Acceptance criteria

- [x] The `.base` text for a name and columns: board filter, Kanban view, columns in order, archive filtered out, drag-order sort, `newItemFolder`; names with quotes or YAML-special characters are quoted safely.
- [x] Column list cleaning: trims, drops blanks and repeats (case ignored), refuses `Archive` and an empty list.
- [x] Name checks: unsafe characters, reserved names and blanks are refused with a reason; a name already used by a board, `.base` file or folder is refused.
- [x] Only the board-creation method writes `.base` files (security test).
- [x] (manual) The command, folder menu and ribbon icon open the form; Create board makes the two items and opens a board showing the columns.
- [x] (manual) "+ New" on the new board adds a card into the card folder, and the card shows on the board.

## Test mapping

| Criterion | Test file / case |
|---|---|
| base text | `tests/new-board.test.js` "base file" |
| columns | `tests/new-board.test.js` "column list" |
| name checks | `tests/new-board.test.js` "board names" |
| only creation writes .base | `tests/security.test.js` |
