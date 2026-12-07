# Spec: undo archive, and small celebrations

- **Status:** Draft
- **Date:** 2026-12-06

## Why

Archiving is one tap, so a mis-tap archives the wrong card, and getting it back
means opening the Archived panel. Separately, clearing out a board is the
satisfying part of using one, and the board gives no sense of it.

## What

**Undo.** Every archive made with the plugin (the card's Archive button, the
menu, the command, a duplicate repeat) shows a notice "Archived: <title>" with an
**Undo** button for 5 seconds. Undo restores the card exactly: same column, same
place in the column, and back out of the Archive folder. Several archives in a
row each get their own notice. After 5 seconds the notice goes and the archive
stands. Dragging a card into an Archive column is not covered (Obsidian makes
that move, and the card is in plain sight).

**Celebrations** (setting "Celebrations", on by default):

- **Column cleared:** archiving the last card of a column bursts a small
  confetti over that column, about a second long.
- **Sweep:** archiving a fifth card within a minute sends a soft sweep across
  the board, about a second long. The count restarts after it shows.

Both are drawn with CSS only (no images, no sound, nothing loaded), take no
clicks, and are skipped entirely when the system's "Reduce motion" setting is on.

## Non-goals

- Undo for other actions (moves, labels, deletes).
- Sounds, streaks or scores.
- Celebrating the auto-delete sweep (it runs in the background, with nobody
  watching).

## Acceptance criteria

- [ ] Undo puts back status, position, `archived_from`, `archived_on` and the folder as they were before the archive, and records the move in history.
- [ ] The streak counter: the fifth archive within 60 seconds fires; older archives drop out; it restarts after firing.
- [ ] "Last card of a column": true only when no other unarchived card on the board has that status.
- [ ] Reduced motion or the setting off: no celebration elements are added.
- [ ] (manual) Archive → Undo within 5 seconds restores the card in its place; after 5 seconds there's no Undo.
- [ ] (manual) Confetti over a column archived empty, and the sweep on the fifth quick archive, look right in light and dark themes and on the phone.

## Open questions

- Which "clearing old cards" moment should get confetti? This draft picks
  archiving the last card of a column. Alternatives: every archive from a
  finished column (Done), or "Move archived cards into Archive folders".
- Celebrations on or off by default? This draft says on (they're small, and
  Reduce motion turns them off).
