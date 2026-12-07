// Joins the plugin source into the one main.js Obsidian loads. Obsidian can't load
// a plugin's other files, so src/*.js are copied one after another, in the order
// src/build-order.txt lists, each under a marker line. Nothing else is changed:
// no bundling, no rewriting. The release workflow rebuilds this with a shell loop
// and compares, so keep the format in step with .github/workflows/release.yml.
"use strict";
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");

const HEADER = "// Built from the files in src/, joined in the order of src/build-order.txt, by `npm run build`. Edit those, not this file.";

/** src/build-order.txt's list, which must name every src/*.js exactly once. */
function sourceFiles(root) {
  const listed = readFileSync(join(root, "src", "build-order.txt"), "utf8").split("\n").filter(Boolean);
  const present = readdirSync(join(root, "src")).filter((f) => f.endsWith(".js")).sort();
  if (listed.length !== new Set(listed).size || [...listed].sort().join() !== present.join()) {
    throw new Error(`src/build-order.txt must list each src/*.js once: has ${listed.join(", ")}; src/ has ${present.join(", ")}`);
  }
  return listed;
}

/** The joined source, without the header line. */
function joinSources(root) {
  return sourceFiles(root).map((f) => {
    const text = readFileSync(join(root, "src", f), "utf8");
    if (!text.endsWith("\n")) throw new Error(`src/${f} must end with a newline`);
    return `// ---- src/${f} ----\n${text}`;
  }).join("");
}

module.exports = { HEADER, sourceFiles, joinSources };
