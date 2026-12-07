/* ---------- declutter: Archive folders and auto-delete ----------
 * A card's home is the folder it lives in; archived cards can sit in
 * `<home>/Archive/`, and the protected archive is `<home>/Archive/Keep/`. */
const ARCHIVE_DIR = "Archive";
const KEEP_DIR = "Keep";
const ARCHIVED_ON = "archived_on";
const DELETE_CHOICES = [0, 7, 14, 30, 60, 90, 180, 365]; // 0 = off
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

/* ---------- undo archive, celebrations ---------- */
const UNDO_MS = 5000;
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

/** The plugin's archive methods, added to KanbanCardActions in plugin.js. */
class ArchiveMethods {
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
  /** "Archived" notice: icon, the card's name, an Undo button and a bar that runs
   * down over the UNDO_MS the notice stays up. */
  offerUndo(file, snap) {
    const frag = createFragment((f) => {
      const row = f.createDiv("kca-undo");
      setIcon(row.createSpan("kca-undo-icon"), "lucide-archive");
      const text = row.createDiv("kca-undo-text");
      text.createDiv({ cls: "kca-undo-label", text: "Archived" });
      text.createDiv({ cls: "kca-undo-name", text: file.basename, attr: { title: file.basename } });
      const btn = row.createEl("button", { cls: "kca-undo-btn", text: "Undo" });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        notice.hide();
        void this.undoArchive(file, snap);
      });
    });
    const notice = new Notice(frag, UNDO_MS);
    const el = notice.noticeEl;
    if (!el) return; // older Obsidian: the plain row still works, just without the bar
    el.addClass("kca-undo-notice");
    el.createDiv("kca-undo-timer").style.setProperty("--kca-undo-ms", `${UNDO_MS}ms`);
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
    if (!this.celebrationsOn(doc)) return;
    if (age != null && age >= this.settings.confettiDays) this.confetti(rect, doc);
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
}
