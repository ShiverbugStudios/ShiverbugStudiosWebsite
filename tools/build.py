"""Builds the website.

    python tools/build.py            writes every page
    python tools/build.py --serve    writes them, then shows the site at http://localhost:5173

Pages are src/pages/*.html: a few "key: value" lines, a blank line, then the page. Anything in {{ double braces }} is
Python, run here with the pieces from tools/parts.py. Facts come from data/*.json. Only the standard library is used.
The finished pages are committed, because GitHub Pages serves this repository as it stands.
"""
import base64
import hashlib
import html
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import parts  # noqa: E402

SITE = parts.SITE
URL = SITE["url"]


def squeeze_css(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"\s+", " ", css)
    css = re.sub(r"\s*([{};,>])\s*", r"\1", css)
    css = re.sub(r":\s+", ":", css)
    return css.replace(";}", "}").strip()


def rules(css):
    """The rules of a squeezed stylesheet, one by one: (what stands before the brace, what is inside it)."""
    at = 0
    while at < len(css):
        end = css.index("{", at)
        deep, to = 1, end + 1
        while deep:
            deep += {"{": 1, "}": -1}.get(css[to], 0)
            to += 1
        yield css[at:end], css[end + 1:to - 1]
        at = to


def only_used(css, words):
    """The stylesheet without the rules that can't touch this page: those that need a class or an id that is nowhere in the page
    or the scripts. words: everything that is in either. A rule that might be needed is always kept."""
    out = []
    for head, inside in rules(css):
        if head.startswith(("@media", "@supports")):
            inside = only_used(inside, words)
            if inside:
                out.append(f"{head}{{{inside}}}")
        elif head.startswith("@"):
            out.append(f"{head}{{{inside}}}")
        else:
            some = [s for s in split_selectors(head) if set(re.findall(r"[.#]([\w-]+)", outside_brackets(s))) <= words]
            if some:
                out.append(f"{','.join(some)}{{{inside}}}")
    return "".join(out)


def split_selectors(head):
    """a,b:is(c,d) is two selectors, not three."""
    return re.split(r",(?![^(]*\))", head) if not re.search(r"\([^()]*\(", head) else [head]


def outside_brackets(selector):
    """What :is(), :not() and the like hold is left out, because none of it has to be there."""
    while (new := re.sub(r"\([^()]*\)", "", selector)) != selector:
        selector = new
    return re.sub(r"\[[^\]]*\]", "", selector)


def stylesheet():
    return squeeze_css("\n".join(p.read_text(encoding="utf-8") for p in sorted((ROOT / "src/css").glob("*.css"))))


def squeeze_js(js):
    """Takes out comments and indentation, nothing cleverer: the scripts stay readable in the browser."""
    js = re.sub(r"/\*.*?\*/", "", js, flags=re.S)
    lines = (re.sub(r"^//.*", "", line.strip()) for line in js.splitlines())
    return "\n".join(line for line in lines if line) + "\n"


def scripts():
    """src/js to assets/js. A script that loads another names it with its mark, so an old copy is never used by mistake."""
    done = {}
    waiting = {p.name: squeeze_js(p.read_text(encoding="utf-8")) for p in sorted((ROOT / "src/js").glob("*.js")) if p.name not in ("early.js", "sw.js")}
    (ROOT / "assets/js").mkdir(parents=True, exist_ok=True)
    while waiting:
        for name, js in sorted(waiting.items()):
            wants = re.findall(r"""['"]\./([\w-]+\.js)['"]""", js)
            if all(w in done for w in wants):
                js = re.sub(r"""(['"])\./([\w-]+\.js)['"]""", lambda m: f"{m[1]}./{m[2]}?v={done[m[2]]}{m[1]}", js)
                data = js.encode("utf-8")
                done[name] = hashlib.sha256(data).hexdigest()[:8]
                path = ROOT / "assets/js" / name
                if not path.exists() or path.read_bytes() != data:
                    path.write_bytes(data)
                del waiting[name]
                break
        else:
            raise SystemExit(f"These scripts load each other in a circle: {', '.join(waiting)}")
    for path in (ROOT / "assets/js").glob("*.js"):
        if path.name not in done:
            path.unlink()


# The scripts that only some pages load, and what a page has when it loads them (src/js/site.js).
ONLY_WITH = {"viewer": "data-view=", "forms": "data-write", "meet": 'class="meet"', "words": 'class="meet"'}
SCRIPTED = {p.stem: set(re.findall(r"[\w-]+", " ".join(re.findall(r"'[^'\n]*'|\"[^\"\n]*\"|`[^`]*`", squeeze_js(p.read_text(encoding="utf-8"))))))
            for p in sorted((ROOT / "src/js").glob("*.js"))}


def names_in(page):
    """Every class and id a page can have: those written in it, and every word its scripts have in quotes."""
    names = set()
    for words in re.findall(r"""\b(?:class|id)=(?:"([^"]*)"|([\w-]+))""", page):
        names.update(" ".join(words).split())
    for script, words in SCRIPTED.items():
        if ONLY_WITH.get(script, "") in page:
            names |= words
    return names


EARLY = squeeze_js((ROOT / "src/js/early.js").read_text(encoding="utf-8")).strip()
# Every script the live pair on a first screen loads, in the order they are asked for.
SCENE = ("meet", "live", "stage", "words", "acts", "rig", "paint", "water")
# When someone is about to press a link, the page behind it is fetched and drawn out of sight, so that it is there at once.
# src/js/site.js holds back whatever should wait until it is seen.
OURS = '{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/assets/*"}}]}'
AHEAD = f'{{"prerender":[{{"where":{OURS},"eagerness":"moderate"}}],"prefetch":[{{"where":{OURS},"eagerness":"moderate"}}]}}'
# The only two scripts written into the pages, named by what they contain so that no other can run.
MARKS = " ".join(f"'sha256-{base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()}'" for s in (EARLY, AHEAD))


def read_page(path):
    head, body = path.read_text(encoding="utf-8").split("\n\n", 1)
    meta = dict(line.split(": ", 1) for line in head.splitlines() if ": " in line)
    meta["slug"] = "" if path.stem == "index" else path.stem
    return meta, body


def fill(text, scope, where):
    """Runs what is in {{ }}. A piece may itself hold more braces, so it is filled until none are left."""
    def run(m):
        try:
            return str(eval(m.group(1).strip(), scope))  # noqa: S307
        except Exception as wrong:  # a slip in the page, so say which one and where
            raise SystemExit(f"{where}: {{{{ {m.group(1).strip()[:90]} }}}} doesn't work. {type(wrong).__name__}: {wrong}") from None
    for _ in range(4):
        new = re.sub(r"\{\{(.+?)\}\}", run, text, flags=re.S)
        if new == text:
            return new
        text = new
    raise SystemExit(f"{where}: braces never settled, because a piece is calling itself.")


def tidy(page):
    page = re.sub(r"[ \t]+\n", "\n", page)
    return re.sub(r"\n{2,}", "\n", page).strip() + "\n"


def top_colour(body):
    """What colour the page opens on, for the bar a phone draws above it."""
    words = re.search(r'<(?:section|article)[^>]* class="([^"]+)"|$', body)[1] or ""
    return next((c for name, c in parts.COLOURS.items() if name in words.split()), parts.COLOURS["sun"])


def wrap(meta, body, css):
    slug = meta["slug"]
    address = f"{URL}/{slug}" if slug else f"{URL}/"
    title = meta["title"] if meta.get("whole-title") else f"{meta['title']} | {SITE['name']}"
    card = f"{URL}/assets/cards/{meta.get('card', 'studio')}.jpg"
    hidden = meta.get("hidden") == "yes"
    d = html.escape(meta["description"], quote=True)
    # What only this page needs, fetched beside site.js instead of after it.
    more = "".join(f'<link rel="modulepreload" href="{parts.asset(f"js/{name}.js")}">\n' for name, mark in (("viewer", "data-view="), ("forms", "data-write")) if mark in body)
    rigs, sheet = parts.asset("heroes/heroes.bin"), parts.asset("heroes/heroes.webp")
    # A page that opens on the live pair names the scripts it will need, for early.js to fetch at once (unless movement is off).
    scene = ""
    if 'class="meet"' in body:
        scene = f' data-scene="{" ".join(parts.asset(f"js/{n}.js") for n in SCENE)}"'
    page = f"""<!doctype html>
<html lang="en-GB" class="{meta.get('class', '')}" data-rigs="{rigs}" data-sheet="{sheet}"{scene}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{html.escape(title)}</title>
<meta name="description" content="{d}">
{'<meta name="robots" content="noindex">' if hidden else f'<link rel="canonical" href="{address}">'}
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' {MARKS}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://formspree.io https://oliverneal04.goatcounter.com; form-action 'self' https://formspree.io https://buttondown.com; frame-src 'none'; base-uri 'none'; object-src 'none'">
<meta name="theme-color" content="{top_colour(body)}">
<meta property="og:type" content="{'profile' if meta['slug'].startswith('team/') else 'website'}">
<meta property="og:site_name" content="{SITE['name']}">
<meta property="og:title" content="{html.escape(meta['title'], quote=True)}">
<meta property="og:description" content="{d}">
<meta property="og:url" content="{address}">
<meta property="og:image" content="{card}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{html.escape(parts.CARDS.get(meta.get('card', 'studio'), ''), quote=True)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/icons/moth.svg" type="image/svg+xml">
<link rel="icon" href="/assets/icons/favicon-48.png" sizes="48x48">
<link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="{parts.asset('fonts/anybody.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{parts.asset('fonts/atkinson.woff2')}" as="font" type="font/woff2" crossorigin>
<script>{EARLY}</script>
<style></style>
{more}<script type="module" src="{parts.asset('js/site.js')}"></script>
</head>
<body class="{meta.get('colour', 'white')}">
<a class="skip" href="#main">Skip to the page</a>
{parts.top(slug)}
<main id="main" tabindex="-1">
{body}
</main>
{parts.foot(meta)}
<script type="speculationrules">{AHEAD}</script>
{parts.structured(meta, address)}
</body>
</html>
"""
    return page.replace("<style></style>", f"<style>{only_used(css, names_in(page))}</style>", 1)


def moved(to, title):
    return f"""<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>{title} | {SITE['name']}</title>
<meta http-equiv="refresh" content="0; url={to}">
<link rel="canonical" href="{URL}{to}">
</head>
<body><p>This page has moved to <a href="{to}">{URL.split('//')[1]}{to}</a>.</p></body>
</html>
"""


def build():
    scripts()
    css = stylesheet()
    css = re.sub(r"url\(/assets/([^)]+)\)", lambda m: f"url({parts.asset(m.group(1))})", css)
    out = {}
    listed = []
    for path in sorted((ROOT / "src/pages").glob("*.html")):
        meta, body = read_page(path)
        where = f"src/pages/{path.name}"
        meta["description"] = fill(meta["description"], vars(parts), where)
        page = wrap(meta, fill(body, {**vars(parts), "page": meta}, where), css)
        out[f"{path.stem}.html"] = tidy(page)
        if meta.get("hidden") != "yes":
            listed.append(meta["slug"])
    if (ROOT / "src/person.html").exists():
        for person in parts.PEOPLE.values():
            if not person.get("about"):
                continue
            meta, body = read_page(ROOT / "src/person.html")
            meta.update(parts.person_meta(person))
            page = wrap(meta, fill(body, {**vars(parts), "page": meta, "person": person}, f"src/person.html for {person['name']}"), css)
            out[f"team/{person['slug']}.html"] = tidy(page)
            listed.append(meta["slug"])
    for old, (to, title) in parts.MOVED.items():
        out[old] = moved(to, title)
    # Profiles once lived at team-member.html?p=<id>.
    where = json.dumps({p["id"]: slug for slug, p in parts.PEOPLE.items() if p.get("about")}, separators=(",", ":"))
    out["team-member.html"] = moved("/studio", "Studio").replace(
        '<meta http-equiv', f'<script>const who = {where}, p = new URLSearchParams(location.search).get("p"); if (Object.hasOwn(who, p)) location.replace("/team/" + who[p]);</script>\n<meta http-equiv')
    out["sitemap.xml"] = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(
        f"  <url><loc>{URL}/{slug}</loc></url>\n" for slug in sorted(listed)) + "</urlset>\n"
    out["robots.txt"] = f"User-agent: *\nAllow: /\n\nSitemap: {URL}/sitemap.xml\n"
    out["llms.txt"] = parts.llms()
    out["sw.js"] = squeeze_js((ROOT / "src/js/sw.js").read_text(encoding="utf-8"))
    out["site.webmanifest"] = json.dumps({
        "name": SITE["name"], "short_name": "Shiverbug", "start_url": "/", "display": "browser",
        "background_color": "#ffd02f", "theme_color": "#05cdf2",
        "icons": [{"src": f"/assets/icons/icon-{n}.png", "sizes": f"{n}x{n}", "type": "image/png"} for n in (192, 512)],
    }, indent=1) + "\n"
    changed = 0
    for name, text in out.items():
        path = ROOT / name
        path.parent.mkdir(parents=True, exist_ok=True)
        data = text.encode("utf-8")
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
            changed += 1
    # A page whose source has gone goes too.
    for path in [*ROOT.glob("*.html"), *(ROOT / "team").glob("*.html")]:
        if path.relative_to(ROOT).as_posix() not in out:
            path.unlink()
            changed += 1
    print(f"{len(out)} files, {changed} changed, {len(css) / 1024:.1f} KB of CSS, of which each page gets what it uses")


def server(port):
    """The finished site as GitHub Pages serves it: /studio is studio.html, and a wrong address gets the 404 page."""
    import functools
    import http.server
    import io

    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript",
                          ".avif": "image/avif", ".webp": "image/webp", ".woff2": "font/woff2", ".mp4": "video/mp4",
                          ".webmanifest": "application/manifest+json"}

        def translate_path(self, path):
            real = Path(super().translate_path(path))
            if not real.exists() and real.with_suffix(".html").exists():
                return str(real.with_suffix(".html"))
            return str(real)

        def send_head(self):
            """A browser asks for film in pieces, so that people can jump about in it."""
            piece = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            path = Path(self.translate_path(self.path))
            if not piece or not path.is_file() or int(piece[1]) >= path.stat().st_size:
                return super().send_head()
            size, start = path.stat().st_size, int(piece[1])
            end = min(int(piece[2] or size), size - 1)
            with path.open("rb") as file:
                file.seek(start)
                found = io.BytesIO(file.read(end - start + 1))
            self.send_response(206)
            self.send_header("Content-Type", self.guess_type(str(path)))
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.send_header("Content-Length", str(end - start + 1))
            self.end_headers()
            return found

        def send_error(self, code, *more):
            if code != 404:
                return super().send_error(code, *more)
            page = (ROOT / "404.html").read_bytes()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(page)

        def log_message(self, *args):
            pass

    class Site(http.server.ThreadingHTTPServer):
        request_queue_size = 128

        def handle_error(self, *who):
            if not isinstance(sys.exception(), ConnectionError):  # a browser leaving halfway through a film is no news
                super().handle_error(*who)

    return Site(("127.0.0.1", port), functools.partial(Handler, directory=str(ROOT)))


def serve():
    port = int(os.environ.get("PORT", 5173))
    print(f"http://localhost:{port}")
    server(port).serve_forever()


if __name__ == "__main__":
    build()
    if "--serve" in sys.argv:
        serve()
