const DEFAULTS = { labelColors: {}, starredLabels: {}, touchHoldMs: DEFAULT_HOLD, finishedColumns: "Done",
  archiveFolder: true, deleteAfterDays: 0, deleteSince: null, hideArchive: false, hiddenFilters: [],
  cardBar: true, recordHistory: true, repeatCopies: true, celebrate: true, confettiDays: 90 };

/** Saved settings over the defaults, so a setting added later starts at its default. */
const withDefaults = (saved) => Object.assign({}, DEFAULTS, { labelColors: {}, starredLabels: {}, hiddenFilters: [] }, saved ?? {});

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
      .setDesc("A little confetti when you archive a card that's been on the board a long time. Skipped when your system's Reduce motion setting is on.")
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
