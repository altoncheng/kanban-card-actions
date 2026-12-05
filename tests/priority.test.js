"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("picking a level writes it; None removes the property", () => {
  for (const level of ["high", "medium", "low"]) {
    const fm = { board: "B" };
    h.applyPriority(fm, level);
    assert.equal(fm.priority, level);
  }
  const fm = { board: "B", priority: "high" };
  h.applyPriority(fm, null);
  assert.ok(!("priority" in fm));
});

test("chip colors, case-insensitive; unknown values get none", () => {
  assert.equal(h.priorityColor("high"), "red");
  assert.equal(h.priorityColor(" Medium "), "orange");
  assert.equal(h.priorityColor("LOW"), "blue");
  assert.equal(h.priorityColor("urgent"), null);
  assert.equal(h.priorityColor(""), null);
  assert.equal(h.priorityColor(undefined), null);
});
