"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("only board and status", () => {
  assert.deepEqual(h.newCardYaml("Goals", "Next actions"), { yaml: "board: Goals\nstatus: Next actions" });
  assert.deepEqual(h.newCardYaml("Goals", "Doing", { priority: null, due: "", estimate: "  ", labels: [] }),
    { yaml: "board: Goals\nstatus: Doing" });
});

test("fields follow status in order", () => {
  const { yaml } = h.newCardYaml("Goals", "Doing",
    { labels: ["Side Quest"], estimate: "90m", due: "2026-12-10", priority: "High" });
  assert.equal(yaml, [
    "board: Goals", "status: Doing", "priority: high", "due: 2026-12-10", "estimate: 1h30m",
    "labels:", "  - Side Quest",
  ].join("\n"));
});

test("unreadable estimate blocks; blanks skip", () => {
  assert.deepEqual(h.newCardYaml("Goals", "Doing", { estimate: "abc" }), { error: "estimate" });
  assert.deepEqual(h.newCardYaml("Goals", "Doing", { estimate: "0m" }), { error: "estimate" });
});

test("bad priority or due blocks", () => {
  assert.deepEqual(h.newCardYaml("Goals", "Doing", { priority: "urgent" }), { error: "priority" });
  assert.deepEqual(h.newCardYaml("Goals", "Doing", { due: "2026-02-30" }), { error: "due" });
});

test("labels are cleaned and quoted", () => {
  const { yaml } = h.newCardYaml("Goals", "Doing", { labels: [" Work ", "", "work", "Home", "a: b", "yes"] });
  assert.equal(yaml, ["board: Goals", "status: Doing", "labels:", "  - Work", "  - Home", '  - "a: b"', '  - "yes"'].join("\n"));
});

test("swatch click sets or clears", () => {
  assert.equal(h.swatchChoice(undefined, "green"), "green");
  assert.equal(h.swatchChoice("green", "blue"), "blue");
  assert.equal(h.swatchChoice("green", "green"), null);
});
