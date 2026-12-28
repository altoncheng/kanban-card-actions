/** A label's color after a swatch click: that color, or automatic (null) when it
 * was already the set color. */
const swatchChoice = (current, clicked) => (current === clicked ? null : clicked);

/** A card's labels with one renamed. A label the card already has under the new
 * name isn't doubled; the first spelling stays. */
const renameInList = (labels, from, to) => {
  const k = labelKey(from);
  return cleanLabels(toLabels(labels).map((l) => (labelKey(l) === k ? to : l)));
};

/** Labels in the order they're offered: starred ones first, in the order they were
 * starred, then the rest by how many cards have them (`used` has one entry per
 * use), ties A to Z. */
function rankLabels(starred, used) {
  const counts = new Map();
  for (const l of toLabels(used)) counts.set(labelKey(l), (counts.get(labelKey(l)) ?? 0) + 1);
  const byUse = cleanLabels(used).sort((a, b) => counts.get(labelKey(b)) - counts.get(labelKey(a)) || a.localeCompare(b));
  return cleanLabels([...toLabels(starred), ...byUse]);
}

/** A board's starred labels after a click on one's star. */
function toggleStar(starred, label) {
  const list = cleanLabels(starred);
  const rest = list.filter((l) => labelKey(l) !== labelKey(label));
  return rest.length < list.length ? rest : [...list, label];
}

/** Where a label is used: { cards, boards: Map(board -> count), repeats }. */
function labelUseSummary(uses, board) {
  const boards = new Map();
  let repeats = 0;
  for (const u of uses) {
    if (u.repeat) repeats++;
    else boards.set(u.board, (boards.get(u.board) ?? 0) + 1);
  }
  const cards = [...boards.values()].reduce((a, b) => a + b, 0);
  const here = board ? boards.get(board) ?? 0 : cards;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = [];
  if (board) {
    parts.push(`${plural(here, "card")} on this board`);
    if (cards - here) parts.push(`${plural(cards - here, "card")} on other boards`);
  } else parts.push(plural(cards, "card"));
  if (repeats) parts.push(plural(repeats, "repeat"));
  return { cards, boards, repeats, text: parts.join(", ") };
}

/** Rename a label: a name field, and where the change lands. */
class RenameLabelModal extends Modal {
  constructor(plugin, label, board, onDone) {
    super(plugin.app);
    Object.assign(this, { plugin, label, board, onDone });
  }
  onOpen() {
    this.titleEl.setText(`Rename "${this.label}"`);
    const el = this.contentEl;
    el.addClass("kca-form");
    const input = el.createEl("input", { type: "text", cls: "kca-rename-label", value: this.label });
    const hint = el.createDiv("kca-field-hint");
    const use = labelUseSummary(this.plugin.labelUses(this.label), this.board);
    const known = this.plugin.allLabels();
    // merging into another label takes that label's spelling
    const mergeTarget = (to) => known.find((l) => labelKey(l) === labelKey(to) && labelKey(l) !== labelKey(this.label));
    const paintHint = () => {
      const other = mergeTarget(input.value.trim());
      hint.setText(other ? `Merges into "${other}". Changes ${use.text}.` : `Changes ${use.text}.`);
    };
    input.addEventListener("input", paintHint);
    paintHint();
    const buttons = el.createDiv("kca-form-buttons");
    buttons.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    const save = async () => {
      const typed = input.value.trim();
      if (!typed) { hint.setText("Type a name."); return; }
      const to = mergeTarget(typed) ?? typed;
      if (to === this.label) { this.close(); return; }
      if (this.busy) return;
      this.busy = true;
      try {
        await this.plugin.renameLabel(this.label, to);
        this.onDone?.(this.label, to);
        this.close();
      } finally {
        this.busy = false;
      }
    };
    buttons.createEl("button", { text: "Rename", cls: "mod-cta" }).addEventListener("click", () => void save());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void save(); }
    });
    window.setTimeout(() => { input.focus(); input.select(); }, 0);
  }
  onClose() { this.contentEl.empty(); }
}

/** One row per label with the palette's swatches; a click sets or clears its color.
 * The star keeps a label on offer on this board even when no card has it.
 * The pencil renames the label on every card and repeat. */
class ManageLabelsModal extends Modal {
  constructor(plugin, board, extra, onChange, onRename) {
    super(plugin.app);
    this.plugin = plugin;
    this.board = board;
    this.extra = extra ?? [];
    this.onChange = onChange;
    this.onRename = onRename;
  }
  onOpen() {
    this.titleEl.setText("Manage labels");
    this.contentEl.addClass("kca-manage-labels");
    this.paint();
    // a rename lands note by note; repaint once the notes settle
    this.cacheRef = this.app.metadataCache.on("changed", () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.paint(), 200);
    });
  }
  paint() {
    const { contentEl, plugin } = this;
    contentEl.empty();
    if (this.board) contentEl.createDiv({ cls: "kca-field-hint", text: this.board });
    const labels = cleanLabels([...(this.board ? plugin.boardLabels(this.board) : plugin.allLabels()), ...this.extra]);
    if (!labels.length) contentEl.createEl("p", { text: "No labels yet. Add one to a card first." });
    for (const label of labels) {
      const row = contentEl.createDiv("kca-manage-row");
      if (this.board) this.addStar(row, label);
      const chip = row.createSpan({ cls: "kca-label-toggle is-active", text: label });
      chip.style.setProperty("--kca-c", plugin.labelColor(label));
      const rename = row.createEl("button", { cls: "kca-rename-btn clickable-icon", attr: { "aria-label": "Rename label" } });
      setIcon(rename, "lucide-pencil");
      rename.addEventListener("click", () => new RenameLabelModal(plugin, label, this.board, (from, to) => {
        this.extra = renameInList(this.extra, from, to);
        this.paint();
        this.onRename?.(from, to);
        this.onChange?.();
      }).open());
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
  addStar(row, label) {
    const { plugin, board } = this;
    const on = plugin.isStarred(board, label);
    const star = row.createEl("button", { cls: `kca-star-btn clickable-icon${on ? " is-active" : ""}`,
      attr: { "aria-label": on ? "Starred: always offered on this board" : "Always offer on this board", "aria-pressed": String(on) } });
    setIcon(star, "lucide-star");
    star.addEventListener("click", async () => {
      await plugin.toggleStarred(board, label);
      this.paint();
      this.onChange?.();
    });
  }
  onClose() {
    window.clearTimeout(this.timer);
    if (this.cacheRef) this.app.metadataCache.offref(this.cacheRef);
    this.contentEl.empty();
  }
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

/** The plugin's labels methods, added to KanbanCardActions in plugin.js. */
class LabelsMethods {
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

  /** Every card and repeat template that has a label: [{ file, board, repeat }]. */
  labelUses(label) {
    const k = labelKey(label);
    const out = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (!fm || !toLabels(fm[LABELS]).some((l) => labelKey(l) === k)) continue;
      if (typeof fm.board === "string" && fm.board) out.push({ file: f, board: fm.board, repeat: false });
      else if (typeof fm[REPEAT_BOARD] === "string" && fm[REPEAT_BOARD]) out.push({ file: f, board: fm[REPEAT_BOARD], repeat: true });
    }
    return out;
  }

  /** Rename a label on every card and repeat, and carry its color over. A note
   * that can't be written keeps the old name, and the old color stays for it. */
  async renameLabel(from, to) {
    const uses = this.labelUses(from);
    let failed = 0;
    for (const { file } of uses) {
      try {
        await this.app.fileManager.processFrontMatter(file, (fm) => {
          const next = renameInList(fm[LABELS], from, to);
          if (next.length) fm[LABELS] = next;
          else delete fm[LABELS];
        });
      } catch (e) {
        failed++;
        console.error("Kanban Card Actions: label rename failed", file.path, e);
      }
    }
    const colors = this.settings.labelColors;
    const oldKey = labelKey(from);
    const newKey = labelKey(to);
    if (oldKey !== newKey && colors[oldKey]) {
      colors[newKey] ??= colors[oldKey];
      if (!failed) delete colors[oldKey];
    }
    const starred = this.settings.starredLabels;
    for (const board of Object.keys(starred)) starred[board] = renameInList(starred[board], from, to);
    await this.saveData(this.settings);
    this.repaintAll();
    const done = uses.length - failed;
    new Notice(failed
      ? `Renamed "${from}" to "${to}" on ${done} of ${uses.length} notes. ${failed} couldn't be changed; see the console.`
      : `Renamed "${from}" to "${to}"${uses.length ? ` on ${uses.length} note${uses.length === 1 ? "" : "s"}` : ""}.`);
    return { done, failed };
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

  /** The labels on cards, one entry per use, optionally only one board's. */
  usedLabels(board) {
    return this.app.vault.getMarkdownFiles().flatMap((f) => {
      const card = this.cardInfo(f);
      return card && (!board || card.board === board) ? card.labels : [];
    });
  }

  /** Every label in the vault, used or starred, A to Z. */
  allLabels() {
    return cleanLabels([...this.usedLabels(), ...Object.values(this.settings.starredLabels).flat()])
      .sort((a, b) => a.localeCompare(b));
  }

  /** The labels a board offers: starred first, then the most used. */
  boardLabels(board) {
    return rankLabels(this.settings.starredLabels[board], this.usedLabels(board));
  }

  isStarred(board, label) {
    return toLabels(this.settings.starredLabels[board]).some((l) => labelKey(l) === labelKey(label));
  }

  async toggleStarred(board, label) {
    const next = toggleStar(this.settings.starredLabels[board], label);
    if (next.length) this.settings.starredLabels[board] = next;
    else delete this.settings.starredLabels[board];
    await this.saveData(this.settings);
  }

  chooseLabel(file) {
    const card = this.cardInfo(file);
    new LabelModal(this.app, this.boardLabels(card.board), card.labels, (label) => {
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
}
