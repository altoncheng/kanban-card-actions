"""makegif.py <frames dir> <out.gif> <fps> [width] [trim_start_s] [trim_end_s]
Turns wincap frames into a README GIF: each frame gets its own palette, repeated
frames merge into one longer frame, and screen changes and the loop crossfade."""
import sys, glob
from PIL import Image, ImageChops
src, out, fps = sys.argv[1], sys.argv[2], float(sys.argv[3])
width = int(sys.argv[4]) if len(sys.argv) > 4 else 900
t0 = float(sys.argv[5]) if len(sys.argv) > 5 else 0
t1 = float(sys.argv[6]) if len(sys.argv) > 6 else 0
paths = sorted(glob.glob(f"{src}/frame_*.png"))
a = int(t0 * fps); b = len(paths) - int(t1 * fps)
paths = paths[a:b]
frames = []
for p in paths:
    im = Image.open(p).convert("RGB")
    h = round(im.height * width / im.width)
    frames.append(im.resize((width, h), Image.LANCZOS))
# a shared palette only to tell repeated frames apart (noise doesn't count)
step = max(1, len(frames) // 12)
sample = frames[::step]
strip = Image.new("RGB", (width, sample[0].height * len(sample)))
for i, f in enumerate(sample): strip.paste(f, (0, i * f.height))
pal = strip.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
ms = round(1000 / fps)
# merge repeated frames (compared after quantizing, so noise doesn't count)
rgb, durs = [], []
for f in frames:
    qf = f.quantize(palette=pal, dither=Image.Dither.NONE).convert("RGB")
    if rgb and ImageChops.difference(qf, rgb[-1][1]).getbbox() is None:
        durs[-1] += ms
    else:
        rgb.append((f, qf)); durs.append(ms)
durs[-1] += 1500  # rest on the last frame before looping
# crossfade a jump that follows a pause, and the loop back to the start
FADE = 3
out_frames, out_durs = [], []
def blend_in(prev, nxt, steps, each):
    for k in range(1, steps + 1):
        out_frames.append(Image.blend(prev, nxt, k / (steps + 1)))
        out_durs.append(each)
for i, (f, _) in enumerate(rgb):
    if i and durs[i - 1] >= 300 and out_durs[-1] > FADE * 40 + 100:
        out_durs[-1] -= FADE * 40
        blend_in(rgb[i - 1][0], f, FADE, 40)
    out_frames.append(f); out_durs.append(durs[i])
out_durs[-1] -= FADE * 50
blend_in(rgb[-1][0], rgb[0][0], FADE, 50)
# each frame gets its own 256-color palette: a shared one starves small bright areas
keep = [f.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for f in out_frames]
durs = out_durs
keep[0].save(out, save_all=True, append_images=keep[1:], duration=durs, loop=0, optimize=True, disposal=1)
import os
print(out, len(keep), "frames,", round(sum(durs)/1000,1), "s,", round(os.path.getsize(out)/1e6, 2), "MB")
