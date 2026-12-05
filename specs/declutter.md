# Spec: declutter card notes

- **Status:** Draft
- **Date:** 2026-12-05

## Why

On a Bases Kanban every card is its own note, so a busy board puts hundreds of
small notes into search, the quick switcher, link suggestions, the graph and the
file list. Most of them are archived cards nobody needs to see again. The old
Kanban plugin kept a whole board in one file, so it never had this problem.

## What

Three settings. The Archive folder is **on by default**; hiding folders and
deleting are **off by default**. Updating the plugin never moves existing cards or
deletes anything on its own: only cards archived after the update move.

### 1. Archive folder

Setting: **"Move archived cards into an Archive folder"**, on by default (also for
people updating, since it only acts on cards they archive from then on).

- **Archive** moves the card into an `Archive` subfolder of the folder it is in
  (`Goals Kanban/Fix the gate.md` → `Goals Kanban/Archive/Fix the gate.md`),
  creating the subfolder if needed. Status and `archived_from` are set as today.
- **Restore** moves it back to the parent folder and then sets the column as today.
- Moves use Obsidian's own rename, so links to the card follow it when "Automatically
  update internal links" is on, like any rename.
- If a note with the same name is already there, the moved card gets the plugin's
  usual collision name (`Name (2).md`).
- Boards are not affected: a base finds cards by their `board` property, not by folder.
- Command **"Move archived cards into Archive folders"** sorts cards that were
  archived before the setting was on. It first says how many cards it will move
  and warns that phones need time to sync a large move; nothing moves until you
  confirm. A matching command moves them all back out.
- A card archived by a board drag (into the Archive column) is moved too.

### 2. Hide card folders from the rest of the vault

Setting: **"Hide card folders from search and the graph"**.

- New setting; the plugin doesn't touch Excluded files today.
- Turning it on adds the folder of each board's cards (the base's new-card
  folder) to Obsidian's **Settings → Files and links → Excluded files**, and
  turning it off removes exactly the entries the plugin added. Entries the user
  added by hand are never touched.
- Obsidian then leaves those notes out of search, the graph and unlinked
  mentions, and shows them less in the quick switcher and link suggestions.
- A note in the setting says the user can instead exclude only the `Archive`
  folders by hand.
- **Must be checked before building:** that a base still lists notes in excluded
  folders. If it doesn't, this setting is dropped and the README explains why.

### 3. Delete long-archived cards

Setting: **"Delete archived cards after … days"**: blank (off) or a whole number
of days, at least 7.

- Archiving now also writes `archived_on: YYYY-MM-DD`; Restore removes it.
- Off by default, and nothing else in the plugin turns it on.
- A card is deleted only when **all** of these hold: it has a `board` property,
  its status is Archive, its `archived_on` is more than the chosen number of
  days ago, and its note has no text below the frontmatter. A card with notes in
  it is never auto-deleted; that is the only "keep" rule, with no per-card switch. A card in the Archive column with no `archived_on` (archived before
  this version, or by hand) gets today's date the first time it is checked, so its
  clock starts then and nothing old is deleted the moment the setting is turned on.
- "Deleted" means Obsidian's normal delete, which follows the user's
  **Files and links → Deleted files** setting (system trash or the vault's
  `.trash` folder by default), so it can be undone from there. It is never a
  permanent delete.
- The check runs when Obsidian starts and once a day while it stays open. When it
  deletes anything, a notice says how many cards went to the trash.
- When the setting is first set, a confirmation says how many cards would be
  deleted today (normally none, because of the clock rule) and that they go to
  the trash.
- **Promise change:** SECURITY.md and the README change from "never deletes
  notes" to "never deletes notes unless you turn on the long-archived setting
  (off by default), and then only moves empty archived cards older than your
  limit to the trash."
  `tests/security.test.js` allows the delete call in exactly one place, the
  function that does this check, and keeps failing on deletes anywhere else.

## Non-goals

- Deleting cards in any column other than Archive.
- Permanent deletion or emptying the trash.
- Moving cards that aren't archived, or changing how boards are filtered.
- Hiding cards from the file list (Obsidian has no setting for that; collapsing
  the folder, or the Archive folder, is the answer).

## Acceptance criteria

Each unchecked box becomes a failing test in `tests/` before implementation starts.

- [ ] Archive path: a card at `A/B.md` archives to `A/Archive/B.md`; restore of `A/Archive/B.md` goes to `A/B.md`; a card already inside `Archive` doesn't get a second level.
- [ ] Name collisions in either direction use `Name (2).md`, `Name (3).md`, … (case and Unicode form ignored, as for new cards).
- [ ] The Archive-folder setting defaults to on, including when loading saved settings that predate it; with it off, archive and restore leave the file where it is.
- [ ] The bulk command lists only archived cards outside an `Archive` folder; the reverse command only cards inside one that are still archived.
- [ ] Excluded-files edit: adding the board folders keeps existing user entries, doesn't duplicate, and removing takes out only the plugin's own entries.
- [ ] `archived_on` is written on archive (local date), removed on restore and on any move out of Archive.
- [ ] Expiry: a card is due for deletion only with a `board`, status Archive, `archived_on` more than N days ago, and no text below the frontmatter (blank lines don't count); the setting defaults to off; a missing or unreadable `archived_on` is stamped today and not deleted; blank or under-7 days means off.
- [ ] The security test allows trash/delete only inside the expiry function and still fails on a planted delete anywhere else.
- [ ] (manual) On a real vault: archive and restore move the file and the board doesn't change; links to the card still work; the bulk command moves and confirms first.
- [ ] (manual) With a short test limit, an expired card goes to the trash and can be restored from it.
- [ ] (manual) Bases still show cards in an excluded folder (the check for setting 2).

## Test mapping

| Criterion | Test file / case |
|---|---|
| archive path, collisions, setting off | `tests/declutter.test.js` |
| bulk lists | `tests/declutter.test.js` |
| excluded files edit | `tests/declutter.test.js` |
| archived_on, expiry | `tests/declutter.test.js` |
| security allowance | `tests/security.test.js` |

## Open questions

- Does a base list notes in excluded folders? (Check before building setting 2.)
