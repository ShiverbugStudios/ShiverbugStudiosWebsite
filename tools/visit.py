"""Visits the built site in a hidden browser and uses it the way people do. Run it after changing src/js or src/css.

    python tools/visit.py                 everything, in about a minute
    python tools/visit.py first forms     only these: pages, first, foot, films, work, forms

It says "ok" or "WRONG" for each thing it tries, and ends in an error if anything was wrong. Nothing is really sent:
what the forms post is answered here. Needs Playwright, and uses the Edge that comes with Windows.
"""
import re
import sys
import threading

from playwright.sync_api import sync_playwright

from build import ROOT, server

DESK = {"viewport": {"width": 1440, "height": 900}}
PHONE = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True}
SIZES = [(320, 640), (390, 844), (844, 390), (820, 1180), (1440, 900)]
# What phones really show of a page, once the browser's own bars have taken their share.
WINDOWS = [(390, 664), (375, 629), (375, 553), (360, 640), (320, 568), (844, 340), (667, 331)]
GRAPHICS = ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"]
wrong = 0


def tell(what, good, more=""):
    global wrong
    wrong += not good
    print(f"{'ok   ' if good else 'WRONG'} {what}{f': {more}' if more and not good else ''}", flush=True)


class Visitor:
    """One visitor with their own window. They note every script error and every file that didn't arrive."""

    def __init__(self, browser, at, **kind):
        self.at, self.room = at, browser.new_context(**(kind or DESK))
        self.page, self.problems, self.fetched = self.room.new_page(), [], []
        self.page.on("pageerror", lambda e: self.problems.append(str(e)))
        self.page.on("response", lambda r: self.problems.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        self.page.on("request", lambda r: self.fetched.append(r.url))

    def go(self, path, wait=0):
        self.page.goto(f"{self.at}/{path}", wait_until="load")
        self.page.wait_for_timeout(wait)
        return self.page

    def sees(self, q):
        return self.page.locator(q).first.is_visible()

    def until(self, js):
        """Waits for something to become true, for up to eight seconds."""
        for _ in range(80):
            if self.page.evaluate(f"!!({js})"):
                return True
            self.page.wait_for_timeout(100)
        return False

    def done(self, part):
        tell(f"{part}: no script errors and nothing missing", not self.problems, "; ".join(self.problems[:3]))
        self.room.close()


def pages(browser, at):
    every = [re.sub(r"https?://[^/]+/?", "", u) for u in re.findall(r"<loc>(.+?)</loc>", (ROOT / "sitemap.xml").read_text("utf-8"))]
    for w, h in SIZES:
        who, bad = Visitor(browser, at, viewport={"width": w, "height": h}, is_mobile=w < 1000, reduced_motion="reduce"), []
        for path in every:
            wide = who.go(path).evaluate("document.documentElement.scrollWidth - innerWidth")
            if wide > 0:
                bad.append(f"/{path} is {wide} px too wide")
        tell(f"{len(every)} pages fit a screen {w} by {h}", not bad, "; ".join(bad))
        who.done(f"{w} by {h}")
    low = []
    for w, h in WINDOWS:
        who = Visitor(browser, at, viewport={"width": w, "height": h}, is_mobile=True, has_touch=True)
        for path in ("", "out-of-water", "co-development"):
            box = who.go(path).locator(":is(.meet, .opener) .go").first.bounding_box()
            if box["y"] + box["height"] > h:
                low.append(f"/{path} at {w} by {h}")
        who.room.close()
    tell("the first button is on the first screen on every phone", not low, "; ".join(low))


# Ten minutes of a visitor who can't sit still, stepped without drawing. Every third minute and a half they leave the pair alone.
RESTLESS = """async (who) => {
  const { openStage } = await import('/src/js/stage.js');
  let chance = who * 7919 + 13; // the same visitor does the same things every time
  Math.random = () => (chance = (chance * 48271) % 2147483647) / 2147483647;
  const st = await openStage(document.querySelector('.meet canvas'), {});
  let seed = who, next = 0, apart = 0, longest = 0, lost = '';
  const some = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < 240 && !lost; t += 1 / 60) {
    const alone = t % 60 > 35, kind = some(), x = some() * st.W, y = some() * st.H;
    if (!alone && t > next) {
      next = t + some() * 3;
      if (kind < .5) st.acts.point(x, y, some() < .8);
      else if (kind < .75) st.acts.press(x, y);
      else if (kind < .9) st.acts.notice(x, y, some() < .5);
      else st.acts.scroll(some() * 200 - 100);
    }
    st.step(1 / 60);
    apart = alone && st.mode === 'live' && !st.riding ? apart + 1 / 60 : 0;
    longest = Math.max(longest, apart);
    for (const who of [st.koopa, st.kiko]) if (!(who.x > -st.U && who.x < st.W + st.U && who.y > -st.U * 1.5 && who.y < st.H + st.U)) lost = `${who.state} at ${who.x}, ${who.y}`;
  }
  return lost || (longest > 20 ? `apart for ${longest.toFixed()} seconds` : '');
}"""


def first(browser, at):
    """The first screen of Home: left alone, with a mouse, by touch, and when it can't run."""
    now = "document.querySelector('.meet').dataset.now"
    who = Visitor(browser, at)
    page = who.go("")
    tell("the live pair arrives", who.until("document.querySelector('.meet.live')"))
    tell("they meet by themselves", who.until(f"{now} === 'together'"), page.evaluate(now))
    tell("and then find something to do", who.until(f"{now} === 'leap'"), page.evaluate(now))
    page.mouse.move(400, 240)
    page.mouse.move(420, 250)
    tell("Kiko flies to a pointer in the sky", who.until(f"{now} === 'apart'"), page.evaluate(now))
    tell("and goes back when it stays still", who.until(f"{now} === 'together'"), page.evaluate(now))
    page.mouse.click(700, 620)
    page.wait_for_timeout(350)
    tell("a press on the sea sends Koopa under", who.until(f"{now} === 'apart'"), page.evaluate(now))
    tell("the headline gives way as he passes", who.until("document.querySelector('h1 [style*=translate]')"))
    page.click(".hush")
    tell("Pause puts the still pair and the headline back", who.until("!document.querySelector('.meet.live') && !document.querySelector('h1 [style*=translate]')") and who.sees(".meet-pair"))
    page.click(".hush")
    tell("and Play brings them to life again", who.until("document.querySelector('.meet.live')"))
    page.evaluate("document.querySelector('.meet canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    tell("if the graphics card gives up, the still pair stands in", who.until("!document.querySelector('.meet.live')") and who.sees(".meet-pair"))
    who.done("first screen, desktop")

    who = Visitor(browser, at, **PHONE)
    page = who.go("")
    who.until("document.querySelector('.meet.live')")
    tell("they meet on a phone too", who.until(f"{now} === 'together'"), page.evaluate(now))
    page.touchscreen.tap(60, 330)
    tell("a tap on the sky sends Kiko", who.until(f"{now} === 'apart'"), page.evaluate(now))
    live = "document.querySelector('.meet.live')"
    page.set_viewport_size({"width": 844, "height": 340})
    turned = who.until(f"!{live}") and who.until(live)
    page.set_viewport_size(PHONE["viewport"])
    tell("turned on its side and back, they are still there", turned and who.until(f"!{live}") and who.until(live))
    page.tap(".top-menu")
    tell("the menu opens on a phone", who.sees("dialog.menu[open]"))
    page.locator("dialog.menu a", has_text="Studio").tap()
    page.wait_for_url("**/studio")
    tell("and its links go where they say", page.url.endswith("/studio"))
    who.done("first screen, phone")

    for name, kind in (("desktop", DESK), ("phone", PHONE)):
        who = Visitor(browser, at, **kind)
        who.room.route("**/meet.js*", lambda route: route.abort())  # the scene is stepped by hand here
        wrong_ = {n: said for n in range(1, 9) if (said := who.go("").evaluate(RESTLESS, n))}
        tell(f"however they are pestered they always come back together, {name}", not wrong_, wrong_)
        who.room.close()

    who = Visitor(browser, at, **DESK, java_script_enabled=False)
    who.go("")
    tell("without scripts they are already together", who.sees(".meet-pair"))
    who.done("no scripts")
    who = Visitor(browser, at, **DESK, reduced_motion="reduce")
    who.go("", 1500)
    moving = [u for u in who.fetched if re.search(r"\.(mp4|bin)\b|/(stage|rig|paint)\.js", u)]
    tell("less movement asked for: nothing that moves is fetched", who.sees(".meet-pair") and not moving, str(moving))
    who.done("less movement")


def foot(browser, at):
    """The pair at the end of every page."""
    now = "document.querySelector('.foot').dataset.now"
    for kind, path in ((DESK, "careers"), (PHONE, "contact")):
        who = Visitor(browser, at, **kind)
        page = who.go(path)
        tell(f"/{path}: nothing is fetched for them until someone is near", not any(".bin" in url for url in who.fetched))
        page.evaluate("document.querySelector('.foot-pair').scrollIntoView({ block: 'center', behavior: 'instant' })")
        tell("they come to life", who.until("document.querySelector('.foot.live')"))
        tell("and wake up", who.until(f"{now} === 'awake'"), page.evaluate(now))
        box = page.evaluate("(({ x, y }) => [x, y])(document.querySelector('.foot-pair').getBoundingClientRect())")
        page.mouse.click(box[0], box[1] - 20)
        tell("pressed, they leap", who.until(f"{now} === 'leap'"), page.evaluate(now))
        if path == "careers":
            page.focus("#hear-email")
            page.keyboard.type("someone@example.com")
            page.evaluate("document.querySelector('.ask-in').dispatchEvent(new Event('submit', { bubbles: true }))")
            tell("and they dance when an email address is sent", who.until(f"{now} === 'dance'"), page.evaluate(now))
        who.done(f"the foot of /{path}")


def films(browser, at):
    playing = "(v => v && !v.paused && v.currentTime > 0)(document.querySelector('.opener video'))"
    who = Visitor(browser, at)
    page = who.go("out-of-water")
    tell("the first film plays", who.until(playing))
    page.click(".hush")
    tell("Pause stops it", who.until("document.querySelector('.opener video').paused"))
    who.go("", 800)
    tell("and is remembered on the next page", who.sees(".meet-pair") and not page.locator("video").count())
    page.click(".watch")
    tell("the minute of play still plays for someone who asks for it", who.until("(v => v && !v.paused && v.currentTime > 0.2)(document.querySelector('.viewer video'))"))
    page.keyboard.press("Escape")
    page.evaluate("scrollTo({ top: 0, behavior: 'instant' })")
    who.fetched.clear()
    page.click(".hush")
    who.go("out-of-water")
    tell("Play brings the films back", who.until(playing))
    tell("nobody fetches the minute of play until they ask", not any("/key" in url or "minute-of-play" in url for url in who.fetched))
    page.click(".watch")
    tell("then it plays", who.until("(v => v && !v.paused && v.currentTime > 0.2)(document.querySelector('.viewer video'))"))
    tell("while the films on the page rest", page.evaluate("[...document.querySelectorAll('.film video')].every((v) => v.paused)"))
    page.keyboard.press("Escape")
    tell("Escape shuts it and the page's films go on", who.until("!document.querySelector('.viewer[open]') && [...document.querySelectorAll('.film video')].some((v) => !v.paused)"))
    tell("and focus goes back to its button", page.evaluate("document.activeElement.matches('.watch')"))
    grip = page.locator(".twin-grip")
    grip.scroll_into_view_if_needed()
    grip.focus()
    before = int(grip.get_attribute("aria-valuenow"))
    page.keyboard.press("ArrowRight")
    tell("the arrow keys move the line between two views", int(grip.get_attribute("aria-valuenow")) > before)
    box, before = grip.bounding_box(), int(grip.get_attribute("aria-valuenow"))
    page.mouse.move(box["x"] + 30, box["y"] + 30)
    page.mouse.down()
    page.mouse.move(box["x"] + 330, box["y"] + 30, steps=6)
    page.mouse.up()
    tell("and so does dragging it", int(grip.get_attribute("aria-valuenow")) > before + 10)
    who.done("films")


def work(browser, at):
    """Work seen large: opens on the piece pressed, steps on, plays film, and hands the focus back."""
    spot = "Math.round((t => t.scrollLeft / t.clientWidth)(document.querySelector('.viewer-track')))"
    who = Visitor(browser, at)
    page = who.go("co-development", 400)
    piece = page.locator("[data-view=sarah]").nth(1)
    piece.scroll_into_view_if_needed()
    piece.click()
    tell("a piece opens large", who.until(f"document.querySelector('dialog.viewer[open]') && {spot} === 1"))
    page.keyboard.press("ArrowRight")
    tell("the arrow keys step to the next", who.until(f"{spot} === 2"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    tell("Escape shuts it and focus goes back", not who.sees("dialog.viewer") and page.evaluate("document.activeElement.dataset.view") == "sarah")
    clip = page.locator("[data-clip]").first
    clip.scroll_into_view_if_needed()
    clip.click()
    tell("a film plays large", who.until("[...document.querySelectorAll('.viewer video')].some((v) => !v.paused && v.currentTime > 0)"))
    who.done("work")


def forms(browser, at):
    sent, answer = [], {"status": 500}

    def reply(route):
        sent.append(route.request.post_data or "")
        route.fulfill(status=answer["status"], content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body="{}")

    who = Visitor(browser, at)
    page = who.page
    page.route("https://formspree.io/**", reply)
    who.go("contact?about=publishing", 500)
    said = "document.querySelector('[data-said]').textContent"
    tell("a link can say what a message is about", page.input_value("#f-about") == "Publishing or funding", page.input_value("#f-about"))
    page.click(".write [type=submit]")
    tell("an empty form is stopped at the first gap", not sent and page.evaluate("document.activeElement.id") == "f-name", page.evaluate("document.activeElement.id"))
    for field, words in (("name", "Test"), ("email", "test@example.com"), ("message", "Hello")):
        page.fill(f"#f-{field}", words)
    page.click(".write [type=submit]")
    tell("a message that doesn't send says so, and keeps the words", who.until(f"{said}.includes(\"didn't send\")") and page.input_value("#f-message") == "Hello")
    answer["status"] = 200
    page.click(".write [type=submit]")
    tell("and goes the second time", who.until(f"{said}.startsWith('Sent.')") and "test@example.com" in sent[-1])
    who.problems = [p for p in who.problems if "formspree" not in p]
    who.done("forms")


def main():
    parts = {"pages": pages, "first": first, "foot": foot, "films": films, "work": work, "forms": forms}
    chosen = sys.argv[1:] or list(parts)
    if set(chosen) - set(parts):
        sys.exit(f"The parts are {', '.join(parts)}.")
    site = server(0)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", args=GRAPHICS)
        for name in chosen:
            print(f"\n{name}")
            parts[name](browser, f"http://127.0.0.1:{site.server_port}")
        browser.close()
    sys.exit(f"\n{wrong} wrong" if wrong else print("\nall of it works"))


if __name__ == "__main__":
    main()
