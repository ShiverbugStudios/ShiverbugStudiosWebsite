"""Makes the 1200x630 pictures shown when a page is shared: one for each main page and one for each person.

    python tools/cards.py

Draws them with the site's own fonts, colours and pictures in a browser, so they match. Needs Playwright (python -m pip
install playwright) and uses the Edge that comes with Windows. The words for people who can't see them are in
data/pictures.json, under cards.
"""
import mimetypes
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import parts  # noqa: E402

mimetypes.add_type("image/avif", ".avif")
mimetypes.add_type("font/woff2", ".woff2")

STYLE = """
@font-face{font-family:Anybody;src:url(/assets/fonts/anybody.woff2);font-weight:900;font-stretch:80% 115%}
@font-face{font-family:Atkinson;src:url(/assets/fonts/atkinson.woff2);font-weight:400 700}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;position:relative;color:#072230;font:700 34px/1.25 Atkinson}
h1{font:900 82px/.98 Anybody;font-stretch:104%;letter-spacing:-.022em;text-wrap:balance}
.sea{background:#05cdf2}.sun{background:#ffd02f}.coral{background:#ff8a6b}.white{background:#fff}
.words{position:absolute;left:60px;bottom:56px;width:590px;display:grid;gap:20px}
.logo{position:absolute;left:60px;top:48px;height:84px}
.look{position:absolute;inset:0 0 0 auto;width:660px;clip-path:polygon(0 0,100% 0,100% 100%,134px 100%)}
.look img{width:100%;height:100%;object-fit:cover}
.water{position:absolute;inset:384px 0 0;background:#05cdf2}
.pair{position:absolute;right:84px;width:376px}
"""
# How high the pair's picture goes, so that the water in it meets the water on the card.
PAIR = 384 + parts.HEROES["pair"]["t"] * 376 / parts.HEROES["pair"]["w"]


def split(colour, title, line, picture, at="50% 50%", size=82, logo="lockup-ink"):
    return (f'<body class="{colour}"><img class="logo" src="/assets/brand/{logo}.svg"><div class="look"><img src="/assets/pics/{picture}" style="object-position:{at}"></div>'
            f'<div class="words"><h1 style="font-size:{size}px">{title}</h1>{f"<p>{line}</p>" if line else ""}</div>')


def cards():
    yield "studio", ('<body class="sun"><div class="water"></div><img class="logo" src="/assets/brand/lockup-ink.svg">' + f'<img class="pair" style="top:{PAIR:.0f}px" src="/assets/pics/heroes/pair-1200.avif">'
                     '<div class="words" style="width:1080px;bottom:44px"><h1 style="font-size:84px">We make games that<br>bring you together</h1></div>')
    yield "out-of-water", ('<body class="sea"><div class="look" style="width:790px"><img src="/assets/pics/play/waterfall-1600.avif" style="object-position:46% 50%"></div>'
                           '<div class="words" style="width:440px;bottom:auto;top:150px;gap:26px"><img src="/assets/brand/out-of-water.svg" style="width:372px"><p style="width:390px">A co-op 3D platformer about a turtle, a seagull and a gang of pirate crabs.</p></div>')
    yield "work", split("sun", "Art, levels and code for your game", "", "work/3d-coral-quarters-1600.avif", "56% 50%", 70)
    yield "team", split("sea", "Made in<br>Middlesbrough", "", "photos/gamayo-team-2026-1200.avif", "50% 50%", 62)
    for slug in parts.PAGED:
        p, look = parts.PEOPLE[slug], parts.roomy(slug)
        m = parts.MEDIA.get(look)
        if not m or not p.get("photo"):
            continue  # until there's a photo, their page is shared with the team's picture
        longest = max(map(len, p["name"].replace("-", " ").split()))
        yield f"team/{slug}", split(parts.SIDES[p["side"]][0], parts.e(p["name"]), parts.e(p["job"]), f"{look}-{max(m['widths'])}.avif", f"{parts.across(p)} 24%", 92 if longest < 8 else 78)


def main():
    out = ROOT / "assets/cards"
    (out / "team").mkdir(parents=True, exist_ok=True)

    def serve(route):
        path = ROOT / route.request.url.split("card.local/")[1]
        route.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path.name)[0] or "application/octet-stream") if path.is_file() else route.fulfill(body="<!doctype html>", content_type="text/html")

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1200, "height": 630})
        page.route("http://card.local/**", serve)
        page.goto("http://card.local/")
        for name, body in cards():
            page.set_content(f"<!doctype html><style>{STYLE}</style>{body}", wait_until="load")
            page.evaluate("Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode())])")
            page.screenshot(path=out / f"{name}.jpg", type="jpeg", quality=88)
            print(f"{(out / f'{name}.jpg').stat().st_size / 1000:.0f} KB  {name}")
        browser.close()


if __name__ == "__main__":
    main()
