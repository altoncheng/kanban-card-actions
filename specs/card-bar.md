# Spec: card bar in card notes, and quieter name checks

- **Status:** Verified (one manual check open)
- **Date:** 2026-12-06

## Why

Opening a card to add a due date takes many clicks: add a property, type its
name, pick its type, then the date. The plugin already has quick pickers for
priority, due date, estimate and labels, but only on the board. Separately, the
name checks are noisy where they shouldn't be (a warning icon on cards that are
only long) and quiet where they should speak up (a long title while typing gets
no alert, and the form's hints are grey).

## What

**Card bar.** When a card note is open (a note with a `board` property), a thin
bar sits above it with four items: Priority, Due, Estimate, Labels.

- A set field shows its value the way the board does: a colored flag and
  "High"; the countdown in its urgency color, with the full date on hover; the
  estimate; each label in its color.
- An unset field shows a faint "+ Due" (and so on).
- Clicking an item opens the plugin's own picker for it. Nothing else changes:
  the note body is not touched, focus is not moved, and the properties panel
  stays as Obsidian draws it.
- The bar stays above the note while it scrolls, in editing and reading views,
  on desktop and phone, and in pop-out windows. It updates when the card changes.
- Setting "Show the card bar in card notes", on by default.

**Faster due dates.** The due-date picker gains Today, Tomorrow and Next week
buttons that save at once, like the estimate picker's quick picks.

**Name checks.**
- The board's warning icon shows only for characters and other name problems.
  Length alone no longer shows an icon. "Fix name" and the new-card form still
  handle length.
- The "+ New" form's length warning is about file-name limits, not style: past
  180 bytes it says "Long title: N of the 240 bytes a file name can hold on
  every system … Move details to Notes." (replacing the bare "N / 240 bytes").
  Past 240 the existing notice says the title will be shortened.
- The form's name hints use the theme's warning color instead of grey.

## Non-goals

- Blockers and column in the bar (they stay in the card's menu).
- Editing the note body or moving focus.
- Changing how Obsidian draws properties.

## Acceptance criteria

- [x] The bar's items for a card's frontmatter: priority, due, estimate, labels in that order; set ones carry text, color and a tooltip; unset ones are marked unset.
- [x] The board's name icon ignores length alone; other issues still show it.
- [x] The form hint warns about the file-name limit past 180 bytes, not at 180 or fewer, counting bytes (emoji as 4); a title past 240 gets only the shortening notice.
- [x] The due picker's quick picks give today, tomorrow and seven days from today as dates.
- [x] (manual) Opening a card note shows the bar; clicking "+ Due", then Tomorrow, sets the due date and the bar shows it without reopening.
- [x] (manual) A non-card note shows no bar.
- [ ] (manual) Turning the setting off removes the bar (not yet tried live; the code path is the same removal).
- [x] (manual) The form's hints show in the warning color.

## Test mapping

| Criterion | Test file / case |
|---|---|
| bar items | `tests/card-bar.test.js` "bar items" |
| quick due picks | `tests/card-bar.test.js` "due quick picks" |
| name icon ignores length | `tests/name-linter.test.js` "board warning icon" |
| long-title hint | `tests/name-linter.test.js` "form hint" |
