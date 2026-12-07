// Builds the release files from the source:
//   src/*.js       -> main.js     (one header line, then the files joined; see join.js)
//   src/plugin.css -> styles.css  (one header line, then the source unchanged)
// No bundling or transpiling. Obsidian's build verification removes the release
// files from a clean copy, runs `npm run build` and compares the output with the
// release, so the source must not share their names or contents.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import joiner from "./join.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));

const js = joiner.HEADER + "\n" + joiner.joinSources(root);
new Script(js, { filename: "main.js" }); // syntax check of the joined file (compiles, runs nothing)
writeFileSync(join(root, "main.js"), js);
console.log("Built main.js");

const css = "/* Built from src/plugin.css by `npm run build`. Edit that file, not this one. */\n";
writeFileSync(join(root, "styles.css"), css + readFileSync(join(root, "src", "plugin.css"), "utf8"));
console.log("Built styles.css");
