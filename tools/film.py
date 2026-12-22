"""Makes the web copies of the game clips.

    python tools/film.py            encodes the clips that are missing
    python tools/film.py surf two   encodes these again

Each clip is real play, filmed by the game itself (dev/Trailer in the game's repository), or recorded off the screen while
two people played ("recorded/key", 18 December 2026, with the brightness the recording lost put back). The full-quality
takes are too big for this repository: they are in FILM below. What it writes, in assets/film:
    <name>.av1.mp4     what most computers get
    <name>.mp4         the same for browsers without AV1
    <name>-small.mp4   for phones
and a still of the first frame in source/film, which tools/media.py turns into the picture shown before a clip plays.
Needs ffmpeg with libsvtav1, on the PATH or in the FFMPEG environment variable.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILM = Path(os.environ.get("WEB_FILM", "C:/Users/olive/oow-saved/WebsiteRebuild/film"))
FFMPEG = os.environ.get("FFMPEG", "ffmpeg")
OUT, STILLS = ROOT / "assets/film", ROOT / "source/film"


def halves(left, right, wide):
    """A narrower split screen: a slice of each player's half, starting that far across the recording, with the game's black line between them."""
    return (f"split[l][r];[l]crop={wide - 4}:1080:{left}:0,pad={wide}:1080:0:0:black[l2];"
            f"[r]crop={wide - 4}:1080:{right}:0,pad={wide}:1080:4:0:black[r2];[l2][r2]hstack")


# name: takes (one, or two to stack: the page shows both either side of a line), from, seconds,
#       crop as width:height:x:y of the 1920x1080 take, or halves() of a split screen, size, size for browsers without AV1 when it
#       would be too heavy, size on phones, their crop
#       melt: the end of it melts into the beginning over this many seconds, so the loop has no jump. Choose "from" and "seconds" so
#           that whoever is in it stands in the same place, in much the same pose, at both ends
#       turn: the file opens this many seconds in and comes round to it again, for a better first frame. With no melt there is a plain
#           cut where the end meets the beginning, which only works when something in the action hides it
CLIPS = {
    "two": dict(takes=["final4/koopa_b", "final4/kiko_b"], at=1.1, secs=5.0, melt=0.5, crop="1920:1080:0:0", size="1920:1080", older="1600:900", small="600:720",
                follow=[[(0, .41), (.75, .43), (1.25, .51), (1.75, .57), (2.25, .69), (2.75, .64), (3.25, .5), (3.6, .41), (4.2, .43), (5, .39)],
                        [(0, .49), (.75, .46), (1.25, .47), (1.75, .51), (2.25, .66), (2.75, .64), (3.25, .61), (3.5, .54), (3.8, .49), (4.25, .5), (5, .47)]]),
    "contrast": dict(takes=["final2/seat_kiko_fight", "final2/seat_kiko_hc_fight"], at=0.35, secs=4.4, melt=0.5, crop="1920:1080:0:0", size="1600:900", older="1600:900", small="600:720", small_crop="900:1080:510:0"),
    "contrast-later": dict(takes=["final2/seat_kiko_fight", "final2/seat_kiko_hc_fight"], at=4.25, secs=3.7, melt=0.5, crop="1920:1080:0:0", size="1600:900", older="1600:900", small="600:720", small_crop="900:1080:510:0"),
    "ride": dict(takes=["final1/land_ride"], at=0.0, secs=3.6, melt=0.35, crop="900:1080:510:0", size="720:864", small="400:480"),
    "glide": dict(takes=["final4/glide_c"], at=0.95, secs=3.0, melt=0.5, crop="900:1080:610:0", size="720:864", small="400:480"),
    "row": dict(takes=["final1/row_front"], at=3.25, secs=3.92, melt=0.5, crop="900:1080:400:0", size="720:864", small="400:480"),
    "surf": dict(takes=["final1/surf_front"], at=0.67, secs=5.25, melt=0.5, crop="900:1080:470:0", size="720:864", small="400:480"),
    "sea": dict(takes=["final1/surf_side"], at=0.12, secs=6.5, melt=0.6, crop="1920:1080:0:0", size="1600:900", older="1280:720", small="640:360"),
    "fling": dict(takes=["final4/fling_f"], at=0.62, secs=2.75, turn=0.24, crop="1296:864:260:150", size="1080:720", small="540:360"),
    "move": dict(takes=["final4/move_b"], at=0.0, secs=5.1, melt=0.5, turn=1.6, crop="1620:1080:150:0", size="1080:720", small="540:360"),
    "over": dict(takes=["final1/glide_back"], at=0.3, secs=4.05, melt=0.5, turn=1.5, crop="1620:1080:150:0", size="1080:720", small="540:360"),
    "dive": dict(takes=["final6/reef_a"], at=0.0, secs=3.85, melt=0.5, crop="1620:1080:150:0", size="1080:720", small="540:360"),
    "climb": dict(takes=["final2/climb_kiko"], at=0.3, secs=3.65, melt=0.4, crop="1620:1080:150:0", size="1080:720", small="540:360"),
    "halves": dict(takes=["recorded/key"], at=29.1, secs=6.8, melt=0.5, turn=2.1, crop="1920:1080:0:0", size="1920:1080", older="1600:900", small="720:720", small_crop=halves(130, 1262, 540)),
    "split": dict(takes=["recorded/key"], at=31.9, secs=4.5, melt=0.5, turn=2.35, crop=halves(100, 1102, 676), size="1080:864", small="580:360", small_crop=halves(40, 1002, 870)),
    "fight": dict(takes=["final7/fight_o300"], at=0.55, secs=3.15, turn=0.9, crop="1920:1080:0:0", size="1920:1080", older="1600:900", small="640:360"),
    "aerial": dict(takes=["final1/aerial"], at=0.1, secs=3.8, melt=0.7, crop="1920:1080:0:0", size="1600:900", small="640:360"),
}

# The long film, which people choose to watch: take, from, seconds. Browsers without AV1 get the copy in the press kit (tools/press.py).
LONG = {"key": ("recorded/key", 2.3, 70.3)}


def run(*args):
    subprocess.run([FFMPEG, "-v", "error", "-y", *map(str, args)], check=True)


def follow(points, secs):
    """On a phone each view is a tall slice of the picture, so the slice keeps up with whoever is in it.
    points: (second, how far across the picture they are, 0 to 1). Gives how far in the slice starts, second by second."""
    def across(t):
        t = min(secs, max(0, t))
        for (a, x), (b, y) in zip(points, points[1:]):
            if t <= b:
                return x + (y - x) * (t - a) / (b - a)
        return points[-1][1]

    def left(t):
        return round(min(1020, max(0, sum(across(t + d / 20) for d in range(-5, 6)) / 11 * 1920 - 450)))

    return [(i / 5, left(i / 5)) for i in range(round(secs * 5) + 1)]


def cut(crop):
    return crop if crop.startswith("split") else f"crop={crop}"


def slice_of(clip, i):
    if "follow" not in clip:
        return cut(clip.get("small_crop", clip["crop"]))
    steps = follow(clip["follow"][i], clip["secs"])
    x = "+".join(f"gte(t,{a})*lt(t,{b})*({m}+{n - m}*(t-{a})/{b - a:.1f})" for (a, m), (b, n) in zip(steps, steps[1:]))
    return f"format=yuv444p,crop=900:1080:'{x}':0"


def opens_at(clip):
    """How far into its stretch of the take the finished file begins."""
    return clip.get("turn", clip.get("melt", 0))


def encode(name):
    clip = CLIPS[name]
    turn, melt = opens_at(clip), clip.get("melt", 0)
    inputs = [a for take in clip["takes"] for a in ("-ss", clip["at"], "-t", clip["secs"], "-i", FILM / f"{take}.mp4")]
    each = range(len(clip["takes"]))

    def shape(crops, size, fps):
        graph = []
        graph += [f"[{i}:v]{crop},scale={size}:flags=lanczos,fps={fps},setsar=1[view{i}]" for i, crop in enumerate(crops)]
        graph.append("[view0][view1]vstack,settb=AVTB[all]" if len(crops) == 2 else "[view0]settb=AVTB[all]")
        if turn:
            graph.append(f"[all]split[a][b];[a]trim=start={turn},setpts=PTS-STARTPTS[from];[b]trim=end={turn},setpts=PTS-STARTPTS[round]")
            meet = f"xfade=transition=fade:duration={melt}:offset={clip['secs'] - turn - melt:.3f}" if melt else "concat=n=2:v=1"
            graph.append(f"[from][round]{meet}[v]")
        else:
            graph.append("[all]null[v]")
        return ";".join(graph)

    wide, older = (["-filter_complex", shape([cut(clip["crop"]) for _ in each], size, 60), "-map", "[v]", "-an"] for size in (clip["size"], clip.get("older", clip["size"])))
    small = ["-filter_complex", shape([slice_of(clip, i) for i in each], clip["small"], 30), "-map", "[v]", "-an"]
    tail = ["-map_metadata", "-1", "-fflags", "+bitexact", "-movflags", "+faststart"]
    run(*inputs, *wide, "-c:v", "libsvtav1", "-preset", 4, "-crf", 48 if clip["size"].startswith("1920") else 46, "-pix_fmt", "yuv420p10le", "-g", 300, "-svtav1-params", "tune=0:lp=3", *tail, OUT / f"{name}.av1.mp4")
    run(*inputs, *older, "-c:v", "libx264", "-preset", "slow", "-crf", 28 if "older" in clip else 26, "-pix_fmt", "yuv420p", "-g", 300, *tail, OUT / f"{name}.mp4")
    run(*inputs, *small, "-c:v", "libx264", "-preset", "slow", "-crf", 27, "-pix_fmt", "yuv420p", "-g", 150, *tail, OUT / f"{name}-small.mp4")
    first = [a for take in clip["takes"] for a in ("-ss", clip["at"] + turn, "-i", FILM / f"{take}.mp4")]
    for i in each:
        end = f"-{'ab'[i]}" if len(each) > 1 else ""
        run(*first[i * 4:i * 4 + 4], "-frames:v", 1, "-vf", cut(clip["crop"]), "-q:v", 2, STILLS / f"{name}{end}.jpg")
    if clip.get("small_crop", "").startswith("split"):  # its shape is different on a phone, so the still is too
        run(*first, "-frames:v", 1, "-vf", cut(clip["small_crop"]), "-q:v", 2, STILLS / f"{name}-phone.jpg")
    return name


def encode_long(name):
    take, at, secs = LONG[name]
    cut_ = ["-ss", at, "-t", secs, "-i", FILM / f"{take}.mp4", "-an"]
    end = f"fade=t=out:st={secs - 0.6:.2f}:d=0.6"
    tail = ["-map_metadata", "-1", "-fflags", "+bitexact", "-movflags", "+faststart"]
    run(*cut_, "-vf", f"scale=1600:900:flags=lanczos,{end}", "-c:v", "libsvtav1", "-preset", 5, "-crf", 50, "-pix_fmt", "yuv420p10le", "-g", 300, "-svtav1-params", "tune=0:lp=3", *tail, OUT / f"{name}.av1.mp4")
    run(*cut_, "-vf", f"scale=960:540:flags=lanczos,fps=30,{end}", "-c:v", "libx264", "-preset", "slow", "-crf", 27, "-pix_fmt", "yuv420p", "-g", 150, *tail, OUT / f"{name}-small.mp4")
    return name


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    STILLS.mkdir(parents=True, exist_ok=True)
    names = sys.argv[1:] or [n for n in (*CLIPS, *LONG) if not (OUT / f"{n}-small.mp4").exists()]
    for name in names:  # one at a time: each can take a few gigabytes of memory
        (encode_long if name in LONG else encode)(name)
        print(name, " ".join(f"{p.name.removeprefix(name)} {p.stat().st_size / 1024:.0f}KB" for p in sorted(OUT.glob(f"{name}[.-]*")) if p.stem.split(".")[0] in (name, f"{name}-small")), flush=True)
    sizes = {}
    for name, clip in CLIPS.items():
        w, h = map(int, clip["size"].split(":"))
        sizes[name] = {"w": w, "h": h, "seconds": round(clip["secs"] - clip.get("melt", 0), 2)}
        if "follow" in clip:
            sizes[name]["at"] = [f"{follow(p, clip['secs'])[round(opens_at(clip) * 5)][1] / 10.2:.0f}%" for p in clip["follow"]]  # where the still has to sit to match
    (ROOT / "data/film.json").write_text(json.dumps(sizes, indent=1) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
