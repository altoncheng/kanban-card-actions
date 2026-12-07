/* Kanban Card Actions — archive / restore / move cards on a Bases Kanban.
 *
 * A card is any note with a `board` property (one board = `<Board>.base` beside a
 * `<Board>/` folder of card notes). Actions appear in the
 * card's right-click menu on the Kanban, in the ⋯ menu of an open card, and in the
 * command palette; Archive is also a one-tap button on each card (styled in
 * styles.css). Actions edit the card's frontmatter (archiving can also move the
 * note into an Archive folder; see "declutter" below):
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
/* ---------- card names ----------
 * A card's title is its file name, so it must be a name every system can store.
 * nameIssues explains what's wrong; fixName makes a safe name. */
const LINK_CHARS = /[#^[\]]/g; // fine in a file name, but they break [[links]]
const LINK_LOOKALIKE = { "#": "＃", "^": "＾", "[": "［", "]": "］" };
const CONTROL = /[\u0000-\u001f\u007f]/g;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const charsIn = (text, re) => [...new Set(text.match(new RegExp(re.source, "g")) ?? [])];

/** [{ level: "problem" | "warning", rule, text }], problems first. (No path-length
 * rule: Obsidian on Windows runs on Node, which handles long paths itself.) */
function nameIssues(name) {
  const issues = [];
  const problem = (rule, text) => issues.push({ level: "problem", rule, text });
  const warning = (rule, text) => issues.push({ level: "warning", rule, text });
  const bad = charsIn(name, UNSAFE);
  if (bad.length) problem("chars", `Has ${bad.join(" ")}: Windows and Android don't allow ${bad.length > 1 ? "them" : "it"} in file names`);
  if (new RegExp(CONTROL.source).test(name)) problem("control", "Has a control character (a tab or line break), which no system allows in file names");
  if (/[. ]$/.test(name)) problem("ending", "Ends with a dot or a space, which Windows drops");
  if (RESERVED.test(name.trim())) problem("reserved", `"${name.trim()}" is a reserved name on Windows`);
  const bytes = byteLength(name);
  if (bytes > MAX_NAME_BYTES) problem("length", `${bytes} bytes long; file names here stop at ${MAX_NAME_BYTES} (accents and emoji count as 2–4)`);
  const links = charsIn(name, LINK_CHARS);
  if (links.length) warning("link", `Has ${links.join(" ")}: links to this card can break`);
  return issues;
}

/** A safe file name for a title: { name, cut }. `cut` means it was shortened
 * (ending in "…"), so the full title belongs in the note body. */
function fixName(title) {
  let name = title.replace(/\s+/g, " ").replace(CONTROL, "")
    .replace(UNSAFE, (c) => LOOKALIKE[c] ?? " ").replace(LINK_CHARS, (c) => LINK_LOOKALIKE[c])
    .replace(/\//g, "-").replace(/\s+/g, " ").replace(/^\.+/, "").replace(/[. ]+$/, "").trim() || "Untitled";
  if (RESERVED.test(name)) name = `${name} card`;
  if (byteLength(name) <= MAX_NAME_BYTES) return { name, cut: false };
  let cut = "";
  for (const ch of name) {
    if (byteLength(cut + ch) > MAX_NAME_BYTES - byteLength("…")) break;
    cut += ch;
  }
  return { name: `${cut.trimEnd()}…`, cut: true };
}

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
  const { name, cut } = fixName(title);
  const body = cut ? (notes ? `${title}\n\n${notes}` : title) : notes;
  return { name, body };
}

/** The board's warning icon for a card with name issues, or null. Length alone
 * gets no icon: the note exists, and a long title is a style choice. */
function nameChip(allIssues) {
  const issues = allIssues.filter((i) => i.rule !== "length");
  if (!issues.length) return null;
  const problem = issues.some((i) => i.level === "problem");
  return {
    kind: "name", text: "", color: problem ? "red" : "orange",
    title: `File name: ${issues.map((i) => i.text).join(". ")}. Click to fix.`,
  };
}

const NEAR_LIMIT = 180; // bytes; past this the form warns the title is nearing the file-name limit

/** The "+ New" form's note under the title, as lines, or null when all is well. */
function nameHint(rawTitle) {
  const title = rawTitle.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(" · ");
  if (!title) return null;
  const lines = [];
  const { name, cut } = fixName(title);
  if (!cut && name !== title) {
    lines.push(`Saved as "${name}"`);
    for (const i of nameIssues(title)) if (i.rule !== "length") lines.push(i.text);
  }
  const bytes = byteLength(title);
  if (!cut && bytes > NEAR_LIMIT) {
    lines.push(`Long title: ${bytes} of the ${MAX_NAME_BYTES} bytes a file name can hold on every system (accents and emoji count as 2–4). Move details to Notes.`);
  }
  if (cut) lines.push(`Too long for a file name: saved as "${name}", and the full title goes at the top of the note.`);
  return lines.length ? lines : null;
}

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

/* ---------- card order ----------
 * A column shows cards by `position` ascending (no number counts as NO_POSITION,
 * like the board's `order` formula), then by creation time. A card entry here is
 * { id, position, ctime } plus board/status when filtering. */
const NO_POSITION = 1000000;
const numericPosition = (c) => (typeof c.position === "number" && Number.isFinite(c.position) ? c.position : null);
const sortValue = (c) => numericPosition(c) ?? NO_POSITION;

function sortColumn(cards) {
  return [...cards].sort((a, b) => sortValue(a) - sortValue(b) || (a.ctime ?? 0) - (b.ctime ?? 0));
}

/** A status as the column header shows it: links and numbers compare as text. */
const statusText = (v) => (v == null ? "" : String(v).trim());

function columnCards(cards, board, status) {
  return cards.filter((c) => c.board === board && c.status === status);
}

/** The card a move should land after (null = the top), or undefined if it can't move. */
function moveTarget(sorted, movedId, dir) {
  const i = sorted.findIndex((c) => c.id === movedId);
  const last = sorted.length - 1;
  if (i < 0) return undefined;
  if (dir === "up") return i === 0 ? undefined : i === 1 ? null : sorted[i - 2].id;
  if (dir === "down") return i === last ? undefined : sorted[i + 1].id;
  if (dir === "top") return i === 0 ? undefined : null;
  if (dir === "bottom") return i === last ? undefined : sorted[last].id;
  return undefined;
}

/** The cards just above and below a drop at height `y`, from the cards' screen
 * boxes ({top, bottom}, any order): a card counts as above once the pointer is
 * past its middle. Either side is null when there is no card there. */
function slotAt(boxes, y) {
  const sorted = boxes.filter((b) => b.bottom > b.top).sort((a, b) => a.top - b.top);
  const k = sorted.findIndex((b) => y < (b.top + b.bottom) / 2);
  const split = k < 0 ? sorted.length : k;
  return { above: sorted[split - 1] ?? null, below: sorted[split] ?? null };
}

/* ---------- phone drag ----------
 * On a phone the Kanban uses the browser's own drag, which iOS starts only after a
 * long hold. The plugin starts its own drag after a shorter, still hold instead. */
const TOUCH_SLOP = 8; // px a finger may wander during the hold; more is a scroll
const HOLD_CHOICES = [0, 150, 200, 250, 400]; // 0 = the phone's own drag
const DEFAULT_HOLD = 200;

/** A finger that moved past the slop since the hold began is scrolling, not holding. */
const movedPastSlop = (a, b, slop = TOUCH_SLOP) => Math.hypot(b.x - a.x, b.y - a.y) > slop;

/** How far to scroll a container this frame while a dragged card is held at `pos`
 * near one of its edges (`start`, `end`): negative toward start, 0 away from both. */
function edgeScroll(pos, start, end, zone = 40, max = 14) {
  if (end - start < zone * 2) zone = (end - start) / 3;
  if (pos < start + zone) return -Math.ceil(max * Math.min(1, (start + zone - pos) / zone));
  if (pos > end - zone) return Math.ceil(max * Math.min(1, (pos - (end - zone)) / zone));
  return 0;
}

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

/** Where a drop lands, from the cards just above and below the pointer:
 * the id to land after, null for the top, or undefined if it can't be told. */
function dropAfter(sortedIds, movedId, aboveId, belowId) {
  const others = sortedIds.filter((id) => id !== movedId);
  if (aboveId && others.includes(aboveId)) return aboveId;
  if (belowId && belowId !== movedId) {
    const k = others.indexOf(belowId);
    return k < 0 ? undefined : k === 0 ? null : others[k - 1];
  }
  return others.length ? undefined : null;
}

/** Position writes that put `movedId` right after `afterId` (null = top). Usually
 * only the moved card is written, halfway between its new neighbours; when they
 * leave no room (equal or missing positions) the column is renumbered 1, 2, 3… in
 * its current order first, writing only the cards whose number changes. `cards`
 * is the target column, plus the moved card if it comes from another column. */
function planMove(cards, movedId, afterId) {
  const sorted = sortColumn(cards);
  const at = sorted.findIndex((c) => c.id === movedId);
  if (at < 0) return [];
  const others = sorted.filter((c) => c.id !== movedId);
  if (!others.length) return [];
  const k = afterId == null ? 0 : others.findIndex((c) => c.id === afterId) + 1;
  if (afterId != null && k === 0) return []; // unknown neighbour
  if ((at === 0 ? null : sorted[at - 1].id) === (afterId ?? null)) return []; // already there

  const slot = (pos) => {
    const p = k > 0 ? pos(others[k - 1]) : undefined;
    const n = k < others.length ? pos(others[k]) : undefined;
    if (p === null || n === null) return null;
    if (p === undefined) return n - 1;
    if (n === undefined) return p + 1;
    const mid = (p + n) / 2;
    return mid > p && mid < n ? mid : null; // after many halvings no number fits between
  };
  const writes = [];
  let position = slot(numericPosition);
  if (position === null) {
    const renumbered = new Map(sorted.map((c, i) => [c.id, i + 1]));
    for (const c of others) {
      if (numericPosition(c) !== renumbered.get(c.id)) writes.push({ id: c.id, position: renumbered.get(c.id) });
    }
    position = slot((c) => renumbered.get(c.id));
  }
  if (position !== numericPosition(sorted[at])) writes.push({ id: movedId, position });
  return writes;
}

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

/* ---------- card bar ----------
 * A thin bar above an open card note: priority, due, estimate and labels, each
 * opening the plugin's picker, so a field takes a click instead of the
 * properties panel's add-name-type-value. */

/** The bar's items for a card's frontmatter at `now`, in display order:
 * [{ field, set, text, color, title, labels? }]. Unreadable values count as unset. */
function cardBarItems(fm, now) {
  fm = fm ?? {};
  const prio = priorityColor(fm[PRIORITY]);
  const level = prio ? fm[PRIORITY].trim().toLowerCase() : null;
  const due = parseDue(fm[DUE]);
  const left = due ? countdown({ due: fm[DUE], status: fm.status, done: fm.done }, now) : null;
  const when = due ? String(fm[DUE]).trim().replace("T", " ") : null;
  const minutes = parseEstimate(typeof fm[ESTIMATE] === "number" ? `${fm[ESTIMATE]}h` : fm[ESTIMATE]);
  const labels = cleanLabels(toLabels(fm[LABELS]).map(String));
  return [
    prio
      ? { field: "priority", set: true, text: `${level[0].toUpperCase()}${level.slice(1)}`, color: prio, title: "Priority: click to change" }
      : { field: "priority", set: false, text: "Priority", color: null, title: "Set priority" },
    due
      ? { field: "due", set: true, text: left ? left.text : when, color: left?.color ?? null, title: `Due ${when}: click to change` }
      : { field: "due", set: false, text: "Due", color: null, title: "Set a due date" },
    minutes
      ? { field: "estimate", set: true, text: formatEstimate(minutes), color: null, title: "Estimate: click to change" }
      : { field: "estimate", set: false, text: "Estimate", color: null, title: "Set a time estimate" },
    labels.length
      ? { field: "labels", set: true, text: "", color: null, title: "Labels: click to add or remove", labels }
      : { field: "labels", set: false, text: "Labels", color: null, title: "Add a label" },
  ];
}

/** The due picker's one-click dates from `now`: Today, Tomorrow, Next week. */
function dueQuickPicks(now) {
  const pad = (n) => String(n).padStart(2, "0");
  const day = (offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  return [{ label: "Today", value: day(0) }, { label: "Tomorrow", value: day(1) }, { label: "Next week", value: day(7) }];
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

/* ---------- new card fields ---------- */

/** Labels as typed: trimmed, blanks dropped, each name once (ignoring case). */
/* ---------- declutter: Archive folders and auto-delete ----------
 * A card's home is the folder it lives in; archived cards can sit in
 * `<home>/Archive/`, and the protected archive is `<home>/Archive/Keep/`. */
const ARCHIVE_DIR = "Archive";
const KEEP_DIR = "Keep";
const ARCHIVED_ON = "archived_on";
const DELETE_CHOICES = [0, 7, 14, 30, 60, 90, 180, 365]; // 0 = off
const DEFAULTS = { labelColors: {}, touchHoldMs: DEFAULT_HOLD, finishedColumns: "Done",
  archiveFolder: true, deleteAfterDays: 0, deleteSince: null, hideArchive: false, hiddenFilters: [],
  cardBar: true, recordHistory: true, repeatCopies: true, celebrate: true, confettiDays: 90 };

/** Saved settings over the defaults, so a setting added later starts at its default. */
const withDefaults = (saved) => Object.assign({}, DEFAULTS, { labelColors: {}, hiddenFilters: [] }, saved ?? {});

const splitPath = (path) => {
  const parts = path.split("/");
  return { name: parts.pop(), dirs: parts };
};
/** "home", "archive" or "keep", from the folders the note is in. */
function placeOf(path) {
  const { dirs } = splitPath(path);
  const n = dirs.length;
  if (n >= 2 && dirs[n - 1] === KEEP_DIR && dirs[n - 2] === ARCHIVE_DIR) return "keep";
  if (n >= 1 && dirs[n - 1] === ARCHIVE_DIR) return "archive";
  return "home";
}
function homeFolder(path) {
  const { dirs } = splitPath(path);
  const drop = { home: 0, archive: 1, keep: 2 }[placeOf(path)];
  return dirs.slice(0, dirs.length - drop).join("/");
}
/** Where the card belongs for a place ("home", "archive" or "keep"). */
function cardPath(path, place) {
  const home = homeFolder(path);
  const sub = { home: [], archive: [ARCHIVE_DIR], keep: [ARCHIVE_DIR, KEEP_DIR] }[place];
  return [...(home ? [home] : []), ...sub, splitPath(path).name].join("/");
}
/** `path`, or `Name (2).md`, `Name (3).md`… if `exists` says it's taken. */
function uniquePath(path, exists) {
  const stem = path.replace(/\.md$/, "");
  let target = path;
  for (let n = 2; exists(target); n++) target = `${stem} (${n}).md`;
  return target;
}
const pad2 = (n) => String(n).padStart(2, "0");
const dateStamp = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
function parseDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}
/** A card is due for the trash when it is an archived card outside Keep, older
 * than the limit. Age runs from `archived_on`, else from the day auto-delete was
 * turned on (`since`), so turning it on never deletes old cards at once. */
function isExpired({ fm, path, days, since, today }) {
  if (!days || !fm || typeof fm.board !== "string" || fm.board === "") return false;
  if (statusText(fm.status) !== ARCHIVE || placeOf(path) === "keep") return false;
  const from = parseDay(fm[ARCHIVED_ON]) ?? parseDay(since);
  return from ? calendarDays(from, today) > days : false;
}

/* ---------- hiding Archive folders (Obsidian's Excluded files) ---------- */
/** One `<home>/Archive/` entry per home that has cards in an Archive or Keep folder. */
function archiveFoldersToHide(paths) {
  const folders = new Set();
  for (const path of paths) {
    if (placeOf(path) === "home") continue;
    const home = homeFolder(path);
    folders.add(`${home ? `${home}/` : ""}${ARCHIVE_DIR}/`);
  }
  return [...folders].sort();
}
/** Add folders to the excluded list; `ours` records which entries the plugin added,
 * so turning hiding off never removes one the user added by hand. */
function addFilters(existing, ours, folders) {
  const filters = [...(existing ?? [])];
  const mine = [...ours];
  for (const f of folders) {
    if (filters.includes(f)) continue;
    filters.push(f);
    mine.push(f);
  }
  return { filters, ours: mine };
}
const removeFilters = (existing, ours) => (existing ?? []).filter((f) => !ours.includes(f));

/** The Archived panel's rows: this board's archived cards matching `query`,
 * newest first (archived_on, else the note's modified time). */
function archivedList(cards, board, query) {
  const q = query.trim().toLowerCase();
  return cards
    .filter((c) => c.board === board && statusText(c.status) === ARCHIVE)
    .map((c) => ({ ...c, name: splitPath(c.path).name.replace(/\.md$/, ""), kept: placeOf(c.path) === "keep",
      when: parseDay(c.archived_on)?.getTime() ?? c.mtime }))
    .filter((c) => !q || c.name.toLowerCase().includes(q))
    .sort((a, b) => b.when - a.when);
}

/** `archived_on` follows the card into and out of Archive. */
function stampArchived(fm, from, to, today = new Date()) {
  const was = statusText(from) === ARCHIVE;
  const is = statusText(to) === ARCHIVE;
  if (is && !was) fm[ARCHIVED_ON] = dateStamp(today);
  if (!is) delete fm[ARCHIVED_ON];
}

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

/** The first scheduled day after `after`. */
function nextScheduledDay(rule, after, start = null) {
  const t = startOfDay(after);
  for (let i = 1; i < 62; i++) {
    const d = addDays(t, i);
    if (isScheduled(rule, d, start) && (rule.kind !== "every" || !start || dayDiff(d, start) >= 0)) return d;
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

/* ---------- undo archive, celebrations ---------- */
const UNDO_MS = 5000;
const STREAK_COUNT = 5;
const STREAK_MS = 60 * 1000;
const CONFETTI_CHOICES = [30, 60, 90, 180, 365];

/** What an archive changes, so Undo can put it back. */
function archiveSnapshot(fm) {
  const pick = (k) => (fm[k] === undefined ? undefined : fm[k]);
  return { status: pick("status"), position: pick("position"), archived_from: pick("archived_from"), [ARCHIVED_ON]: pick(ARCHIVED_ON) };
}

/** Inside a frontmatter write: the card as it was before the archive. */
function restoreSnapshot(fm, snap) {
  for (const [k, v] of Object.entries(snap)) {
    if (v === undefined) delete fm[k];
    else fm[k] = v;
  }
}

/** Days since the card was made: `created`, else its first history line, else the file date. */
function cardAgeDays(fm, fileCtime, now = new Date()) {
  let made = null;
  const c = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(fm?.[CREATED] ?? ""));
  if (c) made = new Date(Number(c[1]), Number(c[2]) - 1, Number(c[3]), Number(c[4] ?? 0), Number(c[5] ?? 0));
  else if (fm?.[CREATED] == null) {
    const first = (Array.isArray(fm?.[HISTORY]) ? fm[HISTORY] : []).map(parseHistoryLine).find(Boolean);
    if (first) made = first.when;
    else if (fileCtime) made = new Date(fileCtime);
  }
  return made ? (now - made) / 86400000 : null;
}

/** Archive times within the last minute, plus whether this one is the fifth. */
function archiveStreak(times, now = new Date()) {
  const recent = [...times, now].filter((t) => now - t < STREAK_MS);
  return recent.length >= STREAK_COUNT ? { fire: true, times: [] } : { fire: false, times: recent };
}

/** A label's color after a swatch click: that color, or automatic (null) when it
 * was already the set color. */
const swatchChoice = (current, clicked) => (current === clicked ? null : clicked);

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

    // labels: the board's labels as toggles, + to add one, palette to color them
    const labelsRow = this.row(el, "Labels");
    this.chipsEl = labelsRow.createDiv("kca-label-chips");
    this.paintLabelChips();
    const tools = labelsRow.createDiv("kca-label-tools");
    const add = tools.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Add a label" } });
    setIcon(add, "lucide-plus");
    const palette = tools.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Manage labels" } });
    setIcon(palette, "lucide-palette");
    palette.addEventListener("click", () => {
      new ManageLabelsModal(this.plugin, this.target.board, this.labels, () => this.paintLabelChips()).open();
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
    const known = cleanLabels([...this.plugin.allLabels(this.target.board), ...this.labels, ...(this.extraLabels ?? [])]);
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

/** One row per label with the palette's swatches; a click sets or clears its color. */
class ManageLabelsModal extends Modal {
  constructor(plugin, board, extra, onChange) {
    super(plugin.app);
    this.plugin = plugin;
    this.board = board;
    this.extra = extra ?? [];
    this.onChange = onChange;
  }
  onOpen() {
    this.titleEl.setText("Manage labels");
    this.contentEl.addClass("kca-manage-labels");
    this.paint();
  }
  paint() {
    const { contentEl, plugin } = this;
    contentEl.empty();
    if (this.board) contentEl.createDiv({ cls: "kca-field-hint", text: this.board });
    const labels = cleanLabels([...plugin.allLabels(this.board || undefined), ...this.extra]);
    if (!labels.length) contentEl.createEl("p", { text: "No labels yet. Add one to a card first." });
    for (const label of labels) {
      const row = contentEl.createDiv("kca-manage-row");
      const chip = row.createSpan({ cls: "kca-label-toggle is-active", text: label });
      chip.style.setProperty("--kca-c", plugin.labelColor(label));
      const set = plugin.settings.labelColors[labelKey(label)];
      const swatches = row.createDiv("kca-swatches");
      if (!set) swatches.createSpan({ cls: "kca-field-hint", text: "auto" });
      for (const c of [...PALETTE, "gray"]) {
        const sw = swatches.createEl("button", { cls: "kca-swatch", attr: { "aria-label": c } });
        sw.style.setProperty("--kca-c", colorVar(c));
        if (set === c) sw.addClass("is-active");
        else if (!set && plugin.autoColor(label) === c) sw.addClass("is-auto");
        sw.addEventListener("click", async () => {
          await plugin.setLabelColor(label, swatchChoice(set, c));
          this.paint();
          this.onChange?.();
        });
      }
    }
  }
  onClose() { this.contentEl.empty(); }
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

/** A board's archived cards, with the archive options, from the toolbar's
 * "Archived" button. It lists cards straight from the metadata cache, so it still
 * works when the Archive folders are excluded and the base's Archive view is empty. */
class ArchivedModal extends Modal {
  constructor(plugin, board) {
    super(plugin.app);
    this.plugin = plugin;
    this.board = board;
    this.query = "";
  }
  onOpen() {
    this.titleEl.setText(`Archived · ${this.board}`);
    this.modalEl.addClass("kca-archived");
    const el = this.contentEl;
    this.optionsEl = el.createDiv("kca-archived-options");
    this.paintOptions();
    const search = el.createEl("input", { type: "search", cls: "kca-archived-search", attr: { placeholder: "Search archived cards…" } });
    search.addEventListener("input", () => { this.query = search.value; this.paintList(); });
    this.noteEl = el.createDiv("kca-archived-note");
    this.listEl = el.createDiv("kca-archived-list");
    this.paintList();
    // restores, keeps and deletes elsewhere show up while the panel is open
    const soon = () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.paintList(), 200);
    };
    this.cacheRef = this.app.metadataCache.on("changed", soon);
    this.vaultRefs = ["rename", "delete", "create"].map((ev) => this.app.vault.on(ev, soon));
    window.setTimeout(() => search.focus(), 0);
  }
  paintOptions() {
    const el = this.optionsEl;
    const p = this.plugin;
    el.empty();
    new Setting(el).setName("Archive folder").setDesc("Move archived cards into an Archive folder next to them.")
      .addToggle((t) => t.setValue(p.settings.archiveFolder).onChange(async (v) => {
        p.settings.archiveFolder = v;
        await p.saveData(p.settings);
      }));
    if (p.canHide()) {
      new Setting(el).setName("Hide archived cards from search")
        .setDesc("Adds the Archive folders to Excluded files, so archived cards leave search and the graph. The board's Archive view will be empty: find and restore them here.")
        .addToggle((t) => t.setValue(p.settings.hideArchive).onChange((v) => p.setHideArchive(v)));
    }
    new Setting(el).setName("Delete archived cards after")
      .setDesc("Off unless you choose. Old archived cards go to the trash; cards marked Keep never do.")
      .addDropdown((dd) => p.deleteDropdown(dd));
  }
  paintList() {
    const p = this.plugin;
    const byPath = new Map();
    const cards = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (fm?.board !== this.board) continue;
      byPath.set(f.path, f);
      cards.push({ path: f.path, board: fm.board, status: fm.status, archived_on: fm[ARCHIVED_ON], mtime: f.stat.mtime });
    }
    this.noteEl.empty();
    const loose = cards.filter((c) => statusText(c.status) === ARCHIVE && placeOf(c.path) === "home").length;
    if (loose && p.settings.archiveFolder) {
      this.noteEl.createSpan({ text: `${loose} archived ${loose === 1 ? "card isn't" : "cards aren't"} in the Archive folder yet. ` });
      this.noteEl.createEl("button", { text: `Move ${loose}` })
        .addEventListener("click", () => p.bulkPlace("in", this.board));
    }
    const rows = archivedList(cards, this.board, this.query);
    this.listEl.empty();
    if (!rows.length) {
      this.listEl.createDiv({ cls: "kca-archived-empty", text: this.query ? "No archived cards match." : "No archived cards on this board." });
      return;
    }
    const LIMIT = 200;
    for (const r of rows.slice(0, LIMIT)) {
      const file = byPath.get(r.path);
      const row = this.listEl.createDiv("kca-archived-row");
      const name = row.createDiv({ cls: "kca-archived-name", text: r.name, attr: { "aria-label": "Open card" } });
      name.addEventListener("click", () => {
        this.close();
        void this.app.workspace.getLeaf(false).openFile(file);
      });
      const meta = row.createDiv("kca-archived-meta");
      if (r.kept) meta.createSpan({ cls: "kca-archived-kept", text: "Kept" });
      if (parseDay(r.archived_on)) meta.createSpan({ text: String(r.archived_on) });
      const button = (icon, label, act) => {
        const b = row.createDiv({ cls: "clickable-icon", attr: { "aria-label": label, role: "button", tabIndex: 0 } });
        setIcon(b, icon);
        b.addEventListener("click", () => void act());
      };
      button(r.kept ? "lucide-shield-off" : "lucide-shield", r.kept ? "Unkeep (allow auto-delete)" : "Keep (never auto-delete)",
        () => p.placeCard(file, r.kept ? "archive" : "keep"));
      button("lucide-rotate-ccw", "Restore", () => p.restore(file));
    }
    if (rows.length > LIMIT) this.listEl.createDiv({ cls: "kca-archived-empty", text: `Showing ${LIMIT} of ${rows.length}. Search to narrow.` });
  }
  onClose() {
    window.clearTimeout(this.timer);
    this.app.metadataCache.offref(this.cacheRef);
    this.vaultRefs?.forEach((ref) => this.app.vault.offref(ref));
    this.contentEl.empty();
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
      const name = row.createDiv({ cls: "kca-archived-name", text: t.file.basename, attr: { "aria-label": "Open the repeat's note" } });
      name.addEventListener("click", () => { this.close(); void this.app.workspace.getLeaf(false).openFile(t.file); });
      const meta = row.createDiv("kca-archived-meta");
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

class LabelSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("Phone drag hold")
      .setDesc("How long to hold a card on a phone or tablet before it can be dragged. \"Phone's own\" uses the system drag, which needs a longer hold.")
      .addDropdown((dd) => {
        for (const ms of HOLD_CHOICES) dd.addOption(String(ms), ms ? `${ms} ms` : "Phone's own");
        dd.setValue(String(this.plugin.settings.touchHoldMs));
        dd.onChange(async (v) => {
          this.plugin.settings.touchHoldMs = Number(v);
          await this.plugin.saveData(this.plugin.settings);
        });
      });
    new Setting(containerEl).setName("Columns that count as finished")
      .setDesc("A card's blocker stops counting once it is in one of these columns (comma-separated). Archive always counts.")
      .addText((t) => {
        t.setPlaceholder("Done").setValue(this.plugin.settings.finishedColumns);
        t.onChange(async (v) => {
          this.plugin.settings.finishedColumns = v;
          await this.plugin.saveData(this.plugin.settings);
          this.plugin.repaintAll();
        });
      });
    new Setting(containerEl).setName("Show the card bar in card notes")
      .setDesc("A thin bar above an open card with its priority, due date, estimate and labels. Click one to set or change it.")
      .addToggle((t) => t.setValue(this.plugin.settings.cardBar).onChange(async (v) => {
        this.plugin.settings.cardBar = v;
        await this.plugin.saveData(this.plugin.settings);
        this.plugin.refreshCardBars();
      }));
    new Setting(containerEl).setName("Celebrations")
      .setDesc("A little confetti when you archive a card that's been on the board a long time, and a sweep across the board when you archive five cards within a minute. Skipped when your system's Reduce motion setting is on.")
      .addToggle((t) => t.setValue(this.plugin.settings.celebrate).onChange(async (v) => {
        this.plugin.settings.celebrate = v;
        await this.plugin.saveData(this.plugin.settings);
      }));
    new Setting(containerEl).setName("Confetti for cards older than")
      .addDropdown((dd) => {
        for (const d of CONFETTI_CHOICES) dd.addOption(String(d), `${d} days`);
        dd.setValue(String(this.plugin.settings.confettiDays)).onChange(async (v) => {
          this.plugin.settings.confettiDays = Number(v);
          await this.plugin.saveData(this.plugin.settings);
        });
      });
    new Setting(containerEl).setName("Record card history")
      .setDesc("Each card keeps when it was made (created), when it last changed column (moved_on), and its last 20 column changes (history). Turning this off stops new entries and removes nothing.")
      .addToggle((t) => t.setValue(this.plugin.settings.recordHistory).onChange(async (v) => {
        this.plugin.settings.recordHistory = v;
        await this.plugin.saveData(this.plugin.settings);
      }));
    new Setting(containerEl).setName("Make repeat copies on this device")
      .setDesc("Repeating cards add their copies from whichever device is open on the day. Turn this off on all but one device if your sync is slow and copies come out twice.")
      .addToggle((t) => t.setValue(this.plugin.settings.repeatCopies).onChange(async (v) => {
        this.plugin.settings.repeatCopies = v;
        await this.plugin.saveData(this.plugin.settings);
      }));
    new Setting(containerEl).setName("Archive").setHeading();
    new Setting(containerEl).setName("Move archived cards into an Archive folder")
      .setDesc("An archived card moves into an \"Archive\" folder next to it, and back out when restored. Boards don't change. Cards archived before this was on stay put; the command \"Move archived cards into Archive folders\" sorts them.")
      .addToggle((t) => t.setValue(this.plugin.settings.archiveFolder).onChange(async (v) => {
        this.plugin.settings.archiveFolder = v;
        await this.plugin.saveData(this.plugin.settings);
      }));
    new Setting(containerEl).setName("Delete archived cards after")
      .setDesc("Off unless you choose a time. Archived cards older than this go to the trash (your \"Deleted files\" setting), so they can be recovered. Cards in an Archive/Keep folder are never deleted: use \"Keep (never auto-delete)\" in an archived card's menu, or move the note there yourself. Cards archived before you turn this on count from the day you turn it on.")
      .addDropdown((dd) => this.plugin.deleteDropdown(dd));
    if (this.plugin.canHide()) {
      new Setting(containerEl).setName("Hide archived cards from search")
        .setDesc("Adds the Archive folders to Files and links → Excluded files, so archived cards leave search, the graph and link suggestions. Bases leave out excluded notes, so a board's Archive view will be empty: use the board's \"Archived\" button to find and restore them. Turning this off removes only the entries it added.")
        .addToggle((t) => t.setValue(this.plugin.settings.hideArchive).onChange((v) => this.plugin.setHideArchive(v)));
    }
    new Setting(containerEl).setName("Label colors").setHeading();
    containerEl.createEl("p", { text: "Colors for card labels. \"Auto\" picks a stable color from the label's name." });
    const labels = this.plugin.allLabels();
    if (!labels.length) containerEl.createEl("p", { text: "No card has a label yet. Use \"Labels…\" in a card's menu." });
    for (const label of labels) {
      new Setting(containerEl).setName(label).addDropdown((dd) => {
        dd.addOption("", `Auto (${this.plugin.autoColor(label)})`);
        for (const c of [...PALETTE, "gray"]) dd.addOption(c, c);
        dd.setValue(this.plugin.settings.labelColors[labelKey(label)] ?? "");
        dd.onChange((v) => this.plugin.setLabelColor(label, v || null));
      });
    }
  }
}

module.exports = class KanbanCardActions extends Plugin {
  async onload() {
    this.settings = withDefaults(await this.loadData());
    this.addSettingTab(new LabelSettings(this.app, this));

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      const card = this.cardInfo(file);
      if (!card) return;
      if (card.status === ARCHIVE) {
        menu.addItem((item) => item.setSection("action").setTitle("Restore card")
          .setIcon("lucide-rotate-ccw").onClick(() => this.restore(file)));
        if (this.settings.deleteAfterDays && placeOf(file.path) === "keep") {
          menu.addItem((item) => item.setSection("action").setTitle("Allow auto-delete")
            .setIcon("lucide-clock").onClick(() => this.placeCard(file, "archive")));
        } else if (this.settings.deleteAfterDays) {
          menu.addItem((item) => item.setSection("action").setTitle("Keep (never auto-delete)")
            .setIcon("lucide-shield").onClick(() => this.placeCard(file, "keep")));
        }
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
      menu.addItem((item) => item.setSection("action").setTitle("Manage labels…")
        .setIcon("lucide-palette").onClick(() => new ManageLabelsModal(this, card.board).open()));
      menu.addItem((item) => item.setSection("action").setTitle("Priority…")
        .setIcon("lucide-flag").onClick(() => this.choosePriority(file)));
      menu.addItem((item) => item.setSection("action").setTitle("Set due date…")
        .setIcon("lucide-calendar-clock").onClick(() => this.chooseDue(file)));
      menu.addItem((item) => item.setSection("action").setTitle("Set estimate…")
        .setIcon("lucide-timer").onClick(() => this.chooseEstimate(file)));
      menu.addItem((item) => item.setSection("action").setTitle(this.templateOf(file) ? "Change repeat…" : "Repeat…")
        .setIcon("lucide-repeat").onClick(() => this.chooseRepeat(file)));
      menu.addItem((item) => item.setSection("action").setTitle("History")
        .setIcon("lucide-history").onClick(() => new HistoryModal(this, file).open()));
      menu.addItem((item) => item.setSection("action").setTitle("Blocked by…")
        .setIcon("lucide-link").onClick(() => this.chooseBlocker(file)));
      if (blockerLinks(this.app.metadataCache.getFileCache(file)?.frontmatter?.[BLOCKED_BY]).length) {
        menu.addItem((item) => item.setSection("action").setTitle("Clear blockers")
          .setIcon("lucide-unlink").onClick(() => this.setBlockers(file, null)));
      }
      if (card.status !== ARCHIVE) {
        menu.addItem((item) => item.setSection("action").setTitle("Move to top")
          .setIcon("lucide-arrow-up-to-line").onClick(() => this.moveCard(file, "top")));
        menu.addItem((item) => item.setSection("action").setTitle("Move to bottom")
          .setIcon("lucide-arrow-down-to-line").onClick(() => this.moveCard(file, "bottom")));
      }
    }));

    this.addCommand({ id: "new-board", name: "New Kanban board…", callback: () => this.openNewBoard("") });
    this.addRibbonIcon("lucide-square-kanban", "New Kanban board", () => this.openNewBoard(""));
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFolder)) return;
      menu.addItem((item) => item.setSection("new").setTitle("New Kanban board here")
        .setIcon("lucide-square-kanban").onClick(() => this.openNewBoard(file.isRoot() ? "" : file.path)));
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
    for (const [dir, name] of [["up", "up"], ["down", "down"], ["top", "to top"], ["bottom", "to bottom"]]) {
      this.addCommand({ id: `move-card-${dir}`, name: `Move current card ${name}`,
        checkCallback: onActiveCard((f) => this.moveCard(f, dir)) });
    }
    this.addCommand({ id: "manage-labels", name: "Manage label colors…", callback: () => {
      new ManageLabelsModal(this, this.cardInfo(this.app.workspace.getActiveFile())?.board ?? null).open();
    } });
    this.addCommand({ id: "priority-card", name: "Set priority of current card…",
      checkCallback: onActiveCard((f) => this.choosePriority(f)) });
    this.addCommand({ id: "due-card", name: "Set due date of current card…",
      checkCallback: onActiveCard((f) => this.chooseDue(f)) });
    this.addCommand({ id: "estimate-card", name: "Set estimate of current card…",
      checkCallback: onActiveCard((f) => this.chooseEstimate(f)) });
    this.addCommand({ id: "blockers-card", name: "Set blockers for current card…",
      checkCallback: onActiveCard((f) => this.chooseBlocker(f)) });

    this.addCommand({ id: "archived-cards", name: "Show archived cards of current board…", checkCallback: (checking) => {
      const board = this.cardInfo(this.app.workspace.getActiveFile())?.board;
      if (!board) return false;
      if (!checking) new ArchivedModal(this, board).open();
      return true;
    } });
    this.addCommand({ id: "repeat-card", name: "Repeat current card…",
      checkCallback: onActiveCard((f) => this.chooseRepeat(f)) });
    this.addCommand({ id: "history-card", name: "Show history of current card",
      checkCallback: onActiveCard((f) => new HistoryModal(this, f).open()) });
    this.addCommand({ id: "repeats", name: "Show repeats of current board…", checkCallback: (checking) => {
      const board = this.cardInfo(this.app.workspace.getActiveFile())?.board;
      if (!board) return false;
      if (!checking) new RepeatsModal(this, board).open();
      return true;
    } });
    this.addCommand({ id: "import-habits", name: "Make repeats from a habit list…", callback: () => this.importHabitList() });
    // repeats: every 10 minutes, the first check 10 minutes after start so sync
    // can bring in copies another device already made
    this.registerInterval(window.setInterval(() => { void this.checkRepeats(); }, 10 * 60 * 1000));
    this.installHistory();
    this.addCommand({ id: "archive-folders-in", name: "Move archived cards into Archive folders",
      callback: () => this.bulkPlace("in") });
    this.addCommand({ id: "archive-folders-out", name: "Move archived cards out of Archive folders",
      callback: () => this.bulkPlace("out") });
    // long-archived cards: at start, then every 6 hours
    this.app.workspace.onLayoutReady(() => { void this.deleteExpiredCards(); });
    this.registerInterval(window.setInterval(() => { void this.deleteExpiredCards(); }, 6 * 60 * 60 * 1000));

    // file names change: forget the title lookup
    const forget = () => { this.titleIndex = null; };
    for (const ev of ["create", "delete", "rename"]) this.registerEvent(this.app.vault.on(ev, forget));
    // a deleted blocker shows as "(missing)" on the cards waiting on it
    this.registerEvent(this.app.vault.on("delete", () => {
      window.clearTimeout(this.repaintTimer);
      this.repaintTimer = window.setTimeout(() => this.repaintAll(), 300);
    }));
    // a property the card doesn't show (`done`, say) can still change its chips
    this.registerEvent(this.app.metadataCache.on("changed", (file) => {
      if (!this.cardInfo(file)) return;
      window.clearTimeout(this.repaintTimer);
      this.repaintTimer = window.setTimeout(() => this.repaintAll(), 300);
    }));
    // countdowns age: "5h left" must not stay "5h left"
    this.registerInterval(window.setInterval(() => { this.repaintAll(); this.refreshCardBars(); }, 10 * 60 * 1000));

    this.hooks = windowHooks();
    this.installCardButtons();
    this.installNewCardForm();
    this.installDragOrder();
    this.installCardBar();
    if (Platform.isMobile) this.installTouchDrag();
    // the main window once the layout is in; each pop-out as it opens and closes
    this.app.workspace.onLayoutReady(() => {
      this.hooks.attach(window);
      // pop-outs already open when the plugin loads
      this.app.workspace.iterateAllLeaves((leaf) => this.hooks.attach(leaf.getContainer?.()?.win));
    });
    this.registerEvent(this.app.workspace.on("window-open", (_ws, win) => this.hooks.attach(win)));
    this.registerEvent(this.app.workspace.on("window-close", (_ws, win) => this.hooks.detach(win)));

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
    this.unloaded = true; // a paint still awaiting a note must not re-add classes
    window.clearTimeout(this.repaintTimer);
    for (const t of this.historyTimers?.values() ?? []) window.clearTimeout(t);
    this.endDragTracking();
    for (const doc of this.documents()) {
      doc.querySelectorAll(".kca-card-btn").forEach((el) => el.remove());
      doc.querySelectorAll(".kca-labeled").forEach((el) => el.removeClass("kca-labeled"));
      doc.querySelectorAll(".kca-chip").forEach((el) => el.removeClass("kca-chip"));
      doc.querySelectorAll(".kca-meta, .kca-labels-menu, .kca-archived-menu, .kca-repeats-menu").forEach((el) => el.remove());
      doc.querySelectorAll(".kca-has-meta").forEach((el) => el.removeClass("kca-has-meta"));
      doc.querySelectorAll(".kca-card-bar, .kca-confetti, .kca-sweep").forEach((el) => el.remove());
      doc.querySelectorAll(".kca-has-card-bar").forEach((el) => el.removeClass("kca-has-card-bar"));
    }
    this.hooks?.detachAll(); // observers and document listeners, in every window
  }

  /** The documents of every window the plugin is set up in (main and pop-outs). */
  documents() {
    const docs = this.hooks?.windows().map((w) => w.document) ?? [];
    return docs.length ? docs : [document];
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
      this.paintCard(card);
      const mode = this.inArchiveColumn(card) ? "restore" : "archive";
      if (!card.querySelector(":scope > .kca-label-btn")) card.appendChild(this.makeLabelButton());
      const btn = card.querySelector(":scope > .kca-archive-btn");
      if (btn && btn.dataset.mode === mode) return;
      btn?.remove();
      card.appendChild(this.makeButton(mode));
    };
    const scan = (root) => {
      if (!isElement(root)) return;
      if (root.matches(".bases-kanban-card")) ensure(root);
      root.querySelectorAll?.(".bases-kanban-card").forEach(ensure);
      if (root.matches(".bases-toolbar")) void this.ensureToolbar(root);
      root.querySelectorAll?.(".bases-toolbar").forEach((t) => void this.ensureToolbar(t));
    };
    const onMutations = (mutations) => {
      // one redraw is many records; paint each card once
      const cards = new Set();
      for (const m of mutations) {
        // a card's own children reset, or a value inside it re-rendered
        const card = isElement(m.target) ? m.target.closest(".bases-kanban-card") : null;
        if (card) cards.add(card);
        m.addedNodes.forEach((node) => {
          if (!isElement(node)) return;
          if (node.matches(".bases-kanban-card")) cards.add(node);
          node.querySelectorAll(".bases-kanban-card").forEach((c) => cards.add(c));
          if (node.matches(".bases-toolbar")) void this.ensureToolbar(node);
          node.querySelectorAll(".bases-toolbar").forEach((t) => void this.ensureToolbar(t));
        });
      }
      cards.forEach(ensure);
    };
    const recheckToolbars = () => this.documents().forEach((doc) =>
      doc.querySelectorAll(".bases-toolbar").forEach((t) => void this.ensureToolbar(t)));
    this.registerEvent(this.app.workspace.on("file-open", () => window.setTimeout(recheckToolbars, 50)));
    this.registerEvent(this.app.workspace.on("layout-change", recheckToolbars));
    // the pop-out's own MutationObserver: each window has its own
    this.hooks.add((win, doc) => {
      const observer = new (win.MutationObserver ?? MutationObserver)(onMutations);
      observer.observe(doc.body, { childList: true, subtree: true });
      scan(doc.body);
      return () => observer.disconnect();
    });
  }

  /** "Labels" in a card board's toolbar, before Sort: opens Manage labels. Built
   * like the toolbar's own buttons so it takes their look; only card boards get it.
   * A tab keeps its toolbar when it opens another base, so the button remembers
   * which base it was checked for and is checked again when that changes. */
  async ensureToolbar(toolbar) {
    const path = this.baseForElement(toolbar)?.path ?? "";
    const existing = toolbar.querySelector(".kca-labels-menu");
    if (existing?.dataset.base === path || toolbar.dataset.kcaChecking === path) return;
    existing?.remove();
    toolbar.querySelectorAll(".kca-archived-menu, .kca-repeats-menu").forEach((el) => el.remove());
    if (!path) return;
    toolbar.dataset.kcaChecking = path;
    try {
      const board = await this.boardForElement(toolbar);
      if (!board || this.unloaded || (this.baseForElement(toolbar)?.path ?? "") !== path
        || toolbar.querySelector(".kca-labels-menu")) return;
      const item = createDiv("bases-toolbar-item kca-labels-menu");
      item.dataset.base = path;
      const btn = item.createDiv({ cls: "text-icon-button tappable", attr: { tabIndex: 0, role: "button", "aria-label": "Manage labels" } });
      setIcon(btn.createSpan("text-button-icon"), "lucide-tag");
      btn.createSpan({ cls: "text-button-label", text: "Labels" });
      const open = async () => new ManageLabelsModal(this, await this.boardForElement(toolbar) ?? board).open();
      btn.addEventListener("click", () => void open());
      btn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void open(); }
      });
      const archived = createDiv("bases-toolbar-item kca-archived-menu");
      const abtn = archived.createDiv({ cls: "text-icon-button tappable", attr: { tabIndex: 0, role: "button", "aria-label": "Archived cards" } });
      setIcon(abtn.createSpan("text-button-icon"), "lucide-archive");
      abtn.createSpan({ cls: "text-button-label", text: "Archived" });
      const openArchived = async () => new ArchivedModal(this, await this.boardForElement(toolbar) ?? board).open();
      abtn.addEventListener("click", () => void openArchived());
      abtn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void openArchived(); }
      });
      const repeats = createDiv("bases-toolbar-item kca-repeats-menu");
      const rbtn = repeats.createDiv({ cls: "text-icon-button tappable", attr: { tabIndex: 0, role: "button", "aria-label": "Repeating cards" } });
      setIcon(rbtn.createSpan("text-button-icon"), "lucide-repeat");
      rbtn.createSpan({ cls: "text-button-label", text: "Repeats" });
      const openRepeats = async () => new RepeatsModal(this, await this.boardForElement(toolbar) ?? board).open();
      rbtn.addEventListener("click", () => void openRepeats());
      rbtn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void openRepeats(); }
      });
      const sort = toolbar.querySelector(".bases-toolbar-sort-menu");
      if (sort) sort.before(item, archived, repeats);
      else toolbar.append(item, archived, repeats);
    } finally {
      if (toolbar.dataset.kcaChecking === path) delete toolbar.dataset.kcaChecking;
    }
  }

  /* ---------- label colors ----------
   * A list value renders as .value-list-element spans inside the `labels`
   * property line (a plain text value renders straight into the line). Only
   * classes and a CSS variable are added, never elements, so the Kanban's own
   * re-rendering is untouched. */
  paintLabels(card) {
    const line = card.querySelector(`:scope > .bases-kanban-card-property[data-property="note.${LABELS}"] .bases-kanban-card-line`);
    let chips = line ? [...line.querySelectorAll(".value-list-element")] : [];
    // a single label typed as plain text renders straight into the line (the meta
    // strip's text doesn't count)
    const own = line ? [...line.childNodes].filter((n) => !n.classList?.contains("kca-meta")) : [];
    if (!chips.length && own.some((n) => n.textContent.trim())) chips = [line];
    const colors = [];
    for (const chip of chips) {
      const c = this.labelColor(chip === line ? own.map((n) => n.textContent).join("") : chip.textContent);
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

  /** Set a label's color everywhere (null = automatic) and repaint the boards. */
  async setLabelColor(label, color) {
    if (color) this.settings.labelColors[labelKey(label)] = color;
    else delete this.settings.labelColors[labelKey(label)];
    await this.saveData(this.settings);
    this.repaintAll();
  }

  labelColor(label) {
    return colorVar(this.settings.labelColors[labelKey(label)] ?? this.autoColor(label));
  }

  repaintAll() {
    for (const doc of this.documents()) doc.querySelectorAll(".bases-kanban-card").forEach((card) => this.paintCard(card));
  }

  paintCard(card) {
    if (this.unloaded) return;
    this.paintLabels(card);
    void this.paintMeta(card);
  }

  /** The value line of a property the card shows, or null if the view hides it. */
  propertyLine(card, name) {
    return card.querySelector(`:scope > .bases-kanban-card-property[data-property="note.${name}"] .bases-kanban-card-line`);
  }

  /** Draws the meta strip (priority flag, due countdown, estimate) at the start of
   * the labels row. It is the plugin's own element inside the Kanban's line: a
   * redraw that empties the line removes it, and the observer puts it back. It is
   * only rewritten when its content changes, so its own insertion can't loop. The
   * values come from the card's note; the card element may be reused for another
   * note while that loads, so the result is dropped if the title changed. */
  async paintMeta(card) {
    const line = this.propertyLine(card, LABELS);
    if (!line) {
      card.querySelectorAll(".kca-meta").forEach((el) => el.remove());
      return;
    }
    const title = this.cardTitle(card);
    const file = await this.fileForCard(card);
    if (this.unloaded || this.cardTitle(card) !== title || this.propertyLine(card, LABELS) !== line) return;
    const fm = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
    const chips = metaChips(fm, new Date());
    const blocked = file ? blockerChip(this.blockersOf(file), finishedColumns(this.settings.finishedColumns)) : null;
    if (blocked) chips.push(blocked);
    const named = file ? nameChip(nameIssues(file.basename)) : null;
    if (named) chips.push(named);
    let strip = line.querySelector(":scope > .kca-meta");
    card.querySelectorAll(".kca-meta").forEach((el) => { if (el !== strip) el.remove(); });
    if (!chips.length) {
      strip?.remove();
      line.removeClass("kca-has-meta");
      return;
    }
    const sig = JSON.stringify(chips);
    if (strip && strip.dataset.sig === sig && line.firstChild === strip) return;
    if (strip) strip.empty();
    else strip = createSpan("kca-meta");
    strip.dataset.sig = sig;
    for (const c of chips) {
      const el = strip.createSpan({ cls: `kca-meta-chip kca-meta-${c.kind}`, text: c.text });
      el.setAttribute("aria-label", c.title);
      el.setAttribute("data-tooltip-position", "top");
      if (c.color) el.style.setProperty("--kca-c", colorVar(c.color));
      if (c.kind === "blocked") this.wireBlockerChip(el, card);
      if (c.kind === "name") this.wireNameChip(el, card);
    }
    if (line.firstChild !== strip) line.prepend(strip);
    line.addClass("kca-has-meta");
  }

  /** The notes a card waits on: [{ name, link, file, status, missing }]. */
  blockersOf(file) {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    return blockerLinks(fm?.[BLOCKED_BY]).map((link) => {
      const dest = this.app.metadataCache.getFirstLinkpathDest(link, file.path);
      if (!dest) return { name: link.split("/").pop(), link, file: null, status: null, missing: true };
      const status = this.app.metadataCache.getFileCache(dest)?.frontmatter?.status;
      return { name: dest.basename, link, file: dest, status: typeof status === "string" ? status : null, missing: false };
    });
  }

  chooseBlocker(file) {
    const card = this.cardInfo(file);
    const finished = finishedColumns(this.settings.finishedColumns);
    const cards = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (f === file) continue;
      const info = this.cardInfo(f);
      if (info) cards.push({ file: f, board: String(info.board), same: info.board === card.board, done: isFinished(info.status, finished) });
    }
    // this board first, then finished (archived) cards last within each board
    cards.sort((a, b) => (b.same - a.same) || a.board.localeCompare(b.board) || (a.done - b.done)
      || a.file.basename.localeCompare(b.file.basename));
    const fm = () => this.app.metadataCache.getFileCache(file)?.frontmatter?.[BLOCKED_BY];
    new BlockerModal(this.app, cards, blockerLinks(fm()), (target) => {
      const link = this.app.metadataCache.fileToLinktext(target, file.path, true);
      const current = blockerLinks(fm());
      // match an existing entry however it was written (name or path)
      const existing = current.find((l) => this.app.metadataCache.getFirstLinkpathDest(l, file.path) === target);
      return this.setBlockers(file, toggleBlocker(fm(), existing ?? link), target.basename, !existing);
    }).open();
  }

  async setBlockers(file, value, name, added) {
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (value) fm[BLOCKED_BY] = value;
      else delete fm[BLOCKED_BY];
    });
    new Notice(name ? `${file.basename}: ${added ? "waits on" : "no longer waits on"} ${name}` : `${file.basename}: no blockers`);
  }

  /** The blocker chip lists its blockers on click (open one) and, on a computer,
   * outlines the blocker cards on screen while hovered. */
  wireNameChip(el, card) {
    for (const ev of ["pointerdown", "mousedown", "touchstart", "dragstart"]) {
      el.addEventListener(ev, (e) => e.stopPropagation());
    }
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const file = await this.fileForCard(card);
      if (file) this.fixCardName(file);
    });
  }

  /** Asks, then renames a card to a safe name; a shortened name's full title
   * goes at the top of the note so nothing is lost. */
  fixCardName(file) {
    const { name, cut } = fixName(file.basename);
    if (name === file.basename) return new Notice("This card's name is fine.");
    new ConfirmModal(this.app, "Fix the card's file name?", [
      `New name: "${name}"`,
      ...(cut ? ["It's too long for a file name, so the full title goes at the top of the note."] : []),
      "Links to the card follow the rename when \"Automatically update internal links\" is on.",
    ], "Rename", async (ok) => {
      if (!ok) return;
      const full = file.basename;
      try {
        if (cut) {
          await this.app.vault.process(file, (data) => {
            const fm = /^---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/.exec(data);
            const head = fm ? fm[0] : "";
            const rest = data.slice(head.length).replace(/^\s+/, "");
            return `${head}${full}${rest ? `\n\n${rest}` : "\n"}`;
          });
        }
        const dir = file.parent && file.parent.path !== "/" ? `${file.parent.path}/` : "";
        const taken = new Set((file.parent?.children ?? []).filter((f) => f !== file)
          .map((f) => f.path.normalize("NFC").toLowerCase()));
        const target = uniquePath(`${dir}${name}.md`, (p) => taken.has(p.normalize("NFC").toLowerCase()));
        await this.app.fileManager.renameFile(file, target);
        new Notice(`Renamed to ${file.basename}`);
      } catch (e) {
        console.error("Kanban Card Actions: rename failed", file.path, e);
        new Notice(`Couldn't rename the card: ${e.message}`);
      }
    }).open();
  }

  wireBlockerChip(el, card) {
    for (const ev of ["pointerdown", "mousedown", "touchstart", "dragstart"]) {
      el.addEventListener(ev, (e) => e.stopPropagation());
    }
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const file = await this.fileForCard(card);
      if (!file) return;
      const menu = new Menu();
      for (const b of this.blockersOf(file)) {
        const state = b.missing ? "missing" : b.status ?? "no column";
        menu.addItem((item) => {
          item.setTitle(`${b.name} · ${state}`)
            .setIcon(b.missing ? "lucide-circle-slash" : isFinished(b.status, finishedColumns(this.settings.finishedColumns)) ? "lucide-check" : "lucide-circle");
          if (b.file) item.onClick(() => this.app.workspace.getLeaf(false).openFile(b.file));
          else item.setDisabled(true);
        });
      }
      menu.showAtMouseEvent(e);
    });
    if (Platform.isMobile) return;
    el.addEventListener("mouseenter", async () => {
      const file = await this.fileForCard(card);
      if (!file) return;
      const names = new Set(this.blockersOf(file).filter((b) => b.file).map((b) => labelKey(b.file.basename)));
      el.ownerDocument.querySelectorAll(".bases-kanban-card").forEach((c) => {
        const t = this.cardTitle(c);
        if (t && names.has(labelKey(t))) c.addClass("kca-blocker-hl");
      });
    });
    el.addEventListener("mouseleave", () => {
      el.ownerDocument.querySelectorAll(".kca-blocker-hl").forEach((c) => c.removeClass("kca-blocker-hl"));
    });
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
      (file, el) => (this.cardInfo(file).status === ARCHIVE ? this.restore(file) : this.archive(file, el)));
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
      if (file) await act(file, btn.parentElement);
      else new Notice(`Couldn't find the note for card "${btn.parentElement?.querySelector(".bases-kanban-card-line")?.textContent?.trim() ?? "?"}".`);
    });
    return btn;
  }

  /** What identifies a card element's note: a link path if the title is a link,
   * and the title text. */
  cardKey(card) {
    const titleEl = card?.querySelector(".bases-kanban-card-property.mod-title");
    if (!titleEl) return null;
    const href = titleEl.querySelector("[data-href]")?.getAttribute("data-href") ?? null;
    // the title LINE only — the property box also holds a hidden label ("file
    // name"), so its full textContent never equals the note name
    const title = (titleEl.querySelector(".bases-kanban-card-line") ?? titleEl).textContent
      .trim().replace(/\.md$/i, "");
    return href || title ? { href, title } : null;
  }

  cardTitle(card) {
    return this.cardKey(card)?.title ?? null;
  }

  /** Card notes by normalized file name, rebuilt after any create/delete/rename. */
  cardsNamed(title) {
    const norm = (s) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
    if (!this.titleIndex) {
      this.titleIndex = new Map();
      for (const f of this.app.vault.getMarkdownFiles()) {
        const k = norm(f.basename);
        if (!this.titleIndex.has(k)) this.titleIndex.set(k, []);
        this.titleIndex.get(k).push(f);
      }
    }
    return (this.titleIndex.get(norm(title)) ?? []).filter((f) => this.cardInfo(f));
  }

  /** The note for a card key. `board` picks between same-named cards; a string,
   * or a function that finds it only when needed. */
  async resolveCard(key, board) {
    if (!key) return null;
    if (key.href) {
      const linked = this.app.metadataCache.getFirstLinkpathDest(key.href, "");
      if (linked && this.cardInfo(linked)) return linked;
    }
    if (!key.title) return null;
    const matches = this.cardsNamed(key.title);
    if (matches.length <= 1) return matches[0] ?? null;
    const b = typeof board === "function" ? await board() : board;
    return matches.find((f) => this.cardInfo(f).board === b) ?? null;
  }

  fileForCard(card) {
    return this.resolveCard(this.cardKey(card), () => this.boardForElement(card));
  }

  /* ---------- "+ New" form (why: see the top of this file) ----------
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

  /* ---------- Archive folders, Keep and auto-delete ---------- */

  /** After a status change made on this device: an archived card goes into its
   * Archive folder (if that setting is on); a card leaving Archive goes home. */
  async followArchive(file, status) {
    const place = placeOf(file.path);
    if (statusText(status) === ARCHIVE) {
      if (this.settings.archiveFolder && place === "home") await this.placeCard(file, "archive");
    } else if (place !== "home") {
      await this.placeCard(file, "home");
    }
  }

  /** Move a card to its home, Archive or Keep folder, with a free name. */
  async placeCard(file, place) {
    const wanted = cardPath(file.path, place);
    if (wanted === file.path) return true;
    const dir = wanted.includes("/") ? wanted.slice(0, wanted.lastIndexOf("/")) : "";
    // compare ignoring case: the macOS and iOS file systems do
    const folder = dir ? this.app.vault.getFolderByPath(dir) : this.app.vault.getRoot();
    const taken = new Set((folder?.children ?? []).map((f) => f.path.normalize("NFC").toLowerCase()));
    const target = uniquePath(wanted, (p) => taken.has(p.normalize("NFC").toLowerCase()));
    try {
      if (dir && !folder) await this.app.vault.createFolder(dir);
      await this.app.fileManager.renameFile(file, target);
      if (place !== "home" && this.settings.hideArchive) await this.setHideArchive(true);
      return true;
    } catch (e) {
      console.error("Kanban Card Actions: move failed", file.path, target, e);
      new Notice(`Couldn't move ${file.basename}: ${e.message}`);
      return false;
    }
  }

  /** "in": archived cards still in their home folder go to Archive.
   * "out": cards in Archive or Keep folders go home. Asks first. */
  bulkPlace(dir, board = null) {
    const files = this.app.vault.getMarkdownFiles().filter((f) => {
      const card = this.cardInfo(f);
      if (!card || (board && card.board !== board)) return false;
      return dir === "in" ? statusText(card.status) === ARCHIVE && placeOf(f.path) === "home" : placeOf(f.path) !== "home";
    });
    if (!files.length) return new Notice(dir === "in" ? "Every archived card is already in an Archive folder." : "No cards are in Archive folders.");
    const where = dir === "in" ? "into Archive folders" : "out of Archive folders";
    new ConfirmModal(this.app, `Move ${files.length} cards ${where}?`, [
      `${files.length} card notes will move ${where}. Boards won't change.`,
      "A large move can take your phone and other devices a while to sync.",
    ], "Move", async (ok) => {
      if (!ok) return;
      let moved = 0;
      for (const f of files) if (await this.placeCard(f, dir === "in" ? "archive" : "home")) moved++;
      new Notice(`Moved ${moved} cards ${where}.`);
    }).open();
  }

  /** Archived cards past the limit, outside Keep folders. */
  expiredCards(settings = this.settings, today = new Date()) {
    return this.app.vault.getMarkdownFiles().filter((f) => isExpired({
      fm: this.app.metadataCache.getFileCache(f)?.frontmatter, path: f.path,
      days: settings.deleteAfterDays, since: settings.deleteSince, today,
    }));
  }

  /** The one place the plugin deletes notes, and only when the user turned on
   * "Delete archived cards after". Uses Obsidian's own delete, which follows the
   * user's "Deleted files" setting (trash), so nothing is removed for good. */
  async deleteExpiredCards() {
    if (!this.settings.deleteAfterDays || this.sweeping) return;
    this.sweeping = true;
    let deleted = 0;
    try {
      for (const f of this.expiredCards()) {
        try {
          await this.app.fileManager.trashFile(f);
          deleted++;
        } catch (e) {
          console.error("Kanban Card Actions: couldn't delete", f.path, e);
        }
      }
    } finally {
      this.sweeping = false;
    }
    if (deleted) new Notice(`Moved ${deleted} long-archived ${deleted === 1 ? "card" : "cards"} to the trash.`);
  }

  /** Change "Delete archived cards after"; turning it on (or shortening it) asks first. */
  setDeleteAfter(days, done) {
    const old = this.settings;
    const next = { ...old, deleteAfterDays: days, deleteSince: days ? old.deleteSince ?? dateStamp(new Date()) : null };
    const save = async () => {
      this.settings = next;
      await this.saveData(this.settings);
      done(true);
      await this.deleteExpiredCards();
    };
    if (!days || (old.deleteAfterDays && days >= old.deleteAfterDays)) return void save();
    const count = this.expiredCards(next).length;
    new ConfirmModal(this.app, `Delete archived cards after ${days} days?`, [
      `Archived cards older than ${days} days will go to the trash, where you can recover them. Cards in an Archive/Keep folder are never deleted.`,
      count ? `${count} ${count === 1 ? "card" : "cards"} would go to the trash now.` : "No cards are old enough to go to the trash now.",
    ], "Turn on", (ok) => (ok ? void save() : done(false))).open();
  }

  /** Archive with a 5-second Undo. `el`: the card on the board, if known, for
   * the confetti. `celebrate: false` for archives nobody asked for. */
  async archive(file, el = null, { celebrate = true } = {}) {
    const card = this.cardInfo(file);
    const fm = this.frontmatter(file);
    const snap = archiveSnapshot(fm);
    const age = cardAgeDays(fm, file.stat.ctime);
    const rect = (el ?? this.cardElementFor(file))?.getBoundingClientRect() ?? null;
    await this.setColumn(file, ARCHIVE, (front) => {
      if (card.status && card.status !== ARCHIVE) front.archived_from = card.status;
    }, true);
    this.offerUndo(file, snap);
    if (celebrate) this.celebrateArchive(age, rect, el?.doc ?? el?.ownerDocument ?? document);
  }

  /** "Archived: X" with Undo for 5 seconds. */
  offerUndo(file, snap) {
    const frag = createFragment((f) => {
      f.createSpan({ text: `Archived: ${file.basename} ` });
      const btn = f.createEl("button", { cls: "kca-undo-btn", text: "Undo" });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        notice.hide();
        void this.undoArchive(file, snap);
      });
    });
    const notice = new Notice(frag, UNDO_MS);
  }

  async undoArchive(file, snap) {
    if (!file || !this.app.vault.getFileByPath(file.path)) return;
    try {
      await this.app.fileManager.processFrontMatter(file, (fm) => {
        restoreSnapshot(fm, snap);
        this.stampHistory(fm, ARCHIVE, snap.status, new Date(), file);
      });
      this.lastStatus.set(file.path, statusText(snap.status));
      await this.followArchive(file, snap.status);
      new Notice(`Restored: ${file.basename}`);
    } catch (e) {
      console.error("Kanban Card Actions: undo failed", file.path, e);
      new Notice(`Couldn't undo: ${e.message}`);
    }
  }

  /** The card's element on an open board, by title, or null. */
  cardElementFor(file) {
    for (const doc of this.documents()) {
      for (const el of doc.querySelectorAll(".bases-kanban-card")) {
        if (this.cardTitle(el) === file.basename) return el;
      }
    }
    return null;
  }

  celebrationsOn(doc = document) {
    const win = doc.defaultView ?? window;
    return this.settings.celebrate && !win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  }

  celebrateArchive(age, rect, doc = document) {
    const streak = archiveStreak(this.archiveTimes ?? [], new Date());
    this.archiveTimes = streak.times;
    if (!this.celebrationsOn(doc)) return;
    if (age != null && age >= this.settings.confettiDays) this.confetti(rect, doc);
    if (streak.fire) this.sweep(doc);
  }

  /** A second of CSS confetti over a spot (a card), then gone. */
  confetti(rect, doc = document) {
    const win = doc.defaultView ?? window;
    const x = rect ? rect.left + rect.width / 2 : win.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : win.innerHeight / 3;
    const box = doc.body.createDiv("kca-confetti");
    box.style.left = `${x}px`;
    box.style.top = `${y}px`;
    const colors = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];
    for (let i = 0; i < 28; i++) {
      const bit = box.createSpan("kca-confetti-bit");
      const angle = (Math.PI * 2 * i) / 28 + Math.random() * 0.4;
      const dist = 40 + Math.random() * 70;
      bit.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
      bit.style.setProperty("--dy", `${Math.sin(angle) * dist - 30}px`);
      bit.style.setProperty("--rot", `${Math.round(Math.random() * 720 - 360)}deg`);
      bit.style.setProperty("--c", `var(--color-${colors[i % colors.length]})`);
      bit.style.animationDelay = `${Math.round(Math.random() * 80)}ms`;
    }
    win.setTimeout(() => box.remove(), 1300);
  }

  /** A soft band of light across the window, then gone. */
  sweep(doc = document) {
    const win = doc.defaultView ?? window;
    const band = doc.body.createDiv("kca-sweep");
    win.setTimeout(() => band.remove(), 1100);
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

  /* ---------- order within a column ---------- */
  cardEntry(file) {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    return { id: file.path, board: fm.board, status: statusText(fm.status), position: fm.position, ctime: file.stat.ctime };
  }

  columnEntries(board, status) {
    const cards = this.app.vault.getMarkdownFiles().filter((f) => this.cardInfo(f)).map((f) => this.cardEntry(f));
    return columnCards(cards, board, statusText(status));
  }

  /** Moves run one at a time, each reading positions only after the one before has
   * reached the metadata cache: two quick presses of "Move up" go up twice. */
  queueMove(act) {
    this.moves = (this.moves ?? Promise.resolve()).then(act).catch((e) => {
      console.error("Kanban Card Actions: move failed", e);
      new Notice(`Couldn't move the card: ${e.message}`);
    });
    return this.moves;
  }

  async writePositions(writes) {
    for (const w of writes) {
      const f = this.app.vault.getFileByPath(w.id);
      if (!f) continue;
      const landed = this.waitForCache(f, (fm) => fm?.position === w.position, 1500);
      await this.app.fileManager.processFrontMatter(f, (fm) => { fm.position = w.position; });
      await landed;
    }
  }

  moveCard(file, dir) {
    return this.queueMove(async () => {
      const card = this.cardInfo(file);
      if (!card) return;
      const column = this.columnEntries(card.board, card.status);
      const afterId = moveTarget(sortColumn(column), file.path, dir);
      if (afterId === undefined) {
        new Notice(`${file.basename} is already at the ${dir === "up" || dir === "top" ? "top" : "bottom"}.`);
        return;
      }
      await this.writePositions(planMove(column, file.path, afterId));
    });
  }

  /* ---------- drag to reorder ----------
   * The Kanban's own drag only changes `status`. Its drop placeholder is no guide to
   * where the pointer is: it marks where the board's sort will put the card, and
   * isn't drawn at all within the card's own column. So the plugin follows the
   * pointer itself: while a card is dragged it finds the column under the pointer
   * and the cards just above and below it, and draws a thin line there. On drop,
   * the Kanban writes the new status if the column changed; once that lands, the
   * dragged card's `position` is set so it stays where it was dropped.
   * A drag starts with an HTML `dragstart` (desktop), or when the Kanban marks a
   * card `is-being-dragged` (other drag paths, such as touch); it ends with `drop`,
   * `pointerup` or `touchend`, whichever comes first, or with `dragend` over the
   * card's own column (no `drop` fires there). Checked live in Obsidian 1.15.1. */
  installDragOrder() {
    const start = (card) => {
      this.drag = {
        card, key: this.cardKey(card), file: this.fileForCard(card), slot: null, point: null,
        home: card.closest(".bases-kanban-column"),
      };
    };
    const pointOf = (e) => {
      const t = e.changedTouches?.[0] ?? e.touches?.[0] ?? e;
      return typeof t.clientX === "number" && (t.clientX || t.clientY) ? { x: t.clientX, y: t.clientY } : null;
    };
    const track = (e) => {
      if (!this.drag) {
        if (e.type === "pointermove" && !e.buttons) return; // just hovering
        const card = (e.target?.ownerDocument ?? e.target?.document ?? document).querySelector(".bases-kanban-card.is-being-dragged");
        if (!card) return;
        start(card);
      }
      const point = pointOf(e);
      if (!point) return;
      this.drag.point = point;
      // at most once a frame: it measures every card in the column
      if (this.slotFrame) return;
      const win = winOf(this.drag.card);
      this.slotFrame = { win, id: win.requestAnimationFrame(() => {
        this.slotFrame = null;
        if (!this.drag?.point) return;
        this.slotAtPoint(this.drag, this.drag.point);
        this.showDropLine(this.drag.slot);
      }) };
    };
    const end = (e) => {
      if (!this.drag) return;
      const drag = this.drag;
      // the tap that ends a touch drag must not also open the card
      if (drag.touch) this.suppressClickUntil = Date.now() + 700;
      this.endDragTracking();
      const point = pointOf(e) ?? drag.point;
      if (!point || !this.slotAtPoint(drag, point)) return; // released outside a column
      if (drag.slot) void this.queueMove(() => this.finishDrop(drag));
    };
    const dragstart = (e) => {
      const card = e.target?.closest?.(".bases-kanban-card");
      if (card && !e.target.closest(".kca-card-btn")) start(card);
      else this.endDragTracking();
    };
    // Within the card's own column the Kanban doesn't accept the drop, so the
    // browser sends no `drop`, only `dragend`: release over the card's own column
    // counts as a drop there. Anywhere else, a drag without a drop was cancelled.
    // (Escape during a drag also ends with `dragend`; the page can't tell the two
    // apart, so Escape over the card's own column reorders too.)
    const dragend = (e) => {
      const drag = this.drag;
      if (!drag) return;
      const point = pointOf(e) ?? drag.point;
      if (point && this.slotAtPoint(drag, point) && drag.slot?.column === drag.home) end(e);
      else this.endDragTracking();
    };
    const cancel = () => this.endDragTracking();
    this.hooks.add((win, doc) => [
      listen(doc, "dragstart", dragstart, { capture: true }),
      ...["dragover", "pointermove", "touchmove"].map((ev) => listen(doc, ev, track, { capture: true, passive: true })),
      ...["drop", "pointerup", "touchend"].map((ev) => listen(doc, ev, end, { capture: true })),
      listen(doc, "dragend", dragend, { capture: true }),
      listen(doc, "touchcancel", cancel, { capture: true }),
      listen(doc, "keydown", (e) => { if (e.key === "Escape") cancel(); }, { capture: true }),
      listen(win, "blur", cancel),
    ]);
  }

  endDragTracking() {
    const drag = this.drag;
    if (drag?.touch) {
      drag.card.draggable = drag.wasDraggable;
      drag.card.removeClass("kca-touch-lifted");
      drag.card.ownerDocument.body.removeClass("kca-touch-dragging");
    }
    this.drag = null;
    if (this.slotFrame) this.slotFrame.win.cancelAnimationFrame(this.slotFrame.id);
    this.slotFrame = null;
    this.showDropLine(null);
  }

  installTouchDrag() {
    let pending = null; // a hold that may become a drag: { card, start, wasDraggable, timer }
    const clear = () => {
      if (!pending) return;
      window.clearTimeout(pending.timer);
      pending.card.draggable = pending.wasDraggable;
      pending = null;
    };
    const touchPoint = (e) => {
      const t = e.touches?.[0];
      return t ? { x: t.clientX, y: t.clientY } : null;
    };
    const touchstart = (e) => {
      clear();
      const ms = this.settings.touchHoldMs;
      if (!ms || e.touches.length !== 1 || this.drag) return;
      const card = e.target?.closest?.(".bases-kanban-card");
      if (!card || e.target.closest(".kca-card-btn")) return;
      pending = { card, start: touchPoint(e), wasDraggable: card.draggable };
      // the system drag would lift the same card after a longer hold
      card.draggable = false;
      pending.timer = window.setTimeout(() => {
        const p = pending;
        pending = null;
        if (p && p.card.isConnected) this.beginTouchDrag(p);
        else if (p) p.card.draggable = p.wasDraggable;
      }, ms);
    };
    const touchmove = (e) => {
      const point = touchPoint(e);
      if (pending && point && movedPastSlop(pending.start, point)) return clear(); // scrolling
      const drag = this.drag;
      if (!drag?.touch || !point) return;
      e.preventDefault(); // hold the board still while the card moves
      if (movedPastSlop(drag.start, point)) drag.moved = true;
    };
    // A long hold also asks for the card's menu. Before the card has moved, let the
    // menu win; once it is being dragged, the menu would only get in the way.
    const contextmenu = (e) => {
      const drag = this.drag;
      if (!drag?.touch) return;
      if (drag.moved) { e.preventDefault(); e.stopPropagation(); }
      else this.endDragTracking();
    };
    const click = (e) => {
      if (Date.now() < (this.suppressClickUntil ?? 0)) { e.preventDefault(); e.stopPropagation(); }
    };
    this.hooks.add((win, doc) => [
      listen(doc, "touchstart", touchstart, { capture: true, passive: true }),
      listen(doc, "touchmove", touchmove, { capture: true, passive: false }),
      ...["touchend", "touchcancel"].map((ev) => listen(doc, ev, clear, { capture: true })),
      listen(doc, "contextmenu", contextmenu, { capture: true }),
      listen(doc, "click", click, { capture: true }),
    ]);
  }

  beginTouchDrag({ card, start, wasDraggable }) {
    this.drag = {
      card, key: this.cardKey(card), file: this.fileForCard(card), slot: null, point: start, start,
      home: card.closest(".bases-kanban-column"), touch: true, wasDraggable, moved: false,
    };
    card.addClass("kca-touch-lifted");
    card.ownerDocument.body.addClass("kca-touch-dragging");
    const win = winOf(card);
    const step = () => {
      const drag = this.drag;
      if (!drag?.touch || drag.card !== card) return;
      this.edgeScrollFor(drag.point, card.ownerDocument);
      if (this.slotAtPoint(drag, drag.point)) this.showDropLine(drag.slot);
      win.requestAnimationFrame(step);
    };
    win.requestAnimationFrame(step);
  }

  /** Scrolls the board sideways, and the column under the finger up or down, while
   * a dragged card is held near their edges, so other columns and cards can be reached. */
  edgeScrollFor({ x, y }, doc = document) {
    const under = doc.elementsFromPoint(x, y);
    const scroller = (axis) => {
      for (const start of under) {
        for (let el = start; el && el !== doc.body; el = el.parentElement) {
          const style = winOf(el).getComputedStyle(el);
          const overflow = axis === "x" ? style.overflowX : style.overflowY;
          const room = axis === "x" ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
          if (room > 1 && /auto|scroll/.test(overflow)) return el;
        }
      }
      return null;
    };
    const h = scroller("x");
    if (h) {
      const r = h.getBoundingClientRect();
      const dx = edgeScroll(x, r.left, r.right);
      if (dx) h.scrollLeft += dx;
    }
    const v = scroller("y");
    if (v) {
      const r = v.getBoundingClientRect();
      const dy = edgeScroll(y, r.top, r.bottom);
      if (dy) v.scrollTop += dy;
    }
  }

  /** Records on `drag` the column under `point` and the cards just above and below
   * it. Returns false, leaving `drag.slot` alone, when no column is there. */
  slotAtPoint(drag, { x, y }) {
    const column = (drag?.card?.ownerDocument ?? document).elementsFromPoint(x, y)
      .map((el) => el.closest?.(".bases-kanban-column")).find(Boolean);
    if (!drag || !column) return false;
    // A column for cards with no status has no value to write: not a drop target.
    const status = column.querySelector(".bases-kanban-column-header .bases-group-value")?.textContent?.trim();
    if (!status) {
      drag.slot = null;
      return true;
    }
    const same = (a, b) => !!a && !!b && (a.href ? a.href === b.href : a.title === b.title);
    // screen boxes, not DOM order: the Kanban reuses card elements as it scrolls
    const boxes = [];
    for (const el of column.querySelectorAll(".bases-kanban-card")) {
      if (el === drag.card || el.classList.contains("is-being-dragged")) continue;
      const key = this.cardKey(el);
      if (!key || same(key, drag.key)) continue;
      const r = el.getBoundingClientRect();
      boxes.push({ key, top: r.top, bottom: r.bottom });
    }
    const { above, below } = slotAt(boxes, y);
    drag.slot = { status, above: above?.key ?? null, below: below?.key ?? null, column, aboveBox: above, belowBox: below };
    return true;
  }

  /** A thin line across the column where the card will land; null hides it. It
   * lives on <body>, not in the Kanban, so a redraw can't remove it. */
  showDropLine(slot) {
    const body = slot?.column.ownerDocument.body ?? null;
    // hidden, or the drag is now in another window: take the line off the old body
    if (this.dropLine && this.dropLine.ownerDocument.body !== body) {
      this.dropLine.ownerDocument.body.removeClass("kca-dragging");
      this.dropLine.remove();
      this.dropLine = null;
    }
    if (!slot) return;
    const inner = slot.column.querySelector(".bases-kanban-column-content") ?? slot.column;
    const box = inner.getBoundingClientRect();
    const { aboveBox: a, belowBox: b } = slot;
    let y = a && b ? (a.bottom + b.top) / 2 : a ? a.bottom + 4 : b ? b.top - 4 : box.top + 8;
    y = Math.min(Math.max(y, box.top + 2), box.bottom - 2);
    this.dropLine ??= body.createDiv("kca-drop-line");
    this.dropLine.setCssStyles({ top: `${Math.round(y) - 1}px`, left: `${Math.round(box.left + 8)}px`, width: `${Math.round(box.width - 16)}px` });
    body.addClass("kca-dragging");
  }

  /** The "Delete archived cards after" dropdown, for the settings tab and the panel. */
  deleteDropdown(dd) {
    for (const d of DELETE_CHOICES) dd.addOption(String(d), d ? `${d} days` : "Off");
    dd.setValue(String(this.settings.deleteAfterDays));
    dd.onChange((v) => this.setDeleteAfter(Number(v), (ok) => {
      if (!ok) dd.setValue(String(this.settings.deleteAfterDays));
    }));
  }

  /** Obsidian has no public API for Excluded files; these are what it uses itself. */
  canHide() {
    return typeof this.app.vault.getConfig === "function" && typeof this.app.vault.setConfig === "function";
  }

  /** On: every Archive folder that holds cards goes into Excluded files (and later
   * ones as they are made). Off: removes exactly the entries the plugin added. */
  async setHideArchive(on) {
    if (!this.canHide()) return;
    const vault = this.app.vault;
    const current = vault.getConfig("userIgnoreFilters");
    if (on) {
      const paths = vault.getMarkdownFiles().filter((f) => this.cardInfo(f)).map((f) => f.path);
      const next = addFilters(current, this.settings.hiddenFilters, archiveFoldersToHide(paths));
      if (next.filters.length !== (current ?? []).length) vault.setConfig("userIgnoreFilters", next.filters);
      this.settings.hiddenFilters = next.ours;
    } else {
      vault.setConfig("userIgnoreFilters", removeFilters(current, this.settings.hiddenFilters));
      this.settings.hiddenFilters = [];
    }
    this.settings.hideArchive = on;
    await this.saveData(this.settings);
  }

  async finishDrop(drag) {
    const file = await drag.file;
    const card = file ? this.cardInfo(file) : null;
    if (!card) return;
    try {
      await this.dropInColumn(drag, file, card);
    } finally {
      await this.afterDrop(file, card.status);
    }
  }

  /** A drag that crossed into or out of Archive: stamp the date, then follow
   * with the folder, once the new status is in the cache. */
  async afterDrop(file, from) {
    const now = this.app.metadataCache.getFileCache(file)?.frontmatter?.status;
    if ((statusText(from) === ARCHIVE) === (statusText(now) === ARCHIVE)) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => stampArchived(fm, from, now));
    await this.followArchive(file, now);
  }

  async dropInColumn(drag, file, card) {
    const { status, above, below } = drag.slot;
    const isThere = (fm) => statusText(fm?.status) === status;
    // the Kanban moves a card between columns only for its own drag
    if (drag.touch && statusText(card.status) !== status) {
      await this.app.fileManager.processFrontMatter(file, (fm) => { fm.status = status; });
    }
    if (statusText(card.status) !== status && !(await this.waitForCache(file, isThere, 2000))) return;
    const column = this.columnEntries(card.board, status);
    const [aboveFile, belowFile] = await Promise.all([above, below].map((k) => this.resolveCard(k, card.board)));
    const afterId = dropAfter(sortColumn(column).map((c) => c.id), file.path, aboveFile?.path ?? null, belowFile?.path ?? null);
    if (afterId === undefined) return;
    await this.writePositions(planMove(column, file.path, afterId));
  }

  /** Resolves true once the file's cached frontmatter passes `test`, or with the
   * result of one last check after `timeout` ms. */
  waitForCache(file, test, timeout) {
    const now = () => test(this.app.metadataCache.getFileCache(file)?.frontmatter);
    return new Promise((resolve) => {
      if (now()) { resolve(true); return; }
      let ref = null;
      const finish = (ok) => {
        this.app.metadataCache.offref(ref);
        window.clearTimeout(timer);
        resolve(ok);
      };
      ref = this.app.metadataCache.on("changed", (f) => { if (f === file && now()) finish(true); });
      const timer = window.setTimeout(() => finish(now()), timeout);
    });
  }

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

  /* ---------- card bar ---------- */
  installCardBar() {
    const refresh = () => this.refreshCardBars();
    this.app.workspace.onLayoutReady(refresh);
    this.registerEvent(this.app.workspace.on("file-open", () => window.setTimeout(refresh, 0)));
    this.registerEvent(this.app.workspace.on("layout-change", refresh));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => {
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        if (leaf.view?.file === file) this.paintCardBar(leaf.view);
      }
    }));
  }

  refreshCardBars() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) this.paintCardBar(leaf.view);
  }

  /** Adds, updates or removes the bar at the top of one note view. */
  paintCardBar(view) {
    const host = view?.contentEl;
    if (!host) return;
    let bar = host.querySelector(":scope > .kca-card-bar");
    const file = view.file;
    const fm = file && this.settings.cardBar && this.cardInfo(file) ? this.frontmatter(file) : null;
    if (!fm) {
      bar?.remove();
      host.removeClass("kca-has-card-bar");
      return;
    }
    const items = cardBarItems(fm, new Date());
    const colors = items.flatMap((i) => (i.labels ?? []).map((l) => this.labelColor(l)));
    // a repeat copy also shows its schedule; other cards get nothing extra
    const template = fm[REPEAT_OF] ? this.templateOf(file) : null;
    const rule = template ? parseRepeat(this.frontmatter(template)[REPEAT]) : null;
    const repeatText = rule && !rule.error ? repeatLabel(rule) : null;
    const sig = JSON.stringify([file.path, items, colors, repeatText]);
    if (bar && bar.dataset.sig === sig) return;
    if (bar) bar.empty();
    else {
      bar = createDiv("kca-card-bar");
      host.prepend(bar);
      host.addClass("kca-has-card-bar");
    }
    bar.dataset.sig = sig;
    const row = bar.createDiv("kca-card-bar-row");
    const icons = { priority: "lucide-flag", due: "lucide-calendar", estimate: "lucide-clock", labels: "lucide-tag" };
    const open = {
      priority: (f) => this.choosePriority(f), due: (f) => this.chooseDue(f),
      estimate: (f) => this.chooseEstimate(f), labels: (f) => this.chooseLabel(f),
    };
    for (const item of items) {
      const btn = row.createEl("button", { cls: `kca-bar-item kca-bar-${item.field}${item.set ? "" : " is-unset"}` });
      btn.setAttribute("aria-label", item.title);
      btn.setAttribute("data-tooltip-position", "bottom");
      if (item.color) btn.style.setProperty("--kca-c", colorVar(item.color));
      setIcon(btn.createSpan("kca-bar-icon"), item.set ? icons[item.field] : "lucide-plus");
      if (item.labels) {
        for (const label of item.labels) {
          const chip = btn.createSpan({ cls: "kca-bar-label", text: label });
          chip.style.setProperty("--kca-c", this.labelColor(label));
        }
      } else btn.createSpan({ text: item.text });
      btn.addEventListener("click", () => {
        const current = view.file; // the view may have moved to another note
        if (current && this.cardInfo(current)) open[item.field](current);
      });
    }
    if (repeatText) {
      const btn = row.createEl("button", { cls: "kca-bar-item kca-bar-repeat" });
      btn.setAttribute("aria-label", "Change repeat");
      btn.setAttribute("data-tooltip-position", "bottom");
      setIcon(btn.createSpan("kca-bar-icon"), "lucide-repeat");
      btn.createSpan({ text: repeatText });
      btn.addEventListener("click", () => {
        const current = view.file;
        if (current && this.cardInfo(current)) void this.chooseRepeat(current);
      });
    }
  }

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
};

// Pure logic, exposed for the tests in tests/.
module.exports.helpers = {
  sortColumn, columnCards, moveTarget, slotAt, dropAfter, planMove,
  priorityColor, applyPriority,
  parseDue, countdown, dueValue, applyDue,
  parseEstimate, formatEstimate, applyEstimate, metaChips,
  newCardYaml, swatchChoice, movedPastSlop, edgeScroll,
  blockerLinks, toggleBlocker, finishedColumns, isFinished, blockerChip,
  windowHooks, isElement,
  homeFolder, placeOf, cardPath, uniquePath, withDefaults, isExpired, dateStamp, stampArchived,
  archiveFoldersToHide, addFilters, removeFilters, archivedList,
  nameIssues, fixName, cardParts, nameHint, nameChip,
  cardBarItems, dueQuickPicks,
  boardColumns, boardNameProblem, boardBaseText, DEFAULT_COLUMNS,
  historyStamp, createdStamp, parseHistoryLine, lastHistoryStatus, historyAfterMove, historyRows, formatSpan,
  parseRepeat, formatRepeat, repeatLabel, scheduledDay, nextScheduledDay, repeatDue,
  repeatCopyName, repeatCopyYaml, duplicateCopies, parseHabitList,
  archiveSnapshot, restoreSnapshot, cardAgeDays, archiveStreak,
};
