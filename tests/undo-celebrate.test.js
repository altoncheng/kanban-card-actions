"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const now = new Date(2026, 11, 6, 12, 0);

test("undo puts the card back as it was", () => {
  const before = { board: "B", status: "Doing", position: 3, labels: ["x"] };
  const snap = h.archiveSnapshot(before);
  // what an archive does
  const fm = { ...before, status: "Archive", position: -1, archived_from: "Doing", archived_on: "2026-12-06" };
  h.restoreSnapshot(fm, snap);
  assert.deepEqual(fm, before);
  // a card that was archived before and restored keeps nothing stale
  const snap2 = h.archiveSnapshot({ status: "To do" });
  const fm2 = { status: "Archive", archived_from: "To do", archived_on: "2026-12-06", position: 0 };
  h.restoreSnapshot(fm2, snap2);
  assert.deepEqual(fm2, { status: "To do" });
});

test("card age", () => {
  assert.equal(Math.round(h.cardAgeDays({ created: "2026-09-01T10:00" }, null, now)), 96);
  assert.equal(Math.floor(h.cardAgeDays({ created: "2026-09-01" }, null, now)), 96);
  // no created: the first history line, approximate or not
  assert.equal(Math.round(h.cardAgeDays({ history: ["~2026-08-01 09:00 · To do", "2026-12-01 10:00 · To do → Doing"] }, null, now)), 127);
  // neither: the file date
  assert.equal(Math.round(h.cardAgeDays({}, new Date(2026, 10, 6, 12, 0).getTime(), now)), 30);
  assert.equal(h.cardAgeDays({}, null, now), null);
  assert.equal(h.cardAgeDays({ created: "soon" }, null, now), null);
});

test("five archives in a minute", () => {
  let streak = [];
  const t = (s) => new Date(now.getTime() + s * 1000);
  const fires = [];
  for (const s of [0, 10, 20, 30, 40]) {
    const r = h.archiveStreak(streak, t(s));
    streak = r.times;
    fires.push(r.fire);
  }
  assert.deepEqual(fires, [false, false, false, false, true]);
  // restarts after firing
  assert.deepEqual(streak, []);
  // older ones drop out of the minute
  streak = [];
  for (const s of [0, 10, 20, 30]) streak = h.archiveStreak(streak, t(s)).times;
  const late = h.archiveStreak(streak, t(65));
  assert.equal(late.fire, false);
  assert.equal(late.times.length, 4);
});
