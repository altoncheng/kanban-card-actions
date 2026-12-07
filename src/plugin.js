/* ---------- the plugin ----------
 * Loading, menus, commands and the card buttons' wiring. Each feature's methods are
 * in its own file and joined onto this class below. */
class KanbanCardActions extends Plugin {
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
      doc.querySelectorAll(".kca-card-bar, .kca-confetti").forEach((el) => el.remove());
      doc.querySelectorAll(".kca-has-card-bar").forEach((el) => el.removeClass("kca-has-card-bar"));
    }
    this.hooks?.detachAll(); // observers and document listeners, in every window
  }

  /** The documents of every window the plugin is set up in (main and pop-outs). */
  documents() {
    const docs = this.hooks?.windows().map((w) => w.document) ?? [];
    return docs.length ? docs : [document];
  }
}

addMethods(KanbanCardActions, OrderMethods, BoardMethods, FieldsMethods, CardBarMethods, LabelsMethods, NewCardMethods, ArchiveMethods, HistoryMethods, RepeatsMethods);

module.exports = KanbanCardActions;

// Pure logic, exposed for the tests in tests/.
module.exports.helpers = {
  sortColumn, columnCards, moveTarget, slotAt, dropAfter, planMove,
  priorityColor, applyPriority,
  parseDue, countdown, dueValue, applyDue,
  parseEstimate, formatEstimate, applyEstimate, metaChips,
  newCardYaml, swatchChoice, renameInList, labelUseSummary, movedPastSlop, edgeScroll,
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
  archiveSnapshot, restoreSnapshot, cardAgeDays,
};
