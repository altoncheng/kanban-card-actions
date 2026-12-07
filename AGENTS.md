# AGENTS.md — Kanban Card Actions

Canonical rules for every AI agent working in this repo. `CLAUDE.md` and `GEMINI.md` are import stubs pointing here. Add a rule every time an agent does something it should not do again.

## Project

- **What this is:** an Obsidian plugin that adds Trello-style card actions to the Bases Kanban view: archive/restore, drag to reorder, labels with colors, priority, due dates, estimates, dependencies, and a "+ New" form, a card bar in open card notes, and a "New Kanban board" form. Cards are notes with a `board` property; actions edit frontmatter, and archiving can move the note into an `Archive` folder. The only delete is the opt-in long-archived sweep (`deleteExpiredCards`); the only `.base` write is "New Kanban board" (`createBoard`), which never overwrites.
- **Stack:** plain JavaScript, no bundler. Edit `src/plugin.js` and `src/plugin.css`; `npm run build` writes them to `main.js` and `styles.css` at the repo root (gitignored) with one header line added and nothing else changed, where Obsidian and the release workflow pick them up with `manifest.json`. Only the `obsidian` module may be `require`d at runtime (Obsidian does not resolve relative requires in plugins).
- **Tests:** `node --test` with no dependencies. `tests/load-plugin.js` stands in for the `obsidian` module and returns the pure helpers that `src/plugin.js` exports as `module.exports.helpers`.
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
- Bump `manifest.json` `version` for user-visible changes.

## Hard rules

- Never weaken or delete a failing test to make it pass — fix the code or flag the spec conflict to the human.
- Never loosen `tests/security.test.js` or break a promise in `SECURITY.md` without the human agreeing in the PR first.
