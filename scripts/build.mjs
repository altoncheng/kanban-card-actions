// Builds the release files: copies src/main.js and src/styles.css to the repo root,
// byte for byte (package.json runs a syntax check first). There is no bundling or transpiling, so the
// released files are exactly the reviewed source. Obsidian's build verification
// deletes the root copies, runs `npm run build` and compares the output with the release.
import { copyFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
for (const f of ["main.js", "styles.css"]) {
  copyFileSync(join(root, "src", f), join(root, f));
  console.log(`Built ${f}`);
}
