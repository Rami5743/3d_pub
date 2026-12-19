#!/usr/bin/env python3
"""Repair every downloadable STL that is not a valid solid.

    python3 tools/fix_downloads.py /home/user/3d/To_print

For each STL download (source path relative to To_print), checks it with
stlcheck; a file that is not closed, not consistently oriented or self-intersecting
is repaired with stlfix into <archive>/regenerated/fixed/<path>, which build.py then
uses in place of the original.
"""
import sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from stlcheck import check
from stlfix import fix
import build

src_dir = Path(sys.argv[1]).resolve()
fixed_root = src_dir.parent / "regenerated" / "fixed"
models = json.loads((build.ROOT / "data" / "models.json").read_text())["models"]
for m in models:
    for fname, src, _, _ in build.downloads_of(m):
        if not src.lower().endswith(".stl"):
            continue
        s = (src_dir / src).resolve()
        if not s.exists():
            print("MISSING", src, flush=True); continue
        dst = build.fixed_path(src_dir, src)
        if dst.exists() and dst.stat().st_mtime >= s.stat().st_mtime:
            ok, info = check(str(dst)); print("fixed" if ok else "STILL BAD", dst, info, flush=True); continue
        ok, info = check(str(s))
        if ok:
            print("ok   ", src, flush=True); continue
        print("BAD  ", src, info, flush=True)
        dst.parent.mkdir(parents=True, exist_ok=True)
        fix(str(s), str(dst))
        ok, info = check(str(dst))
        print("fixed" if ok else "STILL BAD", dst, info, flush=True)
