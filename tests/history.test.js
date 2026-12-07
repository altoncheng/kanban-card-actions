"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const at = (d, hh, mm) => new Date(2026, 11, d, hh, mm);

test("stamps and lines", () => {
  assert.equal(h.historyStamp(at(6, 9, 5)), "2026-12-06 09:05");
  assert.equal(h.createdStamp(at(6, 9, 5)), "2026-12-06T09:05");
  assert.deepEqual(h.parseHistoryLine("2026-12-08 09:12 · To do → Doing"),
    { approx: false, when: at(8, 9, 12), from: "To do", to: "Doing" });
  assert.deepEqual(h.parseHistoryLine("~2026-12-01 10:00 · To do"),
    { approx: true, when: new Date(2026, 11, 1, 10, 0), from: null, to: "To do" });
  assert.equal(h.parseHistoryLine("garbage"), null);
  assert.equal(h.lastHistoryStatus(["2026-12-06 09:05 · To do", "2026-12-08 09:12 · To do → Doing"]), "Doing");
  assert.equal(h.lastHistoryStatus(undefined), null);
  assert.equal(h.lastHistoryStatus("not a list"), null);
});

test("a status change adds one line", () => {
  const hist = ["2026-12-06 09:05 · To do"];
  assert.deepEqual(h.historyAfterMove(hist, "To do", "Doing", at(8, 9, 12)),
    ["2026-12-06 09:05 · To do", "2026-12-08 09:12 · To do → Doing"]);
  // already recorded (the other device's line came with the change): nothing
  assert.equal(h.historyAfterMove(["2026-12-08 09:12 · To do → Doing"], "To do", "Doing", at(8, 9, 13)), null);
  // same column: nothing
  assert.equal(h.historyAfterMove(hist, "To do", "To do", at(8, 9, 12)), null);
  // the line's "from" is the history's last column when it knows one
  assert.deepEqual(h.historyAfterMove(hist, "Something else", "Done", at(9, 8, 0)),
    ["2026-12-06 09:05 · To do", "2026-12-09 08:00 · To do → Done"]);
});

test("first recorded move of an older card", () => {
  // no history: the creation line comes from the file date, marked approximate
  assert.deepEqual(h.historyAfterMove(undefined, "To do", "Doing", at(8, 9, 12), new Date(2026, 11, 1, 10, 0)),
    ["~2026-12-01 10:00 · To do", "2026-12-08 09:12 · To do → Doing"]);
  // nothing known about where it was: just where it is
  assert.deepEqual(h.historyAfterMove(undefined, null, "Doing", at(8, 9, 12)), ["2026-12-08 09:12 · Doing"]);
});

test("history keeps the last 20 lines", () => {
  let hist = ["2026-12-01 00:00 · A"];
  for (let i = 0; i < 30; i++) {
    const from = h.lastHistoryStatus(hist);
    hist = h.historyAfterMove(hist, from, from === "A" ? "B" : "A", new Date(2026, 11, 2, 0, i));
  }
  assert.equal(hist.length, 20);
  assert.equal(h.lastHistoryStatus(hist), "A");
});

test("time in each column", () => {
  const rows = h.historyRows([
    "2026-12-06 09:00 · To do",
    "2026-12-08 09:00 · To do → Doing",
    "2026-12-08 12:30 · Doing → Archive",
  ], at(9, 9, 0));
  assert.deepEqual(rows.map((r) => [r.status, r.span]), [["To do", "2d"], ["Doing", "3h 30m"], ["Archive", "20h 30m"]]);
  assert.equal(rows[2].current, true);
  assert.deepEqual(h.historyRows([], at(9, 9, 0)), []);
  assert.equal(h.formatSpan(45 * 60000), "45m");
  assert.equal(h.formatSpan(26 * 3600000), "1d 2h");
});

test("new cards get created and a first line", () => {
  const y = h.newCardYaml("Home", "To do", {}, at(6, 9, 5)).yaml;
  assert.match(y, /^created: 2026-12-06T09:05$/m);
  assert.match(y, /^history:\n {2}- "2026-12-06 09:05 · To do"$/m);
  // without a time (history off) nothing is added
  assert.doesNotMatch(h.newCardYaml("Home", "To do", {}).yaml, /created|history/);
});
