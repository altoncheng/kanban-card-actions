"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("parses durations to minutes", () => {
  const cases = { "15m": 15, "2h": 120, "1.5h": 90, "1h30m": 90, "1h 30m": 90, "1d": 480, " 2 H ": 120 };
  for (const [text, minutes] of Object.entries(cases)) assert.equal(h.parseEstimate(text), minutes, text);
});

test("formats minutes in the shortest form", () => {
  const cases = [[15, "15m"], [90, "1h30m"], [120, "2h"], [480, "1d"], [600, "1d2h"], [495, "1d15m"]];
  for (const [minutes, text] of cases) assert.equal(h.formatEstimate(minutes), text);
});

test("refuses unreadable, zero, negative and empty estimates", () => {
  for (const bad of ["abc", "0m", "-1h", "", "  ", "2x", "h", null]) assert.equal(h.parseEstimate(bad), null, String(bad));
});

test("writes the normalized estimate; clear removes it", () => {
  const fm = { board: "B" };
  h.applyEstimate(fm, 90);
  assert.equal(fm.estimate, "1h30m");
  h.applyEstimate(fm, null);
  assert.ok(!("estimate" in fm));
});
