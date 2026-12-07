/* ---------- repeating cards ----------
 * A template note (`repeat_board`, `repeat`, …) in the board folder's Repeats/
 * folder; copies of it are ordinary cards with `repeat_of` and `repeat_date`. */
const REPEATS_DIR = "Repeats";
const STOPPED_DIR = "Stopped";
const REPEAT = "repeat";
const REPEAT_BOARD = "repeat_board";
const REPEAT_COLUMN = "repeat_column";
const REPEAT_PILEUP = "repeat_pileup";
const REPEAT_PAUSED = "repeat_paused";
const REPEAT_START = "repeat_start";
const REPEAT_OF = "repeat_of";
const REPEAT_DATE = "repeat_date";
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "weekly on fri" → { kind: "weekly", day: 5 }, or { error }. */
function parseRepeat(text) {
  const s = String(text ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "daily") return { kind: "daily" };
  if (s === "weekdays") return { kind: "weekdays" };
  let m = /^weekly(?: (?:on )?([a-z]+))?$/.exec(s);
  if (m) {
    if (!m[1]) return { kind: "weekly", day: 1 };
    const day = WEEKDAYS.findIndex((w) => w.toLowerCase().startsWith(m[1]) && m[1].length >= 2);
    return day < 0 ? { error: `"${m[1]}" isn't a day of the week.` } : { kind: "weekly", day };
  }
  m = /^monthly(?: (?:on )?(\d+))?$/.exec(s);
  if (m) {
    const day = m[1] ? Number(m[1]) : 1;
    return day >= 1 && day <= 31 ? { kind: "monthly", day } : { error: "A day of the month is 1 to 31." };
  }
  m = /^every (\d+) days?$/.exec(s);
  if (m) return Number(m[1]) >= 1 ? { kind: "every", n: Number(m[1]) } : { error: "Every 1 day or more." };
  return { error: s ? `"${text}" isn't a schedule. Try daily, weekdays, weekly on Fri, monthly on 15 or every 3 days.` : "Choose a schedule." };
}

/** The form written to `repeat`; parseRepeat reads it back. */
function formatRepeat(rule) {
  switch (rule.kind) {
    case "weekly": return `weekly on ${WEEKDAYS[rule.day].slice(0, 3)}`;
    case "monthly": return `monthly on ${rule.day}`;
    case "every": return `every ${rule.n} ${rule.n === 1 ? "day" : "days"}`;
    default: return rule.kind;
  }
}

const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th")}`;
/** "Weekly on Friday", "Monthly on the last day". */
function repeatLabel(rule) {
  switch (rule.kind) {
    case "daily": return "Daily";
    case "weekdays": return "Weekdays";
    case "weekly": return `Weekly on ${WEEKDAYS[rule.day]}`;
    case "monthly": return rule.day === 31 ? "Monthly on the last day" : `Monthly on the ${ordinal(rule.day)}`;
    case "every": return rule.n === 1 ? "Daily" : `Every ${rule.n} days`;
    default: return "";
  }
}

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayOfMonth = (y, m, day) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / 86400000);

/** Is `d` a day the schedule makes a copy? */
function isScheduled(rule, d, start) {
  switch (rule.kind) {
    case "daily": return true;
    case "weekdays": return d.getDay() >= 1 && d.getDay() <= 5;
    case "weekly": return d.getDay() === rule.day;
    case "monthly": return d.getDate() === dayOfMonth(d.getFullYear(), d.getMonth(), rule.day).getDate();
    case "every": {
      const k = dayDiff(d, start ?? d);
      return k >= 0 && k % rule.n === 0;
    }
    default: return false;
  }
}

/** The latest scheduled day on or before `today`, or null. Never a day before
 * `start` (the day the repeat was made), so a new repeat doesn't make a copy for
 * last week. */
function scheduledDay(rule, today, start = null) {
  const t = startOfDay(today);
  for (let i = 0; i < 62; i++) {
    const d = addDays(t, -i);
    if (start && dayDiff(d, start) < 0) return null;
    if (isScheduled(rule, d, start)) return d;
  }
  return null;
}

/** The first scheduled day after `after`, and not before `start`. */
function nextScheduledDay(rule, after, start = null) {
  let t = addDays(startOfDay(after), 1);
  if (start && dayDiff(t, start) < 0) t = startOfDay(start);
  for (let i = 0; i < 62; i++) {
    const d = addDays(t, i);
    if (isScheduled(rule, d, start)) return d;
  }
  return null;
}

/** The day ("YYYY-MM-DD") a copy should be made for now, or null.
 * `copies`: [{ day, open }] of this repeat's copies. Missed days aren't made up. */
function repeatDue({ rule, today, start = null, copies, pileup = false, paused = false }) {
  if (paused) return null;
  const d = scheduledDay(rule, today, start);
  if (!d) return null;
  const day = dateStamp(d);
  const made = copies.filter((c) => typeof c.day === "string");
  if (made.some((c) => c.day >= day)) return null;
  if (!pileup && made.length) {
    const last = made.reduce((a, b) => (b.day > a.day ? b : a));
    if (last.open) return null;
  }
  return day;
}

/** "Meditate (2026-12-07)", the title shortened if the name would be too long. */
function repeatCopyName(title, day) {
  const tail = ` (${day})`;
  const room = MAX_NAME_BYTES - byteLength(tail);
  let name = fixName(title).name;
  while (byteLength(name) > room) name = [...name].slice(0, -1).join("");
  return `${name.trimEnd()}${tail}`;
}

/** The copy's frontmatter: the template's priority, estimate and labels, a place
 * on top of the column, its history, and the link back. */
function repeatCopyYaml(tfm, { board, status, position, day, link, now, history = true }) {
  const fields = { priority: tfm[PRIORITY], estimate: tfm[ESTIMATE], labels: toLabels(tfm[LABELS]).map(String) };
  const out = newCardYaml(board, status, fields);
  if (out.error) return out;
  const lines = [out.yaml, `position: ${position}`];
  if (history) lines.push(`${CREATED}: ${createdStamp(now)}`, `${HISTORY}:`, `  - ${JSON.stringify(`${historyStamp(now)} · ${status}`)}`);
  lines.push(`${REPEAT_OF}: ${JSON.stringify(`[[${link}]]`)}`, `${REPEAT_DATE}: ${day}`);
  return { yaml: lines.join("\n") };
}

/** Copies made twice for one day: the later-made ones still untouched in the
 * repeat column. `copies`: [{ path, key, created, status, column }]. */
function duplicateCopies(copies) {
  const groups = new Map();
  for (const c of copies) groups.set(c.key, [...(groups.get(c.key) ?? []), c]);
  const extra = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => String(a.created ?? "").localeCompare(String(b.created ?? "")) || a.path.localeCompare(b.path));
    for (const c of group.slice(1)) if (statusText(c.status) === statusText(c.column)) extra.push(c.path);
  }
  return extra;
}

/** A "# Daily / # Weekly / # Monthly" checklist note as repeats. */
function parseHabitList(text) {
  const kinds = { daily: "daily", weekly: "weekly on Mon", monthly: "monthly on 1" };
  const out = [];
  let repeat = null;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const heading = /^#+\s+(daily|weekly|monthly)\b/i.exec(raw.trim());
    if (heading) { repeat = kinds[heading[1].toLowerCase()]; continue; }
    if (/^#/.test(raw.trim())) { repeat = null; continue; }
    const item = /^\s*- \[[ xX]\]\s+(.+?)\s*$/.exec(raw);
    if (item && repeat) out.push({ title: item[1], repeat });
  }
  return out;
}

const REPEAT_KINDS = [["daily", "Daily"], ["weekdays", "Weekdays"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["every", "Every few days"]];

/** Add a repeat, or change one: schedule, column, pile-up. */
class RepeatEditModal extends Modal {
  /** opts: { board, columns, template } to edit, or { board, columns, title, column, folder, onCreate } to add. */
  constructor(plugin, opts) {
    super(plugin.app);
    this.plugin = plugin;
    this.opts = opts;
  }
  onOpen() {
    const { template, board, columns } = this.opts;
    const fm = template ? this.plugin.frontmatter(template) : {};
    const rule = parseRepeat(fm[REPEAT] ?? "weekly");
    this.rule = rule.error ? { kind: "weekly", day: 1 } : rule;
    this.column = statusText(fm[REPEAT_COLUMN]) || this.opts.column || columns[0] || "";
    this.pileup = fm[REPEAT_PILEUP] === true;
    this.titleEl.setText(template ? `Repeat · ${template.basename}` : `New repeat · ${board}`);
    this.modalEl.addClass("kca-repeat-edit");
    const el = this.contentEl;
    if (!template) {
      this.titleInput = el.createEl("input", { type: "text", cls: "kca-repeat-title", attr: { placeholder: "Title" } });
      this.titleInput.value = this.opts.title ?? "";
    }
    this.scheduleEl = el.createDiv();
    this.paintSchedule();
    new Setting(el).setName("Column").setDesc("Where each copy appears.")
      .addDropdown((dd) => {
        for (const c of columns) dd.addOption(c, c);
        if (this.column && !columns.includes(this.column)) dd.addOption(this.column, this.column);
        dd.setValue(this.column).onChange((v) => { this.column = v; });
      });
    new Setting(el).setName("Pile up")
      .setDesc("Off: no new copy while the last one is still open. On: a copy every time, open or not.")
      .addToggle((t) => t.setValue(this.pileup).onChange((v) => { this.pileup = v; }));
    this.errorEl = el.createDiv("kca-field-error");
    const buttons = el.createDiv("kca-form-buttons");
    buttons.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    buttons.createEl("button", { cls: "mod-cta", text: template ? "Save" : "Add repeat" })
      .addEventListener("click", () => void this.submit());
    window.setTimeout(() => (this.titleInput ?? null)?.focus(), 0);
  }
  paintSchedule() {
    const el = this.scheduleEl;
    el.empty();
    const s = new Setting(el).setName("Repeats");
    s.addDropdown((dd) => {
      for (const [k, label] of REPEAT_KINDS) dd.addOption(k, label);
      dd.setValue(this.rule.kind).onChange((k) => {
        this.rule = { daily: { kind: "daily" }, weekdays: { kind: "weekdays" }, weekly: { kind: "weekly", day: 1 },
          monthly: { kind: "monthly", day: 1 }, every: { kind: "every", n: 3 } }[k];
        this.paintSchedule();
      });
    });
    if (this.rule.kind === "weekly") {
      s.addDropdown((dd) => {
        WEEKDAYS.forEach((w, i) => dd.addOption(String(i), w));
        dd.setValue(String(this.rule.day)).onChange((v) => { this.rule = { kind: "weekly", day: Number(v) }; this.paintHint(); });
      });
    } else if (this.rule.kind === "monthly") {
      s.addDropdown((dd) => {
        for (let d = 1; d <= 31; d++) dd.addOption(String(d), d === 31 ? "Last day" : ordinal(d));
        dd.setValue(String(this.rule.day)).onChange((v) => { this.rule = { kind: "monthly", day: Number(v) }; this.paintHint(); });
      });
    } else if (this.rule.kind === "every") {
      s.addText((t) => {
        t.inputEl.type = "number";
        t.inputEl.min = "1";
        t.inputEl.addClass("kca-repeat-n");
        t.setValue(String(this.rule.n)).onChange((v) => { this.rule = { kind: "every", n: Math.max(1, Math.floor(Number(v)) || 1) }; this.paintHint(); });
      });
      s.controlEl.createSpan({ text: "days" });
    }
    this.hintEl = el.createDiv("kca-repeat-hint");
    this.paintHint();
  }
  paintHint() {
    const start = this.opts.template ? parseDay(this.plugin.frontmatter(this.opts.template)[REPEAT_START]) ?? new Date() : new Date();
    const next = nextScheduledDay(this.rule, new Date(Date.now() - 86400000), start);
    this.hintEl.setText(next ? `${repeatLabel(this.rule)}. Next copy: ${dateStamp(next)}.` : repeatLabel(this.rule));
  }
  async submit() {
    const { template, board } = this.opts;
    try {
      if (template) {
        await this.plugin.editRepeat(template, { rule: this.rule, column: this.column, pileup: this.pileup });
      } else {
        const title = this.titleInput.value.trim();
        if (!title) { this.errorEl.setText("Give the repeat a title."); return; }
        const options = { column: this.column, pileup: this.pileup };
        if (this.opts.onCreate) await this.opts.onCreate(title, this.rule, options);
        else {
          const made = await this.plugin.createRepeat(board, this.opts.folder, title, this.rule, options);
          await this.plugin.waitForCache(made, (fm) => !!fm?.[REPEAT_BOARD], 3000);
        }
      }
    } catch (e) {
      this.errorEl.setText(String(e.message));
      return;
    }
    this.close();
    this.opts.onDone?.();
    if (!template) void this.plugin.checkRepeats();
  }
  onClose() { this.contentEl.empty(); }
}

/** The board's repeats: schedule, next copy, and actions. */
class RepeatsModal extends Modal {
  constructor(plugin, board) {
    super(plugin.app);
    this.plugin = plugin;
    this.board = board;
  }
  async onOpen() {
    this.titleEl.setText(`Repeats · ${this.board}`);
    this.modalEl.addClass("kca-repeats");
    this.info = await this.plugin.boardInfo(this.board);
    const top = this.contentEl.createDiv("kca-repeats-top");
    top.createEl("button", { cls: "mod-cta", text: "New repeat" }).addEventListener("click", () => {
      if (!this.info.folder) { new Notice(`Couldn't find the card folder of "${this.board}".`); return; }
      new RepeatEditModal(this.plugin, { board: this.board, columns: this.info.columns, folder: this.info.folder,
        onDone: () => this.paint() }).open();
    });
    if (!this.plugin.settings.repeatCopies) {
      top.createSpan({ cls: "kca-repeats-off", text: "Copies are turned off on this device (settings)." });
    }
    this.listEl = this.contentEl.createDiv("kca-repeats-list");
    this.paint();
    const soon = () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.paint(), 200);
    };
    this.cacheRef = this.app.metadataCache.on("changed", soon);
    this.vaultRefs = ["rename", "delete", "create"].map((ev) => this.app.vault.on(ev, soon));
  }
  paint() {
    const p = this.plugin;
    const el = this.listEl;
    el.empty();
    const templates = p.repeatTemplates(this.board);
    if (!templates.length) {
      el.createDiv({ cls: "kca-archived-empty", text: "No repeats on this board yet. A repeat adds a copy of a card on a schedule: daily, weekdays, weekly, monthly or every few days." });
      return;
    }
    const copies = p.repeatCopies();
    for (const t of templates) {
      const row = el.createDiv(`kca-repeat-row${t.fm[REPEAT_PAUSED] === true ? " is-paused" : ""}`);
      // name on its own line, schedule below: on a phone the buttons leave little room
      const text = row.createDiv("kca-repeat-text");
      const name = text.createDiv({ cls: "kca-archived-name", text: t.file.basename, attr: { "aria-label": "Open the repeat's note" } });
      name.addEventListener("click", () => { this.close(); void this.app.workspace.getLeaf(false).openFile(t.file); });
      const meta = text.createDiv("kca-archived-meta");
      if (t.rule.error) meta.createSpan({ cls: "kca-field-error", text: t.rule.error });
      else {
        meta.createSpan({ text: repeatLabel(t.rule) });
        meta.createSpan({ text: `→ ${statusText(t.fm[REPEAT_COLUMN]) || this.info.columns[0] || "?"}` });
        if (t.fm[REPEAT_PILEUP] === true) meta.createSpan({ text: "piles up" });
        if (t.fm[REPEAT_PAUSED] === true) meta.createSpan({ cls: "kca-archived-kept", text: "Paused" });
        else {
          const made = copies.get(t.file.path) ?? [];
          const start = parseDay(t.fm[REPEAT_START]);
          const dueNow = repeatDue({ rule: t.rule, today: new Date(), start, copies: made, pileup: t.fm[REPEAT_PILEUP] === true });
          const held = !dueNow && made.length && !made.some((c) => c.day && c.day >= dateStamp(scheduledDay(t.rule, new Date(), start) ?? new Date(0)));
          const next = nextScheduledDay(t.rule, new Date(), start);
          meta.createSpan({ text: dueNow ? "Copy due now" : held ? "Waiting for the open copy" : next ? `Next ${dateStamp(next)}` : "" });
        }
      }
      const button = (icon, label, act) => {
        const b = row.createDiv({ cls: "clickable-icon", attr: { "aria-label": label, role: "button", tabIndex: 0 } });
        setIcon(b, icon);
        b.addEventListener("click", () => void act());
      };
      button("lucide-pencil", "Change schedule", () => new RepeatEditModal(p, { board: this.board, columns: this.info.columns, template: t.file, onDone: () => this.paint() }).open());
      const paused = t.fm[REPEAT_PAUSED] === true;
      button(paused ? "lucide-play" : "lucide-pause", paused ? "Resume" : "Pause", () => p.editRepeat(t.file, { paused: !paused }));
      button("lucide-copy-plus", "Make a copy now", async () => {
        const column = await p.repeatColumn(t);
        const made = await p.makeRepeatCopy(t.file, dateStamp(new Date()), column);
        new Notice(made ? `${t.file.basename} → ${column}` : `Today's copy of ${t.file.basename} already exists.`);
      });
      button("lucide-square-x", "Stop repeating (copies stay)", () => new ConfirmModal(this.app, "Stop repeating?",
        [`"${t.file.basename}" will stop making copies. Its note moves to Repeats/Stopped; copies on the board stay.`],
        "Stop", (ok) => { if (ok) void p.stopRepeat(t.file); }).open());
    }
  }
  onClose() {
    window.clearTimeout(this.timer);
    if (this.cacheRef) this.app.metadataCache.offref(this.cacheRef);
    this.vaultRefs?.forEach((ref) => this.app.vault.offref(ref));
    this.contentEl.empty();
  }
}

/** The plugin's repeats methods, added to KanbanCardActions in plugin.js. */
class RepeatsMethods {
  /* ---------- repeating cards ---------- */
  /** Templates: notes with `repeat_board`, outside a Stopped folder. */
  repeatTemplates(board = null) {
    const out = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      const b = fm?.[REPEAT_BOARD];
      if (typeof b !== "string" || !b || (board && b !== board)) continue;
      if (f.parent?.name === STOPPED_DIR) continue;
      out.push({ file: f, fm, board: b, rule: parseRepeat(fm[REPEAT]) });
    }
    return out.sort((a, b) => a.file.basename.localeCompare(b.file.basename));
  }

  /** The template a copy links to, or null. */
  templateOf(file) {
    const link = blockerLinks(this.frontmatter(file)[REPEAT_OF])[0];
    return link ? this.app.metadataCache.getFirstLinkpathDest(link, file.path) : null;
  }

  /** Copies by template path: [{ file, day, status, created, open }]. */
  repeatCopies() {
    const finished = finishedColumns(this.settings.finishedColumns);
    const byTemplate = new Map();
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (!fm?.[REPEAT_OF] || typeof fm.board !== "string") continue;
      const t = this.templateOf(f);
      if (!t) continue;
      const day = fm[REPEAT_DATE] == null ? null : String(fm[REPEAT_DATE]);
      const list = byTemplate.get(t.path) ?? [];
      list.push({ file: f, day, status: fm.status, created: fm[CREATED], open: !isFinished(statusText(fm.status), finished) });
      byTemplate.set(t.path, list);
    }
    return byTemplate;
  }

  /** Board folder and columns for a board name, from its .base file. */
  async boardInfo(board) {
    const needle = `board == "${board}"`;
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "base") continue;
      const text = await this.app.vault.cachedRead(f);
      if (!text.includes(needle)) continue;
      try {
        const conf = parseYaml(text);
        const kanban = (conf?.views ?? []).find((v) => v.type === "kanban" && Array.isArray(v.groupOrder));
        return { folder: conf?.newItemFolder ? String(conf.newItemFolder) : null,
          columns: (kanban?.groupOrder ?? []).map(String).filter((c) => c !== ARCHIVE) };
      } catch (e) {
        console.error("Kanban Card Actions: cannot read", f.path, e);
      }
    }
    return { folder: null, columns: [] };
  }

  /** The folder copies go in: the one holding the template's Repeats folder. */
  copyFolderOf(template) {
    const repeats = template.parent;
    return repeats?.name === REPEATS_DIR ? repeats.parent : repeats;
  }

  /** Every 10 minutes: add the copies that are due, then archive duplicates. */
  async checkRepeats() {
    if (this.unloaded || !this.settings.repeatCopies || this.checkingRepeats) return;
    this.checkingRepeats = true;
    try {
      const copies = this.repeatCopies();
      const today = new Date();
      for (const t of this.repeatTemplates()) {
        if (t.rule.error) continue;
        const day = repeatDue({ rule: t.rule, today, start: parseDay(t.fm[REPEAT_START]),
          copies: copies.get(t.file.path) ?? [], pileup: t.fm[REPEAT_PILEUP] === true, paused: t.fm[REPEAT_PAUSED] === true });
        if (day) await this.makeRepeatCopy(t.file, day, await this.repeatColumn(t));
      }
      await this.archiveDuplicateCopies();
    } finally {
      this.checkingRepeats = false;
    }
  }

  async repeatColumn(t) {
    const set = statusText(t.fm[REPEAT_COLUMN]);
    if (set) return set;
    return (await this.boardInfo(t.board)).columns[0] ?? null;
  }

  async archiveDuplicateCopies() {
    const list = [];
    const columns = new Map(this.repeatTemplates().map((t) => [t.file.path, statusText(t.fm[REPEAT_COLUMN])]));
    for (const [path, copies] of this.repeatCopies()) {
      for (const c of copies) {
        if (statusText(c.status) === ARCHIVE || !c.day) continue;
        list.push({ path: c.file.path, key: `${path}|${c.day}`, created: c.created, status: c.status, column: columns.get(path) ?? c.status });
      }
    }
    for (const path of duplicateCopies(list)) {
      const file = this.app.vault.getFileByPath(path);
      if (!file) continue;
      await this.archive(file, null, { celebrate: false });
      new Notice(`Archived a duplicate repeat copy: ${file.basename}`);
    }
  }

  /** One copy of a template for a day. Creates only; a name already taken means
   * the copy exists, so nothing is written. */
  async makeRepeatCopy(template, day, column) {
    const folder = this.copyFolderOf(template);
    const fm = this.frontmatter(template);
    const board = fm[REPEAT_BOARD];
    if (!folder || !column || typeof board !== "string") return false;
    const name = repeatCopyName(template.basename, day);
    const path = folder.isRoot() ? `${name}.md` : `${folder.path}/${name}.md`;
    if (this.app.vault.getAbstractFileByPath(path)) return false;
    const taken = new Set(folder.children.map((f) => f.name.normalize("NFC").toLowerCase()));
    if (taken.has(`${name}.md`.normalize("NFC").toLowerCase())) return false;
    const out = repeatCopyYaml(fm, { board, status: column, position: this.topPosition(board, column),
      day, link: template.path.replace(/\.md$/, ""), now: new Date(), history: this.settings.recordHistory });
    if (out.error) {
      new Notice(`Repeat "${template.basename}": couldn't read its ${out.error}; no copy was added.`);
      return false;
    }
    const text = await this.app.vault.cachedRead(template);
    const end = this.app.metadataCache.getFileCache(template)?.frontmatterPosition?.end?.offset;
    const body = end == null ? text : text.slice(end).replace(/^-{3}\r?\n?/, "").replace(/^\r?\n/, "");
    await this.app.vault.create(path, `---\n${out.yaml}\n---\n${body}`);
    return true;
  }

  /** A new template in the board folder's Repeats folder. Never overwrites. */
  async createRepeat(board, folderPath, title, rule, options = {}) {
    const name = fixName(title).name;
    const dir = folderPath ? `${folderPath}/${REPEATS_DIR}` : REPEATS_DIR;
    const path = `${dir}/${name}.md`;
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error(`A repeat named "${name}" already exists`);
    if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
    const lines = [`${REPEAT_BOARD}: ${yamlValue(board)}`, `${REPEAT}: ${formatRepeat(rule)}`];
    if (options.column) lines.push(`${REPEAT_COLUMN}: ${yamlValue(options.column)}`);
    if (options.pileup) lines.push(`${REPEAT_PILEUP}: true`);
    lines.push(`${REPEAT_START}: ${dateStamp(new Date())}`);
    const extra = newCardYaml("x", "x", options.fields ?? {});
    if (!extra.error) lines.push(...extra.yaml.split("\n").slice(2).filter((l) => !/^(created|history):|^ {2}- "\d/.test(l)));
    return this.app.vault.create(path, `---\n${lines.join("\n")}\n---\n${options.body ?? ""}`);
  }

  async editRepeat(template, { rule, column, pileup, paused }) {
    await this.app.fileManager.processFrontMatter(template, (fm) => {
      if (rule) fm[REPEAT] = formatRepeat(rule);
      if (column !== undefined) { if (column) fm[REPEAT_COLUMN] = column; else delete fm[REPEAT_COLUMN]; }
      if (pileup !== undefined) { if (pileup) fm[REPEAT_PILEUP] = true; else delete fm[REPEAT_PILEUP]; }
      if (paused !== undefined) { if (paused) fm[REPEAT_PAUSED] = true; else delete fm[REPEAT_PAUSED]; }
      if (rule?.kind === "every" && !fm[REPEAT_START]) fm[REPEAT_START] = dateStamp(new Date());
    });
  }

  /** Stop: the template moves to Repeats/Stopped, where it makes no copies. */
  async stopRepeat(template) {
    const dir = `${template.parent.path}/${STOPPED_DIR}`;
    if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
    const target = uniquePath(`${dir}/${template.name}`, (p) => !!this.app.vault.getAbstractFileByPath(p));
    await this.app.fileManager.renameFile(template, target);
    new Notice(`Stopped repeating "${template.basename}". Copies on the board stay.`);
  }

  /** "Repeat…" on a card: edit its repeat, or make the card a repeat. */
  async chooseRepeat(file) {
    const card = this.cardInfo(file);
    if (!card) return;
    const template = this.templateOf(file);
    const info = await this.boardInfo(card.board);
    const columns = info.columns.length ? info.columns : (await this.columns(file, card.board)).filter((c) => c !== ARCHIVE);
    if (template) {
      new RepeatEditModal(this, { board: card.board, columns, template }).open();
      return;
    }
    new RepeatEditModal(this, { board: card.board, columns, title: file.basename,
      column: statusText(card.status) !== ARCHIVE ? statusText(card.status) : columns[0],
      onCreate: async (title, rule, options) => {
        const fm = this.frontmatter(file);
        const text = await this.app.vault.cachedRead(file);
        const end = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end?.offset;
        const body = end == null ? text : text.slice(end).replace(/^-{3}\r?\n?/, "").replace(/^\r?\n/, "");
        const made = await this.createRepeat(card.board, info.folder ?? homeFolder(file.path), title, rule,
          { ...options, body, fields: { priority: fm[PRIORITY], estimate: fm[ESTIMATE], labels: toLabels(fm[LABELS]).map(String) } });
        // this card counts as today's copy: no second one appears while it's open
        await this.app.fileManager.processFrontMatter(file, (front) => {
          front[REPEAT_OF] = `[[${made.path.replace(/\.md$/, "")}]]`;
          front[REPEAT_DATE] = dateStamp(new Date());
        });
        // the first check must see this card as today's copy, and the new repeat
        await this.waitForCache(made, (front) => !!front?.[REPEAT_BOARD], 3000);
        await this.waitForCache(file, (front) => !!front?.[REPEAT_OF], 3000);
      } }).open();
  }

  /** Make one template per item of a "# Daily / # Weekly / # Monthly" checklist. */
  importHabitList() {
    const notes = this.app.vault.getMarkdownFiles();
    new PickModal(this.app, notes, (f) => f.path, "Habit list note…", async (note) => {
      const items = parseHabitList(await this.app.vault.cachedRead(note));
      if (!items.length) return new Notice("No checklist items under # Daily, # Weekly or # Monthly headings.");
      const boards = await this.boardsInUse();
      new PickModal(this.app, boards, (b) => b, "Board for these repeats…", async (board) => {
        const info = await this.boardInfo(board);
        if (!info.folder) return new Notice(`Couldn't find the card folder of "${board}".`);
        new PickModal(this.app, info.columns, (c) => c, "Column the copies appear in…", async (column) => {
          let made = 0;
          for (const item of items) {
            try {
              await this.createRepeat(board, info.folder, item.title, parseRepeat(item.repeat), { column });
              made++;
            } catch (e) {
              new Notice(String(e.message));
            }
          }
          new Notice(`Made ${made} repeat${made === 1 ? "" : "s"} on ${board}. Copies appear at the next check (within 10 minutes).`);
        }).open();
      }).open();
    }).open();
  }
}
