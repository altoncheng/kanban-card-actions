# Recording the README demos

The GIFs in `docs/` are short clips of a demo board with made-up cards. No third-party tools: a small Swift program captures one window, and Python's Pillow builds the GIF.

1. Make a demo board with made-up cards only, and move its tab to its own window (**Move current tab to new window**) so nothing else shows. About 945 × 640 points fits the README.
2. Build the capture tool once: `swiftc -O scripts/demo/wincap.swift -o /tmp/wincap`.
3. Find the window's id with `/tmp/wincap list` (the demo window is the smaller one), then record while you act in that window:
   `mkdir frames && /tmp/wincap <window id> frames 14 12` (14 seconds at 12 frames a second). It captures only that window: no cursor, no other windows or overlays.
4. Build the GIF: `python3 scripts/demo/makegif.py frames docs/demo-<name>.gif 12 900`.
5. Check a few frames before committing: nothing from a real vault may appear.

Screen Recording permission is needed for whatever runs `wincap` (the terminal, for one).
