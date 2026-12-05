"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

// 2026-12-04 10:00 local time
const now = new Date(2026, 11, 4, 10, 0);
const cd = (due, extra = {}) => h.countdown({ due, status: "Todo", ...extra }, now);

test("date-only due dates count calendar days", () => {
  assert.deepEqual(cd("2026-12-04"), { text: "today", color: "orange" });
  assert.deepEqual(cd("2026-12-05"), { text: "1d left", color: "orange" });
  assert.deepEqual(cd("2026-12-06"), { text: "2d left", color: "orange" });
  assert.deepEqual(cd("2026-12-07"), { text: "3d left", color: "yellow" });
  assert.deepEqual(cd("2026-12-09"), { text: "5d left", color: "yellow" });
  assert.deepEqual(cd("2026-12-11"), { text: "7d left", color: "yellow" });
  assert.deepEqual(cd("2026-12-20"), { text: "16d left", color: "gray" });
  assert.deepEqual(cd("2026-12-01"), { text: "3d overdue", color: "red" });
});

test("due date and time count hours and minutes when close", () => {
  assert.deepEqual(cd("2026-12-04T15:00"), { text: "5h left", color: "orange" });
  assert.deepEqual(cd("2026-12-04T10:40"), { text: "40m left", color: "orange" });
  assert.deepEqual(cd("2026-12-04T08:00"), { text: "2h overdue", color: "red" });
  assert.deepEqual(cd("2026-12-04 15:00"), { text: "5h left", color: "orange" });
  assert.deepEqual(cd("2026-12-09T09:00"), { text: "5d left", color: "yellow" });
});

test("unparseable due gives no countdown", () => {
  for (const bad of ["soon", "", null, undefined, "2026-13-40", 42]) assert.equal(cd(bad), null);
});

test("no countdown on archived or done cards", () => {
  assert.equal(cd("2026-12-05", { status: "Archive" }), null);
  assert.equal(cd("2026-12-05", { done: true }), null);
  assert.notEqual(cd("2026-12-05", { done: false }), null);
});

test("set due date writes date or date and time; clear removes it", () => {
  assert.equal(h.dueValue("2026-12-10", ""), "2026-12-10");
  assert.equal(h.dueValue("2026-12-10", "17:00"), "2026-12-10T17:00");
  assert.equal(h.dueValue("", "17:00"), null);
  const fm = { board: "B" };
  h.applyDue(fm, "2026-12-10T17:00");
  assert.equal(fm.due, "2026-12-10T17:00");
  h.applyDue(fm, null);
  assert.ok(!("due" in fm));
});
