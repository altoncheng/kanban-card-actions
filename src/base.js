/* Kanban Card Actions — archive / restore / move cards on a Bases Kanban.
 *
 * A card is any note with a `board` property (one board = `<Board>.base` beside a
 * `<Board>/` folder of card notes). Actions appear in the
 * card's right-click menu on the Kanban, in the ⋯ menu of an open card, and in the
 * command palette; Archive is also a one-tap button on each card (styled in
 * styles.css). Actions edit the card's frontmatter (archiving can also move the
 * note into an Archive folder; see archive.js):
 *
 *   Archive card    status -> "Archive", remembers the old column in `archived_from`
 *   Restore card    status -> `archived_from` (or the first column), drops `archived_from`
 *   Move to column  status -> the chosen column
 *   Labels…         toggles a name in the card's `labels` list
 *   Manage labels…  picks each label's color from the board
 *
 * The card goes to the top of its new column (position = lowest there minus one).
 *
 * Labels: a board shows `labels` as a card property (listed in the view's
 * `order`). Each label is drawn as a colored chip and the card gets a colored
 * stripe down its left edge, one band per label. Colors come from the plugin's
 * settings tab, or a stable automatic color from the label's name.
 *
 * New cards: the board's "+ New" buttons open a small form instead of Obsidian's
 * popover. The popover makes Untitled.md at once, writes its properties, renames
 * it as you type the title, and autosaves the body, all while a sync service
 * (iCloud, for one) is still uploading the file, which is what splits a card into "Name 2.md" copies. The
 * form writes nothing until Add, then creates the finished note in one write,
 * with any priority, due date, estimate and labels chosen in it.
 * Any other base still gets Obsidian's own popover.
 */
"use strict";
const { Plugin, Modal, Menu, PluginSettingTab, Setting, FuzzySuggestModal, SuggestModal, Notice, TFile, TFolder, Platform, parseYaml, setIcon } = require("obsidian");

const ARCHIVE = "Archive";
const LABELS = "labels";
// Obsidian's theme colors, so labels follow light/dark mode.
const PALETTE = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];
const colorVar = (name) => (name === "gray" ? "var(--text-muted)" : `var(--color-${name})`);
const labelKey = (s) => s.normalize("NFC").trim().toLowerCase();
const toLabels = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v])
  .map((x) => String(x).trim()).filter(Boolean);
const byteLength = (s) => new TextEncoder().encode(s).length;
const yamlValue = (v) => (/^\p{L}[\p{L}\p{N} \/’_-]*$/u.test(v) && !/^(true|false|null|yes|no|on|off)$/i.test(v) ? v : JSON.stringify(v));

/** Card file name and body from what was typed. A title too long for a file name
 * ends with "…" and its full text goes in the body, so nothing is lost. */
/** A status as the column header shows it: links and numbers compare as text. */
const statusText = (v) => (v == null ? "" : String(v).trim());

/* ---------- windows ----------
 * A board can open in a pop-out window, with its own document and its own
 * HTMLElement class. So anything hung on a document is set up once per window, and
 * elements are told apart by nodeType, never `instanceof HTMLElement`. */
const isElement = (node) => node?.nodeType === 1;

/** Runs each setup once per attached window. A setup gets (win, doc) and may return
 * a cleanup or a list of them; they run when that window detaches. */
function windowHooks() {
  const setups = [];
  const open = new Map(); // window -> its cleanups
  const safely = (fn, ...args) => {
    try {
      return fn(...args);
    } catch (e) {
      console.error("Kanban Card Actions: window setup failed", e);
      return undefined;
    }
  };
  const run = (win, setup) => {
    for (const fn of [].concat(safely(setup, win, win.document) ?? [])) {
      if (typeof fn === "function") open.get(win).push(fn);
    }
  };
  const hooks = {
    add(setup) {
      setups.push(setup);
      for (const win of open.keys()) run(win, setup);
    },
    attach(win) {
      if (!win || open.has(win)) return;
      open.set(win, []);
      for (const setup of setups) run(win, setup);
    },
    detach(win) {
      const cleanups = open.get(win);
      if (!cleanups) return;
      open.delete(win);
      for (const fn of cleanups) safely(fn);
    },
    detachAll() {
      for (const win of [...open.keys()]) hooks.detach(win);
    },
    windows: () => [...open.keys()],
  };
  return hooks;
}

/** The window an element lives in (a pop-out's, or the main one). */
const winOf = (el) => el?.ownerDocument?.defaultView ?? window;

/** addEventListener that hands back its own removal. */
function listen(target, type, fn, options) {
  target.addEventListener(type, fn, options);
  return () => target.removeEventListener(type, fn, options);
}

class ColumnModal extends FuzzySuggestModal {
  constructor(app, columns, onChoose) {
    super(app);
    this.columns = columns;
    this.onChoose = onChoose;
    this.setPlaceholder("Move card to column…");
  }
  getItems() { return this.columns; }
  getItemText(column) { return column; }
  onChooseItem(column) { this.onChoose(column); }
}

/** Small form: a set of controls plus Save and Clear. */
class FormModal extends Modal {
  constructor(app, title, onSave, onClear) {
    super(app);
    this.title = title;
    this.onSave = onSave;
    this.onClear = onClear;
  }
  onOpen() {
    this.titleEl.setText(this.title);
    this.contentEl.addClass("kca-form");
    this.build(this.contentEl);
    const buttons = this.contentEl.createDiv("kca-form-buttons");
    buttons.createEl("button", { text: "Clear" }).addEventListener("click", () => this.once(async () => {
      await this.onClear();
      return true;
    }));
    buttons.createEl("button", { text: "Save", cls: "mod-cta" }).addEventListener("click", () => this.save());
    this.contentEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && e.target?.tagName === "INPUT") { e.preventDefault(); void this.save(); }
    });
  }
  save() {
    return this.once(() => this.onSave(this.value()));
  }
  /** Run one write at a time; a repeated Enter or click while it runs is ignored. */
  async once(act) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (await act()) this.close();
    } finally {
      this.busy = false;
    }
  }
  onClose() { this.contentEl.empty(); }
}

/** Yes/no question; onAnswer(true) on confirm, onAnswer(false) on cancel or close. */
class ConfirmModal extends Modal {
  constructor(app, title, message, confirmText, onAnswer) {
    super(app);
    Object.assign(this, { heading: title, message, confirmText, onAnswer, answered: false });
  }
  onOpen() {
    this.titleEl.setText(this.heading);
    for (const line of this.message) this.contentEl.createEl("p", { text: line });
    const buttons = this.contentEl.createDiv("kca-form-buttons");
    buttons.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    buttons.createEl("button", { text: this.confirmText, cls: "mod-cta" }).addEventListener("click", () => {
      this.answered = true;
      this.close();
      this.onAnswer(true);
    });
  }
  onClose() {
    this.contentEl.empty();
    if (!this.answered) this.onAnswer(false);
  }
}

/** Pick one item from a list by typing. */
class PickModal extends FuzzySuggestModal {
  constructor(app, items, text, placeholder, onChoose) {
    super(app);
    this.items = items;
    this.text = text;
    this.onChoose = onChoose;
    this.setPlaceholder(placeholder);
  }
  getItems() { return this.items; }
  getItemText(item) { return this.text(item); }
  onChooseItem(item) { void this.onChoose(item); }
}

/* ---------- feature files ----------
 * The plugin's methods live beside their feature (history.js, repeats.js, …), each
 * in a plain class; plugin.js copies them onto KanbanCardActions. A name defined in
 * two places would silently replace the other, so that stops the plugin loading. */
function addMethods(target, ...sources) {
  for (const source of sources) {
    for (const name of Object.getOwnPropertyNames(source.prototype)) {
      if (name === "constructor") continue;
      if (Object.prototype.hasOwnProperty.call(target.prototype, name)) {
        throw new Error(`Kanban Card Actions: ${name} is defined twice`);
      }
      Object.defineProperty(target.prototype, name, Object.getOwnPropertyDescriptor(source.prototype, name));
    }
  }
}
