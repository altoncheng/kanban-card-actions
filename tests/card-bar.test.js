"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const now = new Date(2026, 11, 6, 12, 0);

test("bar items", () => {
  const empty = h.cardBarItems({ board: "Goals", status: "Doing" }, now);
  assert.deepEqual(empty.map((i) => i.field), ["priority", "due", "estimate", "labels"]);
  assert.ok(empty.every((i) => !i.set));
  assert.deepEqual(empty.map((i) => i.text), ["Priority", "Due", "Estimate", "Labels"]);
  assert.deepEqual(h.cardBarItems(undefined, now).map((i) => i.set), [false, false, false, false]);

  const [prio, due, est, labels] = h.cardBarItems({
    board: "Goals", status: "Doing", priority: "High", due: "2026-12-09", estimate: "90m", labels: ["Work", "work", "Home"],
  }, now);
  assert.deepEqual([prio.set, prio.text, prio.color], [true, "High", "red"]);
  assert.deepEqual([due.set, due.text, due.color], [true, "3d left", "yellow"]);
  assert.match(due.title, /Due 2026-12-09/);
  assert.deepEqual([est.set, est.text], [true, "1h30m"]);
  assert.deepEqual([labels.set, labels.labels], [true, ["Work", "Home"]]);

  // unreadable values count as unset; an archived card shows the date, uncolored
  const odd = h.cardBarItems({ priority: "urgent", due: "soon", estimate: "abc" }, now);
  assert.deepEqual(odd.slice(0, 3).map((i) => i.set), [false, false, false]);
  const archived = h.cardBarItems({ status: "Archive", due: "2026-12-01T09:30" }, now)[1];
  assert.deepEqual([archived.text, archived.color], ["2026-12-01 09:30", null]);
});

test("due quick picks", () => {
  assert.deepEqual(h.dueQuickPicks(now), [
    { label: "Today", value: "2026-12-06" },
    { label: "Tomorrow", value: "2026-12-07" },
    { label: "Next week", value: "2026-12-13" },
  ]);
  // month and year roll over
  assert.deepEqual(h.dueQuickPicks(new Date(2026, 11, 31, 23, 0)).map((p) => p.value),
    ["2026-12-31", "2027-01-01", "2027-01-07"]);
});
