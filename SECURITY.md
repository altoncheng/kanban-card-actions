# Security

An Obsidian plugin runs with the same access as Obsidian itself, so you are trusting
every update. This page says what this plugin promises and how you can check.

## What the plugin will never do

- Make network requests or load anything from the internet.
- Run generated code (`eval`, `new Function`) or load any module besides Obsidian's own API.
- Delete or trash notes, or read and write files outside Obsidian's vault API.
- Change notes other than cards (notes with a `board` property). On cards it edits
  frontmatter, creates a note when you add a card, and on desktop renames a card whose
  file name iOS or Windows can't open.

`tests/security.test.js` checks these on every pull request and before every release,
so a change that breaks one can't merge or ship without the test being changed in
plain sight.

## Checking an update

- There is no build step: the `main.js` you install is the same file as in the repo.
- Every release's notes link the full code diff from the previous release.
- Release files are built by GitHub Actions and signed. Check a downloaded file with:

  ```sh
  gh attestation verify main.js --repo altoncheng/kanban-card-actions
  ```

## Reporting a problem

Please report security problems privately through
[GitHub's private vulnerability reporting](https://github.com/altoncheng/kanban-card-actions/security/advisories/new),
not in a public issue.
