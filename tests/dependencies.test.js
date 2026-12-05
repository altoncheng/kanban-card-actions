"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("reads blocked_by links", () => {
  assert.deepEqual(h.blockerLinks(["[[Book the venue]]", "[[Plan/Menu|the menu]]", " Bare name ", "", null]),
    ["Book the venue", "Plan/Menu", "Bare name"]);
  assert.deepEqual(h.blockerLinks("[[One]]"), ["One"]);
  assert.deepEqual(h.blockerLinks("[[Notes#Part]]"), ["Notes"]);
  assert.deepEqual(h.blockerLinks(undefined), []);
  assert.deepEqual(h.blockerLinks([]), []);
});

test("toggles a blocker", () => {
  assert.deepEqual(h.toggleBlocker(undefined, "Book the venue"), ["[[Book the venue]]"]);
  assert.deepEqual(h.toggleBlocker(["[[A]]"], "B"), ["[[A]]", "[[B]]"]);
  assert.deepEqual(h.toggleBlocker(["[[A]]", "[[b|alias]]"], "B"), ["[[A]]"]);
  assert.equal(h.toggleBlocker("[[A]]", "a"), null);
});

test("finished columns setting", () => {
  assert.deepEqual(h.finishedColumns("Done, Shipped ,, "), ["Done", "Shipped"]);
  assert.deepEqual(h.finishedColumns(""), []);
  assert.deepEqual(h.finishedColumns(undefined), []);
});

test("finished blockers", () => {
  const done = ["Done"];
  assert.equal(h.isFinished("Archive", done), true);
  assert.equal(h.isFinished("archive", []), true);
  assert.equal(h.isFinished(" done ", done), true);
  assert.equal(h.isFinished("Doing", done), false);
  assert.equal(h.isFinished(undefined, done), false);
  assert.equal(h.isFinished(null, done), false);
});

test("blocker chip", () => {
  const done = ["Done"];
  assert.equal(h.blockerChip([], done), null);
  assert.equal(h.blockerChip([{ name: "A", status: "Archive" }, { name: "B", status: "Done" }], done), null);
  const chip = h.blockerChip([
    { name: "A", status: "Doing" },
    { name: "B", status: "Archive" },
    { name: "Gone", missing: true },
  ], done);
  assert.equal(chip.kind, "blocked");
  assert.equal(chip.text, "");
  assert.equal(chip.title, "Waiting on: A, Gone (missing)");
});
