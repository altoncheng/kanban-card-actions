"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const h = require("./load-plugin.js");

test("column list", () => {
  assert.deepEqual(h.boardColumns(h.DEFAULT_COLUMNS.join("\n")), { columns: ["To do", "Doing", "Done"] });
  assert.deepEqual(h.boardColumns("  Next \r\n\n next\nWon’t do\nSomeday/Maybe\n"), { columns: ["Next", "Won’t do", "Someday/Maybe"] });
  assert.ok(h.boardColumns("").error);
  assert.ok(h.boardColumns(" \n ").error);
  assert.match(h.boardColumns("To do\narchive").error, /Archive/);
});

test("board names", () => {
  const none = () => false;
  assert.equal(h.boardNameProblem("Projects", [], none, ""), null);
  assert.match(h.boardNameProblem("  ", [], none, ""), /name/);
  assert.match(h.boardNameProblem("Work/Home", [], none, ""), /\//);
  assert.match(h.boardNameProblem("Why?", [], none, ""), /Windows/);
  assert.match(h.boardNameProblem("CON", [], none, ""), /reserved/);
  assert.match(h.boardNameProblem("#ideas", [], none, ""), /links/);
  assert.equal(h.boardNameProblem("goals kanban", ["Goals Kanban"], none, ""), 'A board named "Goals Kanban" already exists.');
  const taken = (p) => p === "Areas/Projects.base";
  assert.match(h.boardNameProblem("Projects", [], taken, "Areas"), /"Areas\/Projects.base" already exists/);
  assert.equal(h.boardNameProblem("Projects", [], taken, ""), null);
  assert.match(h.boardNameProblem("Projects", [], (p) => p === "Projects", ""), /"Projects" already exists/);
});

test("base file", () => {
  const text = h.boardBaseText("Home Projects", ["To do", "Won’t do", 'say "yes"', "a: b"], "Areas/Home Projects");
  assert.equal(text, [
    "filters:",
    "  and:",
    '    - board == "Home Projects"',
    "formulas:",
    '  order: if(position.isType("number"), position, 1000000)',
    "views:",
    "  - type: kanban",
    "    name: Board",
    "    filters:",
    "      and:",
    '        - status != "Archive"',
    "    groupBy:",
    "      property: status",
    "      direction: ASC",
    "    groupOrder:",
    '      - "To do"',
    '      - "Won’t do"',
    '      - "say \\"yes\\""',
    '      - "a: b"',
    "    order:",
    "      - file.name",
    "      - labels",
    "    sort:",
    "      - property: formula.order",
    "        direction: ASC",
    "      - property: file.ctime",
    "        direction: ASC",
    'newItemFolder: "Areas/Home Projects"',
    "",
  ].join("\n"));
});
