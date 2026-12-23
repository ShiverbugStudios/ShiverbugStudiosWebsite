"""Makes the web copies of every picture.

    python tools/media.py           the ones that are missing or whose source has changed
    python tools/media.py --all     every one again

Sources are in source/ and are picked up by themselves. Each picture becomes AVIF at several widths and one WebP for old
browsers, in assets/pics, and data/media.json records the sizes for the page builder. What each picture shows is written
in data/pictures.json. Portraits are cropped to 4:5 by the "crop" in data/team.json and otherwise left as they were
taken. Needs Pillow (12 or later).
"""
import concurrent.futures
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SOURCE, OUT = ROOT / "source", ROOT / "assets/pics"
WIDTHS = (320, 480, 640, 800, 1000, 1200, 1600, 2000, 2400)
FOLDERS = {"work": "work", "stickers": "stickers", "photos": "photos", "film": "film", "play": "play", "heroes": "heroes", "game": "game", "news": "news"}


TEAM = json.loads((ROOT / "data/team.json").read_text(encoding="utf-8"))
PHOTOS = [p for p in TEAM["team"] + TEAM["talent"] if p.get("photo")]
CROPS = {f"people/{p['slug']}": p.get("crop", [0, 0, 1]) for p in PHOTOS} | {f"people/{p['slug']}-page": p["page"] for p in PHOTOS if p.get("page")}


# Parts of the team's boards, without the writing round them. The whole board is on Work with us.
PARTS = {"work/part-patrol-crab": ("work/3d-patrol-crab.webp", (0.0, 0.11, 0.5, 0.93))}


def sources():
    for name, (path, _) in PARTS.items():
        yield name, SOURCE / path
    for p in PHOTOS:
        for name in (f"people/{p['slug']}", f"people/{p['slug']}-page"):
            if name in CROPS:
                yield name, SOURCE / "team" / p["photo"]
    for folder, group in FOLDERS.items():
        for path in sorted((SOURCE / folder).glob("*.*")):
            name = f"{group}/{path.stem}"
            if path.is_file() and path.suffix in (".jpg", ".png", ".webp"):
                yield name, path


def widths_for(name, w):
    if name.startswith("people/"):
        return [x for x in (240, 480, 640, 800, 1000) if x < w * 0.8] + ([1200] if w > 1500 else []) + [min(w, 1800)]
    if name.startswith("stickers/"):
        return [x for x in (240, 480, 640, 800) if x < w] + ([w] if w <= 800 else [])
    if name.startswith("heroes/"):
        return [x for x in (360, 560, 840, 1200) if x < w] + [w]
    out = [x for x in WIDTHS if x < w * 0.9]
    return sorted({*out, min(w, WIDTHS[-1])})


def make(job):
    """old: what there is already of this picture, if its source hasn't changed. Then only the widths it lacks are made."""
    name, path, mark, old = job
    im = Image.open(path)
    if name in CROPS:
        im = ImageOps.exif_transpose(im)
        left, top, wide, *tall = CROPS[name]
        w, h = im.size
        box = [round(left * w), round(top * h), round((left + wide) * w), round(top * h + (tall[0] * h if tall else wide * w * 1.25))]
        im = im.crop((box[0], box[1], min(box[2], w), min(box[3], h)))
    if name in PARTS:
        w, h = im.size
        im = im.crop([round(a * b) for a, b in zip(PARTS[name][1], (w, h, w, h))])
    alpha = im.mode in ("RGBA", "LA", "P") and "A" in im.convert("RGBA").getbands() and im.convert("RGBA").getchannel("A").getextrema()[0] < 250
    im = im.convert("RGBA" if alpha else "RGB")
    w, h = im.size
    widths = widths_for(name, w)
    base = OUT / name
    base.parent.mkdir(parents=True, exist_ok=True)
    fall = min(widths, key=lambda x: abs(x - (640 if alpha else 1200)))
    keep = {f"{base.name}-{x}.avif" for x in widths} | {f"{base.name}-{fall}.webp"} if old else set()
    for file in base.parent.glob(f"{base.name}-*.*"):
        if file.stem.rsplit("-", 1)[0] == base.name and file.stem.rsplit("-", 1)[1].isdigit() and file.name not in keep:
            file.unlink()
    for x in widths:
        if Path(f"{base}-{x}.avif").exists():
            continue
        small = im if x == w else im.resize((x, max(1, round(h * x / w))), Image.LANCZOS)
        small.save(f"{base}-{x}.avif", quality=66 if alpha else (58 if x > 1200 else 62), speed=4)
    if not Path(f"{base}-{fall}.webp").exists():
        (im if fall == w else im.resize((fall, round(h * fall / w)), Image.LANCZOS)).save(f"{base}-{fall}.webp", quality=80, method=6)
    # A copy that weighs as much as a larger one is no use to anybody.
    weighs = {x: Path(f"{base}-{x}.avif").stat().st_size for x in widths}
    heavy = [x for x in widths if any(weighs[y] <= weighs[x] for y in widths if y > x)]
    for x in heavy:
        Path(f"{base}-{x}.avif").unlink()
    hold = "none"
    if not alpha:
        r, g, b = im.resize((1, 1), Image.BOX).getpixel((0, 0))
        hold = f"#{r:02x}{g:02x}{b:02x}"
    entry = {"w": w, "h": h, "widths": [x for x in widths if x not in heavy], "webp": fall, "hold": hold, "from": mark}
    return name, entry | ({"heavy": heavy} if heavy else {})


def main():
    book = ROOT / "data/media.json"
    old = json.loads(book.read_text(encoding="utf-8")) if book.exists() else {}
    jobs, new = [], {}
    for name, path in sources():
        mark = hashlib.sha256(path.read_bytes() + str(CROPS.get(name, PARTS.get(name, ""))).encode()).hexdigest()[:12]
        had = old.get(name) if "--all" not in sys.argv and old.get(name, {}).get("from") == mark else None
        if had and set(had["widths"]) | set(had.get("heavy", [])) == set(widths_for(name, had["w"])) and all((OUT / f"{name}-{x}.avif").exists() for x in had["widths"]):
            new[name] = had
        else:
            jobs.append((name, path, mark, had))
    with concurrent.futures.ProcessPoolExecutor(5) as pool:
        for name, entry in pool.map(make, jobs):
            new[name] = entry
            print(name, entry["w"], "x", entry["h"], flush=True)
    book.write_text(json.dumps(dict(sorted(new.items())), indent=1) + "\n", encoding="utf-8", newline="\n")
    total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(f"{len(new)} pictures, {len(jobs)} made, {total / 1e6:.1f} MB in all")


if __name__ == "__main__":
    main()
