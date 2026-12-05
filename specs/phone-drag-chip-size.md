# Spec: shorter hold to drag on phones; matching chip sizes

- **Status:** Implemented
- **Date:** 2026-12-05

## Why

On iPhone a card only starts dragging after a long hold: the Kanban uses the
browser's own drag, and iOS decides that hold, so no setting can shorten it. Label
chips and the due chip also came out at different sizes on the phone.

## What

**Phone drag.** On a phone or tablet, holding a card still for 200 ms (a finger may
wander 8 px) starts the plugin's own drag: the card lifts, the board stops
scrolling, and the same accent line as on desktop shows where it will land. Moving
past 8 px before then is a scroll, as before. Releasing over a column writes the new
position, and the new `status` when the column changed; releasing outside any
column does nothing. Held near the board's left or right edge, the board scrolls
sideways; near a column's top or bottom, the column scrolls. The tap that ends a drag
doesn't open the card. A long hold that never moves still lets the card's menu open.
Settings → Kanban Card Actions → **Phone drag hold**: 150, 200 (default), 250 or 400 ms,
or "Phone's own" to keep the system drag. Desktop is unchanged.

**Chip size.** Label chips and the strip's chips (flag, due countdown) share one
fixed size: 13 px tall, 9 px text (1.8.0; since 1.8.1, 15 px tall with 10 px text, see the card spacing fix). Nothing inside a label chip can stretch it, and the labels row drops the rendered value's 4 px top and bottom padding, which had left the chips a 6 px box that cropped them.

## Non-goals

- Changing the hold of the system drag (not possible from a page).
- Drag-and-drop of several cards at once.

## Acceptance criteria

- [x] A finger that moves 8 px or less is still holding; more is a scroll.
- [x] Edge scrolling is zero in the middle, grows toward an edge, is signed by side, and is capped.
- [x] (manual, phone) A 200 ms hold drags a card within and across columns; a quick swipe still scrolls; the card doesn't open after the drop.
- [ ] (manual, phone) Label chips and the due chip are the same height.

## Test mapping

| Criterion | Test file / case |
|---|---|
| slop | `tests/touch.test.js` "a still finger is a hold…" |
| edge scroll | `tests/touch.test.js` "edge scroll…" |

## Open questions

- None.
