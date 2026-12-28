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

test("renaming a label in a card's list", () => {
  assert.deepEqual(h.renameInList(["Work", "Home"], "work", "Job"), ["Job", "Home"]);
  assert.deepEqual(h.renameInList("Work", "Work", "Job"), ["Job"]); // a single label typed as text
  assert.deepEqual(h.renameInList(["Work", "Home"], "Home", "work"), ["Work"]); // merge: no doubles
  assert.deepEqual(h.renameInList(["work"], "work", "Work"), ["Work"]); // case-only rename
  assert.deepEqual(h.renameInList(["Home"], "Work", "Job"), ["Home"]);
  assert.deepEqual(h.renameInList(undefined, "Work", "Job"), []);
});

test("where a label is used", () => {
  const uses = [{ board: "A" }, { board: "A" }, { board: "B" }, { board: "A", repeat: true }];
  assert.equal(h.labelUseSummary(uses, "A").text, "2 cards on this board, 1 card on other boards, 1 repeat");
  assert.equal(h.labelUseSummary(uses.slice(0, 2), "A").text, "2 cards on this board");
  assert.equal(h.labelUseSummary(uses, null).text, "3 cards, 1 repeat");
  assert.equal(h.labelUseSummary([], "A").text, "0 cards on this board");
});

test("starred labels come first, then the most used", () => {
  const used = ["Work", "Shop", "work", "Home", "Weekend", "Weekend", "Weekend"];
  assert.deepEqual(h.rankLabels([], used), ["Weekend", "Work", "Home", "Shop"]); // ties A to Z
  assert.deepEqual(h.rankLabels(["Shop"], used), ["Shop", "Weekend", "Work", "Home"]);
  assert.deepEqual(h.rankLabels(["Journal", "Thought"], []), ["Journal", "Thought"]); // on no card right now
  assert.deepEqual(h.rankLabels(["WORK"], used)[0], "WORK"); // listed once, in the starred spelling
  assert.deepEqual(h.rankLabels(undefined, undefined), []);
});

test("starring a label toggles it", () => {
  assert.deepEqual(h.toggleStar(undefined, "Journal"), ["Journal"]);
  assert.deepEqual(h.toggleStar(["Journal"], "Thought"), ["Journal", "Thought"]);
  assert.deepEqual(h.toggleStar(["Journal", "Thought"], "journal"), ["Thought"]);
});

/** A plugin over made-up cards: [{ board, labels }]. */
function pluginWith(cards, settings = {}) {
  const p = new h.PluginClass();
  p.settings = h.withDefaults(settings);
  p.cardInfo = (f) => ({ board: f.board, labels: f.labels });
  p.app = { vault: { getMarkdownFiles: () => cards }, fileManager: {} };
  p.saveData = async () => {};
  p.repaintAll = () => {};
  p.labelUses = () => [];
  return p;
}

test("a board offers its own starred labels, used or not", () => {
  const p = pluginWith([{ board: "A", labels: ["Work"] }, { board: "B", labels: ["Home"] }],
    { starredLabels: { A: ["Journal"] } });
  assert.deepEqual(p.boardLabels("A"), ["Journal", "Work"]);
  assert.deepEqual(p.boardLabels("B"), ["Home"]);
  assert.deepEqual(p.allLabels(), ["Home", "Journal", "Work"]); // every board, A to Z
});

test("renaming a label renames its star on every board", async () => {
  const p = pluginWith([], { starredLabels: { A: ["Journal", "Work"], B: ["journal"], C: ["Home"] } });
  await p.renameLabel("Journal", "Diary");
  assert.deepEqual(p.settings.starredLabels, { A: ["Diary", "Work"], B: ["Diary"], C: ["Home"] });
});

test("starring saves per board, and an emptied board is dropped", async () => {
  const p = pluginWith([]);
  await p.toggleStarred("A", "Journal");
  assert.deepEqual(p.settings.starredLabels, { A: ["Journal"] });
  await p.toggleStarred("A", "Journal");
  assert.deepEqual(p.settings.starredLabels, {});
  assert.deepEqual(h.withDefaults(null).starredLabels, {}); // defaults aren't shared
});
