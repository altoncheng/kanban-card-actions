"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("a still finger is a hold; past the slop it is a scroll", () => {
  assert.equal(h.movedPastSlop({ x: 100, y: 100 }, { x: 105, y: 104 }), false);
  assert.equal(h.movedPastSlop({ x: 100, y: 100 }, { x: 100, y: 109 }), true);
  assert.equal(h.movedPastSlop({ x: 0, y: 0 }, { x: 3, y: 3 }, 2), true);
});

test("edge scroll: none in the middle, faster nearer the edge, signed by side", () => {
  assert.equal(h.edgeScroll(200, 0, 400), 0);
  assert.ok(h.edgeScroll(30, 0, 400) < 0);
  assert.ok(h.edgeScroll(380, 0, 400) > 0);
  assert.ok(Math.abs(h.edgeScroll(2, 0, 400)) > Math.abs(h.edgeScroll(35, 0, 400)));
  assert.equal(h.edgeScroll(-50, 0, 400), -14); // capped
  assert.equal(h.edgeScroll(30, 0, 60), 0); // under 80 px the zone shrinks to a third, so the middle stays still
  assert.ok(h.edgeScroll(5, 0, 60) < 0);
});
