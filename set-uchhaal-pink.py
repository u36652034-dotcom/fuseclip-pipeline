#!/usr/bin/env python3
"""Set Uchhaal (pop-up) + pink #ff2e93 style on the 4 Kids chunk projects,
and trim each project's viralClips to the scored clips only (drop fillers).
Style object is copied verbatim from the Mansplain project, which rendered
correctly with pink in the 2026-11-27 pipeline.
Backups go to ~/workspace/fuseclip-mcp/logs/<pid>-before-uchhaal-render.json
"""
import copy
import json
import shutil
import sys

MANSPLAIN = "/home/hatch/.config/fuseclip/projects/proj_1795753527346.json"
CHUNKS = [
    "proj_1795799813263",  # 004 Kids Part 1
    "proj_1795803425333",  # 005 Kids Part 2
    "proj_1795804316143",  # 006 Kids Part 3
    "proj_1795805160046",  # 007 Kids Part 4
]
LOGDIR = "/home/hatch/workspace/fuseclip-mcp/logs"

mansplain = json.load(open(MANSPLAIN))
style = mansplain["style"]
assert style["highlightColor"] == "#ff2e93", style.get("highlightColor")
assert mansplain["selectedPresetId"] == "pop-up"

for pid in CHUNKS:
    path = f"/home/hatch/.config/fuseclip/projects/{pid}.json"
    shutil.copy(path, f"{LOGDIR}/{pid}-before-uchhaal-render.json")
    d = json.load(open(path))
    before = len(d.get("viralClips") or [])
    scored = [c for c in (d.get("viralClips") or []) if c.get("score") is not None]
    d["style"] = copy.deepcopy(style)
    d["selectedPresetId"] = "pop-up"
    d["viralClips"] = scored
    # The app restores fillers on open from pendingClipReview and/or
    # enforces clipsCount, so trim those too (v2 fix).
    pr = d.get("pendingClipReview")
    if isinstance(pr, dict) and isinstance(pr.get("clips"), list):
        pr["clips"] = [c for c in pr["clips"]
                       if (c.get("score") is not None
                           or c.get("id") in {s.get("id") for s in scored})]
    d["clipsCount"] = len(scored)
    json.dump(d, open(path, "w"), indent=2)
    print(f"{pid} ({d.get('title')}): clips {before} -> {len(scored)}, "
          f"preset={d['selectedPresetId']}, highlight={d['style']['highlightColor']}")
    for c in scored:
        print(f"   {c['title']}  {c['start']:.2f}-{c['end']:.2f}  score {c['score']}")
print("OK")
