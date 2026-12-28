"use strict";
// What a user can reach on a card, by each of the two ways in: the right-click menu and
// the command palette. Pins titles, icons, order, when each shows, and what each runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const { PluginClass, opened } = require("./load-plugin.js");

const FILE = { path: "Goals/A card.md", basename: "A card" };
const KEPT = { path: "Goals/Archive/Keep/A card.md", basename: "A card" };
const RUNS = ["archive", "restore", "placeCard", "chooseColumn", "chooseLabel", "setLabels", "choosePriority",
  "chooseDue", "chooseEstimate", "chooseRepeat", "chooseBlocker", "setBlockers", "moveCard"];

/** The plugin loaded into a stand-in app, with `card` as the active note. */
async function load({ card = { board: "Goals", status: "Doing", labels: [] }, file = FILE, fm = {}, repeats = false, deleteAfterDays = 0 } = {}) {
  const menus = [];
  const commands = new Map();
  const ran = [];
  const on = (name, fn) => { if (name === "file-menu") menus.push(fn); };
  const plugin = new PluginClass();
  Object.assign(plugin, {
    app: {
      workspace: { on, onLayoutReady() {}, getActiveFile: () => file },
      vault: { on() {} },
      metadataCache: { on() {}, getFileCache: () => ({ frontmatter: fm }) },
    },
    loadData: async () => ({ deleteAfterDays }),
    addSettingTab() {}, registerEvent() {}, registerInterval() {}, addRibbonIcon() {},
    addCommand: (c) => { assert.ok(!commands.has(c.id), `${c.id} twice`); commands.set(c.id, c); },
    installHistory() {}, installCardButtons() {}, installNewCardForm() {}, installDragOrder() {}, installCardBar() {},
    cardInfo: (f) => (f === file ? card : null),
    templateOf: () => (repeats ? {} : null),
  });
  for (const name of RUNS) plugin[name] = (f, ...rest) => { ran.push([name, f === file, ...rest]); };
  const had = globalThis.window;
  globalThis.window = { setInterval: () => 0 };
  try { await plugin.onload(); } finally { globalThis.window = had; }

  const menuFor = (target) => {
    const items = [];
    const menu = { addItem(build) {
      const it = {};
      const item = { setSection(v) { it.section = v; return item; }, setTitle(v) { it.title = v; return item; },
        setIcon(v) { it.icon = v; return item; }, onClick(v) { it.click = v; return item; } };
      build(item);
      items.push(it);
    } };
    for (const fn of menus) fn(menu, target);
    return items;
  };
  /** What running `act` did: the method and its arguments, or the dialog opened. */
  const did = (act) => {
    ran.length = opened.length = 0;
    act();
    return ran.length ? ran.map(([n, same, ...rest]) => { assert.ok(same); return [n, ...rest]; })[0] : [...opened];
  };
  return { menu: menuFor(file), menuFor, commands, did };
}

const titles = (menu) => menu.map((i) => i.title);

test("menu of a plain card: titles, icons, order and what each runs", async () => {
  const { menu, did } = await load();
  assert.ok(menu.every((i) => i.section === "action"));
  assert.deepEqual(menu.map((i) => [i.title, i.icon, ...did(i.click)]), [
    ["Archive card", "lucide-archive", "archive"],
    ["Move to column…", "lucide-stretch-horizontal", "chooseColumn"],
    ["Labels…", "lucide-tag", "chooseLabel"],
    ["Manage labels…", "lucide-palette", "ManageLabelsModal"],
    ["Priority…", "lucide-flag", "choosePriority"],
    ["Set due date…", "lucide-calendar-clock", "chooseDue"],
    ["Set estimate…", "lucide-timer", "chooseEstimate"],
    ["Repeat…", "lucide-repeat", "chooseRepeat"],
    ["History", "lucide-history", "HistoryModal"],
    ["Blocked by…", "lucide-link", "chooseBlocker"],
    ["Move to top", "lucide-arrow-up-to-line", "moveCard", "top"],
    ["Move to bottom", "lucide-arrow-down-to-line", "moveCard", "bottom"],
  ]);
});

test("menu items that depend on the card", async () => {
  const full = await load({ card: { board: "Goals", status: "Doing", labels: ["Work"] }, fm: { blocked_by: ["[[Other]]"] }, repeats: true });
  const pick = (title) => full.menu.find((i) => i.title === title);
  assert.deepEqual([pick("Clear labels").icon, full.did(pick("Clear labels").click)], ["lucide-eraser", ["setLabels", []]]);
  assert.deepEqual([pick("Clear blockers").icon, full.did(pick("Clear blockers").click)], ["lucide-unlink", ["setBlockers", null]]);
  assert.deepEqual(titles(full.menu), ["Archive card", "Move to column…", "Labels…", "Clear labels", "Manage labels…", "Priority…",
    "Set due date…", "Set estimate…", "Change repeat…", "History", "Blocked by…", "Clear blockers", "Move to top", "Move to bottom"]);
});

test("menu of an archived card", async () => {
  const card = { board: "Goals", status: "Archive", labels: [] };
  const rest = ["Move to column…", "Labels…", "Manage labels…", "Priority…", "Set due date…", "Set estimate…", "Repeat…", "History", "Blocked by…"];
  const off = await load({ card });
  assert.deepEqual(titles(off.menu), ["Restore card", ...rest]);
  assert.deepEqual([off.menu[0].icon, off.did(off.menu[0].click)], ["lucide-rotate-ccw", ["restore"]]);

  const sweep = await load({ card, deleteAfterDays: 30 });
  assert.deepEqual(titles(sweep.menu), ["Restore card", "Keep (never auto-delete)", ...rest]);
  assert.deepEqual([sweep.menu[1].icon, sweep.did(sweep.menu[1].click)], ["lucide-shield", ["placeCard", "keep"]]);

  const kept = await load({ card, file: KEPT, deleteAfterDays: 30 });
  assert.deepEqual(titles(kept.menu), ["Restore card", "Allow auto-delete", ...rest]);
  assert.deepEqual([kept.menu[1].icon, kept.did(kept.menu[1].click)], ["lucide-clock", ["placeCard", "archive"]]);
});

test("a note that isn't a card gets no menu items", async () => {
  const { menuFor } = await load();
  assert.deepEqual(menuFor({ path: "Other.md", basename: "Other" }), []);
});

const CARD_COMMANDS = {
  "archive-card": ["Archive current card", "archive"],
  "restore-card": ["Restore current card", "restore"],
  "move-card": ["Move current card to column…", "chooseColumn"],
  "label-card": ["Toggle a label on current card…", "chooseLabel"],
  "move-card-up": ["Move current card up", "moveCard", "up"],
  "move-card-down": ["Move current card down", "moveCard", "down"],
  "move-card-top": ["Move current card to top", "moveCard", "top"],
  "move-card-bottom": ["Move current card to bottom", "moveCard", "bottom"],
  "priority-card": ["Set priority of current card…", "choosePriority"],
  "due-card": ["Set due date of current card…", "chooseDue"],
  "estimate-card": ["Set estimate of current card…", "chooseEstimate"],
  "blockers-card": ["Set blockers for current card…", "chooseBlocker"],
  "repeat-card": ["Repeat current card…", "chooseRepeat"],
  "history-card": ["Show history of current card", "HistoryModal"],
};

test("card commands: ids (hotkeys hang on them), names and what each runs", async () => {
  const onBoard = await load();
  const archived = await load({ card: { board: "Goals", status: "Archive", labels: [] } });
  const { commands } = onBoard;
  for (const [id, [name, ...runs]] of Object.entries(CARD_COMMANDS)) {
    const { commands, did } = id === "restore-card" ? archived : onBoard;
    const c = commands.get(id);
    assert.equal(c?.name, name, id);
    assert.deepEqual(did(() => assert.equal(c.checkCallback(true), true)), [], `${id} ran while only being checked`);
    assert.deepEqual(did(() => c.checkCallback(false)), runs, id);
  }
  assert.deepEqual([...commands.keys()].filter((id) => !(id in CARD_COMMANDS)).sort(),
    ["archive-folders-in", "archive-folders-out", "archived-cards", "import-habits", "manage-labels", "new-board", "repeats"]);
});

test("card commands are off when the open note isn't a card", async () => {
  const { commands, did } = await load({ card: null });
  for (const id of Object.keys(CARD_COMMANDS)) {
    assert.deepEqual(did(() => assert.equal(commands.get(id).checkCallback(false), false)), [], id);
  }
});

test("Restore is offered only for an archived card, Archive only for one on the board", async () => {
  const offered = ({ commands, did }) => Object.keys(CARD_COMMANDS).filter((id) => {
    const yes = commands.get(id).checkCallback(true);
    // a hotkey calls straight through, so an action that isn't offered must not run either
    if (!yes) assert.deepEqual(did(() => assert.equal(commands.get(id).checkCallback(false), false)), [], id);
    return yes;
  });
  const all = Object.keys(CARD_COMMANDS);
  assert.deepEqual(offered(await load()), all.filter((id) => id !== "restore-card"));
  assert.deepEqual(offered(await load({ card: { board: "Goals", status: "Archive", labels: [] } })), all.filter((id) => id !== "archive-card"));
});
