/* ---------- new board ----------
 * "New Kanban board…" writes `<Name>.base` (filtered to the board, so it never
 * shows every file) beside an empty `<Name>/` card folder. */
const DEFAULT_COLUMNS = ["To do", "Doing", "Done"];

/** Columns from the form (one per line): { columns } or { error }. Trimmed;
 * blanks and repeats (case ignored) dropped; "Archive" is the plugin's own. */
function boardColumns(text) {
  const seen = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const c = line.trim();
    if (c && !seen.has(labelKey(c))) seen.set(labelKey(c), c);
  }
  const columns = [...seen.values()];
  if (!columns.length) return { error: "Add at least one column." };
  if (columns.some((c) => labelKey(c) === labelKey(ARCHIVE))) {
    return { error: `"${ARCHIVE}" holds archived cards; give the column another name.` };
  }
  return { columns };
}

/** Why `name` can't name a new board, or null. `boards` are the names in use;
 * `exists(path)` says whether a vault path is taken; `dir` is the folder ("" = root). */
function boardNameProblem(name, boards, exists, dir) {
  const n = name.trim();
  if (!n) return "Give the board a name.";
  if (n.includes("/")) return "A board name can't contain /.";
  const issues = nameIssues(n);
  if (issues.length) return `${issues[0].text}.`;
  const same = boards.find((b) => labelKey(b) === labelKey(n));
  if (same) return `A board named "${same}" already exists.`;
  const prefix = dir ? `${dir}/` : "";
  for (const path of [`${prefix}${n}.base`, `${prefix}${n}`]) if (exists(path)) return `"${path}" already exists.`;
  return null;
}

/** The .base file for a new board. Strings are written as JSON strings, which
 * YAML reads as double-quoted scalars, so any column name is safe. */
function boardBaseText(name, columns, cardFolder) {
  return [
    "filters:",
    "  and:",
    `    - board == "${name}"`,
    "formulas:",
    '  order: if(position.isType("number"), position, 1000000)',
    "views:",
    "  - type: kanban",
    "    name: Board",
    "    filters:",
    "      and:",
    `        - status != "${ARCHIVE}"`,
    "    groupBy:",
    "      property: status",
    "      direction: ASC",
    "    groupOrder:",
    ...columns.map((c) => `      - ${JSON.stringify(c)}`),
    "    order:",
    "      - file.name",
    `      - ${LABELS}`,
    "    sort:",
    "      - property: formula.order",
    "        direction: ASC",
    "      - property: file.ctime",
    "        direction: ASC",
    `newItemFolder: ${JSON.stringify(cardFolder)}`,
    "",
  ].join("\n");
}

/** "New Kanban board…": name, columns and folder, then plugin.createBoard. */
class NewBoardModal extends Modal {
  constructor(plugin, dir) {
    super(plugin.app);
    this.plugin = plugin;
    this.dir = dir;
    this.busy = false;
  }
  async onOpen() {
    const { contentEl } = this;
    this.titleEl.setText("New Kanban board");
    contentEl.addClass("kca-new-card", "kca-new-board");
    this.nameInput = contentEl.createEl("input", { type: "text", attr: { placeholder: "Board name, e.g. Projects" } });
    this.problem = contentEl.createDiv("kca-name-hint");
    contentEl.createDiv({ cls: "kca-field-name", text: "Columns, one per line" });
    this.columnsInput = contentEl.createEl("textarea", { attr: { rows: "4" } });
    this.columnsInput.value = DEFAULT_COLUMNS.join("\n");
    contentEl.createDiv({ cls: "kca-field-name", text: "Folder (blank for the vault's top level)" });
    const list = `kca-folders-${Date.now()}`;
    this.dirInput = contentEl.createEl("input", { type: "text", attr: { list, placeholder: "/" } });
    this.dirInput.value = this.dir;
    const options = contentEl.createEl("datalist", { attr: { id: list } });
    for (const f of this.app.vault.getAllLoadedFiles()) {
      if (f instanceof TFolder && !f.isRoot()) options.createEl("option", { attr: { value: f.path } });
    }
    this.note = contentEl.createDiv({ cls: "kca-field-hint kca-new-board-note" });
    this.createBtn = contentEl.createDiv("kca-new-card-buttons").createEl("button", { text: "Create board", cls: "mod-cta" });
    this.createBtn.addEventListener("click", () => void this.submit());
    for (const el of [this.nameInput, this.columnsInput, this.dirInput]) el.addEventListener("input", () => this.check());
    for (const el of [this.nameInput, this.dirInput]) {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void this.submit(); }
      });
    }
    this.nameInput.focus();
    this.boards = await this.plugin.boardsInUse();
    this.check();
  }
  /** { name, columns, dir } when the form can be saved, else null (the reason is shown). */
  check() {
    const name = this.nameInput.value.trim();
    const dir = this.dirInput.value.trim().replace(/^\/+|\/+$/g, "");
    const cols = boardColumns(this.columnsInput.value);
    let problem = null;
    if (dir && !this.app.vault.getFolderByPath(dir)) problem = `There's no folder "${dir}".`;
    else if (name || this.touched) {
      problem = boardNameProblem(name, this.boards ?? [], (p) => !!this.app.vault.getAbstractFileByPath(p), dir);
    }
    if (!problem && cols.error) problem = cols.error;
    if (name) this.touched = true;
    this.problem.setText(problem ?? "");
    const prefix = dir ? `${dir}/` : "";
    this.note.setText(name && !problem ? `Makes ${prefix}${name}.base and the card folder ${prefix}${name}/` : "");
    const ok = !problem && name && this.boards;
    this.createBtn.disabled = !ok;
    return ok ? { name, columns: cols.columns, dir } : null;
  }
  async submit() {
    if (this.busy) return;
    this.touched = true;
    const plan = this.check();
    if (!plan) return;
    this.busy = true;
    try {
      await this.plugin.createBoard(plan.name, plan.columns, plan.dir);
      this.close();
    } catch (e) {
      console.error("Kanban Card Actions: cannot create board", e);
      this.problem.setText(`Couldn't create the board: ${e.message}`);
    } finally {
      this.busy = false;
    }
  }
  onClose() { this.contentEl.empty(); }
}

/** The plugin's board methods, added to KanbanCardActions in plugin.js. */
class BoardMethods {
  /* ---------- new board ---------- */
  openNewBoard(dir) {
    new NewBoardModal(this, dir).open();
  }

  /** Board names in use: from cards' `board` and from .base filters. */
  async boardsInUse() {
    const names = new Map();
    const add = (n) => { if (typeof n === "string" && n.trim()) names.set(labelKey(n), n.trim()); };
    for (const f of this.app.vault.getMarkdownFiles()) add(this.app.metadataCache.getFileCache(f)?.frontmatter?.board);
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "base") continue;
      for (const m of (await this.app.vault.cachedRead(f)).matchAll(/board == "([^"]+)"/g)) add(m[1]);
    }
    return [...names.values()];
  }

  /** The one place the plugin writes a .base file (SECURITY.md): a new board's
   * base and its empty card folder. Never overwrites: both paths must be free. */
  async createBoard(name, columns, dir) {
    const prefix = dir ? `${dir}/` : "";
    const basePath = `${prefix}${name}.base`;
    const cardFolder = `${prefix}${name}`;
    for (const p of [basePath, cardFolder]) {
      if (this.app.vault.getAbstractFileByPath(p)) throw new Error(`"${p}" already exists`);
    }
    await this.app.vault.createFolder(cardFolder);
    const base = await this.app.vault.create(basePath, boardBaseText(name, columns, cardFolder));
    await this.app.workspace.getLeaf("tab").openFile(base);
    new Notice(`Board "${name}" created. Use + New in a column to add a card.`);
  }
}
