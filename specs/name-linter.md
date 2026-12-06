# Spec: card name linter

- **Status:** Agreed
- **Date:** 2026-12-05

## Why

On a Bases Kanban every card is a file, and its title is the file name. File
names have limits that differ by system, and a card that breaks one can fail to
sync, fail to open, or hang Obsidian on another device. The "+ New" form already
fixes names silently, and desktop renames cards with characters iOS can't use, but
nobody is told why, and cards made any other way (Obsidian's own popover, the
phone, renaming the file) are never checked.

## What

### The rules

| Rule | Level | Why |
|---|---|---|
| `* ? < > " \| : \` in the name | problem | Windows and Android don't allow them; `:` also breaks on iOS and macOS |
| Control characters | problem | No system allows them |
| Ends with a dot or a space | problem | Windows drops or refuses them |
| A Windows reserved name (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, with or without an extension) | problem | Windows can't create the file |
| Longer than 240 bytes (UTF-8) | problem | Most file systems stop at 255 bytes, and the plugin needs room for `(2).md`. Accents and emoji count as 2–4 bytes. |
| `# ^ [ ]` in the name | warning | The file is fine, but links to the card break (`#` and `^` start a heading or block link) |
| Path longer than 200 characters (folders + name) | warning | Windows stops at 260 characters for the whole path unless long paths are on, and the vault's own folder counts too |

### In the "+ New" form

Under the title, a line appears when it matters:

- the name the file will get, when it differs from what was typed, with the
  reasons (for example "`?` → `？`: Windows and Android don't allow `?`");
- a length meter (`212 / 240 bytes`) once the title passes 180 bytes, and, past
  240, "Too long for a file name: the full title goes at the top of the note".

The form's fix itself also covers the new rules: `# ^ [ ]` become lookalikes
(`＃ ＾ ［ ］`) and a reserved name gets ` card` added. Everything else is as today.

### On the board

- A card whose file name has a problem or warning gets a small warning icon in
  the meta strip (red for a problem, orange for a warning). Hovering lists the
  reasons.
- Clicking it asks **"Fix name?"**, showing the new name and, if the name is
  shortened, that the full title goes at the top of the note's body. Fix renames
  with Obsidian's own rename, so links follow when "Automatically update internal
  links" is on. A path-length warning alone has no fix; the tooltip says to use a
  shorter folder or title.
- This works on every device; nothing is renamed without the click. The existing
  automatic desktop rename for `* ? < > " | : \` stays.

## Non-goals

- Linting notes that aren't cards, or folder names.
- Blocking any action: problems are shown, not enforced.
- A vault-wide report or "fix all".

## Acceptance criteria

- [ ] Each rule is detected with its level; a clean name has no issues; several issues are all listed.
- [ ] Byte length counts UTF-8 bytes (an emoji title can be over even when short in characters).
- [ ] The fix: lookalikes for the forbidden and link characters, trailing dots and spaces dropped, ` card` after a reserved name, and a name over 240 bytes cut with "…" while the full title is returned for the body; a fixed name has no problems.
- [ ] The form hint text: nothing for a clean short title; the saved name and reasons when it changes; the meter past 180 bytes.
- [ ] (manual) The warning icon shows on a badly named card on a board, its tooltip lists the reasons, and Fix renames it (and moves a long title into the body).
- [ ] (manual) The form hint updates while typing.

## Test mapping

| Criterion | Test file / case |
|---|---|
| rules, bytes, fix, hint | `tests/name-linter.test.js` |

## Open questions

- None.
