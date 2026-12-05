"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const now = new Date(2026, 11, 4, 10, 0); // 2026-12-04 10:00 local
const kinds = (chips) => chips.map((c) => c.kind);

test("order is priority, due, estimate; missing ones are skipped", () => {
  const all = h.metaChips({ priority: "High", due: "2026-12-05", estimate: "2h" }, now);
  assert.deepEqual(kinds(all), ["priority", "due", "estimate"]);
  assert.deepEqual(kinds(h.metaChips({ estimate: "30m", priority: "low" }, now)), ["priority", "estimate"]);
  assert.deepEqual(kinds(h.metaChips({ due: "2026-12-09" }, now)), ["due"]);
  assert.deepEqual(h.metaChips({}, now), []);
  assert.deepEqual(h.metaChips(null, now), []);
});

test("unreadable values draw nothing", () => {
  assert.deepEqual(h.metaChips({ priority: "urgent", due: "next friday", estimate: "abc" }, now), []);
});

test("priority is a colored flag with no word", () => {
  const [p] = h.metaChips({ priority: "Medium" }, now);
  assert.equal(p.color, "orange");
  assert.equal(p.text, "");
  assert.match(p.title, /medium/i);
});

test("due chip is the short form; hover carries the date and long form", () => {
  const due = (v, extra = {}) => h.metaChips({ due: v, ...extra }, now).find((c) => c.kind === "due");
  assert.deepEqual([due("2026-12-05").text, due("2026-12-05").color], ["1d", "orange"]);
  assert.equal(due("2026-12-04").text, "today");
  assert.equal(due("2026-12-04T15:00").text, "5h");
  assert.equal(due("2026-12-04T10:40").text, "40m");
  assert.deepEqual([due("2026-12-01").text, due("2026-12-01").color], ["3d late", "red"]);
  assert.equal(due("2026-12-04T08:00").text, "2h late");
  assert.deepEqual([due("2026-12-09").color, due("2026-12-20").color], ["yellow", "gray"]);
  assert.match(due("2026-12-05").title, /2026-12-05.*1d left/);
  assert.match(due("2026-12-04T15:00").title, /2026-12-04 15:00.*5h left/);
});

test("done or archived: no due chip, priority and estimate still show", () => {
  assert.deepEqual(kinds(h.metaChips({ priority: "high", due: "2026-12-05", estimate: "1h", done: true }, now)), ["priority", "estimate"]);
  assert.deepEqual(kinds(h.metaChips({ due: "2026-12-05", status: "Archive" }, now)), []);
});

test("estimate shows normalized", () => {
  const [e] = h.metaChips({ estimate: "90m" }, now);
  assert.equal(e.text, "1h30m");
  assert.equal(e.color, null);
});
