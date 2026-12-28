# Spec: optional fields on new cards; label colors from the board

- **Status:** Verified
- **Date:** 2026-12-04

## Why

Priority, due date, estimate and labels can only be set after a card exists, one
right-click form at a time. Label colors can only be picked in the plugin's
settings tab, which is hard to find from a board.

## What

**New card form.** Below the title and notes, four optional rows, all empty by
default:

- **Priority:** None / High / Med / Low buttons with a colored flag. None is
  selected at first.
- **Due:** a date picker, with the countdown shown beside it (`6d left`). Time of
  day is not offered here; the card's "Set due date…" form still sets one.
- **Estimate:** quick picks (30m, 1h, 2h, 1d) and a text box for anything else.
  A pick fills the box; the box is read with the same rules as the estimate form
  and saved normalized (`90m` → `1h30m`). An unreadable estimate blocks Add with a
  message under the row; nothing is written.
- **Labels:** the board's existing labels as chips, tap to toggle, colored as on
  the cards; a **+** opens a small box to add a new label (Enter adds it, selected,
  without adding the card). A palette button opens Manage labels.

Add still writes the finished note in one write: frontmatter holds `board`,
`status`, then only the fields that were set. Unsaved values stay in the draft
like the title and notes do. Enter in the title still adds the card at once.

**Manage labels.** A window listing the board's labels (plus any just added in
the new-card form). Each row shows the label as a chip and nine swatches: the
eight palette colors and gray. Clicking a swatch sets that label's color; clicking
the label's current set color returns it to automatic. The automatic color is
marked with a dashed ring and the word "auto". Colors are the same setting the
settings tab edits, so a label's color applies on every board, and cards repaint
at once.

**Renaming a label (1.17.0).** A pencil beside each label opens a name field. Before
saving it says where the change lands ("2 cards on this board, 1 card on other
boards, 1 repeat"). Rename changes the label on every card and every repeat note
in the vault, since labels and their colors are shared across boards; repeats are
included so new copies don't bring the old name back. The color moves to the new
name unless the new name already has one. Typing the name of another label merges
the two: the hint says so, the other label's spelling is used, and a card with both
keeps one. A case-only change ("work" → "Work") is a rename. A note that can't be
written keeps the old name and the old color stays for it; the notice counts the
failures.

- [x] (manual) Rename a label: cards and the repeat note change, the color follows, the panel repaints. Merge into another label: one label per card, the existing spelling kept. (2026-12-07, desktop.)

**Starred labels (1.18.0).** Labels were only offered while some card had them, so a
label a workflow removes (one that sorts a card, then is replaced or archived away)
vanished from the pickers. A star beside each label in Manage labels keeps it on offer
on that board, used or not. The new-card form, the Labels picker and Manage labels list
starred labels first, in the order they were starred, then the rest by how many of the
board's cards have them (archived cards count), ties A to Z. Stars are per board, saved
in the plugin's settings as `starredLabels: { board: [labels] }`, and follow a rename.
Nothing is selected in advance on a new card.

- [x] (manual) Star a label no card has: it leads the new-card form's chips and the Labels picker. (2026-12-28, desktop.)

Opens from: a **Labels** button in the board's toolbar, just before Sort (1.7.0;
only on card boards, styled like the toolbar's own buttons); the palette button in
the new-card form; "Manage labels…" in a card's right-click menu; and the command
"Manage label colors…" (the current card's board, or every label when no card is
open).

## Non-goals

- Renaming or deleting a label across cards.
- Colors outside the theme palette (hex picker).
- Per-board colors for the same label name.

## Acceptance criteria

- [x] Given only board and status, the new card's frontmatter is exactly `board` and `status`.
- [x] Given priority, due, estimate and labels, they follow `status` in that order; priority is lowercase, estimate normalized, labels a YAML list.
- [x] An estimate that can't be read returns an error for `estimate` and no frontmatter; blank fields are skipped, not errors.
- [x] An unknown priority or unreadable due date returns an error for that field.
- [x] Labels are trimmed, blanks dropped, and duplicates (ignoring case) kept once in first-seen spelling; names needing quotes are quoted.
- [x] Clicking a swatch sets that color; clicking the label's current set color returns it to automatic.
- [x] (manual) A card board's toolbar shows Labels before Sort and it opens Manage labels for that board; a base that isn't a card board has no Labels button.

## Test mapping

| Criterion | Test file / case |
|---|---|
| board and status only | `tests/new-card.test.js` "only board and status" |
| field order and format | `tests/new-card.test.js` "fields follow status in order" |
| unreadable estimate | `tests/new-card.test.js` "unreadable estimate blocks; blanks skip" |
| bad priority / due | `tests/new-card.test.js` "bad priority or due blocks" |
| labels cleanup | `tests/new-card.test.js` "labels are cleaned and quoted" |
| starred first, then most used | `tests/new-card.test.js` "starred labels come first, then the most used" |
| stars per board, kept through a rename | `tests/new-card.test.js` "a board offers its own starred labels", "renaming a label renames its star", "starring saves per board" |
| swatch toggling | `tests/new-card.test.js` "swatch click sets or clears" |

## Open questions

- None.
