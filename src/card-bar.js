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

/** The plugin's card bar methods, added to KanbanCardActions in plugin.js. */
class CardBarMethods {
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
}
