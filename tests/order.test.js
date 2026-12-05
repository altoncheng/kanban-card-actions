"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

const card = (id, position, ctime = 0, extra = {}) => ({ id, position, ctime, board: "B", status: "Todo", ...extra });
const ids = (cards) => h.sortColumn(cards).map((c) => c.id);
/** Apply a plan's writes and return the new column order. */
const after = (cards, writes) => {
  const next = cards.map((c) => ({ ...c }));
  for (const w of writes) next.find((c) => c.id === w.id).position = w.position;
  return ids(next);
};

test("moving C up places it between A and B and writes only C", () => {
  const col = [card("A", 1), card("B", 2), card("C", 3)];
  const writes = h.planMove(col, "C", h.moveTarget(h.sortColumn(col), "C", "up"));
  assert.deepEqual(writes.map((w) => w.id), ["C"]);
  assert.ok(writes[0].position > 1 && writes[0].position < 2);
  assert.deepEqual(after(col, writes), ["A", "C", "B"]);
});

test("down, bottom and top moves", () => {
  const col = [card("A", 1), card("B", 2), card("C", 3)];
  const sorted = h.sortColumn(col);
  const down = h.planMove(col, "A", h.moveTarget(sorted, "A", "down"));
  assert.deepEqual(down, [{ id: "A", position: 2.5 }]);
  assert.deepEqual(h.planMove(col, "A", h.moveTarget(sorted, "A", "bottom")), [{ id: "A", position: 4 }]);
  assert.deepEqual(h.planMove(col, "C", h.moveTarget(sorted, "C", "top")), [{ id: "C", position: 0 }]);
});

test("cards without a position sort after numbered ones, oldest first", () => {
  const col = [card("new2", undefined, 20), card("A", 5, 30), card("new1", undefined, 10), card("B", 1, 40)];
  assert.deepEqual(ids(col), ["B", "A", "new1", "new2"]);
});

test("equal positions: renumber, then place, writing only changed cards", () => {
  const col = [card("A", 2, 1), card("B", 2, 2), card("C", 2, 3)];
  const writes = h.planMove(col, "C", h.moveTarget(h.sortColumn(col), "C", "up"));
  assert.deepEqual(writes.map((w) => w.id).sort(), ["A", "C"]);
  assert.deepEqual(writes.find((w) => w.id === "A").position, 1);
  assert.deepEqual(writes.find((w) => w.id === "C").position, 1.5);
  assert.deepEqual(after(col, writes), ["A", "C", "B"]);
});

test("top card up and bottom card down do nothing", () => {
  const col = [card("A", 1), card("B", 2)];
  const sorted = h.sortColumn(col);
  assert.equal(h.moveTarget(sorted, "A", "up"), undefined);
  assert.equal(h.moveTarget(sorted, "B", "down"), undefined);
  assert.equal(h.moveTarget(sorted, "A", "top"), undefined);
  assert.equal(h.moveTarget(sorted, "B", "bottom"), undefined);
  assert.deepEqual(h.planMove(col, "B", "A"), []); // already right after A
});

test("only cards on the same board and column count", () => {
  const all = [
    card("A", 1), card("B", 2),
    card("X", 1.5, 0, { board: "Other" }),
    card("Y", 1.5, 0, { status: "Done" }),
  ];
  assert.deepEqual(h.columnCards(all, "B", "Todo").map((c) => c.id), ["A", "B"]);
});

test("a card moved into a new column lands relative to that column's cards", () => {
  const target = [card("A", 1), card("B", 2)];
  const moved = card("M", 7, 0, { status: "Elsewhere" });
  const writes = h.planMove([...target, moved], "M", "A");
  assert.deepEqual(writes, [{ id: "M", position: 1.5 }]);
});

test("drop slot: card above wins; nothing above means first", () => {
  const sorted = ["A", "B", "C"];
  assert.equal(h.dropAfter(sorted, "C", "A", "B"), "A");
  assert.equal(h.dropAfter(sorted, "C", null, "A"), null);
  assert.equal(h.dropAfter(sorted, "A", null, "C"), "B"); // above unknown: the card before the one below
  assert.equal(h.dropAfter(sorted, "A", "A", "B"), null); // the dragged card itself is not a neighbour
  assert.equal(h.dropAfter([], "M", null, null), null);
});

test("drop slot: a card above that isn't in the column falls back to the card below", () => {
  assert.equal(h.dropAfter(["A", "B", "C"], "M", "elsewhere", "B"), "A");
  assert.equal(h.dropAfter(["A", "B", "C"], "M", "elsewhere", "A"), null);
  assert.equal(h.dropAfter(["A", "B"], "M", "elsewhere", null), undefined);
});

test("when halving no longer separates two cards, the column is renumbered", () => {
  const p = 1;
  const n = 1 + Number.EPSILON; // no number lies strictly between these
  const col = [card("A", p), card("B", n), card("C", 3)];
  const writes = h.planMove(col, "C", "A");
  assert.deepEqual(after(col, writes), ["A", "C", "B"]);
  const c = writes.find((w) => w.id === "C").position;
  const a = writes.find((w) => w.id === "A")?.position ?? p;
  const b = writes.find((w) => w.id === "B")?.position ?? n;
  assert.ok(c > a && c < b);
});

test("pointer slot: the cards just above and below the pointer, by screen position", () => {
  const box = (key, top) => ({ key, top, bottom: top + 40 });
  const boxes = [box("C", 100), box("A", 0), box("B", 50)]; // DOM order isn't screen order
  const keys = (s) => [s.above?.key ?? null, s.below?.key ?? null];
  assert.deepEqual(keys(h.slotAt(boxes, -5)), [null, "A"]); // above the first card: top
  assert.deepEqual(keys(h.slotAt(boxes, 15)), [null, "A"]); // upper half of A: still before A
  assert.deepEqual(keys(h.slotAt(boxes, 25)), ["A", "B"]); // past A's middle
  assert.deepEqual(keys(h.slotAt(boxes, 95)), ["B", "C"]);
  assert.deepEqual(keys(h.slotAt(boxes, 500)), ["C", null]); // below the last card: bottom
  assert.deepEqual(keys(h.slotAt([], 10)), [null, null]); // empty column
  assert.deepEqual(keys(h.slotAt([{ key: "Z", top: 0, bottom: 0 }], 10)), [null, null]); // hidden card ignored
});
