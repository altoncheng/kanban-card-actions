"""Checks that relative Markdown links in a repo point at files that exist.

    python3 .cairn/check_links.py [root]

Looks at every *.md under root (default: the current folder), skipping .git, node_modules,
.build and other dependency folders. A link counts if it's [text](target) with a relative
target: web links, mail links and #anchors are skipped, as are links inside code spans
and fenced code blocks. Prints each broken link as file:line: target, exits 1 if any.
Projects carry a copy as .cairn/check_links.py, run by CI. Standard library only.
"""
import os
import re
import sys

SKIP_DIRS = {".git", "node_modules", ".build", ".venv", "venv", "dist", "build", ".worktrees", "__pycache__"}
LINK = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
FENCE = re.compile(r"^\s*(```|~~~)")
CODE_SPAN = re.compile(r"`[^`]*`")


def broken_links(root):
    out = []
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            if not name.endswith(".md"):
                continue
            path = os.path.join(folder, name)
            with open(path, encoding="utf-8", errors="replace") as fh:
                lines = fh.read().splitlines()
            fenced = False
            for n, line in enumerate(lines, 1):
                if FENCE.match(line):
                    fenced = not fenced
                    continue
                if fenced:
                    continue
                for m in LINK.finditer(CODE_SPAN.sub("", line)):
                    target = m.group(1)
                    if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I) or target.startswith("#"):
                        continue
                    if target.startswith("<") or "<" in target:
                        continue  # template placeholder
                    target = target.split("#", 1)[0]
                    if not target:
                        continue
                    dest = os.path.normpath(os.path.join(root if target.startswith("/") else folder,
                                                         target.lstrip("/")))
                    if not os.path.exists(dest):
                        out.append("%s:%d: %s" % (os.path.relpath(path, root), n, m.group(1)))
    return out


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    root = os.path.abspath(argv[0] if argv else ".")
    problems = broken_links(root)
    if problems:
        print("broken links:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1
    print("links: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
