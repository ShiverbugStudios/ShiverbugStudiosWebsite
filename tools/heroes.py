"""Draws the still Koopa and Kiko that stand in for the live pair, and the ones in the press kit and at the foot of each page.

    python tools/heroes.py

They come out of the live scene itself (src/js/stage.js and paint.js), so the two always match. Run it after changing how the pair is
drawn or how they sit in the water, then media.py, press.py, cards.py and build.py. It writes source/heroes/*.webp, and
data/heroes.json says where each picture goes: its left, top, width and height in metres of the game's world, from the
point where the hero is and, for the pair, from the waterline. The three in the press kit are drawn again, bigger, into
source/press. Those need the heroes' colours at a bigger size, from the game: that file isn't in this repository, so without
it (its path is in WEB_SHEET) they stay as they are. Needs Pillow, NumPy and Playwright, and uses the Edge that
comes with Windows.
"""
import base64
import functools
import http.server
import io
import json
import os
import re
import threading
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHEET = Path(os.environ.get("WEB_SHEET", "C:/Users/olive/oow-saved/WebsiteRebuild/toy/heroes-large.webp"))
SHARP = 2  # the most dots the scene will draw for each pixel of the page
STYLES = (ROOT / "src/css/1-base.css").read_text(encoding="utf-8")
SKY, SEA = (re.search(rf"--{name}:(#\w{{6}})", STYLES)[1] for name in ("sky", "sea"))
# How big a metre is, the size of the page it is drawn on, how far down that the water lies, and who is drawn.
FOR_PAGES = dict(metre=560, wide=1800, high=1500, line=0.62, kinds=("koopa", "kiko", "pair", "asleep", "cheer"))
FOR_PRESS = dict(metre=1200, wide=1650, high=1720, line=0.92, kinds=("koopa", "kiko", "cheer"))

PAGE = """<!doctype html><style>
@property --metre{{syntax:"<length>";inherits:true;initial-value:0px}}
body{{margin:0}}canvas{{display:block;width:{wide}px;height:{high}px;--metre:{metre}px;--water:{line};--sky:{sky};--sea:{sea};--meet:.5;--kx:.5;--ky:.3;--sx:.5;--sy:0}}
</style><canvas></canvas>"""

# Poses one of them, then draws it on black or on white. The two together give true see-through edges.
DRAW = """async ([kind, paper]) => {
  const { openStage } = await import('/src/js/stage.js');
  Object.assign(document.documentElement.dataset, { rigs: '/assets/heroes/heroes.bin', sheet: '/assets/heroes/heroes.webp' });
  const st = window.st ??= await openStage(document.querySelector('canvas'));
  const { koopa, kiko, paint } = st, { gl } = paint;
  if (!window.sea) { window.sea = gl.drawArrays.bind(gl); gl.drawArrays = (mode, from, n) => { if (n === 3) { gl.clearColor(...window.paper, 1); gl.clear(gl.COLOR_BUFFER_BIT); } else window.sea(mode, from, n); }; }
  window.paper = paper;
  if (window.kind !== kind) {
    window.kind = kind; delete st.level;
    const calm = () => { st.water.h.fill(0); st.water.v.fill(0); st.water.out.fill(0); st.dots = []; st.rings = []; st.look = null; st.zoom = 0; st.U = st.near; };
    // In a picture they look at whoever is looking at it, with their eyes open.
    calm(); for (const who of [koopa, kiko]) { Object.assign(who, { at: 'you', mind: 99, tilt: 0 }); Object.assign(who.a, { lookX: 0, lookY: 0, eyeX: 0, eyeY: 0, tilt: 0, blink: 99, shut: 0, squash: 1, dt: 0 }); }
    koopa.a.lids = kiko.a.lids = kind === 'asleep' ? 1 : 0.3;
    if (kind === 'koopa' || kind === 'kiko') {
      st.reset(); koopa.a.play('swim', { fade: 0, restart: true }); kiko.a.play('glide', { fade: 0, restart: true }); koopa.a.step(0); kiko.a.step(0); st.place(0);
    } else {
      st.together(); st.sleeping = false;
      if (kind === 'asleep') { st.sleeping = true; for (const who of [koopa, kiko]) { who.a.play('sleep', { fade: 0 }); who.a.step(2.85); } }
      if (kind === 'cheer') { koopa.yaw = 150; kiko.yaw = 150; Object.defineProperty(st, 'level', { get: () => 0, configurable: true }); st.squawk(); for (let i = 0; i < 18; i++) { koopa.a.step(1 / 60); kiko.a.step(1 / 60); } }
      koopa.sit = kind === 'asleep' ? 0.1 : koopa.sit; st.place(0);
      if (kind !== 'asleep') for (let i = 0; i < 90; i++) { st.gaze(koopa, 0.2, 1 / 60); st.gaze(kiko, 1.35, 1 / 60); }
      if (kind !== 'asleep') koopa.a.dt = kiko.a.dt = 1;
      calm(); koopa.y = st.rest(st.meetX); st.place(0); st.place(0);
    }
  }
  const alone = { koopa: 'kiko', kiko: 'koopa' }[kind]; const hero = paint.hero.bind(paint);
  if (alone) paint.hero = (stage, who) => { if (who !== alone) hero(stage, who); };
  paint.draw(st); if (alone) delete paint.hero;
  return st.canvas.toDataURL('image/png');
}"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webp": "image/webp"}

    def log_message(self, *args):
        pass


def cut_out(page, kind):
    """The hero on nothing, and the box they fill: left, top, right, bottom."""
    black, white = (np.asarray(Image.open(io.BytesIO(base64.b64decode(page.evaluate(DRAW, [kind, paper]).split(",")[1]))).convert("RGB"), np.float32)
                    for paper in ([0, 0, 0], [1, 1, 1]))
    solid = np.clip(1 - (white - black).mean(2) / 255, 0, 1)
    colour = np.where(solid[..., None] > 0.004, black / np.maximum(solid[..., None], 0.004), 0).clip(0, 255)
    image = Image.fromarray(np.dstack([colour, solid * 255]).astype(np.uint8), "RGBA")
    l, t, r, b = image.getchannel("A").point(lambda v: 255 if v > 3 else 0).getbbox()
    box = l - 4, t - 4, r + 4, b + 4
    return image.crop(box), box


def draw(browser, address, metre, wide, high, line, kinds, sheet=None):
    page = browser.new_page(viewport={"width": wide, "height": high}, device_scale_factor=SHARP)
    if sheet:
        page.route("**/heroes.webp", lambda route: route.fulfill(path=sheet))
    page.on("pageerror", lambda problem: print("problem:", problem))
    page.goto(f"{address}/README.md")
    page.set_content(PAGE.format(metre=metre, wide=wide, high=high, line=line, sky=SKY, sea=SEA))
    for kind in kinds:
        yield kind, *cut_out(page, kind)
    page.close()


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address, where = f"http://127.0.0.1:{server.server_port}", {}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", args=["--enable-unsafe-swiftshader"])
        for kind, image, (l, t, r, b) in draw(browser, address, **FOR_PAGES):
            image.save(ROOT / f"source/heroes/{kind}.webp", quality=95, alpha_quality=100, method=6)
            metre, wide = FOR_PAGES["metre"], FOR_PAGES["wide"]
            y = (FOR_PAGES["line"] * FOR_PAGES["high"] - (0.3 * metre if kind == "koopa" else 0)) * SHARP
            scale = metre * SHARP
            where[kind] = {"w": round((r - l) / scale, 4), "l": round((l - wide * SHARP / 2) / scale, 4), "t": round((t - y) / scale, 4), "h": round((b - t) / scale, 4)}
            print(kind, f"{r - l} by {b - t}", where[kind])
        if SHEET.exists():
            for kind, image, _ in draw(browser, address, **FOR_PRESS, sheet=SHEET):
                image.save(ROOT / f"source/press/{kind}.webp", quality=95, alpha_quality=100, method=6)
                print(f"{kind} for the press, {image.width} by {image.height}")
        else:
            print(f"{SHEET} isn't there, so the press kit's cut-outs stay as they are")
        browser.close()
    where.pop("cheer")
    (ROOT / "data/heroes.json").write_text(json.dumps(where, indent=1), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
