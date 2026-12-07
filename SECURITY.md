# Security

An Obsidian plugin runs with the same access as Obsidian itself, so you are trusting
every update. This page says what this plugin promises and how you can check.

## What the plugin will never do

- Make network requests or load anything from the internet.
- Run generated code (`eval`, `new Function`) or load any module besides Obsidian's own API.
- Read and write files outside Obsidian's vault API.
- Delete notes, unless you turn on **"Delete archived cards after"** (off by
  default). Then it only moves cards that are archived, older than the limit you
  chose, and outside an `Archive/Keep` folder to the trash, using Obsidian's own
  delete, which follows your "Deleted files" setting. It never deletes permanently.
- Change notes other than cards (notes with a `board` property). On cards it edits
  frontmatter, creates a note when you add a card, moves archived cards into and out
  of Archive folders, renames a card when you choose "Fix name" on its warning icon,
  and on desktop renames a card whose file name iOS or Windows
  can't open. The one other thing it creates: when you press **Create board** in
  "New Kanban board", that board's new `.base` file and empty card folder. It never
  edits, renames or deletes an existing `.base` file or folder.
- Repeating cards: if you set a card to repeat, the plugin makes a repeat note
  (a template, with a `repeat_board` property) in the board folder's `Repeats`
  folder, edits it when you change the schedule, and moves it to `Repeats/Stopped`
  when you stop it. On schedule it adds copies of that card to the board folder:
  it only ever creates a copy, never overwrites a file, and adds at most one copy
  per repeat per day (none while the last one is open, unless you turn on Pile
  up). A copy made twice by two devices is archived, never deleted.
- Change Obsidian's settings, except Excluded files when you turn on "Hide archived
  cards from search" (off by default). It adds only Archive folders and, when turned
  off, removes only the entries it added.

`tests/security.test.js` checks these on every pull request and before every release,
so a change that breaks one can't merge or ship without the test being changed in
plain sight. The delete call is allowed in exactly one function, the opt-in sweep, a `.base` file is written in exactly one, board creation, and repeat copies and templates are written by two functions that only create.

## Checking an update

- There is no bundling and no third-party code: the `main.js` you install is the `src/*.js` files from the repo, copied one after another in the order `src/build-order.txt` lists, each under a `// ---- src/<file> ----` line, with one "built from" comment line on top and nothing else changed (the release workflow rebuilds it with a plain shell loop and checks this).
- Every release's notes link the full code diff from the previous release.
- Release files are built by GitHub Actions and signed. Check a downloaded file with:

  ```sh
  gh attestation verify main.js --repo altoncheng/kanban-card-actions
  ```

## Reporting a problem

Please report security problems privately through
[GitHub's private vulnerability reporting](https://github.com/altoncheng/kanban-card-actions/security/advisories/new),
not in a public issue.
