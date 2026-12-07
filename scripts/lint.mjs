// Syntax check of every source file and script (`node --check` on each).
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  ...readdirSync(join(root, "src")).filter((f) => f.endsWith(".js")).map((f) => join("src", f)),
  ...readdirSync(join(root, "scripts")).filter((f) => /\.(m?js)$/.test(f)).map((f) => join("scripts", f)),
];
for (const f of files) execFileSync(process.execPath, ["--check", join(root, f)], { stdio: "inherit" });
console.log(`Checked ${files.length} files`);
