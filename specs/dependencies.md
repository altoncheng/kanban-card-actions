# Spec: card dependencies (visual only)

- **Status:** Verified
- **Date:** 2026-12-05

## Why

Some cards can't really start until another card is finished. Today that lives
only in your head or in the note body. A small marker on the card makes it visible
on the board, without the plugin ever stopping you from moving a card.

## What

**Stored as links.** A card lists what it waits on in a `blocked_by` property: a
YAML list of wikilinks (`- "[[Book the venue]]"`). Because they are ordinary
links, backlinks and the graph show them, and Obsidian rewrites them when a
blocker note is renamed. A blocker can be any card on any board, so dependencies
across boards work with nothing extra.

**Setting them.** "Blocked by…" in the card's right-click menu opens a search of
all cards. Cards from the same board come first; cards from other boards show
their board's name. Picking a card that is already a blocker removes it, the way
"Labels…" toggles. The card itself is not offered. "Clear blockers" appears when
the card has any. Command: "Set blockers for current card…".

**On the card.** A small link icon in the meta strip, after the estimate, with no
number. Hovering shows a tooltip naming the blockers that aren't finished yet. When every blocker is finished, the chip disappears; the `blocked_by` list
stays in the note as a record. A blocker whose note no longer exists counts as
not finished and is listed as "(missing)".

**Finished** means the blocker card is in Archive, or in a column named in the
setting "Columns that count as finished" (default: `Done`; comma-separated,
case ignored). Archive always counts. The column is the card's `status`, which
moving a card already writes, so there is no separate field to keep up to date.

**Seeing them.** Clicking the chip opens a small menu of the blockers. Each entry
shows the blocker's column, and choosing one opens that note. On a computer,
hovering the chip also outlines any of those blockers that are on screen.

**Nothing is enforced.** A blocked card moves, drags, archives and restores
exactly as it does today, with no warnings. Loops (A waits on B, B waits on A)
are allowed. They only show as chips on both cards.

## Non-goals

- Blocking or warning when a blocked card moves.
- Arrows or lines drawn between cards.
- Loop detection.
- Setting blockers in the new-card form (possible later).
- A "blocks N" marker on the blocker card itself.
- Dimming blocked cards.

## Acceptance criteria

- [x] `blocked_by` written as a list of `[[...]]` links is read back as link targets; a single string, bare names, aliases (`[[A|x]]`) and blanks are handled.
- [x] Toggling a blocker adds it when absent and removes it when present (matching ignores case); the result is a list of `[[...]]` strings, and an empty result removes the property.
- [x] A blocker is finished when its status is Archive or one of the finished columns (case ignored); a missing note is not finished.
- [x] The finished-columns setting is parsed from a comma-separated string, blanks dropped.
- [x] The meta strip gets an icon-only blocker chip whose tooltip names the unfinished blockers, including "(missing)"; no chip when none are unfinished.
- [x] (manual) "Blocked by…" lists same-board cards first, other boards labeled, not the card itself; picking toggles.
- [x] (manual) Clicking the chip lists the blockers and opens the chosen note; hover outlines on-screen blockers on the Mac.
- [x] (manual) Moving a blocked card into a finished column of its blocker, or archiving the blocker, updates the waiting card's chip without a reload.

## Test mapping

| Criterion | Test file / case |
|---|---|
| reading links | `tests/dependencies.test.js` "reads blocked_by links" |
| toggling | `tests/dependencies.test.js` "toggles a blocker" |
| finished | `tests/dependencies.test.js` "finished blockers" |
| setting parse | `tests/dependencies.test.js` "finished columns setting" |
| chip | `tests/dependencies.test.js` "blocker chip" |

## Open questions

- None. ("Blocks N" marker and dimming: decided no, 2026-12-05.)
