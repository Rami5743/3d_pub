#!/usr/bin/env python3
"""Make an STL a valid solid: resolve self-intersections and overlaps exactly
(the union of the mesh with itself, with CGAL through libigl), then check it.

    python3 tools/stlfix.py IN.stl OUT.stl

The result is the region the input encloses (winding number > 0), bounded by one
closed, consistently oriented surface without self-intersections. The exact union
can leave slivers far thinner than a printer can see, which turn into self-intersections
when the coordinates are rounded to float32; manifold3d then removes them (simplify with
the smallest tolerance in TOLS that gives a valid file). Written as binary STL.
"""
import struct
import sys
import numpy as np
import trimesh
import igl.copyleft.cgal as cg
import manifold3d as mf
sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))


TOLS = [1e-5, 1e-4, 3e-4, 1e-3, 3e-3]


def write_stl(path, V, F):
    tri = V[F].astype(np.float32)
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    rec = np.zeros(len(tri), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    rec["n"], rec["v"] = n, tri
    with open(path, "wb") as f:
        f.write(b"repaired: union with itself".ljust(80, b" ") + struct.pack("<I", len(tri)) + rec.tobytes())


def fix(src, dst):
    from stlcheck import check
    m = trimesh.load(src, force="mesh", process=True)
    V, F, _ = cg.mesh_boolean(np.asarray(m.vertices, float), np.asarray(m.faces, np.int64),
                              np.zeros((0, 3)), np.zeros((0, 3), np.int64), "union")
    M0 = mf.Manifold(mf.Mesh64(vert_properties=np.asarray(V, np.float64), tri_verts=np.asarray(F, np.uint64)))
    tries = [(tol, M0.simplify) for tol in TOLS] + [(1e-4, lambda e: M0.with_precision(e).simplify(e))]
    for tol, simp in tries:       # the gentlest simplification that leaves no slivers after rounding to float32
        out = simp(tol).to_mesh64()
        V, F = np.asarray(out.vert_properties)[:, :3], np.asarray(out.tri_verts)
        write_stl(dst, V, F)
        if check(dst)[0]:
            break
    return len(m.faces), len(F), tol


if __name__ == "__main__":
    print(fix(sys.argv[1], sys.argv[2]))
