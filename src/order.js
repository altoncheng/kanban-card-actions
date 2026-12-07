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

/** The plugin's order methods, added to KanbanCardActions in plugin.js. */
class OrderMethods {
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
}
