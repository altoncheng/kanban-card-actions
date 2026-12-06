"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("archive folders to hide", () => {
  assert.deepEqual(h.archiveFoldersToHide([
    "A/B.md", "A/Archive/C.md", "A/Archive/Keep/D.md", "X/Y/Archive/Keep/E.md", "Archive/F.md", "A/Archive/G.md",
  ]), ["A/Archive/", "Archive/", "X/Y/Archive/"]);
  assert.deepEqual(h.archiveFoldersToHide(["A/B.md"]), []);
});

test("adding excluded folders keeps the user's and records only ours", () => {
  const r = h.addFilters(["Private/", "A/Archive/"], [], ["A/Archive/", "B/Archive/"]);
  assert.deepEqual(r.filters, ["Private/", "A/Archive/", "B/Archive/"]);
  assert.deepEqual(r.ours, ["B/Archive/"]);
  const again = h.addFilters(r.filters, r.ours, ["B/Archive/", "C/Archive/"]);
  assert.deepEqual(again.filters, ["Private/", "A/Archive/", "B/Archive/", "C/Archive/"]);
  assert.deepEqual(again.ours, ["B/Archive/", "C/Archive/"]);
  assert.deepEqual(h.addFilters(null, [], ["A/Archive/"]), { filters: ["A/Archive/"], ours: ["A/Archive/"] });
});

test("removing takes out only ours", () => {
  assert.deepEqual(h.removeFilters(["Private/", "A/Archive/", "B/Archive/"], ["B/Archive/"]), ["Private/", "A/Archive/"]);
  assert.deepEqual(h.removeFilters(null, ["B/Archive/"]), []);
});

test("panel list", () => {
  const cards = [
    { path: "G/Archive/Old.md", board: "G", status: "Archive", archived_on: "2026-01-01", mtime: 50 },
    { path: "G/Archive/Keep/Kept one.md", board: "G", status: "Archive", archived_on: "2026-06-01", mtime: 1 },
    { path: "G/No date.md", board: "G", status: "Archive", mtime: Date.UTC(2026, 11, 1) },
    { path: "G/Active.md", board: "G", status: "Doing", mtime: 99 },
    { path: "H/Archive/Other.md", board: "H", status: "Archive", archived_on: "2026-12-01", mtime: 1 },
  ];
  const list = h.archivedList(cards, "G", "");
  assert.deepEqual(list.map((c) => c.name), ["No date", "Kept one", "Old"]);
  assert.deepEqual(list.map((c) => c.kept), [false, true, false]);
  assert.deepEqual(h.archivedList(cards, "G", "KEPT").map((c) => c.name), ["Kept one"]);
  assert.deepEqual(h.archivedList(cards, "G", " o ").map((c) => c.name), ["No date", "Kept one", "Old"]);
});

test("hide setting defaults to off", () => {
  assert.equal(h.withDefaults(null).hideArchive, false);
  assert.deepEqual(h.withDefaults(null).hiddenFilters, []);
});
