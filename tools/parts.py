"""The pieces the pages are made of. Each returns HTML. Facts and words come from data/*.json."""
import hashlib
import html
import json
import re
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote_plus

ROOT = Path(__file__).resolve().parent.parent


def load(name):
    try:
        return json.loads((ROOT / "data" / f"{name}.json").read_text(encoding="utf-8"))
    except json.JSONDecodeError as wrong:
        raise SystemExit(f"data/{name}.json, line {wrong.lineno}: {wrong.msg}") from None


def needs(name, rows, *fields):
    """Stops with a plain message when an entry is missing something every entry must have."""
    for row in rows:
        for gone in (f for f in fields if f not in row):
            raise SystemExit(f'data/{name}.json: "{row.get("name") or row.get("title") or "an entry"}" has no "{gone}"')


def lists(name, rows, *fields):
    """Stops when a list was typed as plain text: every letter would become a paragraph of its own."""
    for row in rows:
        for wrong in (f for f in fields if isinstance(row.get(f), str)):
            raise SystemExit(f'data/{name}.json: "{row.get("name") or row.get("title")}": {wrong} has to be a list, so put [ ] round it')


SITE, TEAM, WORK, NEWS = load("site"), load("team"), load("work"), load("news")
PRESS = load("press")
needs("team", TEAM["team"] + TEAM["talent"], "slug", "name")
needs("team", TEAM["talent"], "status")
needs("work", WORK["pieces"], "image", "by", "title", "alt")
needs("news", NEWS["posts"], "id", "title", "excerpt")
needs("news", [p for p in NEWS["posts"] if p.get("image")], "alt")
needs("team", [p for p in TEAM["team"] + TEAM["talent"] if p.get("about")], "id")
needs("work", [p for p in WORK["pieces"] if p.get("video")], "videoAlt")
lists("news", NEWS["posts"], "excerpt", "details", "people")
lists("team", TEAM["team"] + TEAM["talent"], "about", "socials")
for _post in NEWS["posts"]:
    if not str(_post["id"]).isdigit():
        raise SystemExit(f'data/news.json: "{_post["title"]}": id is only the number at the end of the post\'s address, not "{_post["id"]}"')
MEDIA, FILM, HEROES, ALT = load("media"), load("film"), load("heroes"), load("pictures")
CARDS = ALT["cards"]
PIECES = {p["image"]: p for p in WORK["pieces"]}
STREET, TOWN, POSTCODE = (SITE["address"][k] for k in ("street", "town", "postcode"))
ADDRESS = f"{STREET}, {TOWN} {POSTCODE}"
MAP = f"https://www.google.com/maps/search/?api=1&query={quote_plus(ADDRESS)}"

MENU = [("out-of-water", "Out of Water"), ("co-development", "Work with us"), ("studio", "Studio"),
        ("news", "News"), ("careers", "Careers"), ("contact", "Contact")]
SMALL_PAGES = [("press", "Press kit"), ("privacy", "Privacy"), ("accessibility", "Accessibility")]  # only at the foot of the page

# Addresses the old sites used, and where each goes now.
MOVED = {"games.html": ("/out-of-water", "Out of Water"), "co-dev.html": ("/co-development", "Work with us"),
         "join.html": ("/careers", "Careers"), "team/index.html": ("/studio", "Studio")}

# The same colours as the first lines of src/css/1-base.css.
COLOURS = {"sea": "#05cdf2", "sun": "#ffd02f", "coral": "#ff8a6b", "ink": "#072230", "paper": "#ffffff", "white": "#ffffff"}
SIDES = {"turtle": ("sea", "Team Turtle"), "seagull": ("sun", "Team Seagull"), "crab": ("coral", "Team Crab"), None: ("white", "")}


def e(text):
    return html.escape(str(text), quote=True)


def when(test, text):
    """The text if the test holds, and nothing if it doesn't."""
    return text if test else ""


@lru_cache(None)
def asset(path):
    """The address of a file, with a mark that changes when the file does. Browsers keep the files marked v for the next visit
    (src/js/sw.js), and leave those too big for that alone."""
    if not (ROOT / "assets" / path).is_file():
        raise SystemExit(f"assets/{path} isn't there")
    data = (ROOT / "assets" / path).read_bytes()
    return f"/assets/{path}?{'v' if len(data) < 6e6 else 'big'}={hashlib.sha256(data).hexdigest()[:8]}"


# ---------------------------------------------------------------------------------------------------- people

def job(p):
    """What someone does here, or did. A founder is always a founder."""
    jobs = p.get("role", "").split(" · ") if p.get("role") else []
    if p["where"] == "former":
        kept, gone = [j for j in jobs if j == "Co-Founder"], [j for j in jobs if j != "Co-Founder"]
        jobs = kept + [("former " if kept else "Former ") + " and ".join(gone)] * bool(gone)
    return ", ".join(jobs)


PEOPLE = {}
for _where, _list in (("team", TEAM["team"]), ("pool", TEAM["talent"])):
    for _p in _list:
        _p["where"] = _where if _where == "team" else _p["status"]
        if _p["where"] not in ("team", "active", "former"):
            raise SystemExit(f'data/team.json: {_p["name"]} has the status "{_p["where"]}", and it has to be active or former')
        if _p.get("favourite") not in SIDES:
            raise SystemExit(f'data/team.json: {_p["name"]} has the favourite "{_p["favourite"]}", and it has to be turtle, seagull or crab')
        _p["job"] = job(_p)
        _p["side"] = _p.get("favourite")
        PEOPLE[_p["slug"]] = _p
for _file, _slug in [("work", p["by"]) for p in WORK["pieces"]] + [("news", s) for p in NEWS["posts"] for s in p.get("people", [])]:
    if _slug not in PEOPLE and _slug != "team":
        raise SystemExit(f'data/{_file}.json names "{_slug}", and nobody in data/team.json has that slug')


def person_link(slug):
    p = PEOPLE[slug]
    return f'<a href="/team/{slug}">{e(p["name"])}</a>' if p.get("about") else e(p["name"])


def and_list(items):
    items = list(items)
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def group(name):
    """team, pool, interns (everyone who started as one), or the team who back a hero: turtle, seagull. Those with a photo come first."""
    tests = {"team": lambda p: p["where"] == "team", "pool": lambda p: p["where"] == "active", "interns": lambda p: p.get("intern"),
             "team interns": lambda p: p.get("intern") and p["where"] == "team", "pool interns": lambda p: p.get("intern") and p["where"] == "active"}
    test = tests.get(name) or (lambda p: p["where"] == "team" and p["side"] == name)
    return sorted((p for p in PEOPLE.values() if test(p)), key=lambda p: not p.get("photo"))


def interns_now():
    stayed, rest = [p["name"].split()[0] for p in group("team interns")], [p["where"] for p in group("interns") if p["where"] != "team"]
    pool = "others are" if "former" in rest else "the others are"
    return f"{and_list(stayed)} {'is' if len(stayed) == 1 else 'are'} on the team now, and {pool} in our talent pool."


def alumni():
    """Everyone marked former in team.json. A founder gets a sentence of their own, so nobody else seems to have been one."""
    founders = [p for p in PEOPLE.values() if p.get("founder")]
    gone = [p for p in PEOPLE.values() if p["where"] == "former"]
    said = [f'{person_link(p["slug"])} founded the studio with {and_list(q["name"].split()[0] for q in founders if q is not p)}.' for p in gone if p in founders]
    rest = [person_link(p["slug"]) for p in gone if p not in founders]
    if rest:
        said.append(f'{and_list(rest)} {"was" if len(rest) == 1 else "were"} on the team{when(said, " too")}.')
    return " ".join(said)


# ---------------------------------------------------------------------------------------------------- pictures

def media(name):
    """What tools/media.py made of a picture: its sizes, its widths and the colour that holds its place."""
    if name not in MEDIA:
        raise SystemExit(f'There is no picture called "{name}". Put it in source/{name.rpartition("/")[0]}, then run tools/media.py')
    return MEDIA[name]


def every_width(name):
    return ", ".join(f'{asset(f"pics/{name}-{w}.avif")} {w}w' for w in sorted(set(media(name)["widths"])))


def pic(name, sizes="100vw", alt=None, cls="", at="", first=False, style="", phone=""):
    """A picture at every width it was made in. first: on screen as the page opens, so it is fetched at once.
    phone: another picture, of another shape, to show on a phone instead."""
    m = media(name)
    if alt is None:
        said = ALT.get(name) or PIECES.get(name.removeprefix("work/"), {}).get("alt")
        if said is None:
            raise SystemExit(f'data/pictures.json: "{name}" needs words for people who can\'t see it')
        alt = said
    css = f"--hold:{m['hold']};" + when(at, f"--at:{at};") + style
    srcset = every_width(name)
    load_ = 'fetchpriority="high"' if first else 'loading="lazy" decoding="async"'
    small = f'<source media="(max-width:45em)" type="image/avif" srcset="{every_width(phone)}" sizes="{sizes}">' if phone else ""
    return (f'<picture class="{f"pic {cls}".strip()}" style="{css}">{small}'
            f'<source type="image/avif" srcset="{srcset}" sizes="{sizes}">'
            f'<img src="{asset(f"pics/{name}-{m["webp"]}.webp")}" width="{m["w"]}" height="{m["h"]}" alt="{e(alt)}" {load_}>'
            f'</picture>')


def roomy(slug):
    """The picture for somewhere big: with more of the place round them, if there is one."""
    return f"people/{slug}-page" if f"people/{slug}-page" in MEDIA else f"people/{slug}"


def across(p):
    """Which side of their picture to keep where there isn't room for all of it: the side their face is on."""
    return f"{50 + round(p.get('lean', 0) * 200)}%"


def face(slug, sizes, cls, alt="", big=False, **more):
    """Someone's photo. Until there is one, a crab for Team Crab and their initial for everybody else."""
    p = PEOPLE[slug]
    if p.get("photo") and f"people/{slug}" in MEDIA:
        return pic(roomy(slug) if big else f"people/{slug}", sizes, alt=alt, cls=cls, **more)
    crab = p["side"] == "crab"
    look = pic("stickers/crab-grunt", sizes, alt="") if crab else f'<b aria-hidden="true">{e(p["name"][0])}</b>'
    return f'<span class="{cls} no-photo{" coral" if crab else ""}">{look}</span>'


def copies(name):
    return f'data-av1="{asset(f"film/{name}.av1.mp4")}" data-small="{asset(f"film/{name}-small.mp4")}"'


def film(name, sizes="100vw", alt=None, cls="", at="", first=False):
    """Silent film that loops. Its first frame stands in until it plays, and for good when movement is off."""
    f = FILM[name]
    css = f"--hold:{MEDIA[f'film/{name}']['hold']};--shape:{f['w']}/{f['h']}" + when(at, f";--at:{at}")
    return (f'<div class="{f"film {cls}".strip()}" data-film="{asset(f"film/{name}.mp4")}" {copies(name)} style="{css}">'
            f'{pic(f"film/{name}", sizes, alt, first=first, at=at, phone=f"film/{name}-phone" if f"film/{name}-phone" in MEDIA else "")}</div>')


def watch(kind=""):
    """The button to the minute of play, which nobody fetches until they ask for it. The still stands there while it loads.
    kind: "open" for one drawn as an outline."""
    whole, still = asset("press/film/out-of-water-minute-of-play.mp4"), asset(f"pics/film/halves-{media('film/halves')['webp']}.webp")
    return (f'<a class="{f"go watch {kind}".strip()}" href="{whole}" data-view="film" data-clip="{whole}" data-light="{asset("film/key.av1.mp4")}" '
            f'data-small="{asset("film/key-small.mp4")}" data-still="{still}" data-title="Finding the key to the cage" '
            f'data-by="Unbroken play, recorded on 18 December 2026. There\'s no sound." data-alt="{e(ALT["film/key"])}">'
            f'{ICONS["play"]}Watch a minute of play</a>')


def twin(name, a, b, label, slide=True, start=50):
    """One moment filmed from two seats, with the line between them to drag. a and b name the two views.
    start: how far across the line begins, out of 100."""
    where_from = FILM[name].get("at", ("", ""))
    views = "".join(f'<div class="twin-view twin-{k}">{pic(f"film/{name}-{k}", "(max-width:45em) 136vw, 100vw", at=at)}'
                    f'<canvas aria-hidden="true"></canvas></div>' for k, at in zip("ab", where_from))
    line = when(start != 50, f' style="--cut:{start / 100}"')
    said = "Half and half" if start == 50 else f"Mostly {e(a if start > 50 else b)}"
    return (f'<div class="twin{when(slide, " twin-slide")}" data-twin="{asset(f"film/{name}.mp4")}" {copies(name)} '
            f'data-a="{e(a)}" data-b="{e(b)}"{line}>{views}'
            f'<p class="twin-name twin-name-a tag">{e(a)}</p><p class="twin-name twin-name-b tag">{e(b)}</p>'
            f'<div class="twin-line"><button class="twin-grip" type="button" role="slider" aria-label="{e(label)}" '
            f'aria-valuemin="12" aria-valuemax="88" aria-valuenow="{start}" aria-valuetext="{said}">{ICONS["drag"]}</button></div></div>')


def hero_stills():
    """The heroes as pictures, for the first moment and for anyone without scripts or movement."""
    out, sizes = [], "(max-width:45em) 52vw, 34vw"
    for name in ("koopa", "kiko", "pair"):
        h, m = HEROES[name], MEDIA[f"heroes/{name}"]
        srcset = every_width(f"heroes/{name}")
        load_ = 'fetchpriority="high"'
        if name == "pair":  # the first thing seen by anyone who asked for less movement, and by nobody else until later
            load_ = 'loading="lazy"'
            out.append(f'<link rel="preload" as="image" type="image/avif" imagesrcset="{srcset}" imagesizes="{sizes}" '
                       f'media="(prefers-reduced-motion:reduce)">')
        out.append(f'<picture><source type="image/avif" srcset="{srcset}" sizes="{sizes}">'
                   f'<img class="meet-{name}" src="{asset(f"pics/heroes/{name}-{m["webp"]}.webp")}" width="{m["w"]}" height="{m["h"]}" '
                   f'alt="{e(ALT[f"heroes/{name}"])}" {load_} style="--w:{h["w"]};--l:{h["l"]};--t:{h["t"]}"></picture>')
    return "\n  ".join(out)


def floating(text, more=""):
    """A headline whose words can each move by themselves (src/js/words.js). It is read out whole."""
    words = " ".join(f"<span>{word}</span>" for word in text.split())
    return f'<h1 {more} aria-label="{text}"><span aria-hidden="true">{words}</span></h1>'


# ---------------------------------------------------------------------------------------------------- small pieces

ICONS = {
    "play": '<svg viewBox="0 0 24 24" width="1.125rem" height="1.125rem" aria-hidden="true"><path d="M5 2.5v19L22 12z" fill="currentColor"/></svg>',
    "drag": '<svg viewBox="0 0 24 24" width="1.5rem" height="1.5rem" aria-hidden="true"><path d="M9 5 2 12l7 7zM15 5l7 7-7 7z" fill="currentColor"/></svg>',
    "still": '<svg viewBox="0 0 24 24" width="1.375rem" height="1.375rem" aria-hidden="true"><path class="wait" d="M5 4h5v16H5zM14 4h5v16h-5z" fill="currentColor"/><path class="play" d="M6 3.5v17L21 12z" fill="currentColor"/></svg>',
}


def go(href, text, kind="", more=""):
    """A button that goes somewhere. kind: "open" for one drawn as an outline."""
    return f'<a class="{f"go {kind}".strip()}" href="{e(href)}"{when(more, f" {more}")}>{text}</a>'


def mail(text=None, subject=""):
    address = SITE["email"]
    q = f"?subject={subject.replace(' ', '%20')}" if subject else ""
    return f'<a href="mailto:{address}{q}">{text or address}</a>'


def out(url, text):
    return f'<a href="{e(url)}" rel="noopener">{text}</a>'


# ---------------------------------------------------------------------------------------------------- every page

def menu(slug, pages=MENU, spans=False):
    """The pages as list items, with the one we're on marked. Someone's own page counts as Studio."""
    here = "studio" if slug.startswith("team/") else slug
    for href, text in pages:
        inner = f"<span>{text}</span>" if spans else text
        yield f'<li><a href="/{href}"{when(href == here, " aria-current=page")}>{inner}</a></li>'


def top(slug):
    items = list(menu(slug))
    return f"""<header class="top" data-top>
<a class="top-logo" href="/"><img src="{asset('brand/lockup-ink.svg')}" width="158" height="52" alt="Shiverbug Studios, home"></a>
<nav aria-label="Main"><ul>{"".join(menu(slug, spans=True))}</ul></nav>
<div class="top-does"><button class="hush" type="button" aria-label="Pause movement" title="Pause movement">{ICONS["still"]}</button><a class="top-menu" href="#more">Menu</a></div>
</header>
<dialog class="menu" aria-label="Menu"><ul class="menu-sky">{"".join(items[:3])}</ul><ul class="menu-sea">{"".join(items[3:])}</ul><button class="menu-shut" type="button">Close</button></dialog>"""


def signup():
    return f"""<form class="ask-in" action="{SITE['forms']['newsletter']}" method="post" target="_blank" rel="noopener">
<label for="hear-email">Your email</label>
<div class="ask-row"><input id="hear-email" name="email" type="email" autocomplete="email" required placeholder="name@example.com"><button class="go" type="submit">Tell me</button></div>
</form>"""


# The pages for people who play games get the whole invitation. The two that end in a form of their own get none. Everywhere else it's one line.
WHOLE_INVITATION, NO_INVITATION = {"", "out-of-water", "studio", "news"}, {"co-development", "contact"}


def foot(meta):
    """The end of every page: the two of them asleep on the water, with the email sign-up, then everywhere else to go."""
    slug = meta["slug"]
    whole = slug in WHOLE_INVITATION
    h = HEROES["asleep"]
    # Never smaller than the first of these nor larger than the last (src/css/6-open.css).
    pair = pic("heroes/asleep", "clamp(208px,28vw,606px)" if whole else "clamp(127px,11vw,250px)" if slug in NO_INVITATION else "clamp(147px,17.1vw,382px)",
               cls="foot-pair", style=f"--w:{h['w']};--l:{h['l']};--t:{h['t']}")
    lead = when(whole, '\n<p class="lead">We\'ll email you when it does, and when there\'s news about the game.</p>')
    if slug in NO_INVITATION:
        sky = f'<div class="foot-sky foot-bare">{pair}</div>'
    else:
        sky = f"""<section class="foot-sky{when(not whole, " foot-line")} wide" id="hear" aria-labelledby="hear-title">
<div class="foot-ask">
<h2 id="hear-title">Hear when the Steam page opens</h2>{lead}
{signup()}
<p class="small">Buttondown sends the emails. It opens in a new tab and asks you to confirm, and you can leave from any of them. <a href="/privacy">Privacy</a>.</p>
</div>
{pair}
</section>"""
    socials = "".join(f'<li>{out(s["url"], e(s["label"]))}</li>' for s in SITE["socials"])
    return f"""<footer class="foot" id="more">
{sky}
<div class="foot-sea wide">
<div class="foot-lists">
<nav aria-label="Pages"><ul class="foot-big">{"".join(menu(slug))}</ul></nav>
<nav aria-label="Elsewhere"><ul>{socials}</ul></nav>
<nav aria-label="More"><ul><li>{out(SITE["discord"], "Join our Discord")}</li>{"".join(menu(slug, SMALL_PAGES))}</ul></nav>
<div><p><a class="foot-mail" href="mailto:{SITE['email']}">{SITE['email'].replace("@", "@<wbr>")}</a></p>
<p>{STREET},<br>{TOWN} {POSTCODE}, England</p></div>
</div>
<p class="small foot-law">© Shiverbug Studios Ltd, registered in England and Wales, company number {SITE['companyNumber']}.</p>
</div>
</footer>"""


# ---------------------------------------------------------------------------------------------------- the team

def one(slug, sizes, words, marks, style):
    """One person in their own leaning panel, their name on the colour of the hero they back."""
    p = PEOPLE[slug]
    colour, side = SIDES[p["side"]]
    first, _, last = p["name"].partition(" ")
    name = e(first) + when(last, f" <span class=sur>{e(last)}</span>")  # small phones show only the first
    job = ", ".join(filter(None, (p["job"], when(words, side))))
    line = when(words and p.get("tagline"), f' <span class="one-line">{e(p.get("tagline"))}</span>')
    look = face(slug, sizes, "one-face", style=when(p.get("lean"), f"--lean:{p.get('lean')}"))
    inner = f'{look}<span class="one-who"><b>{name}</b>{when(job, f" <span>{e(job)}</span>")}{line}</span>'
    inner = f'<a href="/team/{slug}">{inner}</a>' if p.get("about") else f"<div>{inner}</div>"
    return f'<li class="one {colour}{marks}" style="{style}">{inner}</li>'


def spots(n, most):
    """Shares people out over rows as evenly as they go, fuller rows last: 9 is 4 and 5, 10 on a small screen is 3, 3 and 4."""
    rows = -(-n // most)
    for r in range(rows):
        size = (n + r) // rows
        yield from ((size, i == 0, i == size - 1) for i in range(size))


def panels(name, words=False, faces=False):
    """A group side by side in leaning panels: up to five to a row, or four on a small screen. words: bigger, with each person's own line.
    faces: only the people with a photo, up to seven to a row, and a line under them for anyone still waiting for one."""
    people = [p["slug"] for p in group(name) if p.get("photo") or not faces]
    waiting = [e(p["name"]) for p in group(name) if faces and not p.get("photo")]
    also = f'<p class="wide crew-also">Also on the team: {and_list(waiting)}.</p>' if waiting else ""
    # How much of the window a photo takes up: on a phone, on a small screen and on a big one. One that leans is drawn wider (.one-face).
    room = (44, 40, 31) if words else (39, 39, 19.2) if faces else (32, 32, 29.5)
    cells = []
    for slug, (w, w1, w9), (s, s1, s9) in zip(people, spots(len(people), 7 if faces else 5), spots(len(people), 4)):
        ends = "".join(f" {mark}" for mark, on in (("w1", w1), ("w9", w9), ("s1", s1), ("s9", s9)) if on)
        phone, small, big = (f"{share * (1 + 2 * PEOPLE[slug].get('lean', 0)):.4g}vw" for share in room)
        cells.append(one(slug, f"(max-width:44.9375em) {phone}, (max-width:68.6875em) {small}, {big}", words, ends, f"--wide:{w};--small:{s}"))
    kind = " crew-big" if words else " crew-faces" if faces else ""
    return f'<ul class="crew lean{kind}">{"".join(cells)}</ul>{also}'


# ---------------------------------------------------------------------------------------------------- work

def made(p, own=False):
    """Who made a piece and what for. own: on their own page, which has said who already."""
    maker = "the team" if p["by"] == "team" else PEOPLE[p["by"]]["name"]
    line = [when(not own, f'{p.get("part", "")} by {maker}'.strip()), f'for {p["project"]}' if p.get("project") else "personal work", p.get("after")]
    line = ", ".join(filter(None, line))
    return e(line[0].upper() + line[1:])


def the_piece(name):
    if name not in PIECES:
        raise SystemExit(f'A page shows the piece "{name}", and nothing in data/work.json has that image')
    return PIECES[name]


def half(name):
    """How much of the window a piece takes up when two stand side by side. The frame is 16 by 9, so a wider picture is drawn wider than that."""
    m = media(name if "/" in name else f"work/{name}")
    return f"{45.2 * max(1, m['w'] / m['h'] * 9 / 16):.3g}vw"


def opens(name, group):
    """What a link needs so that a piece opens large."""
    p = the_piece(name)
    if p["by"] not in ("team", group) and PEOPLE[p["by"]]["where"] == "former":  # fine on their own page
        raise SystemExit(f'"{p["title"]}" is by {PEOPLE[p["by"]]["name"]}, who has left, so take "{name}" off src/pages/co-development.html')
    key = name if "/" in name else f"work/{name}"
    m = media(key)
    clip = f' data-clip="{asset("film/" + p["video"])}"' if p.get("video") else ""
    return (f'href="{asset(f"pics/{key}-{max(m["widths"])}.avif")}" data-plain="{asset(f"pics/{key}-{m["webp"]}.webp")}" data-view="{e(group)}" '
            f'data-title="{e(p["title"])}" data-by="{made(p)}" data-alt="{e(p["videoAlt"] if clip else p["alt"])}"{clip}')


def piece(name, sizes, group, cls="", own=False):
    """One piece of work: what it is and who made it. The work speaks for itself, so it gets no description."""
    p = the_piece(name)
    look = pic(name if "/" in name else f"work/{name}", sizes, alt=p["alt"])
    tag = when(p.get("video"), '<span class="tag piece-clip">Film</span>')
    return (f'<figure class="{f"piece {cls}".strip()}"><a class="piece-open" {opens(name, group)}>{look}{tag}</a>'
            f'<figcaption><b>{e(p["title"])}</b> <span>{made(p, own)}</span></figcaption></figure>')


def opening_piece(name, group, at):
    """A piece of work as the picture a page opens with, and who made it."""
    p = the_piece(name)
    look = pic(f"work/{name}", "(max-width:44.9375em) 100vw, (max-width:56.1875em) 150vw, 107vw", alt=p["alt"], at=at, first=True)
    return (f'<div class="opener-look"><a {opens(name, group)}>{look}</a></div>'
            f'<p class="tag opener-tag opener-tag-right">{e(p["title"])} by {e(PEOPLE[p["by"]]["name"])}</p>')


def pieces(names, group):
    """More of the same, smaller."""
    return "".join(piece(n, "(max-width:44.9375em) 45vw, 21.7vw", group, "piece-small") for n in names)


def people_row(slugs, roles=None):
    """Faces and names: the team first, then anyone from the talent pool under a label of their own. roles: what to say they do here."""
    for s in slugs:
        if PEOPLE[s]["where"] == "former":
            raise SystemExit(f'{PEOPLE[s]["name"]} has left, so take "{s}" off src/pages/co-development.html')

    def portfolio(p):
        """Only for someone with none of their work on the site."""
        if any(w["by"] == p["slug"] for w in WORK["pieces"]):
            return ""
        url = next((x["url"] for x in p.get("socials", []) if x["label"] in ("Portfolio", "ArtStation")), "")
        return when(url, f'<a class="faces-more" href="{e(url)}" rel="noopener" aria-label="Portfolio, {e(p["name"])}">Portfolio</a>')

    def row(some):
        cells = "".join(f'<li>{face(p["slug"], "(max-width:45em) 54px, clamp(72px,3.7vw,108px)", "face")}<div><b>{person_link(p["slug"])}</b>'
                        f'<span>{e((roles or {}).get(p["slug"], p["job"]))}</span>{portfolio(p)}</div></li>' for p in some)
        return f'<ul class="faces">{cells}</ul>'

    ours, pool = ([PEOPLE[s] for s in slugs if (PEOPLE[s]["where"] == "team") is t] for t in (True, False))
    return when(ours, row(ours)) + when(pool, f'<p class="faces-from">From our talent pool</p>{row(pool)}')


# ---------------------------------------------------------------------------------------------------- the studio so far

def history():
    """Year by year, from site.json, with the photographs of that year under it."""
    def told(x):
        text = e(x["text"])
        if x.get("link"):
            words, url = x["link"]
            if e(words) not in text:
                raise SystemExit(f'data/site.json: "{words}" isn\'t in the line for {x["label"]}')
            text = text.replace(e(words), out(url, e(words)), 1)
        return text

    def look(name, words, at):
        return (f'<li>{pic(name, "(max-width:44.9375em) 100vw, 66vw", at=at)}'
                f'<p class="lean-name"><span class="tag">{e(words)}</span></p></li>')

    said = []
    for year in sorted({x["when"][:4] for x in SITE["log"]}):
        months = "".join(f'<div><dt>{x["label"].split()[0]}</dt><dd>{told(x)}</dd></div>' for x in SITE["log"] if x["when"].startswith(year))
        looks = "".join(look(*photo) for photo in SITE["photos"][year])
        said.append(f'<div class="year wide"><h3>{year}</h3><dl>{months}</dl></div><ul class="lean duo">{looks}</ul>')
    return "".join(said)


def recognition():
    """What the studio has won, from site.json, each linked to whoever gave it when they have a page about it."""
    cells = "".join(f'<li><b>{out(r["url"], e(r["what"])) if r.get("url") else e(r["what"])}</b><span>{e(r["where"])}</span></li>'
                    for r in SITE["recognition"])
    return f'<ul class="won-list">{cells}</ul>'


# ---------------------------------------------------------------------------------------------------- news

def post_date(post):
    """LinkedIn keeps the time a post went up in the first bits of its number."""
    return datetime.fromtimestamp((int(post["id"]) >> 22) / 1000, tz=timezone.utc)


POSTS = sorted(NEWS["posts"], key=lambda p: int(p["id"]), reverse=True)


def day(d, year=True):
    return f"{d.day} {d:%B}" + (f" {d.year}" if year else "")


def post_link(post):
    return f"https://www.linkedin.com/feed/update/urn:li:activity:{post['id']}"


def tagged(post):
    return [s for s in post.get("people", []) if s in PEOPLE]


def news_latest(n=3, but=()):
    """The newest posts with something to look at: a photo, or the one person they're about. but: posts the page already tells."""
    out_ = []
    sizes = "(max-width:44.9375em) 100vw, 34.8vw"
    for p in POSTS:
        who = tagged(p)
        alone = who[0] if len(who) == 1 and PEOPLE[who[0]].get("photo") else None
        if p["id"] in but or not (p.get("image") or alone):
            continue
        d = post_date(p)
        look = pic(p["image"], sizes, alt="", cls="late-pic") if p.get("image") else face(alone, sizes, "late-pic", big=True, at="50% 36%")
        credit = f'<span class="small">{e(p["credit"])}</span>' if p.get("credit") else ""
        out_.append(f'<li><a href="/news#p{p["id"]}">{look}<time datetime="{d:%Y-%m-%d}">{day(d)}</time><h3>{post_title(p)}</h3>{credit}</a></li>')
        if len(out_) == n:
            break
    return f'<ul class="late">{"".join(out_)}</ul>'


def post_words(p):
    """What the post says, in its own words. A detail that starts with a number has dates in it, so its dash is said as "to"."""
    quote = "".join(f"<p>{e(x)}</p>" for x in p["excerpt"])
    facts = ", ".join(x.replace("-", " to ", 1) if re.match(r"^[0-9]", x) else x for x in p.get("details", []))
    return f'<blockquote cite="{post_link(p)}">{quote}</blockquote>{when(facts, f"<p>{e(facts)}.</p>")}<p>{out(post_link(p), "Read it on LinkedIn")}</p>'


def post_title(p):
    """Develop:Brighton is one very long word, so it may break after the colon, but only where it doesn't fit."""
    return re.sub(r"(\S+:)(\S+)", r'<span class="whole">\1<wbr>\2</span>', e(p["title"]))


def post_head(p):
    d = post_date(p)
    return f'<time datetime="{d:%Y-%m-%d}">{day(d)}</time><h2>{post_title(p)}</h2>'


def post_photo(p, first=False):
    credit = f'<p class="tag post-credit">{e(p["credit"])}</p>' if p.get("credit") else ""
    return pic(p["image"], "(max-width:44.9375em) 130vw, (max-width:74.9375em) 100vw, 60vw", alt=p["alt"], first=first, at=p.get("at", "")) + credit


def news_all():
    """The newest post opens the page if it has a photo. After it, a post with a photo gets a band and the rest are a line each."""
    out_, lines, colours, posts = [], [], iter("sea sun".split() * len(POSTS)), POSTS
    if posts[0].get("image"):
        p, posts = posts[0], posts[1:]
        out_.append(f'<section class="opener sun tall beside newest"><div class="opener-words wide"><h1>News</h1>'
                    f'<article class="post-first" id="p{p["id"]}">{post_head(p)}{post_words(p)}</article></div>'
                    f'<div class="opener-look">{post_photo(p, first=True)}</div></section>')
    else:
        out_.append('<section class="plain sun"><div class="wide"><h1>News</h1></div></section>')

    def flush():
        if lines:
            out_.append(f'<div class="wide posts">{"".join(lines)}</div>')
            lines.clear()
    for p in posts:
        if p.get("image"):
            flush()
            out_.append(f'<article class="won post-big {next(colours)}" id="p{p["id"]}">'
                        f'<div class="won-words wide">{post_head(p)}{post_words(p)}</div><div class="won-look">{post_photo(p)}</div></article>')
        else:
            lines.append(f'<article class="post" id="p{p["id"]}">{post_head(p)}<div class="post-text">{post_words(p)}</div></article>')
    flush()
    return "\n".join(out_)


# ---------------------------------------------------------------------------------------------------- the press kit

def weigh(name):
    n = PRESS[name]["bytes"] / 1e6
    return f"{n:.0f} MB" if n >= 10 else f"{n:.1f} MB" if n >= 1 else f"{n * 1000:.0f} KB"


def get(name, look, words, sizes="(max-width:44.9375em) 100vw, 46vw", cls=""):
    """Something to download: what it looks like, what it is, and how big."""
    p = PRESS[name]
    size = f'{p["w"]} by {p["h"]}, ' if "w" in p else ""
    kind = name.rsplit(".", 1)[1].upper().replace("JPG", "JPEG")
    return (f'<li class="{f"get {cls}".strip()}"><a href="{asset("press/" + name)}" download="{name.rsplit("/", 1)[-1]}">{look}'
            f'<b>{e(words)}</b><span>{kind}, {size}{weigh(name)}</span></a></li>')


def logo(name, colour, svg, png):
    """A logo on the colour it was made for, to take as a drawing that can be any size (SVG) or as a picture (PNG)."""
    w, h = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', (ROOT / "assets/brand" / svg).read_text(encoding="utf-8")).groups()
    links = " ".join(f'<a href="{asset("brand/" + f)}" download="{f.replace("-rgb", "")}" aria-label="{e(name)}, {kind}">{kind}</a>' for f, kind in ((svg, "SVG"), (png, "PNG")))
    return f'<li class="{colour}"><img src="{asset("brand/" + svg)}" width="{float(w):.0f}" height="{float(h):.0f}" alt="" loading="lazy"><p><b>{e(name)}</b> {links}</p></li>'


def get_pictures(names):
    return "".join(get(f"pictures/out-of-water-{n}.jpg", pic(f"play/{n}", "(max-width:44.9375em) 45vw, 29.4vw", alt=""), words) for n, words in names)


# ---------------------------------------------------------------------------------------------------- forms

def field(label, name, kind="text", need=True, hint="", more="", wide=False):
    """One box to fill in, with its label. need: it can't be left empty. hint: a line under the label."""
    tip = when(hint, f'<span class="hint" id="f-{name}-hint">{hint}</span>')
    says = when(need, " required") + when(hint, f' aria-describedby="f-{name}-hint"')
    if kind == "textarea":
        box = f'<textarea id="f-{name}" name="{name}" rows="6"{says} {more}></textarea>'
    else:
        box = f'<input id="f-{name}" name="{name}" type="{kind}"{says} {more}>'
    label += when(not need, ' <span class="hint">(if you like)</span>')
    return f'<p class="field{when(wide, " field-wide")}"><label for="f-{name}">{label}</label>{tip}{box}</p>'


ABOUT = ("Work for our studio", "Out of Water", "Publishing or funding", "Press", "Jobs and placements", "Something else")


def contact_form(kind="any"):
    """The one form, in two sizes: "any" for Contact, "job" for Work with us. It posts to Formspree, which emails the studio's inbox."""
    job = kind == "job"
    if job:
        about = '<input type="hidden" name="about" value="Co-development">'
        company = field("Studio or company", "company", need=False, more='autocomplete="organization"', wide=True)
        message = field("What do you need?", "message", "textarea", wide=True, hint="Rough is fine: what it is, what engine, and when you need it.")
        nda = ('<p class="field field-wide field-tick"><label><input type="checkbox" name="nda" value="Yes, sign an NDA first"> '
               '<span>Sign an NDA with us before we say more</span></label></p>')
    else:
        choices = "".join(f"<option>{x}</option>" for x in ABOUT)
        about = (f'<p class="field field-wide"><label for="f-about">What\'s it about?</label>'
                 f'<select id="f-about" name="about" required><option value="">Choose one</option>{choices}</select></p>')
        message = field("Your message", "message", "textarea", wide=True)
        company = nda = ""
    link = field("A link to look at", "link", need=False, hint=when(not job, "A portfolio, a reel or a page. The form can't take files."),
                 more='inputmode="url" autocomplete="url" spellcheck="false"', wide=True)
    return f"""<form class="write" action="{SITE['forms']['contact']}" method="post" data-write>
{about}
{field("Your name", "name", more='autocomplete="name"')}
{field("Your email", "email", "email", more='autocomplete="email"')}
{company}
{message}
{link}
{nda}
<p class="trap" aria-hidden="true"><label>Leave this empty <input name="_gotcha" tabindex="-1" autocomplete="off"></label></p>
<input type="hidden" name="_subject" value="{'Work with us: website brief' if job else 'Website message'}">
<div class="field-wide write-end"><button class="go" type="submit">Send</button><p class="small">Formspree passes your message to our inbox. We only use it to reply. <a href="/privacy">Privacy</a>.</p></div>
<p class="write-said field-wide" role="status" data-said></p>
</form>"""


# ---------------------------------------------------------------------------------------------------- one person

RUN_IT = ["lewis-mennim", "ryan-hughes", "oliver-neal"]  # whose pages come first when you go from one person to the next
ORDER = RUN_IT + [p["slug"] for where in ("team", "active", "former") for p in PEOPLE.values() if p["where"] == where and p["slug"] not in RUN_IT]
PAGED = [s for s in ORDER if PEOPLE[s].get("about")]
CARDS |= {f"team/{s}": ", ".join(filter(None, (PEOPLE[s]["name"], PEOPLE[s]["job"], "with the Shiverbug Studios logo."))) for s in PAGED}


def person_meta(p):
    """What a search result and a shared link say about someone. Where they stand with the studio is put right whatever their description says."""
    named = p["name"] + when(p["job"], f", {p['job']}")
    where = {"team": " at Shiverbug Studios", "active": " in the Shiverbug Studios talent pool", "former": ", formerly at Shiverbug Studios"}[p["where"]]
    said = p.get("metaDescription") or f"{named} at Shiverbug Studios. Shiverbug makes Out of Water, a co-op adventure for two, in Middlesbrough."
    if p["where"] != "former" or not re.search(r"\bformer", said, re.I):
        said = re.sub(r" (at Shiverbug Studios|in the Shiverbug Studios talent pool)", where, said, count=1)
    card = f"team/{p['slug']}"
    return {"slug": card, "title": named, "description": said.replace(" - ", ", ", 1), "colour": "white",
            "card": card if (ROOT / f"assets/cards/{card}.jpg").is_file() else "team"}


def person_look(p):
    """The photo at the top of someone's own page. It stands as wide as its shape asks for. On a phone, someone who was close to
    the camera is shown in their portrait instead."""
    sizes, alt = "(max-width:56.1875em) 100vw, 60vw", f'{p["name"]}.'
    m = MEDIA.get(roomy(p["slug"])) if p.get("photo") else None
    if not m:
        return f'<div class="opener-look">{face(p["slug"], sizes, "", alt=alt)}</div>'
    near = p.get("crop", [0, 0, 1])[2] > 0.6
    look = face(p["slug"], sizes, "", alt=alt, big=True, first=True, at=f"{across(p)} 22%", phone=f"people/{p['slug']}" if near else "")
    return f'<div class="opener-look" style="--shape:{round(m["w"] / m["h"], 3)}">{look}</div>'


def person_about(p):
    text = "".join(f"<p>{x}</p>" for x in p["about"])
    return re.sub(r"""href=['"]([\w-]+)\.html['"]""", r'href="/team/\1"', text)


def person_links(p):
    return "".join(f'<li>{out(s["url"], e(s["label"]))}</li>' for s in p.get("socials", []))


def person_where(p):
    """What someone is to the studio, in a line."""
    first = p["name"].split()[0]
    if p["where"] == "former":
        return f"{first} was one of the three founders and has since moved on." if p.get("founder") else f"{first} used to be on the team."
    if p["where"] == "active":
        return f"{first} started here as an intern and is now in our talent pool." if p.get("intern") else f"{first} is in our talent pool."
    return ""


def person_work(p):
    mine = [w for w in WORK["pieces"] if w["by"] == p["slug"]]
    if not mine:
        return ""
    lead = mine[:len(mine) % 2]  # with an odd number, the first has a row to itself
    cells = "".join([piece(w["image"], "(max-width:44.9375em) 100vw, 90vw", p["slug"], cls="piece-lead", own=True) for w in lead]
                    + [piece(w["image"], half(w["image"]), p["slug"], own=True) for w in mine[len(lead):]])
    return f'<section class="part wide" aria-labelledby="made"><h2 id="made">Made by {e(p["name"].split()[0])}</h2><div class="hung">{cells}</div></section>'


def person_next(p):
    """The people before and after them, round in a circle."""
    def cell(q, word):
        return (f'<a class="next-one {SIDES[q["side"]][0]}" href="/team/{q["slug"]}">{face(q["slug"], "(max-width:44.9375em) 50vw, 25vw", "next-face", big=True)}'
                f'<span><span>{word}</span><b>{e(q["name"])}</b></span></a>')
    i = PAGED.index(p["slug"])
    before, after = PEOPLE[PAGED[i - 1]], PEOPLE[PAGED[(i + 1) % len(PAGED)]]
    return f'<nav class="next lean" aria-label="More of the team">{cell(before, "Before")}{cell(after, "Next")}</nav>'


# ---------------------------------------------------------------------------------------------------- for machines

def structured(meta, address):
    """What the page is, for search engines. Everything here is also on the page in plain words."""
    url = SITE["url"]
    org = {"@type": "Organization", "@id": f"{url}/#studio", "name": SITE["name"], "legalName": SITE["legalName"], "url": f"{url}/",
           "logo": f"{url}/assets/icons/icon-512.png", "email": SITE["email"], "foundingDate": SITE["founded"],
           "address": {"@type": "PostalAddress", "streetAddress": STREET, "addressLocality": TOWN, "postalCode": POSTCODE, "addressCountry": "GB"},
           "sameAs": [s["url"] for s in SITE["socials"]] + [SITE["gameRepublic"]]}
    slug = meta["slug"]
    if meta.get("hidden") == "yes":
        return ""
    graph = []
    if slug == "":
        graph = [org, {"@type": "WebSite", "@id": f"{url}/#site", "url": f"{url}/", "name": SITE["name"], "publisher": {"@id": f"{url}/#studio"}}]
    else:
        trail = [("Home", f"{url}/")]
        if slug.startswith("team/"):
            trail.append(("Studio", f"{url}/studio"))
        trail.append((meta.get("short") or meta["title"].split(",")[0], address))
        graph.append({"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "name": n, "item": a} for i, (n, a) in enumerate(trail)]})
    if slug == "studio" or slug == "contact" or slug == "press":
        graph.append(org)
    if slug == "out-of-water":
        graph.append({"@type": "VideoGame", "name": "Out of Water", "url": address, "image": f"{url}/assets/cards/out-of-water.jpg",
                      "description": meta["description"], "genre": ["Platformer", "Co-op"], "gamePlatform": "PC",
                      "playMode": ["CoOp", "SinglePlayer"], "numberOfPlayers": {"@type": "QuantitativeValue", "minValue": 1, "maxValue": 2},
                      "author": {"@id": f"{url}/#studio"}, "creativeWorkStatus": "In development"})
        graph.append(org)
    if slug.startswith("team/"):
        p = PEOPLE[slug[5:]]
        who = {"@type": "Person", "name": p["name"], "url": address} | ({"jobTitle": p["job"]} if p["job"] and p["where"] != "former" else {})
        if p.get("photo") and f"people/{p['slug']}" in MEDIA:
            who["image"] = f"{url}/assets/pics/people/{p['slug']}-{MEDIA['people/' + p['slug']]['webp']}.webp"
        if p.get("socials"):
            who["sameAs"] = [s["url"] for s in p["socials"]]
        if p.get("knowsAbout"):
            who["knowsAbout"] = p["knowsAbout"]
        if p["where"] == "team":
            who["worksFor"] = {"@id": f"{url}/#studio", "@type": "Organization", "name": SITE["name"]}
        graph.append({"@type": "ProfilePage", "url": address, "mainEntity": who})
    return f'<script type="application/ld+json">{json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, separators=(",", ":"))}</script>'


def llms():
    g, url = SITE["game"], SITE["url"]
    who = lambda where: "\n".join(f"- {p['name']}{', ' + p['job'] if p['job'] else ''}" for p in PEOPLE.values() if p["where"] == where)  # noqa: E731
    return f"""# Shiverbug Studios

> An independent game studio in Middlesbrough, England, founded in {SITE['foundedText']}. It is making Out of Water, a split-screen co-op 3D platformer for one or two players, and takes on concept art, 3D art, level design and gameplay programming for other studios.

## Pages
- [Out of Water]({url}/out-of-water): the studio's first game. {g['genre']}. {g['players']} {g['platforms']}. {g['status']}. Release date and price: not announced.
- [Work with us]({url}/co-development): co-development in concept art, 3D art, and level design and code, with credited work
- [Studio]({url}/studio): the team, history and recognition
- [News]({url}/news)
- [Careers]({url}/careers): how to join
- [Press kit]({url}/press): fact sheet, screenshots, logos and film
- [Contact]({url}/contact): {SITE['email']}

## The team
{who("team")}

## Talent pool
{who("active")}

## Recognition
""" + "\n".join(f"- {r['what']}: {r['where']}" for r in SITE["recognition"]) + "\n"
