"""Puts together the press kit: pictures at full size, characters on nothing, film, and the zips.

    python tools/press.py           everything but film that is already there
    python tools/press.py --film    the film again too

The logos are whatever is in assets/brand; out-of-water.png there is out-of-water.svg drawn 3000 pixels wide.
Writes assets/press and data/press.json, which holds the sizes the page states. The zips come out the same each time for
the same files. Needs Pillow, and ffmpeg (on the PATH or in the FFMPEG environment variable) for film.
"""
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets/press"
FILM = Path(os.environ.get("WEB_FILM", "C:/Users/olive/oow-saved/WebsiteRebuild/film"))
FFMPEG = os.environ.get("FFMPEG", "ffmpeg")

PICTURES = ["pier-hats", "waterfall", "duo-glide", "at-sea", "cannonball", "surfing", "riding", "hat-tower", "hootsworth", "fight", "koopa-diving", "lagoon"]
CHARACTERS = {"koopa-and-kiko": "press/cheer.webp", "koopa": "press/koopa.webp", "kiko": "press/kiko.webp",
              "crab-grunt": "stickers/crab-grunt.png", "crab-cannon": "stickers/crab-cannon.png",
              "crab-chase": "stickers/crab-ghost.png", "crab-shield": "stickers/crab-shield.png"}
# Photos other people took aren't ours to give away. A post in data/news.json that uses one has a "credit".
POSTS = json.loads((ROOT / "data/news.json").read_text(encoding="utf-8"))["posts"]
NOT_OURS = {post["image"].rpartition("/")[2] for post in POSTS if post.get("credit") and post.get("image")}
# Taken at the Game Republic Awards. Take a name out once whoever took it has said that press may use it.
NOT_OURS |= {"gamayo-directors-2026", "gamayo-team-2026"}
# take, from, seconds, and how it is squeezed: the minute of play is thirty frames a second, or it would be too big for GitHub
CLIPS = {"minute-of-play": ("recorded/key", 2.3, 70.3, "-crf", "27", "-vf", "fps=30,fade=t=out:st=69.7:d=0.6"),
         "surfing": ("final1/surf_side", 0.3, 7.6), "riding": ("final1/land_ride", 0, 3.5), "gliding": ("final4/glide_c", 0.95, 3.3),
         "fight": ("final7/fight_o300", 0.55, 3.15), "island": ("final1/aerial", 0.1, 3.75)}


def fresh(path):
    path.mkdir(parents=True, exist_ok=True)
    return path


def film():
    for name, (take, at, secs, *squeeze) in CLIPS.items():
        to = fresh(OUT / "film") / f"out-of-water-{name}.mp4"
        if to.exists() and "--film" not in sys.argv:
            continue
        subprocess.run([FFMPEG, "-v", "error", "-y", "-ss", str(at), "-t", str(secs), "-i", str(FILM / f"{take}.mp4"), "-an", "-c:v", "libx264",
                        "-preset", "slow", *(squeeze or ["-crf", "20"]), "-pix_fmt", "yuv420p", "-map_metadata", "-1", "-fflags", "+bitexact", "-movflags", "+faststart", str(to.with_suffix(".part.mp4"))], check=True)
        to.with_suffix(".part.mp4").replace(to)  # so that a run that was stopped never leaves half a film behind


def pack(name, files):
    with zipfile.ZipFile(OUT / name, "w", zipfile.ZIP_DEFLATED) as z:
        for inside, path in sorted(files.items()):
            info = zipfile.ZipInfo(inside, (2026, 12, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED if path.suffix in (".jpg", ".png") else zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, path.read_bytes())


def main():
    for old in (OUT / "pictures").glob("*.jpg"):
        if old.stem.removeprefix("out-of-water-") not in PICTURES:
            old.unlink()
    for name in PICTURES:
        shutil.copyfile(ROOT / f"source/play/{name}.jpg", fresh(OUT / "pictures") / f"out-of-water-{name}.jpg")
    for name, path in CHARACTERS.items():
        im = Image.open(ROOT / "source" / path).convert("RGBA")
        im.crop(im.getchannel("A").getbbox()).save(fresh(OUT / "characters") / f"{name}.png", optimize=True)
    film()
    logos = {f"logos/{p.name}": p for p in sorted((ROOT / "assets/brand").glob("*.*"))}
    notes = {"READ ME.txt": ROOT / "source/press/READ ME.txt"}
    pack("shiverbug-logos.zip", logos | notes)
    pack("shiverbug-press-kit.zip", logos | notes | {f"pictures/{p.name}": p for p in (OUT / "pictures").glob("*.jpg")}
         | {f"characters/{p.name}": p for p in (OUT / "characters").glob("*.png")}
         | {f"photos/{p.name}": p for p in (ROOT / "source/photos").glob("*.jpg") if p.stem not in NOT_OURS})
    book = {}
    for path in sorted(OUT.rglob("*.*")):
        entry = {"bytes": path.stat().st_size}
        if path.suffix in (".jpg", ".png"):
            entry["w"], entry["h"] = Image.open(path).size
        book[path.relative_to(OUT).as_posix()] = entry
    (ROOT / "data/press.json").write_text(json.dumps(book, indent=1) + "\n", encoding="utf-8", newline="\n")
    print("\n".join(f"{v['bytes'] / 1e6:6.1f} MB  {k}" for k, v in book.items()))


if __name__ == "__main__":
    main()
