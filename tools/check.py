"""Checks the built site. Run it after tools/build.py. Only the standard library is used.

    python tools/check.py

It reads every page the way a browser or a screen reader would, and stops with a list if anything is wrong: links and
anchors that go nowhere, files that are missing, pictures without words, headings out of order, fields without labels,
scripts the page's own rules would block, dates that have run out, and team words that are not exactly as written.
"""
import base64
import hashlib
import html
import json
import re
import sys
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
PAGE_LIMIT = 130_000  # bytes of HTML, styles included
wrong = []


class Page(HTMLParser):
    def __init__(self, name, text):
        super().__init__(convert_charrefs=True)
        self.name, self.open = name, []
        self.ids, self.links, self.files, self.heads, self.labels, self.fields = [], [], [], [], set(), []
        self.meta, self.scripts, self.said, self.title, self.unnamed = {}, [], [], "", []
        self.taking = None
        self.feed(text)

    def bad(self, what):
        wrong.append(f"{self.name}: {what}")

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag not in VOID:
            self.open.append((tag, a, len(self.said)))
        if "id" in a:
            if a["id"] in self.ids:
                self.bad(f"two things are called #{a['id']}")
            self.ids.append(a["id"])
        if "data-until" in a and date.fromisoformat(a["datetime"]) < date.today():
            self.bad(f"it says something runs until {a['datetime']}, and that has passed: put the sentence right")
        if tag == "a":
            if not a.get("href"):
                self.bad("a link without an address")
            self.links.append(a.get("href", ""))
        for key in ("src", "href", "data-film", "data-twin", "data-av1", "data-small", "data-clip", "data-rigs", "data-sheet"):
            if key in a and tag != "a" or key == "data-clip" and key in a:
                self.files.append(a[key])
        if "srcset" in a:
            self.files += [x.split()[0] for x in a["srcset"].split(",")]
        if tag == "img":
            if "alt" not in a:
                self.bad(f"a picture without words: {a.get('src')}")
            if not (a.get("width") and a.get("height")):
                self.bad(f"a picture without its size: {a.get('src')}")
            self.said.append(a.get("alt") or "")
        if re.fullmatch(r"h[1-6]", tag):
            self.heads.append(int(tag[1]))
        if tag == "meta":
            self.meta[a.get("name") or a.get("property") or a.get("http-equiv")] = a.get("content")
        if tag == "label":
            self.labels.add(a.get("for"))
        if tag in ("input", "textarea", "select") and a.get("type") != "hidden":
            inside = any(t == "label" for t, _, _ in self.open)
            self.fields.append((a.get("id"), inside, a.get("name")))
        if tag in ("title", "script", "style"):
            self.taking = [tag, a, ""]

    def handle_endtag(self, tag):
        if self.taking and tag == self.taking[0]:
            if tag == "title":
                self.title = self.taking[2]
            if tag == "script":
                self.scripts.append((self.taking[1], self.taking[2]))
            self.taking = None
        while self.open:
            t, a, at = self.open.pop()
            if t in ("a", "button") and not "".join(self.said[at:]).strip() and not a.get("aria-label") and a.get("aria-hidden") != "true":
                self.bad(f"a {'link' if t == 'a' else 'button'} with no words: {a.get('href') or a.get('class')}")
            if t == tag:
                return
        self.bad(f"</{tag}> closes nothing")

    def handle_data(self, data):
        if self.taking:
            self.taking[2] += data
        else:
            self.said.append(data)

    @property
    def text(self):
        return re.sub(r"\s+", " ", " ".join(self.said))


def file_for(address):
    """Where GitHub Pages would find it."""
    path = unquote(urlsplit(address).path).lstrip("/")
    if path == "":
        return ROOT / "index.html"
    if path.endswith("/"):
        return ROOT / path / "index.html"
    here = ROOT / path
    return here if here.is_file() else here.with_name(here.name + ".html")


def words(markup):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", markup))).strip()


def main():
    built = {p.relative_to(ROOT).as_posix(): p.read_text(encoding="utf-8") for p in [*ROOT.glob("*.html"), *(ROOT / "team").glob("*.html")]}
    moved = {n for n, t in built.items() if 'http-equiv="refresh"' in t}
    pages = {n: Page(n, t) for n, t in built.items() if n not in moved}
    team = json.loads((ROOT / "data/team.json").read_text(encoding="utf-8"))
    titles, blurbs = {}, {}

    for name, page in pages.items():
        raw = built[name]
        hidden = page.meta.get("robots") == "noindex"
        if len(raw.encode()) > PAGE_LIMIT:
            page.bad(f"{len(raw.encode()) / 1000:.0f} KB of HTML, more than {PAGE_LIMIT // 1000}")
        if "{{" in raw or "}}" in re.sub(r"<(script|style).*?</\1>", "", raw, flags=re.S):
            page.bad("braces were left in the page")
        if page.heads.count(1) != 1:
            page.bad(f"{page.heads.count(1)} main headings")
        for a, b in zip(page.heads, page.heads[1:]):
            if b > a + 1:
                page.bad(f"a level {b} heading straight after a level {a}")
        d = page.meta.get("description") or ""
        if not hidden and not 50 <= len(d) <= 175:
            page.bad(f"its description is {len(d)} letters long" + (", so write one of 50 to 175 as metaDescription in data/team.json" if name.startswith("team/") else ""))
        if len(page.title) > 70:
            page.bad(f"its title is {len(page.title)} letters long")
        for book, value, what in ((titles, page.title, "title"), (blurbs, d, "description")):
            if value in book:
                page.bad(f"has the same {what} as {book[value]}")
            book[value] = name
        for field, inside, called in page.fields:
            if not inside and field not in page.labels:
                page.bad(f"a field without a label: {called}")
        for address in page.links:
            parts = urlsplit(address)
            if parts.scheme in ("http", "https"):
                if parts.scheme == "http":
                    page.bad(f"an insecure link: {address}")
                continue
            if parts.scheme:
                continue
            to = file_for(address) if parts.path else ROOT / name
            if not to.is_file():
                page.bad(f"a link to nothing: {address}")
            elif parts.fragment and to.suffix == ".html":
                other = pages.get(to.relative_to(ROOT).as_posix())
                if not other or parts.fragment not in other.ids:
                    page.bad(f"a link to a place that isn't there: {address}")
            if to.relative_to(ROOT).as_posix() in moved:
                page.bad(f"a link to an address that has moved: {address}")
        for address in page.files:
            if not urlsplit(address).scheme and not file_for(address).is_file():
                page.bad(f"a missing file: {address}")
        card = (page.meta.get("og:image") or "").split("shiverbugstudios.com/")[-1]
        if not (ROOT / card).is_file():
            page.bad(f"its share picture is missing: {card}")
        elif not page.meta.get("og:image:alt"):
            page.bad("its share picture has no words")
        rules = page.meta.get("Content-Security-Policy") or ""
        for attrs, code in page.scripts:
            if attrs.get("type") == "application/ld+json":
                json.loads(code)
            elif not attrs.get("src") and base64.b64encode(hashlib.sha256(code.encode()).digest()).decode() not in rules:
                page.bad("a script its own rules would block")
        if "\u2014" in page.text and not name.startswith("team/") and name != "news.html":
            page.bad("a long dash in our own words")

    for person in team["team"] + team["talent"]:
        name = f"team/{person['slug']}.html"
        if person.get("photo") and not (ROOT / f"assets/pics/people/{person['slug']}-480.webp").is_file() and not list((ROOT / "assets/pics/people").glob(f"{person['slug']}-*.webp")):
            wrong.append(f"data/team.json: {person['name']} has a photo that was never made: run tools/media.py")
        if not person.get("about"):
            if name in pages:
                wrong.append(f"{name}: a page for someone without a profile")
            continue
        said = pages[name].text if name in pages else ""
        for words_ in filter(None, [person.get("tagline"), *person["about"]]):
            if words(words_) not in re.sub(r"\s+([.,;:!?)])", r"\1", said) and words(words_) not in said:
                wrong.append(f"{name}: their words are not exactly as written: {words(words_)[:60]}")

    listed = re.findall(r"<loc>https://shiverbugstudios\.com/(.*?)</loc>", (ROOT / "sitemap.xml").read_text(encoding="utf-8"))
    for slug in listed:
        if not file_for("/" + slug).is_file():
            wrong.append(f"sitemap.xml: lists /{slug}, which isn't there")
    for name, page in pages.items():
        slug = "" if name == "index.html" else name.removesuffix(".html")
        if page.meta.get("robots") != "noindex" and slug not in listed:
            wrong.append(f"sitemap.xml: leaves out /{slug}")
    script = sum(p.stat().st_size for p in (ROOT / "assets/js").glob("*.js"))
    if script > 110_000:
        wrong.append(f"assets/js: {script / 1000:.0f} KB of script")

    if wrong:
        print("\n".join(wrong))
        sys.exit(f"{len(wrong)} thing{'s' * (len(wrong) > 1)} to fix")
    print(f"{len(pages)} pages and {len(moved)} old addresses, nothing wrong")


if __name__ == "__main__":
    main()
