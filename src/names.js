// Characters macOS or Linux accept in a file name but iOS or Windows do not.
// A synced card named with one of them can't be opened on those devices and can
// hang Obsidian there, so desktop renames such cards to lookalikes.
const UNSAFE = /[*?<>"|:\\]/g;
const LOOKALIKE = { "?": "？", "*": "＊", "<": "‹", ">": "›", '"': "'", "|": "｜", ":": "：", "\\": "-" };

// Longest card file name in bytes (the file system allows 255, and a "(2).md" must fit).
const MAX_NAME_BYTES = 240;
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
