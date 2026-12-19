#!/usr/bin/env python3
"""The cube and the icosahedron of the repository PSolidsSym, with the choices of its own page
(the unreinforced, rounded and thick versions left out).

    python3 tools/psolids.py <folder holding PSolidsSym's web/ and models/>

Writes the versions of "cube-symmetries" and "icosahedron-symmetries" into data/models.json,
and files/<id>/<key>.glb from PSolidsSym's web/*.glb. Each of
those files has two meshes: "fixed" (the base, or the ring) and "moving"
(the body, or the stand with the body), which the page's slider turns about
the vertical axis through the origin, as on PSolidsSym's own page.
"""
import json, struct, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]).resolve()
REL = "../sources/PSolidsSym/"          # the same folder, as build.py reaches it from To_print

# id: (web prefix, body file, body name he/en, body-with-axis name he/en, axes (name, turn step), thumb)
SOLIDS = {
    "icosahedron-symmetries": ("", "icosahedron_solid_octahedra", "icosahedron_stand_",
                               ("העשרימון והתמניונים", "The icosahedron and the octahedra"),
                               ("העשרימון עם הציר", "The icosahedron with the axis"),
                               [("axis5", 72), ("axis3", 120), ("axis2", 180)]),
    "cube-symmetries": ("cube_", "cube_diagonals", "cube_stand_",
                        ("הקובייה והאלכסונים", "The cube and the diagonals"),
                        ("הקובייה עם הציר", "The cube with the axis"),
                        [("axis4", 90), ("axis3", 120), ("axis2", 180)]),
}
KINDS = [("simple", "גרסה פשוטה", "Simple version"),
         ("axis", "גרסה עם ציר", "Version with an axis")]
RELIEF = [("", "עם תבליט", "With relief"), ("flat", "בלי תבליט", "Without relief")]
CT = {5126: "<f4", 5121: "u1", 5123: "<u2", 5125: "<u4"}
NC = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}


def read_parts(path):
    """{"fixed"|"moving": (positions, colors 0-255, triangles)} of a PSolidsSym web model."""
    b = path.read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    g = json.loads(b[20:20 + n]); start = 20 + n + 8

    def acc(i):
        a = g["accessors"][i]; bv = g["bufferViews"][a["bufferView"]]
        dt = np.dtype(CT[a["componentType"]]); nc = NC[a["type"]]
        stride = bv.get("byteStride", dt.itemsize * nc)
        off = start + bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        raw = np.frombuffer(b, np.uint8, (a["count"] - 1) * stride + dt.itemsize * nc, off)
        return np.lib.stride_tricks.as_strided(raw, (a["count"], dt.itemsize * nc), (stride, 1)).copy().view(dt).reshape(a["count"], nc)
    parts = {"fixed": [], "moving": []}
    for node in g["nodes"]:
        if "mesh" not in node:
            continue
        assert not any(k in node for k in ("matrix", "translation", "rotation", "scale"))
        part = node["name"].split("_")[0]
        group = "moving" if part in ("stand", "body") else "fixed"
        for prim in g["meshes"][node["mesh"]]["primitives"]:
            P = acc(prim["attributes"]["POSITION"]).astype(np.float32)
            F = acc(prim["indices"]).reshape(-1, 3).astype(np.int64)
            rgb = g["materials"][prim["material"]]["pbrMetallicRoughness"]["baseColorFactor"][:3]
            C = np.tile(np.round(np.array(rgb) * 255).astype(np.uint8), (len(P), 1))
            parts[group].append((P, C, F))
    out = {}
    for k, lst in parts.items():
        P, C, F, off = [], [], [], 0
        for p, c, f in lst:
            P.append(p); C.append(c); F.append(f + off); off += len(p)
        out[k] = (np.vstack(P), np.vstack(C), np.vstack(F))
    return out


def write(path, parts):
    bufs, views, accs, meshes, nodes = [], [], [], [], []

    def add(arr, comp, typ, target, stride=None, minmax=False, norm=False):
        off = sum(len(x) for x in bufs)
        data = arr.tobytes(); data += b"\0" * (-len(data) % 4); bufs.append(data)
        v = {"buffer": 0, "byteOffset": off, "byteLength": arr.nbytes, "target": target}
        if stride: v["byteStride"] = stride
        views.append(v)
        a = {"bufferView": len(views) - 1, "componentType": comp, "count": len(arr), "type": typ}
        if minmax: a["min"] = arr.min(0).tolist(); a["max"] = arr.max(0).tolist()
        if norm: a["normalized"] = True
        accs.append(a); return len(accs) - 1
    for name, (P, C, F) in parts.items():
        c4 = np.zeros((len(C), 4), "u1"); c4[:, :3] = C
        small = len(P) < 65536
        attrs = {"POSITION": add(P.astype("<f4"), 5126, "VEC3", 34962, minmax=True),
                 "COLOR_0": add(c4, 5121, "VEC3", 34962, stride=4, norm=True)}
        ind = add(F.reshape(-1).astype("<u2" if small else "<u4"), 5123 if small else 5125, "SCALAR", 34963)
        meshes.append({"name": name, "primitives": [{"attributes": attrs, "indices": ind}]})
        nodes.append({"name": name, "mesh": len(meshes) - 1})
    binb = b"".join(bufs)
    g = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes,
         "meshes": meshes, "buffers": [{"byteLength": len(binb)}], "bufferViews": views, "accessors": accs}
    j = json.dumps(g, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(binb)) +
                     struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(binb), 0x004E4942) + binb)


def files_of(solid, axis, kind, flat):
    """The downloads of a choice, as on PSolidsSym's page: (file base, name he, name en)."""
    _, body, stand, bn, an, _ = solid
    f = "_flat" if flat else ""
    if kind == "axis":
        return [(f"{body}_{axis}{f}", *an)]
    return [(body, *bn), (f"{stand}{axis}{f}", "המעמד", "The stand")]


def order(axis):
    n = axis[-1]
    return (f"ציר מסדר {n}", f"Axis of order {n}")


def main():
    data = json.loads((ROOT / "data/models.json").read_text())
    for mid, solid in SOLIDS.items():
        build(data, mid, solid)
    (ROOT / "data/models.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


def build(data, mid, solid):
    m = next(x for x in data["models"] if x["id"] == mid)
    web_prefix, axes = solid[0], solid[5]
    out = ROOT / "files" / mid
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.glb"):
        old.unlink()
    versions = []
    for axis, step in axes:
        ah, ae = order(axis)
        for kind, kh, ke in KINDS:
            for flat, rh, re_ in RELIEF:
                key = "-".join(x for x in (axis, kind, flat) if x)
                web = ("" if kind == "axis" else "simple_") + web_prefix + axis + ("_flat" if flat else "")
                write(out / f"{key}.glb", read_parts(SRC / "web" / f"{web}.glb"))
                files = []
                for base, nh, ne in files_of(solid, axis, kind, flat):
                    for ext in (".stl", ".3mf"):
                        assert (SRC / "models" / f"{base}{ext}").exists(), base + ext
                        files.append({"src": f"{REL}models/{base}{ext}", "name": {"he": nh, "en": ne}})
                versions.append({"key": key, "glb": True, "opts": {"axis": axis, "kind": kind, "relief": flat},
                                 "turn": {"step": step, "mode": "axis" if kind == "axis" else "lift"},
                                 "name": {"he": f"{ah}, {kh}, {rh}", "en": f"{ae}, {ke}, {re_}"},
                                 "files": files})
    m["options"] = [
        {"id": "axis", "name": {"he": "ציר", "en": "Axis"}, "values": [{"v": a, "he": order(a)[0], "en": order(a)[1]} for a, _ in axes]},
        {"id": "kind", "name": {"he": "גרסה", "en": "Version"}, "values": [{"v": k, "he": h, "en": e} for k, h, e in KINDS]},
        {"id": "relief", "name": {"he": "תבליט", "en": "Relief"}, "values": [{"v": k, "he": h, "en": e} for k, h, e in RELIEF]}]
    m["versions"] = versions
    m["slider"] = {"he": "סיבוב סביב הציר", "en": "Turn about the axis",
                   "hint_he": "בגרסה עם ציר, הסרגל מסובב את הגוף סביב הציר. בשאר הגרסאות הוא מרים את הגוף מהמעמד, מסובב אותו ומוריד אותו בחזרה.",
                   "hint_en": "In the version with an axis, the slider turns the body about the axis. In the other versions it lifts the body off the stand, turns it, and puts it back."}
    m["thumb"] = {"version": f"{axes[0][0]}-axis", "el": 15}
    print(mid, len(versions), "versions")


if __name__ == "__main__":
    main()
