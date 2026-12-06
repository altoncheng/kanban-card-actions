# Spec: declutter card notes

- **Status:** Implemented
- **Date:** 2026-12-05

## Why

On a Bases Kanban every card is its own note, so a busy board puts hundreds of
small notes into search, the quick switcher, link suggestions, the graph and the
file list. Most of them are archived cards nobody needs to see again. The old
Kanban plugin kept a whole board in one file, so it never had this problem.

## What

Two settings. The Archive folder is **on by default**; deleting is **off by
default**. Updating the plugin never moves existing cards or deletes anything on
its own: only cards archived after the update move.

### 1. Archive folder

Setting: **"Move archived cards into an Archive folder"**, on by default (also for
people updating, since it only acts on cards they archive from then on).

- The card's **home folder** is the folder it lives in, or for a card in
  `…/Archive` or `…/Archive/Keep`, the folder above `Archive`.
- **Archiving** on this device (the Archive button or menu item, "Move to column…"
  Archive, or dragging the card into the Archive column) moves it into
  `<home>/Archive/`, creating the folder if needed.
- **Leaving Archive** on this device (Restore, "Move to column…", or dragging out
  of the Archive column) moves it back to `<home>/`.
- Only moves made on this device are followed. A card archived on another device
  moves when that device does it, so two devices never move the same file at once.
- Moves use Obsidian's own rename, so links follow when "Automatically update
  internal links" is on.
- If a note with the same name is already there, the moved card gets the plugin's
  usual collision name (`Name (2).md`, case and Unicode form ignored).
- Boards are not affected: a base finds cards by their `board` property, not by folder.
- Command **"Move archived cards into Archive folders"** sorts cards archived
  before the setting was on. It says how many cards it will move and warns that
  phones need time to sync a large move; nothing moves until you confirm.
  **"Move archived cards out of Archive folders"** is the reverse.

### 2. Hide card folders from the rest of the vault: dropped

Tested 2026-12-05 on Obsidian 1.15.1: adding a board's card folder to **Files and
links → Excluded files** made its base show **0 results**. Bases leave out excluded
notes, so excluding card folders would empty the boards. No setting; the README
says so, and suggests excluding only the `Archive` folders (see 1) if people want
archived cards out of search, at the cost of the base's Archive view going empty.

### 3. Delete long-archived cards

Setting: **"Delete archived cards after"**: Off (default), 7, 14, 30, 60, 90, 180
or 365 days.

- Off by default, and nothing else in the plugin turns it on.
- Archiving writes `archived_on: YYYY-MM-DD`; leaving Archive removes it.
- A card's age counts from `archived_on`. A card with no readable `archived_on`
  (archived before this version, by hand, or on a device without the plugin)
  counts from the day the setting was turned on, which the plugin remembers. So
  turning it on deletes nothing old at once, and no notes are rewritten to stamp them.
- A card is deleted only when **all** of these hold: it has a `board` property,
  its status is Archive, it is **not in a Keep folder**, and its age is more than
  the chosen number of days.
- **Keep folder.** `<home>/Archive/Keep/` is the protected archive: cards there are
  never auto-deleted. While the setting is on, an archived card's menu has
  **"Keep (never auto-delete)"**, which moves it there, and a kept card's menu has
  **"Allow auto-delete"**, which moves it back to `Archive/`. Moving a note into
  the folder by hand works too. Restore from Keep goes back to the home folder.
  The setting's description explains the Keep folder.
- "Deleted" means Obsidian's normal delete, which follows the user's **Files and
  links → Deleted files** setting (system trash or the vault's `.trash`), so it can
  be undone. Never a permanent delete.
- The check runs when Obsidian starts and every 6 hours while it stays open. When
  it deletes anything, a notice says how many cards went to the trash.
- Choosing a number of days asks for confirmation first, saying how many cards
  would be deleted today and that they go to the trash. Cancel leaves it off.
- **Promise change:** SECURITY.md and the README change from "never deletes notes"
  to "never deletes notes unless you turn on 'Delete archived cards after' (off by
  default); then it only moves archived cards older than your limit, outside a
  Keep folder, to the trash." `tests/security.test.js` allows the delete call in
  exactly one place, the function that does this check.

## Non-goals

- Deleting cards in any column other than Archive.
- Permanent deletion or emptying the trash.
- Moving cards that aren't archived, or changing how boards are filtered.
- Following moves made on other devices.

## Acceptance criteria

- [x] Home folder: `A/B.md`, `A/Archive/B.md` and `A/Archive/Keep/B.md` all have home `A`; a card at the vault root has home root; `Archive/B.md` at the root has home root.
- [x] Target paths: archive → `<home>/Archive/B.md`, keep → `<home>/Archive/Keep/B.md`, restore → `<home>/B.md`; a card already where it belongs needs no move.
- [x] Name collisions use `Name (2).md`, `Name (3).md`, … (case and Unicode form ignored).
- [x] The Archive-folder setting defaults to on, also when loading saved settings that predate it; delete defaults to off.
- [x] Expiry: only `board` + status Archive + not in Keep + age over the limit; age from `archived_on`, else from the day the setting was turned on; off means nothing is due; an unreadable date falls back to the setting's day.
- [x] The security test allows trash/delete only inside the expiry function and still fails on a planted delete anywhere else.
- [x] (manual) Archive and restore move the file and the board doesn't change (verified 2026-12-05 on a test card). Dragging into and out of an Archive column is not yet tried: the test board hides Archive from its board view. Drag reorder still works after the drop refactor.
- [ ] (manual) Bulk commands confirm first, then move.
- [x] (manual) Keep and back to Archive move the card; an expired card went to the trash, the same card in Keep was not due, and only the test card was due (verified 2026-12-05 through the plugin's methods, not the menu).

## Test mapping

| Criterion | Test file / case |
|---|---|
| home folder, target paths, collisions | `tests/declutter.test.js` |
| setting defaults | `tests/declutter.test.js` |
| expiry | `tests/declutter.test.js` |
| security allowance | `tests/security.test.js` |

## Open questions

- None.
