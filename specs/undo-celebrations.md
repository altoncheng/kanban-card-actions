# Spec: undo archive, and small celebrations

- **Status:** Implemented
- **Date:** 2026-12-06

## Why

Archiving is one tap, so a mis-tap archives the wrong card, and getting it back
means opening the Archived panel. Separately, clearing out a board is the
satisfying part of using one, and the board gives no sense of it.

## What

**Undo.** Every archive made with the plugin (the card's Archive button, the
menu, the command, a duplicate repeat) shows a notice ("Archived" over the card's name, and a bar counting down) with an
**Undo** button for 5 seconds. Undo restores the card exactly: same column, same
place in the column, and back out of the Archive folder. Several archives in a
row each get their own notice. After 5 seconds the notice goes and the archive
stands. Dragging a card into an Archive column is not covered (Obsidian makes
that move, and the card is in plain sight).

**Celebration** (setting "Celebrations", on by default):

- **Old card cleared:** archiving a card that has been on the board for 90 days
  or more bursts a small confetti over it, about a second long. A card's age
  comes from `created`, else its first history line, else the file's creation
  date (least reliable: sync can reset it). The 90 is a setting ("Confetti for
  cards older than", 30 to 365 days).

Both are drawn with CSS only (no images, no sound, nothing loaded), take no
clicks, and are skipped entirely when the system's "Reduce motion" setting is on.

## Non-goals

- Undo for other actions (moves, labels, deletes).
- Sounds, streaks or scores.
- Celebrating the auto-delete sweep (it runs in the background, with nobody
  watching).

## Acceptance criteria

- [x] Undo puts back status, position, `archived_from`, `archived_on` and the folder as they were before the archive, and records the move in history.
- [x] Card age: from `created`, else the first history line (approximate counts), else the file date; confetti only at or past the threshold.
- [ ] (manual) Reduced motion or the setting off: no celebration elements are added. (Code path and CSS media query; not tried live.)
- [x] (manual) Archive → Undo within 5 seconds restores the card in its place; after 5 seconds there's no Undo. (2026-12-06: status, position, folder and archive fields restored.)
- [x] (manual, 1.16.1) The notice shows an archive icon, "Archived" over the card's name (cut short with … when long), Undo as accent-colored text, and a thin bar that runs down over the 5 seconds (hidden with Reduce motion). (2026-12-06: checked in the dark theme on the Mac; Undo restored the card.)
- [ ] (manual) Confetti on archiving an old card looks right in light and dark themes and on the phone. (Dark theme on the Mac: fires over the card. Light theme and phone not tried.)

## Test mapping

| Criterion | Test file / case |
|---|---|
| undo restore | `tests/undo-celebrate.test.js` "undo puts the card back as it was" |
| card age | `tests/undo-celebrate.test.js` "card age" |

## Open questions

- None. Celebrations are on by default (decided 2026-12-06). The sweep on five quick archives was built, tried live and removed at the user's request (2026-12-06): confetti only.
