# Spec: Card order, priority, due date and estimate

- **Status:** Agreed
- **Date:** 2026-12-04

## Why

Cards can only move left and right between columns, and nothing on a card says how
urgent it is or how much work it is. Trello-style boards let you reorder a column and
read priority, deadline and effort at a glance. This is the first round of closing
that gap; formatting, sequential cards, swimlanes, filters and dependencies come later.

## What

All values live in the card's frontmatter, like the existing actions. Each new action
appears in the card's right-click menu, the ⋯ menu of an open card, and the command
palette (so it can get a hotkey).

### 1. Reorder within a column

- **Drag and drop** is the main way: drop a card anywhere in a column and it stays at
  that spot, in its own column or a new one. No buttons are added to the cards.
  While a card is dragged, the plugin finds the column under the pointer and the
  cards just above and below the pointer (a card counts as above once the pointer
  is past its middle), and draws a thin line there. On drop, the Kanban writes the
  new `status` itself when the column changes; once that lands (within 2 seconds),
  the plugin writes the dragged card's `position` so it sits between them. If the
  status never lands, the plugin writes nothing.
  (The Kanban's own drop placeholder can't be used: in Obsidian 1.15 it marks where
  the board's sort would put the card, not the pointer, and isn't drawn within the
  card's own column. The plugin hides it during a drag so only the line shows.
  Within the card's own column the browser sends no `drop`, only `dragend`, so a
  release over the card's own column counts as a drop there. Escape also ends a
  drag with `dragend`; the page can't tell the two apart, so Escape over the
  card's own column reorders too.)
- Commands, which can get hotkeys and take no space on the card: **Move card up**,
  **Move card down**, **Move card to top**, **Move card to bottom**. The card's
  right-click menu gets Move to top and Move to bottom.
- A column's order is the order the board shows: `position` ascending (a card without
  a number counts as 1,000,000, the same as the board's `order` formula), then file
  creation time.
- Moving writes only the moved card: its new `position` is halfway between its new
  neighbours (top: first card's position − 1; bottom: last card's position + 1).
- When the neighbours have equal positions (or none), there is no halfway value, so
  the column is renumbered 1, 2, 3… in its current order first. Only cards whose
  number changes are written.
- Move up on the top card, or down on the bottom card, does nothing and says so.

### 2. Priority

- Property `priority`: `high`, `medium` or `low`. No property means no priority.
- Action **Priority…** opens a picker (High, Medium, Low, None); None removes it.
- On the board, a colored flag (no word) in the card's meta strip (see Display rule):
  High red, Medium orange, Low blue. Other values draw nothing.

### 3. Due date and time remaining

- Property `due`: a date (`2026-12-10`) or date and time (`2026-12-10T17:00`).
- Action **Set due date…** opens a form with a date field, an optional time field,
  and Clear.
- On the board, a countdown chip in the meta strip (no date text; hovering shows
  the due date and the long countdown, such as `Due 2026-12-10 · 1d left`),
  recomputed whenever the card redraws and every 10 minutes:

  | Time left | Chip | Long text (hover) | Color |
  |---|---|---|---|
  | past | `3d late` / `5h late` | `3d overdue` / `5h overdue` | red |
  | due today (date only) | `today` | `today` | orange |
  | under 24h (with a time) | `5h` / `40m` | `5h left` / `40m left` | orange |
  | 1–2 days | `2d` | `2d left` | orange |
  | 3–7 days | `5d` | `5d left` | yellow |
  | more | `12d` | `12d left` | muted |

- Days count calendar days in local time, so "tomorrow" is always `1d left`.
- No countdown on a card in the Archive column or with `done: true`.

### 4. Time estimate

- Property `estimate`: a duration such as `15m`, `2h`, `1.5h`, `1h30m`, `1d`
  (1d = 8 working hours). Saved in a normalized form (`90m` → `1h30m`).
- Action **Set estimate…** opens a form with quick picks (15m, 30m, 1h, 2h, 4h, 1d), a
  text field, and Clear. Unreadable text is refused with a message, nothing saved.
- On the board, muted text with a clock icon in the meta strip, in normalized form
  (`90m` shows as `1h30m`). Unreadable values draw nothing.

### Display rule (applies to 2–4)

Every card has the same height, and each property a view lists adds a row to all
of them, so priority, due and estimate share **one row** instead of taking three:
the `labels` row. The plugin reads them from the card's note and draws a meta strip
at the start of that row, in a fixed order: priority flag, due countdown, estimate.
The labels follow and are cut off with "…" when the row is full.

- The strip shows only when the view lists `labels`; the view doesn't need to list
  `priority`, `due` or `estimate` (if it does, those rows show the Kanban's plain
  values, unstyled).
- A card with none of the three gets no strip; its labels row looks as before.
- The strip is the plugin's own `kca-` element inside the labels row, re-added after
  each redraw like the card buttons. It is only rewritten when its content changes,
  so it can't loop with the redraw observer.
- Revised 2026-12-04 after a live test: one row per property made every Goals card
  about 64px taller.

## Non-goals

- Up/down buttons on the cards (space on a card is tight).
- Drawing priority, due or estimate on cards whose view doesn't show `labels`.
- Sorting or filtering by priority or due date (a `.base` sort/filter already can).
- Natural-language dates ("next friday"), reminders or notifications.
- Configurable property names or priority levels (later, before publishing).
- Column totals of estimates (possible follow-up).

## Acceptance criteria

Each unchecked box becomes a failing test in `tests/` before implementation starts.

**Order**
- [ ] Given a column A(1), B(2), C(3), moving C up gives C a position between 1 and 2, and writes only C.
- [ ] Moving A down puts it between B and C; moving A to bottom gives it 4; moving C to top gives it 0.
- [ ] Cards without a position sort after numbered ones, oldest first, matching the board.
- [ ] Given A, B, C all at position 2 (created in that order), moving C up renumbers to 1, 2, 3 and then places C at 1.5: A and C are written, B is not, and the order is A, C, B.
- [ ] Move up on the top card (or down on the bottom card) writes nothing.
- [ ] Cards on other boards or in other columns are never counted or written.
- [ ] A drop with card P just above the pointer places the card right after P; a drop at the top of a column (nothing above) places it first.
- [ ] The cards above and below the pointer are found by screen position, not DOM order; once the pointer is past a card's middle, that card is above it.

**Priority**
- [ ] Picking High/Medium/Low writes `priority: high|medium|low`; None removes the property.
- [ ] Chip color: high → red, medium → orange, low → blue, case-insensitive; unknown values get no color.

**Meta strip**
- [ ] Order is always priority, due, estimate; a missing or unreadable value is skipped; none at all → no strip.
- [ ] Due chip text is the short form (`1d`, `today`, `5h`, `3d late`); its hover text carries the date and the long form.
- [ ] `done: true` or Archive: no due chip, but priority and estimate still show.
- [ ] Estimate shows normalized (`90m` → `1h30m`).

**Due**
- [ ] With now = 2026-12-04 10:00 local: due `2026-12-04` → `today`/orange; `2026-12-05` → `1d left`/orange; `2026-12-09` → `5d left`/yellow; `2026-12-20` → `16d left`/muted; `2026-12-01` → `3d overdue`/red.
- [ ] Same now: due `2026-12-04T15:00` → `5h left`/orange; `2026-12-04T10:40` → `40m left`; `2026-12-04T08:00` → `2h overdue`/red.
- [ ] Unparseable `due` → no countdown, no error.
- [ ] No countdown for status `Archive` or `done: true`.
- [ ] Set due date writes `due: 2026-12-10` (date only) or `due: 2026-12-10T17:00` (with time); Clear removes it.

**Estimate**
- [ ] Parses `15m`→15, `2h`→120, `1.5h`→90, `1h30m`→90, `1d`→480, ` 2 H `→120 (minutes).
- [ ] Formats 15→`15m`, 90→`1h30m`, 120→`2h`, 480→`1d`, 600→`1d2h`.
- [ ] Refuses `abc`, `0m`, `-1h`, empty: nothing written, a notice shown.

## Test mapping

| Criterion | Test file |
|---|---|
| Order | `tests/order.test.js` |
| Priority | `tests/priority.test.js` |
| Due | `tests/due.test.js` |
| Meta strip | `tests/meta.test.js` |
| Estimate | `tests/estimate.test.js` |

Pure logic (ordering, countdown, parsing) is tested directly; the menus, forms and
painting are checked by a live run in a vault.

## Decisions

- Reordering is by drag and drop plus commands; no buttons on cards.
- 2026-12-04: drop position comes from the pointer, not the Kanban's placeholder (see §1).
- Priority, due and estimate are drawn only when the view shows the property.
- License: MIT.
