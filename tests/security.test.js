"use strict";
// Holds the plugin source (src/*.js joined as main.js is, and src/plugin.css) to the promises in SECURITY.md. If one of these fails,
// don't loosen the pattern: talk it through in the PR first (see AGENTS.md).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const js = require("../scripts/join.js").joinSources(root); // every src/*.js, as main.js holds them
const css = fs.readFileSync(path.join(root, "src", "plugin.css"), "utf8");

const FORBIDDEN = {
  network: [
    /\bfetch\s*\(/, /\brequestUrl\b/, /\brequest\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/,
    /\bEventSource\b/, /\bsendBeacon\b/, /\bwindow\.open\b/, /https?:\/\//,
  ],
  "code generation": [
    /\beval\s*\(/, /\bnew\s+Function\b/, /\bset(Timeout|Interval)\s*\(\s*["'`]/, /\bimport\s*\(/,
  ],
  "html injection": [/\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdocument\.write\b/],
  "file access": [
    /\.adapter\b/, /\bvault\.(delete|trash)\b/, /\btrashFile\b/,
    /\bchild_process\b/, /\belectron\b/, /\bprocess\.(env|exec)/,
  ],
};

// The one place notes may be deleted: the opt-in "Delete archived cards after"
// sweep (SECURITY.md). Everything else in main.js is scanned with it cut out.
const DELETE_FN = "async deleteExpiredCards()";

/** The method's text, from its name to the closing brace at method indent. */
function method(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return null;
  const end = source.indexOf("\n  }\n", start);
  return end < 0 ? null : source.slice(start, end + 4);
}

function findings(source) {
  const hits = [];
  for (const [kind, patterns] of Object.entries(FORBIDDEN))
    for (const re of patterns) if (re.test(source)) hits.push(`${kind}: ${re}`);
  return hits;
}

function requires(source) {
  return [...source.matchAll(/\brequire\s*\(\s*([^)]*)\)/g)].map((m) => m[1].trim());
}

function remoteCss(source) {
  const urls = [...source.matchAll(/url\(\s*["']?([^"')\s]*)/g)].map((m) => m[1]);
  return [...(/@import/.test(source) ? ["@import"] : []), ...urls.filter((u) => !u.startsWith("data:"))];
}

test("main.js only requires obsidian", () => {
  assert.deepEqual([...new Set(requires(js))], ['"obsidian"']);
});

test("main.js has no network, code generation, html injection or file access", () => {
  const sweep = method(js, DELETE_FN);
  assert.ok(sweep, "the delete sweep is where SECURITY.md says");
  assert.deepEqual(findings(js.replace(sweep, "")), []);
});

test("the delete sweep only trashes, once, and only when turned on", () => {
  const sweep = method(js, DELETE_FN);
  assert.equal(sweep.match(/\btrashFile\b/g).length, 1);
  assert.match(sweep, /if \(!this\.settings\.deleteAfterDays/);
  // nothing else of the forbidden list hides in it
  assert.deepEqual(findings(sweep.replace(/\.fileManager\.trashFile\(/, ".x(")), []);
});

// The one place a .base file is written: "New Kanban board" (SECURITY.md).
const BOARD_FN = "async createBoard(";

test("only new-board creation writes a .base file, and never overwrites", () => {
  const make = method(js, BOARD_FN);
  assert.ok(make, "createBoard is where SECURITY.md says");
  // it creates (never modifies or deletes), once, after checking both paths are free
  assert.equal(make.match(/\.vault\.create\(/g).length, 1);
  assert.doesNotMatch(make, /\.vault\.(modify|process|append|delete|trash)\b|trashFile|renameFile/);
  assert.match(make, /getAbstractFileByPath\(p\)\) throw/);
  // elsewhere: no vault.modify at all, and no write call names a .base file
  const rest = js.replace(make, "");
  assert.doesNotMatch(rest, /\.vault\.modify\(/);
  for (const line of rest.split("\n")) {
    if (/\.vault\.(create|process|append)\(/.test(line)) assert.doesNotMatch(line, /base/i, line.trim());
  }
});

// Repeating cards create notes on their own (SECURITY.md): a copy on a board,
// and a template when you add a repeat. Both only create, after checking the
// path is free, and neither edits, renames or deletes anything.
test("repeat copies and templates are created only, never overwriting", () => {
  const copy = method(js, "async makeRepeatCopy(");
  const template = method(js, "async createRepeat(");
  assert.ok(copy && template, "the repeat writers are where SECURITY.md says");
  for (const fn of [copy, template]) {
    assert.equal(fn.match(/\.vault\.create\(/g).length, 1);
    assert.doesNotMatch(fn, /\.vault\.(modify|process|append|delete|trash)\b|trashFile|renameFile|processFrontMatter/);
  }
  assert.match(copy, /if \(this\.app\.vault\.getAbstractFileByPath\(path\)\) return false;/);
  assert.match(template, /if \(this\.app\.vault\.getAbstractFileByPath\(path\)\) throw/);
  // a copy goes into the board folder the template sits in, nowhere else
  assert.match(copy, /const folder = this\.copyFolderOf\(template\);/);
});

test("styles.css loads nothing from outside", () => {
  assert.deepEqual(remoteCss(css), []);
});

test("the scan catches planted examples", () => {
  const planted = [
    'fetch("x")', "requestUrl({})", "new XMLHttpRequest()", "new WebSocket(u)", "navigator.sendBeacon(u)",
    'const u = "https://example.com"', "eval(s)", "new Function(s)", 'setTimeout("x()", 1)', 'import("x")',
    "el.innerHTML = s", "this.app.vault.adapter.write(p, s)", "this.app.vault.delete(f)",
    "this.app.fileManager.trashFile(f)", 'require("child_process")',
  ];
  for (const line of planted) assert.notDeepEqual(findings(line), [], line);
  // a delete planted outside the sweep is still caught
  const planted2 = js.replace("  async placeCard(", "  async placeCard(x) { this.app.fileManager.trashFile(x); }\n  async placeCard2(");
  assert.notDeepEqual(findings(planted2.replace(method(planted2, DELETE_FN), "")), []);
  assert.deepEqual(requires('require("fs"); require("obsidian")'), ['"fs"', '"obsidian"']);
  assert.deepEqual(remoteCss('@import "x.css"; a { background: url(https://x/y.png) }'), ["@import", "https://x/y.png"]);
  assert.deepEqual(remoteCss('a { mask: url("data:image/svg+xml,x") }'), []);
});
