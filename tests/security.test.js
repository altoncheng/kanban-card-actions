"use strict";
// Holds main.js and styles.css to the promises in SECURITY.md. If one of these fails,
// don't loosen the pattern: talk it through in the PR first (see AGENTS.md).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const js = fs.readFileSync(path.join(root, "main.js"), "utf8");
const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");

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
  assert.deepEqual(findings(js), []);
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
  assert.deepEqual(requires('require("fs"); require("obsidian")'), ['"fs"', '"obsidian"']);
  assert.deepEqual(remoteCss('@import "x.css"; a { background: url(https://x/y.png) }'), ["@import", "https://x/y.png"]);
  assert.deepEqual(remoteCss('a { mask: url("data:image/svg+xml,x") }'), []);
});
