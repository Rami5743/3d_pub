#!/usr/bin/env python3
"""Check STL files: closed (every edge in exactly two triangles), consistently
oriented, and without self-intersections.

    python3 tools/stlcheck.py FILE.stl ...
"""
import sys
import numpy as np
import trimesh
import pymeshlab


def check(path):
    m = trimesh.load(path, force="mesh", process=True)
    ms = pymeshlab.MeshSet(); ms.add_mesh(pymeshlab.Mesh(m.vertices, m.faces))
    ms.compute_selection_by_self_intersections_per_face()
    si = ms.current_mesh().selected_face_number()
    ok = m.is_watertight and m.is_winding_consistent and si == 0
    return ok, dict(faces=len(m.faces), watertight=m.is_watertight, winding=m.is_winding_consistent,
                    self_intersecting_faces=si)


if __name__ == "__main__":
    bad = 0
    for p in sys.argv[1:]:
        ok, info = check(p)
        bad += not ok
        print("ok  " if ok else "BAD ", p, info, flush=True)
    sys.exit(1 if bad else 0)
