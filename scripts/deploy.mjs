// Copy the plugin into a vault for a live test:
//   npm run deploy -- "/path/to/vault"        (or set OBSIDIAN_VAULT)
// Installs into every Obsidian config folder at the vault root (`.obsidian`, plus any
// per-device override such as `.obsidian-windows`), so all devices get the same build.
// Then reload Obsidian or toggle the plugin off and on.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const vault = process.argv[2] ?? process.env.OBSIDIAN_VAULT;
if (!vault || !existsSync(vault)) {
  console.error("Usage: npm run deploy -- <vault path>   (or set OBSIDIAN_VAULT)");
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const configs = readdirSync(vault).filter((n) => n.startsWith(".obsidian") && statSync(join(vault, n)).isDirectory());
if (!configs.length) {
  console.error(`No .obsidian folder in ${vault}`);
  process.exit(1);
}
for (const config of configs) {
  const dest = join(vault, config, "plugins", "kanban-card-actions");
  mkdirSync(dest, { recursive: true });
  for (const f of ["main.js", "manifest.json", "styles.css"]) copyFileSync(join(root, f), join(dest, f));
  console.log(`Installed into ${config}/plugins/kanban-card-actions`);
}
