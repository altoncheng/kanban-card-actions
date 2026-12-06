// Builds the release files from the source:
//   src/plugin.js  -> main.js     (one header line, then the source unchanged)
//   src/plugin.css -> styles.css  (one header line, then the source unchanged)
// No bundling or transpiling. Obsidian's build verification removes the release
// files from a clean copy, runs `npm run build` and compares the output with the
// release, so the source must not share their names or contents.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILES = [
  { from: "plugin.js", to: "main.js", header: "// Built from src/plugin.js by `npm run build`. Edit that file, not this one." },
  { from: "plugin.css", to: "styles.css", header: "/* Built from src/plugin.css by `npm run build`. Edit that file, not this one. */" },
];

JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
for (const { from, to, header } of FILES) {
  writeFileSync(join(root, to), header + "\n" + readFileSync(join(root, "src", from), "utf8"));
  console.log(`Built ${to}`);
}
