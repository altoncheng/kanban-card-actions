# Spec: repeating cards

- **Status:** Verified (two-device check open)
- **Date:** 2026-12-06

## Why

Some cards come back on a schedule (meditate daily, check goals weekly, pay a bill
monthly). Today that needs an outside script on a timer and a separate list of
habits, and missed copies pile up on the board (four weeks of "Check goals" at
once). Repeats should be set on the board itself, the way labels are, and never
pile up.

## What

**A repeat is a card that makes copies of itself.** Any card can be made a
repeat: "Repeat…" in the card's menu. A copy's card bar shows its schedule
("Weekly on Monday"); click it to change the repeat. Other cards' bars stay as
they are, to keep the bar light. The card that holds the
schedule is the *template*. It lives in the board folder's `Repeats/` subfolder,
off the board, so the board only shows the copies you need to do.

Stored in the template's frontmatter:

```yaml
repeat: weekly          # daily | weekly | monthly | every 3 days | weekdays | mon, thu
repeat_column: To do    # where copies appear (default: the board's first column)
repeat_pileup: false    # true: add a copy on schedule even if the last one is open
```

**Schedules:** daily, weekdays (Mon–Fri), weekly on a chosen day (default
Monday), monthly on a chosen day of the month (31 means the last day), and every
N days. Times are not part of a schedule; a copy appears on its day.

**Copies.** On its day the plugin adds a copy of the template to the top of the
repeat column: same title, labels, priority, estimate and note body, plus
`repeat_of: "[[template]]"` and the day it is for, in `repeat_date`. The file
name is the title plus the date, e.g. `Meditate (2026-12-07).md`.

- **Pile-up is your choice, per repeat.** By default, if the last copy is still
  open (not archived and not in a finished column), no new copy is added; the
  open copy just carries on (the "no debt" rule from the existing script). Turn
  on "Pile up" for a repeat and every scheduled copy is added, open or not, for
  things where each one counts (a bill per month).
- **Missed days are not made up.** Opening Obsidian after a week away adds at
  most one copy per repeat, for today.
- **When it checks:** when Obsidian starts, then every 10 minutes (the timer the
  plugin already has).
- **Any device makes copies; no device to pick.** Whichever device is open first
  on the day adds the copy, so a phone-only user gets repeats too. Two guards
  keep it to one copy: the file name is fixed by title and date, so a device that
  finds the file skips it; and a device waits for the first 10-minute check
  after Obsidian opens rather than copying at startup, which gives sync time to
  bring in a copy another device already made. A card with the same `repeat_of`
  and `repeat_date` under any name (a sync conflict copy) also counts as made.
  A setting, "Make repeat copies on this device" (on by default), lets someone
  with an unreliable sync turn it off on all but one device.
- **Duplicate check.** If a copy is made twice anyway (two devices at the same
  moment), each 10-minute check looks for two copies of one repeat for the same
  day. It keeps the one made first and archives the other, as long as that one
  is still untouched in the repeat column; archiving can be undone from the
  Archived panel. If both have been worked on, both stay.

**Repeats button.** In the board's toolbar next to Labels and Archived. It lists
the board's repeats: title, schedule, column, and the next day a copy is due.
From there you can add a repeat (title plus schedule), change a schedule, pause
or resume one (`repeat_paused: true`), make a copy now, or open the template to
edit its notes. Stopping a repeat moves the template to `Repeats/Stopped`,
where it makes no copies (the plugin never deletes it); copies already on the
board stay.

**Finishing a copy** is the same as any card: move it to Done or archive it.
The template keeps nothing about how often copies were finished; card history
(see `card-history.md`) records it on each copy.

## Moving off the old script

The cron job (`inject_goals.py`) and `repeating_habits.md` stay untouched until
the plugin's repeats are in use. A one-time command, "Make repeats from a habit
list…", reads a `# Daily / # Weekly / # Monthly` checklist note and makes one
template per item, so the switch is one step. Turning off the cron entry is the
user's job, after checking the board.

## Security promise change (needs your OK)

Today the plugin creates a note only when you add a card or a board. Repeats
create cards on their own, on a schedule. SECURITY.md would add: "If you set a
card to repeat, it adds copies of that card to its board on schedule, never more
than one open copy per repeat." The security test gains a check that the copy
writer only creates files in a card folder and never overwrites.

## Non-goals

- Deleting or expiring old copies automatically (the existing archive and
  auto-delete settings cover cleanup).
- Times of day, time zones, or reminders and notifications.
- Copies that are due a set time after the last one was finished ("3 days after
  I last did it"). Possible later.
- A completion rate or streak view. Possible later, from card history.

## Acceptance criteria

- [x] Schedule parsing: daily, weekdays, weekly with a day, monthly with a day (31 = last day), every N days; unknown text is refused with a reason.
- [x] Next-day math: for each schedule and a given last copy date and today, the day a copy is due; days missed are not made up.
- [x] Without pile-up: no copy while the last copy is open; a copy once it is archived or in a finished column. With pile-up: a copy every scheduled day regardless.
- [x] A card with the same `repeat_of` and `repeat_date` under another file name counts as made.
- [x] Copy frontmatter: template fields copied, `repeat_of` link and `repeat_date` set, `repeat*` schedule fields not copied, status is the repeat column, position puts it on top.
- [x] Copy file name is title + date; an existing file of that name means skip, never overwrite.
- [x] A paused repeat makes no copies.
- [x] Duplicate check: two copies with the same `repeat_of` and `repeat_date` → the later-made one is chosen for archiving only while it is still in the repeat column; none chosen when both have moved.
- [x] Habit-list import makes one template per checklist item with the matching schedule.
- [x] Security test: the copy writer creates files only, inside the board folder, and checks the path is free first.
- [x] (manual) Repeats button lists repeats, adds one, changes its schedule; the copy appears on the board in the right column. (2026-12-06: card menu, panel add/pause/resume/copy now/stop, timer copy at the 10-minute check, duplicate archived at the next check, habit-list import.)
- [x] (manual) Repeats panel: each repeat's name on its own line with the schedule below, so a phone shows the name; the next date respects `repeat_start` for every schedule. (2026-12-07, desktop in a narrow window; phone not yet seen.)
- [ ] (manual) Mac and iPhone both open: only one copy appears. (Not yet tried; the duplicate check was tested with a planted copy.)

## Test mapping

| Criterion | Test file / case |
|---|---|
| schedule parsing | `tests/repeats.test.js` "schedule parsing" |
| next-day math | `tests/repeats.test.js` "scheduled day" |
| pile-up, duplicates by link | `tests/repeats.test.js` "when a copy is due" |
| copy frontmatter and name | `tests/repeats.test.js` "copy file name and frontmatter" |
| duplicate check | `tests/repeats.test.js` "duplicate check" |
| habit-list import | `tests/repeats.test.js` "habit list import" |
| create-only writers | `tests/security.test.js` |

## Open questions

- None yet.
