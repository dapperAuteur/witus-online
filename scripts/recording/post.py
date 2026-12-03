"""Trim and convert a raw Playwright take, then write a draft cue sheet and a timing .srt.

Usage: python3 post.py <raw_out_dir> <dest_dir> <slug> [--title "Cue sheet title"]

Reads <raw_out_dir>/cues.json (written by record-stage.mjs or record-local.mjs), cuts the dead
start, and writes into <dest_dir>:
  <slug>-no-audio.mp4   H.264, yuv420p, 30 fps, 1920x1080, faststart, no audio
  shots.srt             one entry per shot, a timing guide for the editor (never burn it in)
  cue-sheet.draft.md    shot, start, end, title, VOICE line; edit it into cue-sheet.md
Generalized from the 2026-12-02 durable HITL post.py (plan 42, Appendix A).
"""

import json
import subprocess
import sys
from pathlib import Path

args = sys.argv[1:]
title = None
if "--title" in args:
    i = args.index("--title")
    title = args[i + 1]
    del args[i : i + 2]
out, dest, slug = Path(args[0]), Path(args[1]), args[2]
dest.mkdir(parents=True, exist_ok=True)
data = json.loads((out / "cues.json").read_text())
raw = Path(data["raw"])
trim_ms = max(data.get("takeStart", 300) - 300, 0)
end_ms = data.get("takeEnd")
mp4 = dest / f"{slug}-no-audio.mp4"
cmd = ["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{trim_ms / 1000:.3f}", "-i", str(raw)]
if end_ms:
    cmd += ["-t", f"{(end_ms - trim_ms) / 1000:.3f}"]
cmd += ["-an", "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "18",
        "-movflags", "+faststart", str(mp4)]
subprocess.run(cmd, check=True)
dur = float(subprocess.run(
    ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(mp4)],
    capture_output=True, text=True, check=True).stdout.strip())


def srt_ts(ms: float) -> str:
    s = max(ms, 0) / 1000.0
    h, m = int(s // 3600), int(s % 3600 // 60)
    return f"{h:02d}:{m:02d}:{s % 60:06.3f}".replace(".", ",")


def mmss(ms: float) -> str:
    s = max(ms, 0) / 1000.0
    return f"{int(s // 60)}:{s % 60:04.1f}"


meta = data.get("meta", {})
lines = [
    f"# {title or slug}: cue sheet (draft)",
    "",
    f"Video: `{mp4.name}` ({dur:.1f} s, 1920x1080, 30 fps, no audio).",
    f"Repo: {meta.get('repo', '?')} at commit {meta.get('sha', '?')}. Recorded {meta.get('date', '?')}.",
    "",
    "| Shot | Start | End | On screen | VOICE |",
    "|---|---|---|---|---|",
]
srt = []
for c in data["cues"]:
    a, b = c["start"] - trim_ms, c["end"] - trim_ms
    lines.append(f"| {c['n']} | {mmss(a)} | {mmss(b)} | {c['title']} | {c.get('voice') or ''} |")
    srt += [str(c["n"]), f"{srt_ts(a)} --> {srt_ts(b)}", f"Shot {c['n']}: {c['title']}", ""]
(dest / "cue-sheet.draft.md").write_text("\n".join(lines) + "\n")
(dest / "shots.srt").write_text("\n".join(srt))
print(mp4, f"{dur:.1f}s")
