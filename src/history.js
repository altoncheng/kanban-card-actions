/* ---------- card history ----------
 * `created`, `moved_on` and `history` in a card's frontmatter. The last history
 * line always names the card's current status; when they differ, one line is
 * added. A device that gets a change by sync gets the line with it, so two
 * devices don't log one change twice. */
const CREATED = "created";
const MOVED_ON = "moved_on";
const HISTORY = "history";
const HISTORY_MAX = 20;
const historyStamp = (d) => `${dateStamp(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const createdStamp = (d) => `${dateStamp(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const ARROW = " → ";

/** "2026-12-08 09:12 · To do → Doing" as parts, or null. */
function parseHistoryLine(line) {
  const m = /^(~?)(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) · (.+)$/.exec(String(line ?? "").trim());
  if (!m) return null;
  const when = new Date(Number(m[2]), Number(m[3]) - 1, Number(m[4]), Number(m[5]), Number(m[6]));
  const i = m[7].indexOf(ARROW);
  return { approx: m[1] === "~", when,
    from: i < 0 ? null : m[7].slice(0, i).trim(), to: (i < 0 ? m[7] : m[7].slice(i + ARROW.length)).trim() };
}

/** The column the history last names, or null. */
function lastHistoryStatus(history) {
  if (!Array.isArray(history)) return null;
  for (let i = history.length - 1; i >= 0; i--) {
    const line = parseHistoryLine(history[i]);
    if (line) return line.to;
  }
  return null;
}

/** The history after a change to `to`, or null when it already says so.
 * `created`: the file's date, for the first line of a card with no history. */
function historyAfterMove(history, from, to, when, created = null) {
  const target = statusText(to);
  if (!target) return null;
  const list = Array.isArray(history) ? history.map(String) : [];
  const last = lastHistoryStatus(list);
  if (last === target) return null;
  const before = last ?? (statusText(from) || null);
  if (before === target) return null;
  if (!list.length && before && created) list.push(`~${historyStamp(created)} · ${before}`);
  list.push(`${historyStamp(when)} · ${before ? `${before}${ARROW}` : ""}${target}`);
  return list.slice(-HISTORY_MAX);
}

/** "2d", "3h 30m", "45m". */
function formatSpan(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(minutes / 1440);
  const hh = Math.floor((minutes % 1440) / 60);
  const mm = minutes % 60;
  if (d) return hh ? `${d}d ${hh}h` : `${d}d`;
  if (hh) return mm ? `${hh}h ${mm}m` : `${hh}h`;
  return `${mm}m`;
}

/** One row per stay in a column, oldest first: { status, when, span, approx, current }. */
function historyRows(history, now = new Date()) {
  const lines = (Array.isArray(history) ? history : []).map(parseHistoryLine).filter(Boolean);
  return lines.map((l, i) => {
    const end = i + 1 < lines.length ? lines[i + 1].when : now;
    return { status: l.to, when: l.when, approx: l.approx, span: formatSpan(end - l.when), current: i === lines.length - 1 };
  });
}

/** A card's column history and time in each column. */
class HistoryModal extends Modal {
  constructor(plugin, file) {
    super(plugin.app);
    this.plugin = plugin;
    this.file = file;
  }
  onOpen() {
    const fm = this.plugin.frontmatter(this.file);
    this.titleEl.setText(`History · ${this.file.basename}`);
    this.modalEl.addClass("kca-history");
    const el = this.contentEl;
    const created = fm[CREATED] ? String(fm[CREATED]).replace("T", " ") : null;
    el.createDiv({ cls: "kca-history-created", text: created ? `Created ${created}` : "No creation date recorded." });
    const rows = historyRows(fm[HISTORY], new Date());
    if (!rows.length) {
      el.createDiv({ cls: "kca-history-empty", text: this.plugin.settings.recordHistory
        ? "No column changes recorded yet. The next one will start the history."
        : "Card history is off in settings." });
      return;
    }
    const list = el.createDiv("kca-history-list");
    for (const r of [...rows].reverse()) {
      const row = list.createDiv(`kca-history-row${r.current ? " is-current" : ""}`);
      row.createSpan({ cls: "kca-history-status", text: r.status });
      row.createSpan({ cls: "kca-history-span", text: r.current ? `${r.span} so far` : r.span });
      row.createSpan({ cls: "kca-history-when", text: `${r.approx ? "about " : ""}${historyStamp(r.when)}` });
    }
  }
  onClose() { this.contentEl.empty(); }
}

/** The plugin's history methods, added to KanbanCardActions in plugin.js. */
class HistoryMethods {
  /* ---------- card history ---------- */
  /** Inside a frontmatter write: one history line if the card's column changed. */
  stampHistory(fm, from, to, when, file) {
    if (!this.settings.recordHistory) return;
    const made = fm[CREATED] ? null : new Date(file.stat.ctime);
    const next = historyAfterMove(fm[HISTORY], from, to, when, made);
    if (!next) return;
    fm[HISTORY] = next;
    fm[MOVED_ON] = createdStamp(when);
    if (made) fm[CREATED] = createdStamp(made);
  }

  /** Status changes made any other way (a drag, the properties panel, another
   * device, a script): when a card's status and its history's last line differ,
   * add the line, timed from the file's last change. */
  installHistory() {
    this.lastStatus = new Map();
    this.historyTimers = new Map();
    this.app.workspace.onLayoutReady(() => {
      for (const f of this.app.vault.getMarkdownFiles()) {
        const card = this.cardInfo(f);
        if (card) this.lastStatus.set(f.path, statusText(card.status));
      }
    });
    this.registerEvent(this.app.metadataCache.on("changed", (file) => {
      if (!this.settings.recordHistory || !this.cardInfo(file)) return;
      // let a drag or a sync finish writing first
      window.clearTimeout(this.historyTimers.get(file.path));
      this.historyTimers.set(file.path, window.setTimeout(() => {
        this.historyTimers.delete(file.path);
        void this.catchUpHistory(file);
      }, 1500));
    }));
    this.registerEvent(this.app.vault.on("rename", (file, old) => {
      if (!this.lastStatus.has(old)) return;
      this.lastStatus.set(file.path, this.lastStatus.get(old));
      this.lastStatus.delete(old);
    }));
  }

  async catchUpHistory(file) {
    if (this.unloaded || !this.settings.recordHistory) return;
    const fm = this.frontmatter(file);
    const now = statusText(fm.status);
    const before = this.lastStatus.get(file.path);
    this.lastStatus.set(file.path, now);
    if (!now) return;
    const last = lastHistoryStatus(fm[HISTORY]);
    if (last === now) return;
    // a card with no history: only a change seen here counts
    if (last === null && (before === undefined || before === now)) return;
    try {
      await this.app.fileManager.processFrontMatter(file, (front) => {
        this.stampHistory(front, last ?? before, front.status, new Date(file.stat.mtime), file);
      });
    } catch (e) {
      console.error("Kanban Card Actions: history write failed", file.path, e);
    }
  }
}
