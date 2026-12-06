"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const rules = (name) => h.nameIssues(name).map((i) => `${i.level}:${i.rule}`);

test("clean names have no issues", () => {
  assert.deepEqual(rules("Book the venue"), []);
  assert.deepEqual(rules("Café · menu — draft (2)"), []);
});

test("each rule and its level", () => {
  assert.deepEqual(rules("What? Why: now"), ["problem:chars"]);
  assert.deepEqual(rules("tab\there"), ["problem:control"]);
  assert.deepEqual(rules("Ends with dot."), ["problem:ending"]);
  assert.deepEqual(rules("Ends with space "), ["problem:ending"]);
  assert.deepEqual(rules("CON"), ["problem:reserved"]);
  assert.deepEqual(rules("lpt1.backup"), ["problem:reserved"]);
  assert.deepEqual(rules("Console"), []);
  assert.deepEqual(rules("Fix #12 ^ref [draft]"), ["warning:link"]);
  assert.deepEqual(rules("a".repeat(241)), ["problem:length"]);
  assert.deepEqual(rules("a".repeat(240)), []);
});

test("several issues are all listed, problems first", () => {
  assert.deepEqual(rules("#1: CON?."), ["problem:chars", "problem:ending", "warning:link"]);
});

test("length counts UTF-8 bytes", () => {
  const emoji = "🎉".repeat(61); // 61 characters, 244 bytes
  assert.deepEqual(rules(emoji), ["problem:length"]);
  assert.match(h.nameIssues(emoji)[0].text, /244 bytes/);
});

test("the fix", () => {
  assert.deepEqual(h.fixName("What? Why: now"), { name: "What？ Why： now", cut: false });
  assert.deepEqual(h.fixName("Fix #12 ^ref [draft]"), { name: "Fix ＃12 ＾ref ［draft］", cut: false });
  assert.deepEqual(h.fixName("Ends with dot. "), { name: "Ends with dot", cut: false });
  assert.deepEqual(h.fixName("CON"), { name: "CON card", cut: false });
  assert.deepEqual(h.fixName("a/b\\c"), { name: "a-b-c", cut: false });
  const long = h.fixName("word ".repeat(60).trim());
  assert.equal(long.cut, true);
  assert.ok(long.name.endsWith("…"));
  for (const bad of ["What? Why: now", "#1: CON?.", "🎉".repeat(80), "CON", "tab\there"]) {
    assert.deepEqual(h.nameIssues(h.fixName(bad).name).filter((i) => i.level === "problem"), [], bad);
  }
});

test("new cards use the same fix", () => {
  assert.deepEqual(h.cardParts("Plan #2: venue?", "notes"), { name: "Plan ＃2： venue？", body: "notes" });
  const long = "word ".repeat(60).trim();
  const parts = h.cardParts(long, "more");
  assert.ok(parts.name.endsWith("…"));
  assert.equal(parts.body, `${long}\n\nmore`);
});

test("form hint", () => {
  assert.equal(h.nameHint("Book the venue"), null);
  assert.equal(h.nameHint(""), null);
  const changed = h.nameHint("Why? now");
  assert.match(changed[0], /Saved as "Why？ now"/);
  assert.ok(changed.some((l) => /Windows/.test(l)));
  assert.equal(h.nameHint("a".repeat(180)), null);
  const near = h.nameHint("a".repeat(200));
  assert.equal(near.length, 1);
  assert.match(near[0], /Long title: 200 of the 240 bytes a file name can hold on every system/);
  // emoji count as 4 bytes, so 50 of them are near the limit
  assert.match(h.nameHint("😀".repeat(50))[0], /200 of the 240 bytes/);
  const over = h.nameHint("a".repeat(250));
  assert.equal(over.length, 1); // a cut title gets only the "too long" line
  assert.ok(over.some((l) => /full title goes at the top of the note/.test(l)));
});

test("board warning icon", () => {
  assert.equal(h.nameChip([]), null);
  const red = h.nameChip(h.nameIssues("Why?"));
  assert.equal(red.kind, "name");
  assert.equal(red.color, "red");
  assert.match(red.title, /Click to fix/);
  assert.equal(h.nameChip(h.nameIssues("[Journal] notes")).color, "orange");
  // length alone gets no icon; length with another issue shows only the other
  assert.equal(h.nameChip(h.nameIssues("a".repeat(250))), null);
  const both = h.nameChip(h.nameIssues(`Why? ${"a".repeat(250)}`));
  assert.equal(both.color, "red");
  assert.doesNotMatch(both.title, /bytes/);
});
