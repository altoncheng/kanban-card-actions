/* Kanban Card Actions — archive / restore / move cards on a Bases Kanban.
 *
 * A card is any note with a `board` property (one board = `<Board>.base` beside a
 * `<Board>/` folder of card notes). Actions appear in the
 * card's right-click menu on the Kanban, in the ⋯ menu of an open card, and in the
 * command palette; Archive is also a one-tap button on each card (styled in
 * styles.css). Every action only edits the card's frontmatter:
 *
 *   Archive card    status -> "Archive", remembers the old column in `archived_from`
 *   Restore card    status -> `archived_from` (or the first column), drops `archived_from`
 *   Move to column  status -> the chosen column
 *   Labels…         toggles a name in the card's `labels` list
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
 * form writes nothing until Add, then creates the finished note in one write.
 * Any other base still gets Obsidian's own popover.
 */
"use strict";
const { Plugin, Modal, PluginSettingTab, Setting, FuzzySuggestModal, SuggestModal, Notice, TFile, Platform, parseYaml, setIcon } = require("obsidian");

const ARCHIVE = "Archive";
const LABELS = "labels";
// Obsidian's theme colors, so labels follow light/dark mode.
const PALETTE = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];
const colorVar = (name) => (name === "gray" ? "var(--text-muted)" : `var(--color-${name})`);
const labelKey = (s) => s.normalize("NFC").trim().toLowerCase();
const toLabels = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v])
  .map((x) => String(x).trim()).filter(Boolean);
// Characters macOS or Linux accept in a file name but iOS or Windows do not.
// A synced card named with one of them can't be opened on those devices and can
// hang Obsidian there, so desktop renames such cards to lookalikes.
const UNSAFE = /[*?<>"|:\\]/g;
const LOOKALIKE = { "?": "？", "*": "＊", "<": "‹", ">": "›", '"': "'", "|": "｜", ":": "：", "\\": "-" };

// Longest card file name in bytes (the file system allows 255, and a "(2).md" must fit).
const MAX_NAME_BYTES = 240;
const byteLength = (s) => new TextEncoder().encode(s).length;
const yamlValue = (v) => (/^\p{L}[\p{L}\p{N} \/’_-]*$/u.test(v) && !/^(true|false|null|yes|no|on|off)$/i.test(v) ? v : JSON.stringify(v));

/** Card file name and body from what was typed. A title too long for a file name
 * ends with "…" and its full text goes in the body, so nothing is lost. */
function cardParts(rawTitle, rawNotes) {
  let title = rawTitle.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(" · ");
  let notes = rawNotes.trim();
  if (!title && notes) {
    const [first, ...rest] = notes.split(/\r?\n/);
    title = first.trim();
    notes = rest.join("\n").trim();
  }
  let name = title.replace(UNSAFE, (c) => LOOKALIKE[c] ?? " ").replace(/\//g, "-")
    .replace(/\s+/g, " ").replace(/^\.+/, "").replace(/[. ]+$/, "") || "Untitled";
  let body = notes;
  if (byteLength(name) > MAX_NAME_BYTES) {
    let cut = "";
    for (const ch of name) {
      if (byteLength(cut + ch) > MAX_NAME_BYTES - byteLength("…")) break;
      cut += ch;
    }
    name = `${cut.trimEnd()}…`;
    body = notes ? `${title}\n\n${notes}` : title;
  }
  return { name, body };
}

class NewCardModal extends Modal {
  constructor(app, column, draft, onSubmit, onClose) {
    super(app);
    this.column = column;
    this.draft = draft;
    this.onSubmit = onSubmit;
    this.onDone = onClose;
    this.saved = false;
    this.busy = false;
  }
  onOpen() {
    const { contentEl } = this;
    this.titleEl.setText(`New card in ${this.column}`);
    contentEl.addClass("kca-new-card");
    this.titleInput = contentEl.createEl("input", { type: "text", attr: { placeholder: "Title" } });
    this.notesInput = contentEl.createEl("textarea", { attr: { placeholder: "Notes (optional)", rows: "6" } });
    this.titleInput.value = this.draft?.title ?? "";
    this.notesInput.value = this.draft?.notes ?? "";
    this.addBtn = contentEl.createDiv("kca-new-card-buttons").createEl("button", { text: "Add card", cls: "mod-cta" });
    this.addBtn.addEventListener("click", () => this.submit());
    this.titleInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); this.submit(); }
    });
    this.notesInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); this.submit(); }
    });
    this.titleInput.focus();
  }
  async submit() {
    if (this.busy) return; // a double tap must not make two cards
    if (!this.titleInput.value.trim() && !this.notesInput.value.trim()) return this.titleInput.focus();
    this.busy = true;
    this.addBtn.disabled = true;
    this.saved = await this.onSubmit(this.titleInput.value, this.notesInput.value);
    if (this.saved) return this.close();
    this.busy = false;
    this.addBtn.disabled = false;
  }
  onClose() {
    // keep unsaved text for the next time the form opens
    this.onDone(this.saved ? null : { title: this.titleInput.value, notes: this.notesInput.value });
    this.contentEl.empty();
  }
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

/** Pick a label to toggle on the card; typing a new name adds it. */
class LabelModal extends SuggestModal {
  constructor(app, known, current, onChoose) {
    super(app);
    this.known = known;
    this.current = new Set(current.map(labelKey));
    this.onChoose = onChoose;
    this.setPlaceholder("Toggle a label, or type a new one…");
  }
  getSuggestions(query) {
    const q = query.trim();
    const hits = this.known.filter((l) => labelKey(l).includes(labelKey(q)));
    if (q && !this.known.some((l) => labelKey(l) === labelKey(q))) hits.push({ add: q }); // last, so Enter on a partial name picks the existing label
    return hits;
  }
  renderSuggestion(item, el) {
    if (item.add) return el.setText(`Add label "${item.add}"`);
    el.setText(`${this.current.has(labelKey(item)) ? "✓ " : "   "}${item}`);
  }
  onChooseSuggestion(item) { this.onChoose(item.add ?? item); }
}

class LabelSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("p", { text: "Colors for card labels. \"Auto\" picks a stable color from the label's name." });
    const labels = this.plugin.allLabels();
    if (!labels.length) containerEl.createEl("p", { text: "No card has a label yet. Use \"Labels…\" in a card's menu." });
    for (const label of labels) {
      new Setting(containerEl).setName(label).addDropdown((dd) => {
        dd.addOption("", `Auto (${this.plugin.autoColor(label)})`);
        for (const c of [...PALETTE, "gray"]) dd.addOption(c, c);
        dd.setValue(this.plugin.settings.labelColors[labelKey(label)] ?? "");
        dd.onChange(async (v) => {
          if (v) this.plugin.settings.labelColors[labelKey(label)] = v;
          else delete this.plugin.settings.labelColors[labelKey(label)];
          await this.plugin.saveData(this.plugin.settings);
          this.plugin.repaintAll();
        });
      });
    }
  }
}

module.exports = class KanbanCardActions extends Plugin {
  async onload() {
    this.settings = Object.assign({ labelColors: {} }, await this.loadData());
    this.addSettingTab(new LabelSettings(this.app, this));

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      const card = this.cardInfo(file);
      if (!card) return;
      if (card.status === ARCHIVE) {
        menu.addItem((item) => item.setSection("action").setTitle("Restore card")
          .setIcon("lucide-rotate-ccw").onClick(() => this.restore(file)));
      } else {
        menu.addItem((item) => item.setSection("action").setTitle("Archive card")
          .setIcon("lucide-archive").onClick(() => this.archive(file)));
      }
      menu.addItem((item) => item.setSection("action").setTitle("Move to column…")
        .setIcon("lucide-stretch-horizontal").onClick(() => this.chooseColumn(file)));
      menu.addItem((item) => item.setSection("action").setTitle("Labels…")
        .setIcon("lucide-tag").onClick(() => this.chooseLabel(file)));
      if (card.labels.length) {
        menu.addItem((item) => item.setSection("action").setTitle("Clear labels")
          .setIcon("lucide-eraser").onClick(() => this.setLabels(file, [])));
      }
    }));

    const onActiveCard = (fn) => (checking) => {
      const file = this.app.workspace.getActiveFile();
      if (!this.cardInfo(file)) return false;
      if (!checking) fn(file);
      return true;
    };
    this.addCommand({ id: "archive-card", name: "Archive current card",
      checkCallback: onActiveCard((f) => this.archive(f)) });
    this.addCommand({ id: "restore-card", name: "Restore current card",
      checkCallback: onActiveCard((f) => this.restore(f)) });
    this.addCommand({ id: "move-card", name: "Move current card to column…",
      checkCallback: onActiveCard((f) => this.chooseColumn(f)) });
    this.addCommand({ id: "label-card", name: "Toggle a label on current card…",
      checkCallback: onActiveCard((f) => this.chooseLabel(f)) });

    this.installCardButtons();
    this.installNewCardForm();

    if (!Platform.isMobile) {
      const fix = (file) => { void this.fixUnsafeName(file); };
      this.registerEvent(this.app.vault.on("rename", fix));
      this.registerEvent(this.app.metadataCache.on("changed", fix));
      this.app.workspace.onLayoutReady(() => this.app.vault.getMarkdownFiles().forEach(fix));
    }
  }

  async fixUnsafeName(file) {
    if (!this.cardInfo(file) || !UNSAFE.test(file.basename)) return;
    UNSAFE.lastIndex = 0;
    const name = file.basename.replace(UNSAFE, (c) => LOOKALIKE[c] ?? " ");
    const dir = file.parent && file.parent.path !== "/" ? `${file.parent.path}/` : "";
    let target = `${dir}${name}.md`;
    for (let n = 2; this.app.vault.getAbstractFileByPath(target); n++) target = `${dir}${name} (${n}).md`;
    try {
      await this.app.fileManager.renameFile(file, target);
    } catch (e) {
      console.error("Kanban Card Actions: rename failed", file.path, e);
    }
  }

  onunload() {
    this.observer?.disconnect();
    document.querySelectorAll(".kca-card-btn").forEach((el) => el.remove());
    document.querySelectorAll(".kca-labeled").forEach((el) => el.removeClass("kca-labeled"));
    document.querySelectorAll(".kca-chip").forEach((el) => el.removeClass("kca-chip"));
  }

  /* ---------- archive / restore button on each Kanban card ----------
   * The Kanban view redraws a card with setChildrenInPlace(), which drops any
   * element it didn't create, and it recycles card elements while scrolling. So a
   * MutationObserver re-adds the button whenever a card's children are reset, and
   * the click resolves the note at that moment from the card's title (the file
   * name) plus the board named in the open .base's filter — never a stale ref.
   * Cards in a column named "Archive" (the base's Archive view) get Restore
   * instead; the click always acts on the note's real status. The same pass
   * colors the card's labels (see paintLabels). */
  installCardButtons() {
    const ensure = (card) => {
      this.paintLabels(card);
      const mode = this.inArchiveColumn(card) ? "restore" : "archive";
      if (!card.querySelector(":scope > .kca-label-btn")) card.appendChild(this.makeLabelButton());
      const btn = card.querySelector(":scope > .kca-archive-btn");
      if (btn && btn.dataset.mode === mode) return;
      btn?.remove();
      card.appendChild(this.makeButton(mode));
    };
    const scan = (root) => {
      if (!(root instanceof HTMLElement)) return;
      if (root.matches(".bases-kanban-card")) ensure(root);
      root.querySelectorAll?.(".bases-kanban-card").forEach(ensure);
    };
    this.observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        // a card's own children reset, or a value inside it re-rendered
        const card = m.target instanceof HTMLElement ? m.target.closest(".bases-kanban-card") : null;
        if (card) ensure(card);
        m.addedNodes.forEach(scan);
      }
    });
    this.app.workspace.onLayoutReady(() => {
      this.observer.observe(document.body, { childList: true, subtree: true });
      scan(document.body);
    });
  }

  /* ---------- label colors ----------
   * A list value renders as .value-list-element spans inside the `labels`
   * property line (a plain text value renders straight into the line). Only
   * classes and a CSS variable are added, never elements, so the Kanban's own
   * re-rendering is untouched. */
  paintLabels(card) {
    const line = card.querySelector(`:scope > .bases-kanban-card-property[data-property="note.${LABELS}"] .bases-kanban-card-line`);
    let chips = line ? [...line.querySelectorAll(".value-list-element")] : [];
    if (!chips.length && line?.textContent.trim()) chips = [line];
    const colors = [];
    for (const chip of chips) {
      const c = this.labelColor(chip.textContent);
      if (chip.style.getPropertyValue("--kca-c") !== c) chip.style.setProperty("--kca-c", c);
      chip.addClass("kca-chip");
      colors.push(c);
    }
    card.toggleClass("kca-labeled", colors.length > 0);
    const stripe = colors.length ? `linear-gradient(to bottom, ${colors.map((c, i) =>
      `${c} ${(i * 100) / colors.length}% ${((i + 1) * 100) / colors.length}%`).join(", ")})` : "";
    if (card.style.getPropertyValue("--kca-stripe") !== stripe) card.style.setProperty("--kca-stripe", stripe);
  }

  autoColor(label) {
    let h = 0;
    for (const ch of labelKey(label)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  labelColor(label) {
    return colorVar(this.settings.labelColors[labelKey(label)] ?? this.autoColor(label));
  }

  repaintAll() {
    document.querySelectorAll(".bases-kanban-card").forEach((card) => this.paintLabels(card));
  }

  /** Every label used on cards, optionally only one board's, sorted. */
  allLabels(board) {
    const seen = new Map();
    for (const f of this.app.vault.getMarkdownFiles()) {
      const card = this.cardInfo(f);
      if (!card || (board && card.board !== board)) continue;
      for (const l of card.labels) if (!seen.has(labelKey(l))) seen.set(labelKey(l), l);
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }

  chooseLabel(file) {
    const card = this.cardInfo(file);
    new LabelModal(this.app, this.allLabels(card.board), card.labels, (label) => {
      const has = card.labels.some((l) => labelKey(l) === labelKey(label));
      return this.setLabels(file, has ? card.labels.filter((l) => labelKey(l) !== labelKey(label)) : [...card.labels, label]);
    }).open();
  }

  async setLabels(file, labels) {
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (labels.length) fm[LABELS] = labels;
      else delete fm[LABELS];
    });
    new Notice(labels.length ? `${file.basename}: ${labels.join(", ")}` : `${file.basename}: no labels`);
  }

  inArchiveColumn(card) {
    const header = card.closest(".bases-kanban-column")?.querySelector(".bases-kanban-column-header .bases-group-value");
    return header?.textContent?.trim() === ARCHIVE;
  }

  makeButton(mode) {
    const restore = mode === "restore";
    const btn = this.cardButton("kca-archive-btn", restore ? "Restore card" : "Archive card",
      restore ? "lucide-rotate-ccw" : "lucide-archive",
      (file) => (this.cardInfo(file).status === ARCHIVE ? this.restore(file) : this.archive(file)));
    btn.dataset.mode = mode;
    return btn;
  }

  /** Tag button at the end of the labels row: opens the Labels picker. */
  makeLabelButton() {
    return this.cardButton("kca-label-btn", "Labels", "lucide-tag", (file) => this.chooseLabel(file));
  }

  cardButton(cls, label, icon, act) {
    const btn = createDiv({ cls: `${cls} kca-card-btn clickable-icon`, attr: { "aria-label": label } });
    setIcon(btn, icon);
    // keep the card's own drag/open handlers out of it
    for (const ev of ["pointerdown", "mousedown", "touchstart", "dragstart"]) {
      btn.addEventListener(ev, (e) => e.stopPropagation());
    }
    btn.draggable = false;
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const file = await this.fileForCard(btn.parentElement);
      if (file) await act(file);
      else new Notice(`Couldn't find the note for card "${btn.parentElement?.querySelector(".bases-kanban-card-line")?.textContent?.trim() ?? "?"}".`);
    });
    return btn;
  }

  async fileForCard(card) {
    const titleEl = card?.querySelector(".bases-kanban-card-property.mod-title");
    if (!titleEl) return null;
    // a rendered link carries the path itself
    const href = titleEl.querySelector("[data-href]")?.getAttribute("data-href");
    if (href) {
      const linked = this.app.metadataCache.getFirstLinkpathDest(href, "");
      if (linked && this.cardInfo(linked)) return linked;
    }
    // otherwise the title LINE only — the property box also holds a hidden label
    // ("file name"), so its full textContent never equals the note name
    const title = (titleEl.querySelector(".bases-kanban-card-line") ?? titleEl).textContent
      .trim().replace(/\.md$/i, "");
    if (!title) return null;
    const norm = (s) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
    const want = norm(title);
    const matches = this.app.vault.getMarkdownFiles().filter((f) => norm(f.basename) === want && this.cardInfo(f));
    if (matches.length <= 1) return matches[0] ?? null;
    const board = await this.boardForElement(card);
    return matches.find((f) => this.cardInfo(f).board === board) ?? null;
  }

  /* ---------- "+ New" form (why: see the top of this file) ----------
   * Both New buttons are caught before Obsidian's own click handler. Which base a
   * click belongs to is read from disk, so that part can't block the click; a base
   * that turns out not to be a card board gets the click replayed untouched. */
  installNewCardForm() {
    this.registerDomEvent(document, "click", (e) => {
      if (this.passClick) return;
      const btn = e.target?.closest?.(".bases-kanban-column-footer .text-icon-button, .bases-toolbar-new-item-menu .text-icon-button");
      if (!btn) return;
      const base = this.baseForElement(btn);
      if (!base) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void this.openNewCard(btn, base);
    }, { capture: true });
  }

  async openNewCard(btn, base) {
    const target = await this.newCardTarget(btn, base);
    if (!target) {
      this.passClick = true;
      btn.click();
      this.passClick = false;
      return;
    }
    new NewCardModal(this.app, target.status, this.draft,
      (title, notes) => this.createCard(target, title, notes),
      (draft) => { this.draft = draft; }).open();
  }

  /** Board, folder and column a New button would create in, or null if not a card board. */
  async newCardTarget(btn, base) {
    let conf = null;
    try {
      conf = parseYaml(await this.app.vault.cachedRead(base));
    } catch (e) {
      console.error("Kanban Card Actions: cannot read", base.path, e);
    }
    const board = await this.boardForElement(btn);
    const folder = conf?.newItemFolder ? this.app.vault.getFolderByPath(conf.newItemFolder) : null;
    if (!board || !folder) return null;
    const order = (conf.views ?? []).filter((v) => v.type === "kanban" && Array.isArray(v.groupOrder))
      .flatMap((v) => v.groupOrder.map(String));
    const column = btn.closest(".bases-kanban-column");
    if (!column) { // the toolbar's New has no column: first real column of the board
      const status = order.find((c) => c !== ARCHIVE);
      return status ? { board, folder, status } : null;
    }
    const status = column.querySelector(".bases-kanban-column-header .bases-group-value")?.textContent?.trim();
    // a column for cards with no status isn't a value to write
    const known = order.includes(status) || this.app.vault.getMarkdownFiles().some((f) => {
      const card = this.cardInfo(f);
      return card?.board === board && card.status === status;
    });
    return known ? { board, folder, status } : null;
  }

  /** One write: the note appears finished, with no position, so it sorts to the bottom. */
  async createCard({ board, folder, status }, title, notes) {
    const { name, body } = cardParts(title, notes);
    // compare ignoring case: the Mac and iPhone file systems do
    const taken = new Set(folder.children.map((f) => f.name.normalize("NFC").toLowerCase()));
    let fileName = `${name}.md`;
    for (let n = 2; taken.has(fileName.normalize("NFC").toLowerCase()); n++) fileName = `${name} (${n}).md`;
    try {
      await this.app.vault.create(`${folder.path}/${fileName}`,
        `---\nboard: ${yamlValue(board)}\nstatus: ${yamlValue(status)}\n---\n${body}`);
    } catch (e) {
      console.error("Kanban Card Actions: create failed", fileName, e);
      new Notice(`Couldn't create the card: ${e.message}`);
      return false;
    }
    new Notice(`${name} → ${status}`);
    return true;
  }

  baseForElement(el) {
    let base = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!base && leaf.view?.file?.extension === "base" && leaf.view.containerEl.contains(el)) base = leaf.view.file;
    });
    return base;
  }

  async boardForElement(el) {
    const base = this.baseForElement(el);
    if (!base) return null;
    const m = /board\s*==\s*["']([^"']+)["']/.exec(await this.app.vault.cachedRead(base));
    return m ? m[1] : null;
  }

  cardInfo(file) {
    if (!(file instanceof TFile) || file.extension !== "md") return null;
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm || typeof fm.board !== "string" || fm.board === "") return null;
    return { board: fm.board, status: fm.status, archivedFrom: fm.archived_from, labels: toLabels(fm[LABELS]) };
  }

  /** Column names, in board order, from the board's .base groupOrder. */
  async columns(file, board) {
    const folder = file.parent;
    const candidates = [];
    if (folder) {
      const up = folder.parent && folder.parent.path !== "/" ? `${folder.parent.path}/` : "";
      candidates.push(`${up}${board}.base`, `${folder.path}/${board}.base`);
    }
    let base = candidates.map((p) => this.app.vault.getFileByPath(p)).find(Boolean);
    if (!base) {
      const needle = `board == "${board}"`;
      for (const f of this.app.vault.getFiles()) {
        if (f.extension === "base" && (await this.app.vault.cachedRead(f)).includes(needle)) { base = f; break; }
      }
    }
    if (base) {
      try {
        const views = parseYaml(await this.app.vault.cachedRead(base))?.views ?? [];
        const kanban = views.find((v) => v.type === "kanban" && Array.isArray(v.groupOrder));
        if (kanban) return kanban.groupOrder.map(String);
      } catch (e) {
        console.error("Kanban Card Actions: cannot read", base.path, e);
      }
    }
    // fall back to the columns other cards on this board are in
    const seen = new Set();
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (fm?.board === board && typeof fm.status === "string") seen.add(fm.status);
    }
    return [...seen];
  }

  topPosition(board, status, except) {
    let min = null;
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (f === except) continue;
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (fm?.board === board && fm.status === status && typeof fm.position === "number") {
        min = min === null ? fm.position : Math.min(min, fm.position);
      }
    }
    return min === null ? 1 : Math.floor(min) - 1;
  }

  async setColumn(file, status, edit) {
    const card = this.cardInfo(file);
    const position = this.topPosition(card.board, status, file);
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (edit) edit(fm);
      fm.status = status;
      fm.position = position;
    });
    new Notice(`${file.basename} → ${status}`);
  }

  archive(file) {
    const card = this.cardInfo(file);
    return this.setColumn(file, ARCHIVE, (fm) => {
      if (card.status && card.status !== ARCHIVE) fm.archived_from = card.status;
    });
  }

  async restore(file) {
    const card = this.cardInfo(file);
    const columns = (await this.columns(file, card.board)).filter((c) => c !== ARCHIVE);
    const target = card.archivedFrom && columns.includes(card.archivedFrom) ? card.archivedFrom : columns[0];
    if (!target) return new Notice("No column to restore this card to.");
    return this.setColumn(file, target, (fm) => { delete fm.archived_from; });
  }

  async chooseColumn(file) {
    const card = this.cardInfo(file);
    const columns = (await this.columns(file, card.board)).filter((c) => c !== card.status);
    new ColumnModal(this.app, columns, (column) => {
      if (column === ARCHIVE) return this.archive(file);
      return this.setColumn(file, column, (fm) => { delete fm.archived_from; });
    }).open();
  }
};
