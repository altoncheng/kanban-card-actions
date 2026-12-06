"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("home folder", () => {
  assert.equal(h.homeFolder("A/B.md"), "A");
  assert.equal(h.homeFolder("A/Archive/B.md"), "A");
  assert.equal(h.homeFolder("A/Archive/Keep/B.md"), "A");
  assert.equal(h.homeFolder("X/A/Archive/Keep/B.md"), "X/A");
  assert.equal(h.homeFolder("B.md"), "");
  assert.equal(h.homeFolder("Archive/B.md"), "");
  assert.equal(h.homeFolder("Archive/Keep/B.md"), "");
  // a folder merely named Keep, not inside Archive, is a home folder
  assert.equal(h.homeFolder("A/Keep/B.md"), "A/Keep");
});

test("where a card is", () => {
  assert.equal(h.placeOf("A/B.md"), "home");
  assert.equal(h.placeOf("A/Archive/B.md"), "archive");
  assert.equal(h.placeOf("A/Archive/Keep/B.md"), "keep");
  assert.equal(h.placeOf("A/Keep/B.md"), "home");
  assert.equal(h.placeOf("Archive/B.md"), "archive");
});

test("target paths", () => {
  assert.equal(h.cardPath("A/B.md", "archive"), "A/Archive/B.md");
  assert.equal(h.cardPath("A/B.md", "keep"), "A/Archive/Keep/B.md");
  assert.equal(h.cardPath("A/Archive/Keep/B.md", "home"), "A/B.md");
  assert.equal(h.cardPath("A/Archive/B.md", "archive"), "A/Archive/B.md");
  assert.equal(h.cardPath("B.md", "archive"), "Archive/B.md");
  assert.equal(h.cardPath("Archive/B.md", "home"), "B.md");
});

test("name collisions", () => {
  const taken = new Set(["a/archive/b.md", "a/archive/b (2).md"]);
  const exists = (p) => taken.has(p.normalize("NFC").toLowerCase());
  assert.equal(h.uniquePath("A/Archive/B.md", exists), "A/Archive/B (3).md");
  assert.equal(h.uniquePath("A/Archive/C.md", exists), "A/Archive/C.md");
  assert.equal(h.uniquePath("Archive/B.md", () => false), "Archive/B.md");
});

test("setting defaults", () => {
  const fresh = h.withDefaults(null);
  assert.equal(fresh.archiveFolder, true);
  assert.equal(fresh.deleteAfterDays, 0);
  const old = h.withDefaults({ labelColors: { a: "red" }, touchHoldMs: 150 });
  assert.equal(old.archiveFolder, true);
  assert.equal(old.touchHoldMs, 150);
  assert.deepEqual(old.labelColors, { a: "red" });
  assert.equal(h.withDefaults({ archiveFolder: false }).archiveFolder, false);
});

test("expiry", () => {
  const today = new Date(2026, 11, 31);
  const base = { days: 30, since: "2026-12-20", today };
  const due = (fm, path = "A/Archive/B.md", o = {}) => h.isExpired({ fm, path, ...base, ...o });
  assert.equal(due({ board: "B", status: "Archive", archived_on: "2026-11-01" }), true);
  assert.equal(due({ board: "B", status: "Archive", archived_on: "2026-12-15" }), false);
  // exactly the limit is not over it
  assert.equal(due({ board: "B", status: "Archive", archived_on: "2026-12-01" }), false);
  assert.equal(due({ board: "B", status: "Archive", archived_on: "2026-11-30" }), true);
  // the protected archive
  assert.equal(due({ board: "B", status: "Archive", archived_on: "2026-01-01" }, "A/Archive/Keep/B.md"), false);
  // not archived, not a card
  assert.equal(due({ board: "B", status: "Done", archived_on: "2026-01-01" }), false);
  assert.equal(due({ status: "Archive", archived_on: "2026-01-01" }), false);
  // no date or an unreadable one: counts from the day the setting was turned on
  assert.equal(due({ board: "B", status: "Archive" }), false);
  assert.equal(due({ board: "B", status: "Archive" }, undefined, { since: "2026-11-01" }), true);
  assert.equal(due({ board: "B", status: "Archive", archived_on: "soon" }, undefined, { since: "2026-11-01" }), true);
  // off
  assert.equal(due({ board: "B", status: "Archive", archived_on: "2020-01-01" }, undefined, { days: 0 }), false);
  // archived anywhere counts, not only in an Archive folder
  assert.equal(due({ board: "B", status: "Archive", archived_on: "2026-01-01" }, "A/B.md"), true);
});

test("date stamp", () => {
  assert.equal(h.dateStamp(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("archived_on follows the card", () => {
  const day = new Date(2026, 11, 5);
  const fm = {};
  h.stampArchived(fm, "Doing", "Archive", day);
  assert.equal(fm.archived_on, "2026-12-05");
  h.stampArchived(fm, "Archive", "Archive", new Date(2027, 0, 1));
  assert.equal(fm.archived_on, "2026-12-05");
  h.stampArchived(fm, "Archive", "Doing", day);
  assert.equal("archived_on" in fm, false);
});
