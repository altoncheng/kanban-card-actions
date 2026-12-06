# Spec: Archived panel and hiding archived cards

- **Status:** Verified
- **Date:** 2026-12-05

## Why

Archive folders (1.10.0) tidy the file list, but archived cards still show in
search, the graph and link suggestions. Adding the Archive folders to Obsidian's
Excluded files hides them, which is the smoother experience, but Bases leave out
excluded notes, so the board's Archive view goes empty. People need another way
to find and restore archived cards, and the archive options are buried in settings.

## What

### "Archived" button in the board's toolbar

Next to the plugin's "Labels" button, on card boards only. It opens the
**Archived panel** for that board.

### The panel

**Options** at the top, the same values as the settings tab (changing one here
changes it there):

- **Archive folder**: "Move archived cards into an Archive folder".
- **Hide archived cards from search**: see below. Off by default.
- **Delete archived cards after**: Off / 7–365 days, with the same confirmation.

**List** of this board's archived cards (status Archive):

- A search box filters by card name.
- Newest archived first (`archived_on`, then file modified time).
- Each row shows the name, when it was archived (if known) and a "Kept" marker for
  cards in `Archive/Keep`.
- Row buttons: **Restore** (as the card menu's Restore) and **Keep** / **Unkeep**
  (moves into `Archive/Keep` or back to `Archive`). Clicking the name opens the card.
- If some of this board's archived cards are not in an Archive folder yet, a line
  offers **"Move N into the Archive folder"** (this board only, asks first).

### Hide archived cards from search

- Turning it on adds each existing Archive folder that holds cards
  (`<home>/Archive/`) to **Settings → Files and links → Excluded files**. Archive
  folders made while it is on are added as they are made.
- Turning it off removes exactly the entries the plugin added. Entries the user
  added by hand are kept, and an entry is not added twice.
- Its description says the board's Archive view will be empty and to use the
  Archived panel instead.
- Obsidian has no public API for Excluded files; the plugin uses
  `vault.getConfig`/`setConfig("userIgnoreFilters")`, which many plugins use. If it
  is missing, the option is hidden.
- Checked 2026-12-05: an excluded card's frontmatter stays in the metadata cache
  and updates on edits, so the panel and auto-delete keep working.

## Non-goals

- Replacing the board's Archive view or changing the base file.
- Per-board hide settings (one switch for all boards).
- Bulk restore.

## Acceptance criteria

- [x] Excluded-files edit: adding keeps the user's entries, skips duplicates, records only what it added; removing takes out only the recorded entries.
- [x] Archive folders to hide: from card paths, one `<home>/Archive/` per home that has archived cards in an Archive or Keep folder, no duplicates.
- [x] Panel list: only this board's archived cards, filtered by a case-insensitive name search, newest first (`archived_on`, then modified time), kept cards marked.
- [x] Settings: "Hide archived cards from search" defaults to off.
- [x] (manual) The toolbar button opens the panel on a card board; options change the settings; Restore and Keep work (verified 2026-12-05 on a test card). The bulk line shows the right count; pressing it is not tried on real data.
- [x] (manual) With hiding on, the Archive folder is in Excluded files and recorded as the plugin's; the panel still lists the card and Restore works; turning it off removes only that entry. An excluded card's frontmatter stays in the metadata cache (checked first).

## Test mapping

| Criterion | Test file / case |
|---|---|
| excluded-files edit, folders to hide | `tests/archived-panel.test.js` |
| panel list, defaults | `tests/archived-panel.test.js` |

## Open questions

- None (the metadata-cache check is done before building).
