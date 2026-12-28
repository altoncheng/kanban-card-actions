# AGENTS.md — Kanban Card Actions

Canonical rules for every AI agent working in this repo. `CLAUDE.md` and `GEMINI.md` are import stubs pointing here. Add a rule every time an agent does something it should not do again.

**Read `.cairn/rules.md` first:** Cairn's shared rules for every project (strategy first, predictive or adaptive per part, checks, no secrets). This file adds this project's own rules and wins on project matters.

## Project

- **What this is:** an Obsidian plugin that adds Trello-style card actions to the Bases Kanban view: archive/restore, drag to reorder, labels with colors, priority, due dates, estimates, dependencies, and a "+ New" form, a card bar in open card notes, and a "New Kanban board" form. Cards are notes with a `board` property; actions edit frontmatter, and archiving can move the note into an `Archive` folder. The only delete is the opt-in long-archived sweep (`deleteExpiredCards`); the only `.base` write is "New Kanban board" (`createBoard`), which never overwrites.
- **Stack:** plain JavaScript, no bundler, no dependencies. The source is split by feature in `src/` (`base.js` shared helpers and generic pickers, `names.js`, `order.js`, `board.js`, `fields.js`, `card-bar.js`, `labels.js`, `new-card.js`, `archive.js`, `history.js`, `repeats.js`, `settings.js`, `card-actions.js` the one list of card actions, and `plugin.js` the plugin class), plus `src/plugin.css`. Obsidian loads one file, so `npm run build` (via `scripts/join.js`) copies the `.js` files one after another into `main.js` in the order of `src/build-order.txt`, each under a `// ---- src/<file> ----` line, nothing rewritten; `styles.css` is `plugin.css` with a header line. Both land at the repo root (gitignored).
- **How the files fit:** they share one scope, so there are no imports between them; a top-level name must be defined only once across all files, and a file can only use another file's top-level values *while loading* (a `const` built from another `const`, `class X extends FormModal`) if that file comes earlier in `build-order.txt`. Each feature's plugin methods sit in a plain class (`class HistoryMethods { … }`) at the end of its file; `plugin.js` copies them onto `KanbanCardActions` with `addMethods`, which refuses a method name defined twice. A new `src/*.js` file must be added to `build-order.txt` (the build stops if it isn't). Only the `obsidian` module may be `require`d at runtime (Obsidian does not resolve relative requires in plugins).
- **Tests:** `node --test` with no dependencies. `tests/load-plugin.js` stands in for the `obsidian` module, joins `src/` the way the build does, and returns the pure helpers that `src/plugin.js` exports as `module.exports.helpers`.
- **Repo is meant to be public.** Never commit vault content, real card names, personal names, paths with usernames, or `data.json`.

## Workflow: spec → tests → implement

1. Every feature starts as a spec in `specs/` (copy `specs/_TEMPLATE.md`). No spec, no feature.
2. Acceptance criteria become failing tests in `tests/` before implementation.
3. Implement until tests pass, then try it in a real vault (`npm run deploy -- <vault path>`).
4. Branch and PR for every change; never commit to `main`.

## Conventions

- Match the existing style: small helpers, comments that say *why*.
- The Kanban view re-renders and recycles card elements. Add classes and CSS variables to its elements, or append our own `kca-` elements that the MutationObserver re-adds; never restructure its DOM.
- Every card element the plugin adds must stop pointer/drag events so the card's own drag and open handlers don't fire.
- A card action is one entry in `CARD_ACTIONS` (`src/card-actions.js`); the right-click menu and the commands are both built from it. Never change a command `id`: users' hotkeys hang on it.
- Bump `manifest.json` `version` for user-visible changes.

## Hard rules

- Never weaken or delete a failing test to make it pass — fix the code or flag the spec conflict to the human.
- Never loosen `tests/security.test.js` or break a promise in `SECURITY.md` without the human agreeing in the PR first.
