#!/usr/bin/env python3
"""Small fixes to a converted model, files/<id>/<key>.glb, in place.

    python3 tools/glbfix.py FILE info
    python3 tools/glbfix.py FILE drop-small FRACTION   drop pieces with fewer triangles than FRACTION of the largest
    python3 tools/glbfix.py FILE up R G B              turn the model so that the plane of the pieces of
                                                       color (R, G, B) (0-255) is horizontal
    python3 tools/glbfix.py FILE align R G B X Y Z     turn the model, by the smallest rotation, so that the
                                                       mean of the points of color (R, G, B) points along (X, Y, Z)

The file must hold one mesh with POSITION, optional COLOR_0, and indices,
as tools/convert writes them.
"""
import json, struct, sys
import numpy as np

CT = {5126: "<f4", 5121: "u1", 5123: "<u2", 5125: "<u4"}
NC = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}


def read(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    g = json.loads(b[20:20 + n])
    binstart = 20 + n + 8
    prim = g["meshes"][0]["primitives"][0]

    def acc(i):
        a = g["accessors"][i]; bv = g["bufferViews"][a["bufferView"]]
        dt = np.dtype(CT[a["componentType"]]); nc = NC[a["type"]]
        stride = bv.get("byteStride", dt.itemsize * nc)
        start = binstart + bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        raw = np.frombuffer(b, np.uint8, (a["count"] - 1) * stride + dt.itemsize * nc, start)
        rows = np.lib.stride_tricks.as_strided(raw, (a["count"], dt.itemsize * nc), (stride, 1))
        return rows.copy().view(dt).reshape(a["count"], nc)
    P = acc(prim["attributes"]["POSITION"]).astype(np.float32)
    C = acc(prim["attributes"]["COLOR_0"]) if "COLOR_0" in prim["attributes"] else None
    if "indices" in prim:
        F = acc(prim["indices"]).reshape(-1, 3).astype(np.int64)
    else:
        F = np.arange(len(P)).reshape(-1, 3)
    return P, C, F


def write(path, P, C, F):
    P = P.astype("<f4")
    small = len(P) < 65536
    F = F.astype("<u2" if small else "<u4")
    parts, views, accs, attrs = [], [], [], {}
    def add(arr, comp, typ, target, minmax=False, norm=False, stride=None):
        off = sum(len(p) for p in parts)
        data = arr.tobytes(); data += b"\0" * (-len(data) % 4)
        parts.append(data)
        views.append({"buffer": 0, "byteOffset": off, "byteLength": arr.nbytes, "target": target})
        if stride: views[-1]["byteStride"] = stride
        a = {"bufferView": len(views) - 1, "componentType": comp, "count": len(arr), "type": typ}
        if minmax: a["min"] = arr.min(0).tolist(); a["max"] = arr.max(0).tolist()
        if norm: a["normalized"] = True
        accs.append(a); return len(accs) - 1
    attrs["POSITION"] = add(P, 5126, "VEC3", 34962, minmax=True)
    if C is not None:
        c4 = np.zeros((len(C), 4), "u1"); c4[:, :C.shape[1]] = C          # rows of 4 bytes, as glTF wants
        attrs["COLOR_0"] = add(c4, 5121, "VEC%d" % C.shape[1], 34962, norm=True, stride=4)
    ind = add(F.reshape(-1), 5123 if small else 5125, "SCALAR", 34963)
    binb = b"".join(parts)
    g = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
         "meshes": [{"primitives": [{"attributes": attrs, "indices": ind}]}],
         "buffers": [{"byteLength": len(binb)}], "bufferViews": views, "accessors": accs}
    j = json.dumps(g, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(binb))
    out += struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(binb), 0x004E4942) + binb
    open(path, "wb").write(out)


def pieces(P, F):
    """Label of the connected piece of each triangle (vertices at the same place count as one)."""
    _, vid = np.unique(P.round(4), axis=0, return_inverse=True)
    vid = vid.reshape(-1)
    parent = np.arange(vid.max() + 1)
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for a, b, c in vid[F]:
        ra, rb, rc = find(a), find(b), find(c)
        parent[rb] = ra; parent[find(rc)] = ra
    roots = np.array([find(x) for x in range(len(parent))])
    return roots[vid[F[:, 0]]]


def main():
    path, cmd = sys.argv[1], sys.argv[2]
    P, C, F = read(path)
    if cmd == "info":
        lab = pieces(P, F)
        u, cnt = np.unique(lab, return_counts=True)
        print(len(F), "triangles,", len(u), "pieces; largest:", sorted(cnt)[::-1][:12])
        for k in u[np.argsort(cnt)][:min(10, len(u))]:
            t = F[lab == k]; q = P[t.reshape(-1)]
            print("  piece", (lab == k).sum(), "tris, center", q.mean(0).round(1), "size", (q.max(0) - q.min(0)).round(2))
        return
    if cmd == "drop-small":
        lab = pieces(P, F)
        u, cnt = np.unique(lab, return_counts=True)
        keep = np.isin(lab, u[cnt >= float(sys.argv[3]) * cnt.max()])
        print("dropped", (~keep).sum(), "of", len(F), "triangles in", (cnt < float(sys.argv[3]) * cnt.max()).sum(), "pieces")
        F = F[keep]
    elif cmd == "align":
        col = np.array([int(x) for x in sys.argv[3:6]])
        sel = (C[:, :3].astype(int) == col).all(1)
        n = P[sel].astype(float).mean(0); n /= np.linalg.norm(n)
        y = np.array([float(x) for x in sys.argv[6:9]]); y /= np.linalg.norm(y)
        v = np.cross(n, y); s = np.linalg.norm(v); co = n @ y
        K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        R = np.eye(3) + K + K @ K * ((1 - co) / s**2)
        print("turned by", round(np.degrees(np.arccos(np.clip(co, -1, 1))), 2), "degrees")
        P = (P.astype(float) @ R.T).astype(np.float32)
    elif cmd == "up":
        col = np.array([int(x) for x in sys.argv[3:6]])
        sel = np.unique(F.reshape(-1)); sel = sel[(C[sel, :3].astype(int) == col).all(1)]
        Q = P[sel].astype(float); c = Q.mean(0)
        n = np.linalg.svd(Q - c)[2][2]
        if n[1] < 0: n = -n
        y = np.array([0.0, 1.0, 0.0]); v = np.cross(n, y); s = np.linalg.norm(v); co = n @ y
        K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        R = np.eye(3) + K + K @ K * ((1 - co) / s**2) if s > 1e-9 else np.eye(3)
        print("normal", n.round(4), "turned by", round(np.degrees(np.arccos(np.clip(co, -1, 1))), 2), "degrees")
        P = (P.astype(float) @ R.T).astype(np.float32)
    elif cmd == "floor":
        n = np.array([float(x) for x in sys.argv[3:6]]); n /= np.linalg.norm(n)
        y = np.array([0.0, -1.0, 0.0]); v = np.cross(n, y); s = np.linalg.norm(v); co = n @ y
        K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        R = np.eye(3) + K + K @ K * ((1 - co) / s**2) if s > 1e-9 else np.eye(3)
        P = (P.astype(float) @ R.T).astype(np.float32)
    used = np.unique(F.reshape(-1)); remap = np.full(len(P), -1); remap[used] = np.arange(len(used))
    write(path, P[used], None if C is None else C[used], remap[F])


if __name__ == "__main__":
    main()
