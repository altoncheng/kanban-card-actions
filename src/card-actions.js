/* ---------- card actions ----------
 * Everything a card can do, once each, in menu order. plugin.js builds both ways in
 * from this list: the right-click menu and the commands (palette and hotkeys).
 *   run(plugin, file)     what it does
 *   menu: { title, icon } its menu item; title may be a function of (plugin, file)
 *   when(plugin, file, card)  the action makes sense only when true: gates menu and command
 *   show(plugin, file, card)  menu only: leave the item out when false, the command stays
 *   command: { id, name } its command; ids are permanent, users' hotkeys hang on them
 * Leave out `menu` or `command` for an action that has only one way in. */
const isArchived = (_plugin, _file, card) => card.status === ARCHIVE;
const isOnBoard = (_plugin, _file, card) => card.status !== ARCHIVE;

const CARD_ACTIONS = [
  { run: (p, f) => p.restore(f), when: isArchived,
    menu: { title: "Restore card", icon: "lucide-rotate-ccw" },
    command: { id: "restore-card", name: "Restore current card" } },
  { run: (p, f) => p.placeCard(f, "archive"),
    show: (p, f, card) => isArchived(p, f, card) && p.settings.deleteAfterDays && placeOf(f.path) === "keep",
    menu: { title: "Allow auto-delete", icon: "lucide-clock" } },
  { run: (p, f) => p.placeCard(f, "keep"),
    show: (p, f, card) => isArchived(p, f, card) && p.settings.deleteAfterDays && placeOf(f.path) !== "keep",
    menu: { title: "Keep (never auto-delete)", icon: "lucide-shield" } },
  { run: (p, f) => p.archive(f), when: isOnBoard,
    menu: { title: "Archive card", icon: "lucide-archive" },
    command: { id: "archive-card", name: "Archive current card" } },
  { run: (p, f) => p.chooseColumn(f),
    menu: { title: "Move to column…", icon: "lucide-stretch-horizontal" },
    command: { id: "move-card", name: "Move current card to column…" } },
  { run: (p, f) => p.chooseLabel(f),
    menu: { title: "Labels…", icon: "lucide-tag" },
    command: { id: "label-card", name: "Toggle a label on current card…" } },
  { run: (p, f) => p.setLabels(f, []), show: (_p, _f, card) => card.labels.length > 0,
    menu: { title: "Clear labels", icon: "lucide-eraser" } },
  // its command works without a card, so it's in plugin.js
  { run: (p, f) => new ManageLabelsModal(p, p.cardInfo(f)?.board ?? null).open(),
    menu: { title: "Manage labels…", icon: "lucide-palette" } },
  { run: (p, f) => p.choosePriority(f),
    menu: { title: "Priority…", icon: "lucide-flag" },
    command: { id: "priority-card", name: "Set priority of current card…" } },
  { run: (p, f) => p.chooseDue(f),
    menu: { title: "Set due date…", icon: "lucide-calendar-clock" },
    command: { id: "due-card", name: "Set due date of current card…" } },
  { run: (p, f) => p.chooseEstimate(f),
    menu: { title: "Set estimate…", icon: "lucide-timer" },
    command: { id: "estimate-card", name: "Set estimate of current card…" } },
  { run: (p, f) => p.chooseRepeat(f),
    menu: { title: (p, f) => (p.templateOf(f) ? "Change repeat…" : "Repeat…"), icon: "lucide-repeat" },
    command: { id: "repeat-card", name: "Repeat current card…" } },
  { run: (p, f) => new HistoryModal(p, f).open(),
    menu: { title: "History", icon: "lucide-history" },
    command: { id: "history-card", name: "Show history of current card" } },
  { run: (p, f) => p.chooseBlocker(f),
    menu: { title: "Blocked by…", icon: "lucide-link" },
    command: { id: "blockers-card", name: "Set blockers for current card…" } },
  { run: (p, f) => p.setBlockers(f, null),
    show: (p, f) => blockerLinks(p.app.metadataCache.getFileCache(f)?.frontmatter?.[BLOCKED_BY]).length > 0,
    menu: { title: "Clear blockers", icon: "lucide-unlink" } },
  { run: (p, f) => p.moveCard(f, "up"),
    command: { id: "move-card-up", name: "Move current card up" } },
  { run: (p, f) => p.moveCard(f, "down"),
    command: { id: "move-card-down", name: "Move current card down" } },
  { run: (p, f) => p.moveCard(f, "top"), show: isOnBoard,
    menu: { title: "Move to top", icon: "lucide-arrow-up-to-line" },
    command: { id: "move-card-top", name: "Move current card to top" } },
  { run: (p, f) => p.moveCard(f, "bottom"), show: isOnBoard,
    menu: { title: "Move to bottom", icon: "lucide-arrow-down-to-line" },
    command: { id: "move-card-bottom", name: "Move current card to bottom" } },
];

/** The plugin's card action methods, added to KanbanCardActions in plugin.js. */
class CardActionsMethods {
  /** Adds a card's items to a note's right-click menu; nothing for other notes. */
  addCardMenu(menu, file) {
    const card = this.cardInfo(file);
    if (!card) return;
    for (const { run, when, show, menu: entry } of CARD_ACTIONS) {
      if (!entry || (when && !when(this, file, card)) || (show && !show(this, file, card))) continue;
      const title = typeof entry.title === "function" ? entry.title(this, file) : entry.title;
      menu.addItem((item) => item.setSection("action").setTitle(title).setIcon(entry.icon).onClick(() => run(this, file)));
    }
  }

  /** One command per action, offered only while the open note is a card the action fits. */
  addCardCommands() {
    for (const { run, when, command } of CARD_ACTIONS) {
      if (!command) continue;
      this.addCommand({ ...command, checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const card = this.cardInfo(file);
        if (!card || (when && !when(this, file, card))) return false;
        if (!checking) run(this, file);
        return true;
      } });
    }
  }
}
