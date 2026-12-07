# Spec: security guard for every change

- **Status:** Verified
- **Date:** 2026-12-05

## Why

A plugin update runs with full access to the user's vault and computer. The README
promises that this plugin makes no network requests and only changes card notes.
That promise should be checked by CI on every PR, not just stated, so a careless or
hostile change can't merge without someone noticing.

## What

- A test scans the shipped files (the `src/*.js` files joined as the build joins them into `main.js`, and `src/plugin.css`; the build adds only a header line and per-file marker lines) and fails on anything
  that could reach the network, run generated code, load another module, touch files
  outside Obsidian's vault API, delete notes, or inject HTML.
- `SECURITY.md` lists those promises and says how to report a problem privately.
- GitHub Actions are pinned to full commit hashes, and Dependabot proposes updates
  as PRs, so a moved tag in a third-party action can't change a release build.
- Each release's notes say how to check the files and link the code diff from the
  previous release.

## Non-goals

- Proving the code is safe. The scan catches the obvious ways out, not every one;
  reading the diff is still the real review.

## Acceptance criteria

- [x] `main.js` requires only `obsidian`.
- [x] `main.js` has no network APIs (`fetch`, `requestUrl`, `request(`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `window.open`) and no `http(s)://` addresses.
- [x] `main.js` has no code generation (`eval`, `new Function`, string timers, dynamic `import()`).
- [x] `main.js` has no raw HTML injection (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`).
- [x] `main.js` never deletes or trashes notes and never uses the raw file adapter or Node/Electron modules.
- [x] `styles.css` loads nothing from outside: no `@import`, and every `url(` is a `data:` URL.
- [x] The scan itself catches a planted example of each (the test checks its own patterns).

## Test mapping

| Criterion | Test file / case |
|---|---|
| all | `tests/security.test.js` |
