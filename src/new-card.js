/* ---------- new card fields ---------- */

/** Labels as typed: trimmed, blanks dropped, each name once (ignoring case). */
function cleanLabels(labels) {
  const seen = new Map();
  for (const l of toLabels(labels)) if (!seen.has(labelKey(l))) seen.set(labelKey(l), l);
  return [...seen.values()];
}

/** Frontmatter (without the --- fences) for a new card from the form's optional
 * fields { priority, due, estimate, labels }: { yaml }, or { error: field } when a
 * filled-in field can't be read. Blank fields are left out. */
function newCardYaml(board, status, fields = {}, when = null) {
  const lines = [`board: ${yamlValue(board)}`, `status: ${yamlValue(status)}`];
  const blank = (v) => v == null || String(v).trim() === "";
  if (!blank(fields.priority)) {
    const level = String(fields.priority).trim().toLowerCase();
    if (!PRIORITY_LEVELS.includes(level)) return { error: PRIORITY };
    lines.push(`${PRIORITY}: ${level}`);
  }
  if (!blank(fields.due)) {
    if (!parseDue(fields.due)) return { error: DUE };
    lines.push(`${DUE}: ${String(fields.due).trim()}`);
  }
  if (!blank(fields.estimate)) {
    const minutes = parseEstimate(fields.estimate);
    if (!minutes) return { error: ESTIMATE };
    lines.push(`${ESTIMATE}: ${formatEstimate(minutes)}`);
  }
  const labels = cleanLabels(fields.labels);
  if (labels.length) lines.push(`${LABELS}:`, ...labels.map((l) => `  - ${yamlValue(l)}`));
  // history on: when it was made, and the first line
  if (when) lines.push(`${CREATED}: ${createdStamp(when)}`, `${HISTORY}:`, `  - ${JSON.stringify(`${historyStamp(when)} · ${status}`)}`);
  return { yaml: lines.join("\n") };
}

class NewCardModal extends Modal {
  constructor(plugin, target, draft, onSubmit, onClose) {
    super(plugin.app);
    this.plugin = plugin;
    this.target = target;
    this.draft = draft;
    this.onSubmit = onSubmit;
    this.onDone = onClose;
    this.saved = false;
    this.busy = false;
  }
  onOpen() {
    const { contentEl } = this;
    const d = this.draft ?? {};
    this.titleEl.setText(`New card in ${this.target.status}`);
    contentEl.addClass("kca-new-card");
    this.titleInput = contentEl.createEl("input", { type: "text", attr: { placeholder: "Title" } });
    // why the file name will differ from the title, before Add is pressed
    const hint = contentEl.createDiv("kca-name-hint");
    const paintHint = () => {
      hint.empty();
      for (const line of nameHint(this.titleInput.value) ?? []) hint.createDiv({ text: line });
    };
    this.titleInput.addEventListener("input", paintHint);
    this.notesInput = contentEl.createEl("textarea", { attr: { placeholder: "Notes (optional)", rows: "4" } });
    this.titleInput.value = d.title ?? "";
    this.notesInput.value = d.notes ?? "";
    paintHint();
    this.priority = d.priority ?? null;
    this.labels = cleanLabels(d.labels);
    this.buildFields(contentEl.createDiv("kca-new-card-fields"), d);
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
  row(el, name) {
    const row = el.createDiv("kca-field");
    row.createSpan({ cls: "kca-field-name", text: name });
    return row.createDiv("kca-field-value");
  }
  buildFields(el, d) {
    // priority: None / High / Med / Low
    const seg = this.row(el, "Priority").createDiv("kca-seg");
    const prioBtns = [];
    for (const level of [null, ...PRIORITY_LEVELS]) {
      const b = seg.createEl("button", { cls: "kca-seg-btn" });
      if (level) {
        setIcon(b.createSpan("kca-seg-icon"), "lucide-flag");
        b.style.setProperty("--kca-c", colorVar(PRIORITY_COLORS[level]));
      }
      b.createSpan({ text: level ? { high: "High", medium: "Med", low: "Low" }[level] : "None" });
      b.addEventListener("click", () => { this.priority = level; paintPrio(); });
      prioBtns.push([level, b]);
    }
    const paintPrio = () => prioBtns.forEach(([l, b]) => b.toggleClass("is-active", l === this.priority));
    paintPrio();

    // due: date only; the card's own form sets a time
    const due = this.row(el, "Due");
    this.dueInput = due.createEl("input", { type: "date" });
    this.dueInput.value = d.due ?? "";
    const hint = due.createSpan("kca-field-hint");
    const paintDue = () => hint.setText(countdown({ due: this.dueInput.value }, new Date())?.text ?? "");
    this.dueInput.addEventListener("input", paintDue);
    paintDue();

    // estimate: picks fill the box; the box is what gets saved
    const est = this.row(el, "Estimate");
    const pickBtns = ["30m", "1h", "2h", "1d"].map((pick) => {
      const b = est.createEl("button", { cls: "kca-pick", text: pick });
      b.addEventListener("click", () => { this.estimateInput.value = pick; paintEst(); });
      return [pick, b];
    });
    this.estimateInput = est.createEl("input", { type: "text", cls: "kca-estimate-input", attr: { placeholder: "other" } });
    this.estimateInput.value = d.estimate ?? "";
    this.estimateError = el.createDiv({ cls: "kca-field-error" });
    const paintEst = () => {
      const minutes = parseEstimate(this.estimateInput.value);
      pickBtns.forEach(([p, b]) => b.toggleClass("is-active", minutes != null && minutes === parseEstimate(p)));
      this.estimateError.setText("");
    };
    this.estimateInput.addEventListener("input", paintEst);
    paintEst();

    // labels: the board's labels as toggles (starred, then most used), + to add one, palette to color them
    const labelsRow = this.row(el, "Labels");
    this.chipsEl = labelsRow.createDiv("kca-label-chips");
    this.paintLabelChips();
    const tools = labelsRow.createDiv("kca-label-tools");
    const add = tools.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Add a label" } });
    setIcon(add, "lucide-plus");
    const palette = tools.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Manage labels" } });
    setIcon(palette, "lucide-palette");
    palette.addEventListener("click", () => {
      new ManageLabelsModal(this.plugin, this.target.board, cleanLabels([...this.labels, ...(this.extraLabels ?? [])]),
        () => this.paintLabelChips(), (from, to) => {
          this.labels = renameInList(this.labels, from, to);
          this.extraLabels = renameInList(this.extraLabels, from, to);
        }).open();
    });
    this.newLabelInput = el.createEl("input", { type: "text", cls: "kca-new-label", attr: { placeholder: "New label, then Enter" } });
    this.newLabelInput.hide();
    add.addEventListener("click", () => { this.newLabelInput.show(); this.newLabelInput.focus(); });
    this.newLabelInput.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.newLabelInput.value = ""; this.newLabelInput.hide(); return; }
      if (e.key !== "Enter") return;
      e.preventDefault(); // Enter here adds the label, not the card
      const name = this.newLabelInput.value.trim();
      if (name) {
        this.labels = cleanLabels([...this.labels, name]);
        this.extraLabels = cleanLabels([...(this.extraLabels ?? []), name]);
        this.paintLabelChips();
      }
      this.newLabelInput.value = "";
      this.newLabelInput.hide();
    });
  }
  paintLabelChips() {
    const known = cleanLabels([...this.plugin.boardLabels(this.target.board), ...this.labels, ...(this.extraLabels ?? [])]);
    this.chipsEl.empty();
    if (!known.length) this.chipsEl.createSpan({ cls: "kca-field-hint", text: "No labels on this board yet" });
    for (const label of known) {
      const on = this.labels.some((l) => labelKey(l) === labelKey(label));
      const chip = this.chipsEl.createEl("button", { cls: `kca-label-toggle${on ? " is-active" : ""}`, text: label });
      chip.style.setProperty("--kca-c", this.plugin.labelColor(label));
      chip.addEventListener("click", () => {
        this.labels = on ? this.labels.filter((l) => labelKey(l) !== labelKey(label)) : [...this.labels, label];
        this.paintLabelChips();
      });
    }
  }
  fields() {
    return { priority: this.priority, due: this.dueInput.value, estimate: this.estimateInput.value, labels: this.labels };
  }
  async submit() {
    if (this.busy) return; // a double tap must not make two cards
    if (!this.titleInput.value.trim() && !this.notesInput.value.trim()) return this.titleInput.focus();
    if (this.estimateInput.value.trim() && !parseEstimate(this.estimateInput.value)) {
      this.estimateError.setText("Can't read that estimate. Try 45m, 2h, 1h30m or 1d.");
      return this.estimateInput.focus();
    }
    this.busy = true;
    this.addBtn.disabled = true;
    this.saved = await this.onSubmit(this.titleInput.value, this.notesInput.value, this.fields());
    if (this.saved) return this.close();
    this.busy = false;
    this.addBtn.disabled = false;
  }
  onClose() {
    // keep unsaved text and fields for the next time the form opens
    this.onDone(this.saved ? null : { title: this.titleInput.value, notes: this.notesInput.value, ...this.fields() });
    this.contentEl.empty();
  }
}

/** The plugin's new card methods, added to KanbanCardActions in plugin.js. */
class NewCardMethods {
  /* ---------- "+ New" form (why: see the top of base.js) ----------
   * Both New buttons are caught before Obsidian's own click handler. Which base a
   * click belongs to is read from disk, so that part can't block the click; a base
   * that turns out not to be a card board gets the click replayed untouched. */
  installNewCardForm() {
    this.hooks.add((win, doc) => listen(doc, "click", (e) => {
      if (this.passClick) return;
      const btn = e.target?.closest?.(".bases-kanban-column-footer .text-icon-button, .bases-toolbar-new-item-menu .text-icon-button");
      if (!btn) return;
      const base = this.baseForElement(btn);
      if (!base) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void this.openNewCard(btn, base);
    }, { capture: true }));
  }

  async openNewCard(btn, base) {
    const target = await this.newCardTarget(btn, base);
    if (!target) {
      this.passClick = true;
      btn.click();
      this.passClick = false;
      return;
    }
    new NewCardModal(this, target, this.draft,
      (title, notes, fields) => this.createCard(target, title, notes, fields),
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
  async createCard({ board, folder, status }, title, notes, fields) {
    const { name, body } = cardParts(title, notes);
    const fm = newCardYaml(board, status, fields, this.settings.recordHistory ? new Date() : null);
    if (fm.error) {
      new Notice(`Couldn't read the ${fm.error}; the card wasn't added.`);
      return false;
    }
    // compare ignoring case: the macOS and iOS file systems do
    const taken = new Set(folder.children.map((f) => f.name.normalize("NFC").toLowerCase()));
    let fileName = `${name}.md`;
    for (let n = 2; taken.has(fileName.normalize("NFC").toLowerCase()); n++) fileName = `${name} (${n}).md`;
    try {
      await this.app.vault.create(`${folder.path}/${fileName}`,
        `---\n${fm.yaml}\n---\n${body}`);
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
    const home = homeFolder(file.path);
    const folder = home ? this.app.vault.getFolderByPath(home) ?? file.parent : file.parent;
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

  async setColumn(file, status, edit, quiet = false) {
    const card = this.cardInfo(file);
    const from = card.status;
    const position = this.topPosition(card.board, status, file);
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (edit) edit(fm);
      fm.status = status;
      fm.position = position;
      stampArchived(fm, from, status);
      this.stampHistory(fm, from, status, new Date(), file);
    });
    this.lastStatus.set(file.path, statusText(status));
    if (!quiet) new Notice(`${file.basename} → ${status}`);
    await this.followArchive(file, status);
  }
}
