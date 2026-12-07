/* ---------- priority ---------- */
const PRIORITY = "priority";
const PRIORITY_LEVELS = ["high", "medium", "low"];
const PRIORITY_COLORS = { high: "red", medium: "orange", low: "blue" };

function priorityColor(value) {
  return typeof value === "string" ? PRIORITY_COLORS[value.trim().toLowerCase()] ?? null : null;
}

function applyPriority(fm, level) {
  if (level) fm[PRIORITY] = level;
  else delete fm[PRIORITY];
}

/* ---------- due date ----------
 * `due` is a local date (2026-12-10) or date and time (2026-12-10T17:00). */
const DUE = "due";
const DAY_MS = 24 * 60 * 60 * 1000;

function parseDue(value) {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?)?$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const timed = m[4] !== undefined;
  const [hh, mi] = timed ? [Number(m[4]), Number(m[5])] : [0, 0];
  if (hh > 23 || mi > 59) return null;
  const date = new Date(y, mo - 1, d, hh, mi);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return { date, timed };
}

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
// rounded, so a daylight-saving day still counts as one
const calendarDays = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);

/** Countdown chip for a card ({ due, status, done }) at `now`: { text, color } or null. */
function countdown(card, now) {
  if (card.status === ARCHIVE || card.done === true) return null;
  const due = parseDue(card.due);
  if (!due) return null;
  const ms = due.date - now;
  if (due.timed && Math.abs(ms) < DAY_MS) {
    const minutes = Math.abs(ms) / 60000;
    const amount = minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${Math.max(1, Math.ceil(minutes))}m`;
    return ms < 0 ? { text: `${amount} overdue`, color: "red" } : { text: `${amount} left`, color: "orange" };
  }
  const days = calendarDays(now, due.date);
  if (days < 0) return { text: `${-days}d overdue`, color: "red" };
  if (days === 0) return { text: "today", color: "orange" };
  return { text: `${days}d left`, color: days <= 2 ? "orange" : days <= 7 ? "yellow" : "gray" };
}

/** Frontmatter value from the form's date (YYYY-MM-DD) and optional time (HH:MM). */
function dueValue(date, time) {
  if (!date) return null;
  return time ? `${date}T${time}` : date;
}

function applyDue(fm, value) {
  if (value) fm[DUE] = value;
  else delete fm[DUE];
}

/* ---------- time estimate ----------
 * `estimate` is a duration like 15m, 2h, 1.5h, 1h30m or 1d (a working day: 8h). */
const ESTIMATE = "estimate";
const UNIT_MINUTES = { d: 480, h: 60, m: 1 };

/** Minutes in a duration, or null if it can't be read or isn't above zero. */
function parseEstimate(text) {
  if (typeof text !== "string") return null;
  const s = text.trim().toLowerCase();
  if (!/^(\d+(\.\d+)?\s*[dhm]\s*)+$/.test(s)) return null;
  let total = 0;
  for (const [, n, , unit] of s.matchAll(/(\d+(\.\d+)?)\s*([dhm])/g)) total += Number(n) * UNIT_MINUTES[unit];
  total = Math.round(total);
  return total > 0 ? total : null;
}

function formatEstimate(minutes) {
  const d = Math.floor(minutes / UNIT_MINUTES.d);
  const h = Math.floor((minutes % UNIT_MINUTES.d) / 60);
  const m = minutes % 60;
  return `${d ? `${d}d` : ""}${h ? `${h}h` : ""}${m ? `${m}m` : ""}` || "0m";
}

function applyEstimate(fm, minutes) {
  if (minutes) fm[ESTIMATE] = formatEstimate(minutes);
  else delete fm[ESTIMATE];
}

/* ---------- meta strip ----------
 * Every card has the same height and each listed property adds a row to all of
 * them, so priority, due and estimate share the labels row as one compact strip. */

/** "1d left" → "1d", "3d overdue" → "3d late", "today" stays. */
const shortCountdown = (text) => text.replace(/ left$/, "").replace(/ overdue$/, " late");

/** The strip's chips for a card's frontmatter at `now`, in display order:
 * [{ kind, text, color, title }]. Missing or unreadable values are skipped. */
function metaChips(fm, now) {
  if (!fm) return [];
  const chips = [];
  const prio = priorityColor(fm[PRIORITY]);
  if (prio) {
    const level = fm[PRIORITY].trim().toLowerCase();
    chips.push({ kind: "priority", text: "", color: prio, title: `${level[0].toUpperCase()}${level.slice(1)} priority` });
  }
  const left = countdown({ due: fm[DUE], status: fm.status, done: fm.done }, now);
  if (left) {
    const when = String(fm[DUE]).trim().replace("T", " ");
    chips.push({ kind: "due", text: shortCountdown(left.text), color: left.color, title: `Due ${when} · ${left.text}` });
  }
  const minutes = parseEstimate(typeof fm[ESTIMATE] === "number" ? `${fm[ESTIMATE]}h` : fm[ESTIMATE]);
  if (minutes) {
    const text = formatEstimate(minutes);
    chips.push({ kind: "estimate", text, color: null, title: `Estimate: ${text}` });
  }
  return chips;
}

/* ---------- dependencies ---------- */

const BLOCKED_BY = "blocked_by";

/** Link targets in a `blocked_by` value: "[[Path|alias]]", "[[Note#part]]" and
 * bare names all give the note path; blanks are dropped. */
function blockerLinks(value) {
  const list = Array.isArray(value) ? value.filter((v) => v != null) : value;
  return toLabels(list).map((v) => v.replace(/^\[\[/, "").replace(/\]\]$/, "").split("|")[0].split("#")[0].trim())
    .filter(Boolean);
}

/** `blocked_by` with `target` added, or removed if it is there (case ignored);
 * null when nothing is left, so the property can be dropped. */
function toggleBlocker(value, target) {
  const links = blockerLinks(value);
  const has = links.some((l) => labelKey(l) === labelKey(target));
  const next = has ? links.filter((l) => labelKey(l) !== labelKey(target)) : [...links, target];
  return next.length ? next.map((l) => `[[${l}]]`) : null;
}

/** The "Columns that count as finished" setting as a list. */
function finishedColumns(text) {
  return String(text ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** A blocker is finished in Archive or in one of the finished columns. */
function isFinished(status, finished) {
  if (typeof status !== "string") return false;
  const key = labelKey(status);
  return key === labelKey(ARCHIVE) || finished.some((c) => labelKey(c) === key);
}

/** Icon-only meta chip for the blockers that aren't finished, or null.
 * `blockers`: [{ name, status, missing }]. */
function blockerChip(blockers, finished) {
  const open = blockers.filter((b) => b.missing || !isFinished(b.status, finished));
  if (!open.length) return null;
  const names = open.map((b) => (b.missing ? `${b.name} (missing)` : b.name));
  return { kind: "blocked", text: "", color: null, title: `Waiting on: ${names.join(", ")}` };
}

/** Toggle blockers: every card note but this one, same board first. */
class BlockerModal extends SuggestModal {
  constructor(app, cards, current, onChoose) {
    super(app);
    this.cards = cards; // [{ file, board, same }]
    this.current = new Set(current.map(labelKey));
    this.onChoose = onChoose;
    this.setPlaceholder("Toggle a card this one waits on…");
  }
  getSuggestions(query) {
    const q = labelKey(query);
    return this.cards.filter((c) => labelKey(c.file.basename).includes(q));
  }
  renderSuggestion(c, el) {
    const on = this.current.has(labelKey(c.file.basename)) || this.current.has(labelKey(c.file.path.replace(/\.md$/i, "")));
    el.createDiv({ text: `${on ? "✓ " : "   "}${c.file.basename}` });
    if (!c.same) el.createEl("small", { text: c.board, cls: "kca-blocker-board" });
  }
  onChooseSuggestion(c) { this.onChoose(c.file); }
}

class PriorityModal extends SuggestModal {
  constructor(app, current, onChoose) {
    super(app);
    this.current = typeof current === "string" ? current.trim().toLowerCase() : null;
    this.onChoose = onChoose;
    this.setPlaceholder("Set priority…");
  }
  // "none", not null: the chooser may skip a falsy item
  getSuggestions(query) {
    const q = query.trim().toLowerCase();
    return [...PRIORITY_LEVELS, "none"].filter((l) => l.includes(q));
  }
  renderSuggestion(level, el) {
    const current = PRIORITY_LEVELS.includes(this.current) ? this.current : "none";
    el.setText(`${level === current ? "✓ " : "   "}${level[0].toUpperCase()}${level.slice(1)}`);
  }
  onChooseSuggestion(level) { this.onChoose(level === "none" ? null : level); }
}

class DueModal extends FormModal {
  constructor(app, current, onSave, onClear) {
    super(app, "Due date", onSave, onClear);
    this.current = parseDue(current);
  }
  build(el) {
    const picks = el.createDiv("kca-form-picks");
    for (const pick of dueQuickPicks(new Date())) {
      picks.createEl("button", { text: pick.label }).addEventListener("click", () => {
        this.dateInput.value = pick.value;
        void this.save();
      });
    }
    const row = el.createDiv("kca-form-row");
    this.dateInput = row.createEl("input", { type: "date" });
    this.timeInput = row.createEl("input", { type: "time", attr: { "aria-label": "Time (optional)" } });
    const pad = (n) => String(n).padStart(2, "0");
    const d = this.current?.date;
    if (d) this.dateInput.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (d && this.current.timed) this.timeInput.value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    this.dateInput.focus();
  }
  value() { return dueValue(this.dateInput.value, this.timeInput.value); }
}

class EstimateModal extends FormModal {
  constructor(app, current, onSave, onClear) {
    super(app, "Time estimate", onSave, onClear);
    this.current = typeof current === "string" ? current : current == null ? "" : String(current);
  }
  build(el) {
    const picks = el.createDiv("kca-form-picks");
    for (const pick of ["15m", "30m", "1h", "2h", "4h", "1d"]) {
      picks.createEl("button", { text: pick }).addEventListener("click", () => {
        this.input.value = pick;
        void this.save();
      });
    }
    this.input = el.createEl("input", { type: "text", attr: { placeholder: "e.g. 45m, 2h, 1h30m, 1d" } });
    this.input.value = this.current;
    this.input.focus();
  }
  value() { return this.input.value; }
}

/** The plugin's fields methods, added to KanbanCardActions in plugin.js. */
class FieldsMethods {
  /* ---------- priority, due date, estimate ---------- */
  frontmatter(file) {
    return this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
  }

  choosePriority(file) {
    new PriorityModal(this.app, this.frontmatter(file)[PRIORITY], async (level) => {
      await this.app.fileManager.processFrontMatter(file, (fm) => applyPriority(fm, level));
      new Notice(`${file.basename}: ${level ? `${level} priority` : "no priority"}`);
    }).open();
  }

  chooseDue(file) {
    new DueModal(this.app, this.frontmatter(file)[DUE], async (value) => {
      if (!value) {
        new Notice("Pick a date, or use Clear.");
        return false;
      }
      await this.app.fileManager.processFrontMatter(file, (fm) => applyDue(fm, value));
      new Notice(`${file.basename}: due ${value.replace("T", " ")}`);
      return true;
    }, async () => {
      await this.app.fileManager.processFrontMatter(file, (fm) => applyDue(fm, null));
      new Notice(`${file.basename}: no due date`);
    }).open();
  }

  chooseEstimate(file) {
    new EstimateModal(this.app, this.frontmatter(file)[ESTIMATE], async (text) => {
      const minutes = parseEstimate(text);
      if (!minutes) {
        new Notice(`Couldn't read "${text.trim()}". Try 30m, 2h, 1h30m or 1d.`);
        return false;
      }
      await this.app.fileManager.processFrontMatter(file, (fm) => applyEstimate(fm, minutes));
      new Notice(`${file.basename}: about ${formatEstimate(minutes)}`);
      return true;
    }, async () => {
      await this.app.fileManager.processFrontMatter(file, (fm) => applyEstimate(fm, null));
      new Notice(`${file.basename}: no estimate`);
    }).open();
  }
}
