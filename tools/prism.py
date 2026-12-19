#!/usr/bin/env python3
"""The prism and its three pyramids, put together, for the page's slider.

    python3 tools/prism.py <the To_print folder>

The three pyramids were printed lying on a face, each in its own position
(sources/pyr/pyr1.scad, pyr2.scad, pyr3.scad). Here each one is moved back,
by a rotation and a translation, to its place in the prism of
box_greed_frame_based.scad, whose corners are
A = (0,0,0), B = (5,0,0), C = (7,8,0), A' = (5,4,9), B' = (10,4,9), C' = (12,12,9), times 7.

Writes files/prism-pyramids/assembled.glb: the frame as the mesh "fixed",
and the pyramids as "part1", "part2", "part3", each in its own color. It
prints the direction in which each pyramid leaves the prism, for models.json.
"""
import itertools, json, re, struct, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) / "prisem_patition_peramids_of_equle_vol"
A, B, C = np.array([0, 0, 0.]), np.array([5, 0, 0.]), np.array([7, 8, 0.])
S = np.array([5, 4, 9.])
A1, B1, C1 = A + S, B + S, C + S
TARGETS = {1: [A1, A, B, C], 2: [A1, B, C, B1], 3: [A1, C, C1, B1]}       # the pyramids of the text
PRINTED = {1: [[0, 0, 0], [5, 0, 0], [7, 8, 0], [5, 4, 9]],               # the points of pyr1/2/3.scad
           2: [[0, 0, 0], [11.045, 0, 0], [3.803, 7.317, 0], [8.782, -0.190, 4.454]],
           3: [[0, 0, 0], [10.296, 0, 0], [7.770, 7.850, 0], [8.839, -1.743, 4.454]]}
COLORS = {"fixed": (200, 200, 200), 1: (220, 60, 50), 2: (60, 130, 220), 3: (240, 190, 40)}


def read_stl(p):
    data = p.read_bytes()
    if data[:5].lower() == b"solid" and b"facet" in data[:1000]:
        v = np.array(re.findall(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", data), dtype=np.float64).reshape(-1, 3)
    else:
        n = struct.unpack("<I", data[80:84])[0]
        rec = np.frombuffer(data, dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")], count=n, offset=84)
        v = rec["v"].reshape(-1, 3).astype(np.float64)
    P, inv = np.unique(v.round(5), axis=0, return_inverse=True)
    return P, inv.reshape(-1, 3)


def rigid(src, dst):
    """The rotation R and translation t with R src + t = dst (Kabsch), and the largest error."""
    cs, cd = src.mean(0), dst.mean(0)
    U, _, Vt = np.linalg.svd((src - cs).T @ (dst - cd))
    D = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))])
    R = Vt.T @ D @ U.T
    t = cd - R @ cs
    return R, t, np.abs(src @ R.T + t - dst).max()


def place(k):
    """The rigid motion that takes printed pyramid k to its place, found over all orders of the corners."""
    src, dst = np.array(PRINTED[k]), np.array(TARGETS[k])
    best = min((rigid(src, dst[list(p)]) for p in itertools.permutations(range(4))), key=lambda r: r[2])
    assert best[2] < 0.01, (k, best[2])
    return best[0], best[1] * 7      # the .scad files scale by 7 after placing the points


def to_y_up(P):
    return np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1)    # as tools/convert does


def main():
    parts = {}
    P, F = read_stl(SRC / "box_greed_frame_based_10_rnd.stl")
    parts["fixed"] = (P, F, COLORS["fixed"])
    centers = {}
    for k in (1, 2, 3):
        P, F = read_stl(SRC / f"pyr{k}_rnd_1.stl")
        R, t = place(k)
        P = P @ R.T + t
        parts[f"part{k}"] = (P, F, COLORS[k])
        centers[k] = np.array(TARGETS[k]).mean(0) * 7
    # how each pyramid leaves: up out of the open top, then away from the middle of the prism
    mid = np.mean([centers[k] for k in centers], 0)
    out = {}
    for k in centers:
        d = centers[k] - mid; d[2] = 0; d /= np.linalg.norm(d)
        out[k] = d
    sys.path.insert(0, str(ROOT / "tools"))
    from psolids import write
    glb = {}
    for name, (P, F, col) in parts.items():
        glb[name] = (to_y_up(P).astype(np.float32), np.tile(np.array(col, np.uint8), (len(P), 1)), F)
    write(ROOT / "files/prism-pyramids/assembled.glb", glb)
    print(json.dumps({"parts": [to_y_up(out[k][None])[0].round(3).tolist() for k in (1, 2, 3)]}))


if __name__ == "__main__":
    main()
