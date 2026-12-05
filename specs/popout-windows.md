# Spec: boards in pop-out windows

- **Status:** Verified
- **Date:** 2026-12-05

## Why

A Bases Kanban board opened in a pop-out window (drag a tab out, or
"Open in new window") shows none of the plugin's work: no chips, no label colors,
no archive or label buttons, no toolbar Labels button, and dragging doesn't keep
the card's place. Every observer and document listener watched only the main
window's `document`, and each window has its own `HTMLElement` class, so even an
element from a pop-out failed the plugin's `instanceof HTMLElement` checks.

## What

**Per-window setup.** Everything the plugin hangs on a document (the
MutationObserver that adds buttons and paints cards, the "+ New" click catch, the
drag-to-reorder listeners and, on phones, the touch-drag listeners) is installed
once per window: for the main window at layout ready, and for each pop-out on the
workspace `window-open` event. On `window-close` that window's observer is
disconnected and its listeners removed. Unloading the plugin tears down every
window's setup and clears the plugin's marks in every open window.

**Element-relative lookups.** Work that starts from an element uses that
element's own document and window: the drop line and the `kca-dragging` body class
go on the dragged card's document, the column under the pointer is looked up in
that document, and animation frames come from that window. `repaintAll`, the
toolbar re-check and the blocker hover highlight cover every open window. Element
tests use `nodeType`, not `instanceof`, so they hold across windows.

## Non-goals

- Dragging a card from one window's board to another window's board.
- Any change to what the plugin does inside one window.

## Acceptance criteria

- [x] A registered setup runs for each window attached, once per window, even if
      that window is attached twice.
- [x] A setup registered after windows are attached runs for those windows too.
- [x] Detaching a window runs the cleanups its setups returned (listeners removed,
      observer disconnected), and only that window's.
- [x] Detaching every window (plugin unload) runs every cleanup once.
- [x] `isElement` is true for any element node, whatever window made it, and false
      for text nodes, null and plain objects.
- [x] Live: a board in a pop-out window shows chips, label colors, archive and
      label buttons and the toolbar Labels button; "+ New" opens the plugin's form;
      dragging a card within a column keeps its place, with the drop line drawn in
      the pop-out. Closing the pop-out leaves the main window's board working.

## Test mapping

| Criterion | Test file / case |
|---|---|
| setup per window, once | `tests/windows.test.js` "runs each setup once per window" |
| late setup | `tests/windows.test.js` "a setup added later reaches attached windows" |
| detach one window | `tests/windows.test.js` "detach cleans up only that window" |
| detach all | `tests/windows.test.js` "detachAll cleans up every window once" |
| isElement | `tests/windows.test.js` "isElement works across windows" |
| live pop-out | manual, in a vault (`npm run deploy`) |

## Open questions

## Verification (2026-12-05, Obsidian 1.15.1, macOS)

Demo board opened in a pop-out after reloading 1.9.2: 10 cards, 10 archive and 10
label buttons, 12 colored chips, 8 meta strips, the toolbar Labels button. "+ New"
opened the plugin's form in the pop-out. Dragging a card to the top of its column
drew the drop line in the pop-out and kept the card there. After a second pop-out
was opened and closed, the plugin tracked 2 windows (main and the first pop-out);
the main window's board kept its decorations.
