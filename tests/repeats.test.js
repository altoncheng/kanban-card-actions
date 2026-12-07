"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const day = (y, m, d) => new Date(y, m - 1, d);
const stamp = (d) => (d ? h.dateStamp(d) : null);

test("schedule parsing", () => {
  assert.deepEqual(h.parseRepeat("daily"), { kind: "daily" });
  assert.deepEqual(h.parseRepeat(" Weekdays "), { kind: "weekdays" });
  assert.deepEqual(h.parseRepeat("weekly"), { kind: "weekly", day: 1 });
  assert.deepEqual(h.parseRepeat("weekly on fri"), { kind: "weekly", day: 5 });
  assert.deepEqual(h.parseRepeat("weekly Sunday"), { kind: "weekly", day: 0 });
  assert.deepEqual(h.parseRepeat("monthly"), { kind: "monthly", day: 1 });
  assert.deepEqual(h.parseRepeat("monthly on 15"), { kind: "monthly", day: 15 });
  assert.deepEqual(h.parseRepeat("monthly 31"), { kind: "monthly", day: 31 });
  assert.deepEqual(h.parseRepeat("every 3 days"), { kind: "every", n: 3 });
  assert.deepEqual(h.parseRepeat("every 1 day"), { kind: "every", n: 1 });
  for (const bad of ["", "yearly", "monthly on 32", "monthly on 0", "every 0 days", "weekly on funday", null]) {
    assert.ok(h.parseRepeat(bad).error, String(bad));
  }
  // the written form reads back the same
  for (const text of ["daily", "weekdays", "weekly on Fri", "monthly on 31", "every 3 days"]) {
    assert.equal(h.formatRepeat(h.parseRepeat(text)), text);
  }
  assert.equal(h.repeatLabel(h.parseRepeat("monthly on 31")), "Monthly on the last day");
  assert.equal(h.repeatLabel(h.parseRepeat("monthly on 2")), "Monthly on the 2nd");
  assert.equal(h.repeatLabel(h.parseRepeat("weekly on tue")), "Weekly on Tuesday");
});

test("scheduled day: the latest one on or before today", () => {
  const sat = day(2026, 12, 5);
  const tue = day(2026, 12, 8);
  assert.equal(stamp(h.scheduledDay({ kind: "daily" }, tue)), "2026-12-08");
  assert.equal(stamp(h.scheduledDay({ kind: "weekdays" }, sat)), "2026-12-04");
  assert.equal(stamp(h.scheduledDay({ kind: "weekdays" }, tue)), "2026-12-08");
  assert.equal(stamp(h.scheduledDay({ kind: "weekly", day: 1 }, tue)), "2026-12-07");
  assert.equal(stamp(h.scheduledDay({ kind: "weekly", day: 2 }, tue)), "2026-12-08");
  assert.equal(stamp(h.scheduledDay({ kind: "monthly", day: 15 }, tue)), "2026-11-15");
  assert.equal(stamp(h.scheduledDay({ kind: "monthly", day: 1 }, tue)), "2026-12-01");
  // 31 means the last day of a shorter month
  assert.equal(stamp(h.scheduledDay({ kind: "monthly", day: 31 }, day(2027, 3, 5))), "2027-02-28");
  assert.equal(stamp(h.scheduledDay({ kind: "monthly", day: 31 }, day(2026, 12, 31))), "2026-12-31");
  // every N days counts from the start day; nothing before it
  assert.equal(stamp(h.scheduledDay({ kind: "every", n: 3 }, tue, day(2026, 12, 1))), "2026-12-07");
  assert.equal(stamp(h.scheduledDay({ kind: "every", n: 3 }, day(2026, 12, 10), day(2026, 12, 1))), "2026-12-10");
  assert.equal(h.scheduledDay({ kind: "every", n: 3 }, day(2026, 11, 30), day(2026, 12, 1)), null);
  // nothing before the repeat was made: weekly on Monday, made on Sunday the 6th
  assert.equal(h.scheduledDay({ kind: "weekly", day: 1 }, day(2026, 12, 6), day(2026, 12, 6)), null);
  assert.equal(stamp(h.scheduledDay({ kind: "weekly", day: 1 }, day(2026, 12, 8), day(2026, 12, 6))), "2026-12-07");
  assert.equal(stamp(h.scheduledDay({ kind: "daily" }, day(2026, 12, 6), day(2026, 12, 6))), "2026-12-06");
  // the next one after a day, for the Repeats panel
  assert.equal(stamp(h.nextScheduledDay({ kind: "weekly", day: 1 }, tue)), "2026-12-14");
  assert.equal(stamp(h.nextScheduledDay({ kind: "weekdays" }, day(2026, 12, 4))), "2026-12-07");
  assert.equal(stamp(h.nextScheduledDay({ kind: "monthly", day: 31 }, day(2027, 2, 1))), "2027-02-28");
  assert.equal(stamp(h.nextScheduledDay({ kind: "every", n: 3 }, tue, day(2026, 12, 1))), "2026-12-10");
});

test("when a copy is due", () => {
  const weekly = { kind: "weekly", day: 1 };
  const tue = day(2026, 12, 8);
  const due = (copies, extra = {}) => h.repeatDue({ rule: weekly, today: tue, copies, ...extra });
  assert.equal(due([]), "2026-12-07");
  // missed weeks are not made up: one copy, for the latest day
  assert.equal(due([{ day: "2026-11-16", open: false }]), "2026-12-07");
  // already made for that day (or later, by "make a copy now")
  assert.equal(due([{ day: "2026-12-07", open: false }]), null);
  assert.equal(due([{ day: "2026-12-08", open: false }]), null);
  // without pile-up an open copy holds off the next
  assert.equal(due([{ day: "2026-11-30", open: true }]), null);
  assert.equal(due([{ day: "2026-11-23", open: true }, { day: "2026-11-30", open: false }]), "2026-12-07");
  // with pile-up it doesn't
  assert.equal(due([{ day: "2026-11-30", open: true }], { pileup: true }), "2026-12-07");
  // paused: nothing
  assert.equal(due([], { paused: true }), null);
  assert.equal(h.repeatDue({ rule: { kind: "every", n: 3 }, today: day(2026, 11, 30), start: day(2026, 12, 1), copies: [] }), null);
});

test("copy file name and frontmatter", () => {
  assert.equal(h.repeatCopyName("Meditate", "2026-12-07"), "Meditate (2026-12-07)");
  const long = h.repeatCopyName("x".repeat(300), "2026-12-07");
  assert.ok(Buffer.byteLength(`${long}.md`) <= 245, long.length);
  assert.ok(long.endsWith(" (2026-12-07)"));

  const tfm = {
    repeat_board: "Home", repeat: "weekly", repeat_column: "To do", repeat_pileup: true, repeat_start: "2026-12-01",
    labels: ["Health"], priority: "high", estimate: "30m", due: "2026-12-01",
  };
  const out = h.repeatCopyYaml(tfm, {
    board: "Home", status: "To do", position: -3, day: "2026-12-07",
    link: "Home/Repeats/Meditate", now: new Date(2026, 11, 7, 9, 5), history: true,
  });
  assert.equal(out.yaml, [
    "board: Home", "status: To do", "priority: high", "estimate: 30m", "labels:", "  - Health",
    "position: -3", "created: 2026-12-07T09:05", "history:", '  - "2026-12-07 09:05 · To do"',
    'repeat_of: "[[Home/Repeats/Meditate]]"', "repeat_date: 2026-12-07",
  ].join("\n"));
  // no schedule fields, no due date carried over
  assert.doesNotMatch(out.yaml, /repeat:|repeat_board|repeat_pileup|due:/);
  // history off: no created or history lines
  const plain = h.repeatCopyYaml({}, { board: "Home", status: "To do", position: 1, day: "2026-12-07", link: "R/M", now: new Date(), history: false });
  assert.doesNotMatch(plain.yaml, /created|history/);
  assert.ok(h.repeatCopyYaml({ priority: "urgent!" }, { board: "Home", status: "To do", position: 1, day: "2026-12-07", link: "R/M", now: new Date() }).error);
});

test("duplicate check", () => {
  const copies = [
    { path: "B/M (2026-12-07).md", key: "R/M|2026-12-07", created: "2026-12-07T09:05", status: "To do", column: "To do" },
    { path: "B/M (2026-12-07) 2.md", key: "R/M|2026-12-07", created: "2026-12-07T09:06", status: "To do", column: "To do" },
    { path: "B/W (2026-12-07).md", key: "R/W|2026-12-07", created: "2026-12-07T09:05", status: "To do", column: "To do" },
  ];
  assert.deepEqual(h.duplicateCopies(copies), ["B/M (2026-12-07) 2.md"]);
  // the later one has been worked on: both stay
  const moved = copies.map((c, i) => (i === 1 ? { ...c, status: "Doing" } : c));
  assert.deepEqual(h.duplicateCopies(moved), []);
  // the first-made one is kept even when listed second
  assert.deepEqual(h.duplicateCopies([copies[1], copies[0]]), ["B/M (2026-12-07) 2.md"]);
  assert.deepEqual(h.duplicateCopies([]), []);
});

test("habit list import", () => {
  const text = "---\ntype: Routine\n---\n# Daily\n\n- [ ] Meditate\n\n# Weekly\n\n- [ ] Mobility work\n- [x] Check OKRs\n\n# Monthly\n\n- [ ] Pay the bill\n\nloose text\n";
  assert.deepEqual(h.parseHabitList(text), [
    { title: "Meditate", repeat: "daily" },
    { title: "Mobility work", repeat: "weekly on Mon" },
    { title: "Check OKRs", repeat: "weekly on Mon" },
    { title: "Pay the bill", repeat: "monthly on 1" },
  ]);
  assert.deepEqual(h.parseHabitList("- [ ] no heading"), []);
});

test("next scheduled day waits for the start day", () => {
  const mon = day(2026, 12, 7);
  const start = day(2027, 1, 4);
  assert.equal(stamp(h.nextScheduledDay({ kind: "weekly", day: 1 }, mon, start)), "2027-01-04");
  assert.equal(stamp(h.nextScheduledDay({ kind: "monthly", day: 1 }, mon, start)), "2027-02-01");
  assert.equal(stamp(h.nextScheduledDay({ kind: "daily" }, mon, start)), "2027-01-04");
  assert.equal(stamp(h.nextScheduledDay({ kind: "every", n: 3 }, mon, start)), "2027-01-04");
  // a start already past changes nothing
  assert.equal(stamp(h.nextScheduledDay({ kind: "weekly", day: 1 }, mon, day(2026, 1, 1))), "2026-12-14");
  assert.equal(stamp(h.nextScheduledDay({ kind: "daily" }, mon, null)), "2026-12-08");
});
