# Shiverbug Studios website

The site at [shiverbugstudios.com](https://shiverbugstudios.com). It's plain HTML, one stylesheet and a handful of small scripts, put together by Python. There's no framework and nothing to install to change words or people. GitHub Pages serves this repository as it stands, so the finished pages are committed too. Its history is several hundred megabytes, and `git clone --depth 1` leaves that behind.

```bash
python tools/build.py --serve    # builds every page and shows the site at http://localhost:5173
python tools/check.py            # links, headings, words for pictures, team words, weight
python tools/visit.py            # uses the site in a hidden browser: the first screen, the foot of a page, films, work, forms, every page at five sizes
```

## Putting it live

Whatever is on `main` is live a minute or two after it's pushed. GitHub runs the same two commands on every push to `main` and every pull request, and puts a red cross on it if something is wrong or a finished page doesn't match its source, but a red cross doesn't stop the site changing. So:

1. Run `build.py` and `check.py`, and look at the pages you changed at http://localhost:5173. If you touched `src/js/` or `src/css/`, run `visit.py` too: GitHub doesn't.
2. Commit what you edited and what the build wrote, together. Editing only `src/` or `data/`, on GitHub's website for example, changes nothing that visitors see.
3. Push to `main`, look at the page on [shiverbugstudios.com](https://shiverbugstudios.com), and check for a green tick under [Actions](https://github.com/ShiverbugStudios/ShiverbugStudiosWebsite/actions).

## Changing things

| To change | Edit | Then run |
| --- | --- | --- |
| Words on a page | `src/pages/<page>.html` | `build.py` |
| Someone's details | `data/team.json` | `build.py` |
| Links, history, awards | `data/site.json` | `build.py` |
| News | `data/news.json` | `build.py` |
| Work on Work with us and profiles | `data/work.json` | `build.py` |
| What a picture shows, in words | `data/pictures.json` | `build.py` |
| Colours, type, layout | `src/css/` | `build.py` |
| What moves | `src/js/` | `build.py` |
| What Koopa and Kiko do by themselves, and how they answer a visitor | `src/js/acts.js`, which explains itself at the top | `build.py` |
| A picture | put it in `source/`, in the right folder (`source/spare/` is for pictures the site isn't using) | `media.py`, `build.py` |
| How Koopa and Kiko look when still | `tools/heroes.py`, which draws them out of the live scene | `heroes.py`, `media.py`, `press.py`, `cards.py`, `build.py` |
| A game clip | `tools/film.py` says which take and which seconds. The full takes aren't in this repository: ask Oliver for them, then set `WEB_FILM` to their folder. The minute of play is cut in `film.py` and in `press.py` | `film.py`, `media.py`, `build.py` |
| The press kit | `tools/press.py` | `press.py`, `build.py` |
| Share pictures | `tools/cards.py` | `cards.py`, `build.py` |

The top of each file in `data/` and `tools/` says what every field does and what the script needs. `media.py`, `press.py`, `cards.py` and `heroes.py` need Pillow, `cards.py`, `heroes.py` and `visit.py` need Playwright, and `film.py` needs ffmpeg. `build.py` and `check.py` need only Python 3.12 or later.

**Someone new.** Add them to `team` in `data/team.json` with whatever has arrived. They show on the Studio page straight away, are named under the faces on Home until there's a photo, and get their own page once their `about` is in. Put their photo in `source/team/` and name it in `photo`, then run `media.py`, `cards.py` and `build.py`.

**Someone leaves.** Move them to `talent`, with `"status": "active"` if the studio will still call on them or `"status": "former"` if not. They stay on the site, and so does their work: someone marked `former` moves to Alumni on the Studio page by themselves, and their own page says "former". Then run `build.py`. The site never says how many people work here, on purpose: it shows them by name instead. The build stops if Work with us still offers someone who has left, or shows something they made. A few sentences name people by hand, so search `src/pages` for their first name and check those too.

**News.** Add the LinkedIn post's number, a headline and a sentence or two copied from it exactly. The date comes from the number. The newest post opens the page if it has a photo, and Home shows the newest three with something to look at. One is left out of that row by its number in `src/pages/index.html`: the award, which has a band of its own above it. When that band goes, take the number out too.

**Things that go out of date.** The Youth Guarantee scheme on Careers runs until 31 March 2027 ([its own FAQ](https://teesvalley-ca.gov.uk/work/skills-support/youth-guarantee/youth-trailblazer-faqs/)), so check then whether that route is still open. That date is marked `data-until` in the page, and `check.py` calls it wrong once it has passed: mark any other date that runs out the same way. Careers also says no internships are running. Once the Steam page opens, search `src`, `tools/parts.py` and `data/site.json` for "Steam": several places say it's on the way.

## Rules

- `tagline` and `about` in `data/team.json` are people's own words, and so are the extracts in `data/news.json`. Never change them, not even a typo, without asking. The checker compares every profile with the data.
- Photos of people stay as they were taken, backgrounds included. Crop them, nothing more. Leave room above every head and hat: `crop` and `page` in `data/team.json` frame each portrait.
- Work on the site has a title and the name of whoever made it, and no description. The same goes for captions elsewhere: if a visitor wouldn't miss it, leave it out.
- Client work never goes on the site.
- Everything outside the folders listed in `_config.yml` is public the moment it's pushed to `main`, and this repository is public too.
- Nothing here sets a cookie. If that ever changes, the Privacy page has to change with it.

## How it looks, and why

The studio makes games that bring people together, so the site is a split screen that closes. Koopa's sea and Kiko's sky are two flat colours with one line between them, leaning 78 degrees, and on the first page they meet and the line becomes the water. That line is the only decoration: it divides panels, opens pages and fills buttons. Corners are square, colours are flat, and coral belongs to the crabs. Headlines are in Anybody and everything else is in Atkinson Hyperlegible Next, both free to use under the SIL Open Font License.

Everything that moves is silent, stops with one button at the top of the page, and never starts for people whose device asks for less movement.

Koopa and Kiko act by themselves, and there is nothing to press to make them. On the first page they meet, then leap, dive behind the headline, fly, skim and dance in turn. They look where the visitor points, she flies to a pointer in the sky and he swims to one in the sea, and the words of the headline give way as they pass. He floats about as deep as he does in the game, and she carries him the way she does there. At the foot of every page they are asleep until someone gets there. They are the game's own models, and every move they make is a clip its animators made by hand: the page only carries them about, turns their heads and aims their eyes. Nothing on them shines, as in the game. In the code, `src/js/acts.js` decides what they do, `stage.js` moves them, `rig.js` poses them, `paint.js` draws them on the sea in `water.js`, `words.js` moves the headline and `live.js` runs it all only while it can be seen, with no library. Their models and moves are in `assets/heroes/heroes.bin`; the script that packs that file from the game isn't in this repository, so ask Oliver for it if either changes.

## How it stays fast

- **First visit.** Each page carries only the styles it uses: `build.py` takes out every rule that needs a class or an id found neither in the page nor in its scripts. On Home, `early.js` asks for the live pair's scripts and models at once, and their shaders compile while those arrive.
- **Next page.** Chrome and Edge fetch and draw a page out of sight when someone points at its link. Anything that costs something, such as the visit counter, film and 3D, waits for `shown` in `site.js`. Other browsers fetch the page on pointing.
- **Next visit.** `src/js/sw.js` keeps what has been fetched. Every file is asked for with a mark made from its contents (`asset()` in `tools/parts.py`), so a kept copy can't be out of date. Always use `asset()` for a new kind of file. Pages come from the network, and a kept copy of one shows only if there's no connection. The file's first lines say how to take it all away again. When a picture is replaced, delete the old copies in a later push, not the same one: for ten minutes some browsers still hold a page that asks for them.
- **Each frame.** `paint.js` works out the sea only in the strip where there are waves, and `rig.js` unpacks each move when it's first needed.

Don't use a `preload` link for the models: on a slow connection it made Edge drop them in a third of visits.

## Addresses

Pages serves `studio.html` at `/studio`, which is how every link is written. Old addresses (`games.html`, `co-dev.html`, `join.html`, `team/` and `team-member.html?p=…`) still work and send people on.

## Licence

The code is free to learn from. The Shiverbug Studios name and logo, Out of Water, its characters and pictures, the team's work and photographs belong to Shiverbug Studios Ltd or the people who made them, and aren't licensed for reuse.
