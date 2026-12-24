#!/usr/bin/env python3
"""Build the site from data/models.json and content/.

    python3 tools/build.py                 # pages only
    python3 tools/build.py --downloads DIR # also the download files, from the
                                           # To_print folder of the archive

Writes index.html, models/<id>/index.html and, with --downloads,
files/<id>/download/*.
"""
import argparse
import hashlib
import html
import json
import re
import shutil
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
BASE_URL = "https://rami5743.github.io/3d_pub/"

SITE = {"he": "מודלים מתמטיים בתלת־ממד", "en": "Mathematical models in 3D"}

PALETTE = [
    ("#d9a441", "זהב", "Gold"),
    ("#c0504d", "אדום", "Red"),
    ("#3f7fbf", "כחול", "Blue"),
    ("#5a9e6f", "ירוק", "Green"),
    ("#8e6bbf", "סגול", "Purple"),
    ("#ebe6da", "לבן שבור", "Off-white"),
    ("#4a4a4a", "אפור כהה", "Dark gray"),
]

FORMAT = {".stl": "STL", ".wrl": "VRML", ".3mf": "3MF", ".zip": "ZIP"}


def esc(s):
    return html.escape(s, quote=True)


def he_text(s):
    """Escape a Hebrew string and mark the Latin symbols in it (SL₂(ℝ), A₃) as kept on purpose."""
    out, pos = [], 0
    for m in re.finditer(r"[A-Za-z][A-Za-z0-9₀-₉ℝ()]*", s):
        out.append(esc(s[pos:m.start()]))
        out.append(f'<span translate="no">{esc(m.group(0))}</span>')
        pos = m.end()
    out.append(esc(s[pos:]))
    return "".join(out)


def bi(he, en, tag="span", attrs=""):
    """The same text twice, one per language."""
    a = f" {attrs}" if attrs else ""
    return f'<{tag}{a} data-l="he">{he}</{tag}><{tag}{a} data-l="en" lang="en-US">{en}</{tag}>'


def lang_pieces():
    src = (ROOT / "tools" / "lang-switch.html").read_text()
    # each piece starts at the beginning of a line; the comments only mention them
    script = re.search(r"^<script>$.*?^</script>", src, re.S | re.M).group(0)
    style = re.search(r"^<style>$(.*?)^</style>", src, re.S | re.M).group(1)
    nav = re.search(r'^<nav class="lang-switch".*?^</nav>', src, re.S | re.M).group(0)
    return script, style, nav


LANG_SCRIPT, LANG_STYLE, LANG_NAV = lang_pieces()


def head(title_he, title_en, path, prefix, extra=""):
    url = BASE_URL + path
    return f"""<!doctype html>
<html lang="he" dir="rtl" data-title-he="{esc(title_he)}" data-title-en="{esc(title_en)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title_he)}</title>
{LANG_SCRIPT}
<script>document.documentElement.classList.add("js");</script>
<link rel="alternate" hreflang="he" href="{url}">
<link rel="alternate" hreflang="en-US" href="{url}?lang=en">
<link rel="alternate" hreflang="x-default" href="{url}">
<link rel="icon" type="image/svg+xml" href="{prefix}assets/icon.svg">
<script async src="https://rami5743.github.io/count.js"></script>
<link rel="stylesheet" href="{prefix}assets/site.css">
<style>{LANG_STYLE}</style>
{extra}</head>
<body>
<header class="top">
  <a class="brand" href="{prefix}" data-href-en="{prefix}?lang=en">{bi(SITE["he"], SITE["en"])}</a>
  {LANG_NAV}
</header>
"""


def field_links(m, fields, pre):
    """The categories of a model, each a link to the gallery showing that category (with its subcategories) only."""
    return " · ".join(f'<a class="cat-link" href="{pre}?cat={f}" data-href-en="{pre}?cat={f}&amp;lang=en">'
                      f'{bi(fields[f]["he"], fields[f]["en"])}</a>' for f in m["fields"])


# ---------------------------------------------------------------- downloads

def stl_to_binary(src, dst):
    """Write an STL as binary STL (ASCII files are five times larger)."""
    data = src.read_bytes()
    is_ascii = data[:5].lower() == b"solid" and b"facet" in data[:1000]
    if not is_ascii:
        # some binary files carry color in the header; keep the geometry only
        n = struct.unpack("<I", data[80:84])[0]
        body = np.frombuffer(data, dtype=np.uint8, count=n * 50, offset=84).reshape(n, 50).copy()
        body[:, 48:50] = 0
        dst.write_bytes(b"binary STL".ljust(80, b" ") + struct.pack("<I", n) + body.tobytes())
        return
    nums = re.findall(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", data)
    v = np.array(nums, dtype=np.float32).reshape(-1, 3, 3)
    nrm = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    ln = np.linalg.norm(nrm, axis=1, keepdims=True)
    nrm = np.divide(nrm, ln, out=np.zeros_like(nrm), where=ln > 0)
    rec = np.zeros(len(v), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    rec["n"], rec["v"] = nrm, v
    dst.write_bytes(b"binary STL".ljust(80, b" ") + struct.pack("<I", len(v)) + rec.tobytes())


def downloads_of(m):
    """(file name, source path in To_print, name he, name en) for each download."""
    out = []
    if "options" in m:
        # versions with a list of files share them: one download per file, named as it is
        seen = {}
        for v in m["versions"]:
            for x in v["files"]:
                fname = Path(x["src"]).name
                if fname not in seen:
                    seen[fname] = (fname, x["src"], x["name"]["he"], x["name"]["en"])
        return list(seen.values())
    for v in m["versions"]:
        for x in v.get("files", []):   # downloads named as they are
            out.append((Path(x["src"]).name, x["src"], x["name"]["he"], x["name"]["en"]))
        if "src" not in v:          # shown only, or with its own list of files
            continue
        ext = Path(v["src"]).suffix.lower()
        out.append((f'{m["id"]}-{v["key"]}{ext}', v["src"], v["name"]["he"], v["name"]["en"]))
        for x in v.get("extra", []):
            ext = Path(x["src"]).suffix.lower()
            slug = re.sub(r"[^a-z0-9]+", "-", x["name"]["en"].lower()).strip("-")
            out.append((f'{m["id"]}-{v["key"]}-{slug}{ext}', x["src"],
                        f'{v["name"]["he"]}, {x["name"]["he"]}', f'{v["name"]["en"]}, {x["name"]["en"]}'))
    return out


def fixed_path(src_dir, src):
    """Where tools/fix_downloads.py puts a repaired copy of an STL download."""
    rel = (src_dir / src).resolve().relative_to(src_dir.resolve().parent)
    return src_dir.resolve().parent / "regenerated" / "fixed" / rel


def make_downloads(models, src_dir):
    for m in models:
        d = ROOT / "files" / m["id"] / "download"
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True)
        for fname, src, _, _ in downloads_of(m):
            s = src_dir / src
            if fixed_path(src_dir, src).exists():   # a repaired copy: a closed solid
                s = fixed_path(src_dir, src)
            if s.suffix.lower() == ".stl":
                stl_to_binary(s, d / fname)
            else:
                shutil.copyfile(s, d / fname)
            print(f"  {d / fname}  {(d / fname).stat().st_size / 1e6:.1f} MB")


# ---------------------------------------------------------------- pages

def glb_has_color(path):
    data = path.read_bytes()
    n = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20:20 + n])
    return any("COLOR_0" in p["attributes"] for mesh in gltf["meshes"] for p in mesh["primitives"])


def size_text(nbytes):
    if nbytes < 1e6:
        k = max(1, round(nbytes / 1e3))
        return f"{k} ק״ב", f"{k} KB"
    s = f"{nbytes / 1e6:.1f}"
    return f"{s} מ״ב", f"{s} MB"


def see_also(m, pre):
    """Links to related models, or nothing."""
    ids = m.get("see_also", [])
    if not ids:
        return ""
    items = "".join(f'<li><a href="{pre}models/{i}/" data-href-en="{pre}models/{i}/?lang=en">'
                    f'{bi(he_text(BY_ID[i]["full"]["he"]), esc(BY_ID[i]["full"]["en"]))}</a></li>\n' for i in ids)
    return f'<section class="see-also">\n<h2>{bi("ראו גם", "See also")}</h2>\n<ul>\n{items}</ul>\n</section>\n'


BY_ID = {}


def model_page(m, fields):
    mid = m["id"]
    title_he = f'{m["full"]["he"]} · {SITE["he"]}'
    title_en = f'{m["full"]["en"]} · {SITE["en"]}'
    pre = "../../"
    versions = []
    for v in m["versions"]:
        glb = ROOT / "files" / mid / f'{v["key"]}.glb'
        versions.append({"key": v["key"], "glb": f'{pre}files/{mid}/{v["key"]}.glb', "colored": glb_has_color(glb),
                         "flip": v.get("flip", False)})
        if mid == "cubic-discriminant" and glb.exists():
            versions[-1]["glb"] += "?v=" + hashlib.sha256(glb.read_bytes()).hexdigest()[:12]
        for k in ("opts", "turn"):
            if k in v:
                versions[-1][k] = v[k]
    default_v = m.get("thumb", {}).get("version", m["versions"][0]["key"])
    any_colored = any(v["colored"] for v in versions)
    view = {k: m["thumb"][k] for k in ("az", "el", "zoom") if k in m.get("thumb", {})}
    data = {"versions": versions, "default": default_v, "color": m["color"], "view": view}
    if "options" in m:
        data["options"] = [o["id"] for o in m["options"]]

    viewer_map = ""
    if mid == "cubic-discriminant":
        viewer = ROOT / "assets" / "viewer.js"
        digest = hashlib.sha256(viewer.read_bytes()).hexdigest()[:12]
        viewer_map = f'"{pre}assets/viewer.js": "{pre}assets/viewer.js?v={digest}", '
    importmap = f"""<script type="importmap">{{"imports": {{{viewer_map}"three": "{pre}assets/vendor/three/three.module.js", "three/addons/": "{pre}assets/vendor/three/addons/"}}}}</script>
<link rel="modulepreload" href="{pre}assets/vendor/three/three.core.js">
"""
    out = [head(title_he, title_en, f"models/{mid}/", pre, importmap)]
    out.append('<main class="model">\n')
    back = (f'<a class="back" href="{pre}" data-href-en="{pre}?lang=en"><span class="arrow" aria-hidden="true">←</span>'
            f'{bi("חזרה למודלים", "Back to the models")}</a>')
    out.append(back + "\n")
    out.append(f'<h1>{bi(he_text(m["full"]["he"]), esc(m["full"]["en"]))}</h1>\n')
    if "subtitle" in m:
        out.append(f'<p class="subtitle">{bi(he_text(m["subtitle"]["he"]), esc(m["subtitle"]["en"]))}</p>\n')
    out.append(f'<p class="meta">{field_links(m, fields, pre)} · {m["year"]}</p>\n')

    # viewer
    out.append(f"""<section class="stage" id="stage">
  <div class="viewer" id="viewer">
    <img class="poster" src="{pre}thumbs/{mid}.jpg" alt="{esc(m["full"]["he"])}" width="640" height="640">
    <div class="spinner" aria-hidden="true"></div>
    <p class="error" hidden>{bi("לא הצלחנו להציג את המודל בדפדפן הזה.", "The model could not be shown in this browser.")}</p>
  </div>
  <div class="tools js-only">
    <button type="button" id="reset"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4.5h4.5"/></svg>{bi("מבט התחלתי", "Reset view")}</button>
    <button type="button" id="rotate" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5c4.4 0 8 1.8 8 4s-3.6 4-8 4-8-1.8-8-4 3.6-4 8-4z"/><path d="M14 16l-2 2.5 2 2.5"/><path d="M20 9v4c0 2.2-3.6 4-8 4"/></svg>{bi("סיבוב אוטומטי", "Auto-rotate")}</button>
    <button type="button" id="fullscreen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>{bi("מסך מלא", "Full screen")}</button>
  </div>
  <p class="hint js-only">{bi("גררו כדי לסובב, גללו או צבטו כדי להתקרב.", "Drag to rotate; scroll or pinch to zoom.")}</p>
</section>
""")
    if any("turn" in v for v in m["versions"]):
        s = m["slider"]          # the label of the slider and a line on what it does
        out.append(f'''<div class="turn js-only"><label for="turn">{bi(s["he"], s["en"])}</label>
  <input id="turn" type="range" min="0" max="1000" step="1" value="0"><output id="turnval" translate="no"></output></div>
<p class="hint js-only">{bi(s["hint_he"], s["hint_en"])}</p>
''')

    # controls
    out.append('<section class="panel js-only">\n')
    if "options" in m:
        for o in m["options"]:
            out.append(f'<div class="group" role="group" data-optgroup="{o["id"]}" aria-labelledby="ol-{o["id"]}"><h2 id="ol-{o["id"]}">{bi(o["name"]["he"], o["name"]["en"])}</h2><div class="choices">\n')
            for x in o["values"]:
                out.append(f'  <button type="button" class="choice" data-opt="{o["id"]}" data-val="{x["v"]}" aria-pressed="false">{bi(he_text(x["he"]), esc(x["en"]))}</button>\n')
            out.append("</div></div>\n")
    elif len(m["versions"]) > 1:
        out.append(f'<div class="group" role="group" aria-labelledby="vl"><h2 id="vl">{bi("גרסה", "Version")}</h2><div class="choices">\n')
        for v in m["versions"]:
            out.append(f'  <button type="button" class="choice" data-version="{v["key"]}" aria-pressed="false">{bi(he_text(v["name"]["he"]), esc(v["name"]["en"]))}</button>\n')
        out.append("</div></div>\n")
    out.append(f'<div class="group" role="group" aria-labelledby="cl"><h2 id="cl">{bi("צבע", "Color")}</h2><div class="swatches">\n')
    if any_colored:
        out.append(f'  <button type="button" class="swatch original" data-color="original" aria-pressed="false"><span class="chip"></span>{bi("הצבעים של המודל", "Model colors")}</button>\n')
    for hexc, he, en in PALETTE:
        out.append(f'  <button type="button" class="swatch" data-color="{hexc}" aria-pressed="false"><span class="chip" style="background:{hexc}"></span><span class="sr">{bi(he, en)}</span></button>\n')
    out.append(f'  <label class="swatch custom"><input type="color" id="custom" value="{m["color"]}"><span>{bi("צבע אחר", "Other color")}</span></label>\n')
    out.append("</div></div>\n</section>\n")

    # downloads
    out.append(f'<section class="downloads"><h2>{bi("הורדת קבצים", "Download files")}</h2>\n')
    if "options" in m:
        has3mf = any(Path(x[1]).suffix.lower() == ".3mf" for x in downloads_of(m))
        tail_he = " קבצי <span translate=\"no\">3MF</span> שומרים גם את הצבעים." if has3mf else ""
        tail_en = " 3MF files also keep the colors." if has3mf else ""
        out.append(f'<p class="note">{bi("הקבצים של הבחירה הנוכחית. קבצי <span translate=\"no\">STL</span> מתאימים להדפסה בתלת־ממד." + tail_he, "The files of the current choice. STL files are ready for 3D printing." + tail_en)}</p>\n<ul>\n')
    else:
        exts = {Path(x[1]).suffix.lower() for x in downloads_of(m)}
        he = "קבצי <span translate=\"no\">STL</span> מתאימים להדפסה בתלת־ממד."
        en = "STL files are ready for 3D printing."
        if ".wrl" in exts:
            he += " קבצי <span translate=\"no\">VRML</span> שומרים גם את הצבעים."; en += " VRML files also keep the colors."
        if ".zip" in exts:
            he += " קובץ <span translate=\"no\">ZIP</span> מכיל את כל החלקים של ערכה, כל אחד בקובץ <span translate=\"no\">STL</span>, ודף הוראות."
            en += " A ZIP file holds all the parts of a kit, each in an STL file, and a page of instructions."
        out.append(f'<p class="note">{bi(he, en)}</p>\n<ul>\n')
    users = {}
    if "options" in m:
        for v in m["versions"]:
            for x in v["files"]:
                users.setdefault(Path(x["src"]).name, []).append(v["key"])
    for fname, src, he, en in downloads_of(m):
        p = ROOT / "files" / mid / "download" / fname
        ext = Path(fname).suffix.lower()
        sh, se = size_text(p.stat().st_size) if p.exists() else ("", "")
        dv = f' data-versions="{" ".join(users[fname])}"' if fname in users else ""
        rev = ""
        if mid == "cubic-discriminant" and p.exists():
            rev = "?v=" + hashlib.sha256(p.read_bytes()).hexdigest()[:12]
        out.append(f'  <li{dv}><a href="{pre}files/{mid}/download/{fname}{rev}" download>'
                   f'<span class="name">{bi(he_text(he), esc(en))}</span>'
                   f'<span class="fmt" translate="no">{FORMAT[ext]}</span>'
                   f'<span class="size">{bi(sh, se)}</span></a></li>\n')
    out.append("</ul></section>\n")

    # text
    he_txt = (ROOT / "content" / f"{mid}.he.html").read_text().strip()
    en_txt = (ROOT / "content" / f"{mid}.en.html").read_text().strip()
    note = bi("הטקסט הבא נכתב על ידי מכונה ולא נבדק כראוי עדיין. הערות יתקבלו בברכה.", "The following text was written by a machine and has not yet been properly checked. Comments are welcome.")
    out.append(f'<article class="text">\n<p class="meta machine-note">{note}</p>\n<div data-l="he">\n{he_txt}\n</div>\n<div data-l="en" lang="en-US">\n{en_txt}\n</div>\n</article>\n')
    out.append(see_also(m, pre))
    out.append(f'<p class="meta cats-bottom">{bi("קטגוריות:", "Categories:")} {field_links(m, fields, pre)}</p>\n')
    out.append(f'<p class="back-bottom">{back}</p>\n')
    out.append("</main>\n")
    out.append(f'<script type="application/json" id="model-data">{json.dumps(data)}</script>\n')
    out.append(f'<script type="module" src="{pre}assets/model.js"></script>\n</body>\n</html>\n')
    return "".join(out)


def ancestors(f, fields):
    """The categories above f in the tree, nearest first."""
    out = []
    while fields[f].get("parent"):
        f = fields[f]["parent"]
        out.append(f)
    return out


def leaf_fields(m, fields):
    """A model's categories without those implied by a deeper category it has:
    a model in "surfaces" is shown or hidden by that box, not by "topology"."""
    above = {a for f in m["fields"] for a in ancestors(f, fields)}
    return [f for f in m["fields"] if f not in above]


def cat_tree(k, fields, depth=0):
    """The box of category k, followed by the boxes of its subcategories, at any depth."""
    f = fields[k]
    par = f' data-parent="{f["parent"]}"' if f.get("parent") else ""
    cls = "cat sub" if depth else "cat"
    out = [f'{"  " * (depth + 3)}<label class="{cls}" style="--depth:{depth}"><input type="checkbox" value="{k}"{par} checked>{bi(f["he"], f["en"])}</label>\n']
    for c, g in fields.items():
        if g.get("parent") == k:
            out += cat_tree(c, fields, depth + 1)
    return out


def index_page(models, fields):
    out = [head(SITE["he"], SITE["en"], "", "")]
    out.append('<main class="gallery">\n')
    out.append(f'<h1>{bi(SITE["he"], SITE["en"])}</h1>\n')

    out.append('<div class="controls js-only">\n')
    out.append('  <div class="ctl-side">\n')
    out.append(f'  <label class="search"><span class="label">{bi("חיפוש", "Search")}</span><input type="search" id="q" autocomplete="off"></label>\n')
    out.append(f'  <div class="group" role="group" aria-labelledby="sl"><span class="label" id="sl">{bi("מיון", "Sort")}</span>\n')
    for k, he, en in [("field", "לפי קטגוריה", "By category"), ("name", "לפי שם", "By name"),
                      ("new", "חדשים קודם", "Newest first"), ("old", "ישנים קודם", "Oldest first")]:
        out.append(f'    <button type="button" class="chip-btn" data-sort="{k}" aria-pressed="{"true" if k == "field" else "false"}">{bi(he, en)}</button>\n')
    out.append("  </div>\n  </div>\n")
    out.append(f'  <div class="cats" role="group" aria-labelledby="cl">\n    <div class="cats-head"><span class="label" id="cl">{bi("קטגוריות", "Categories")}</span>'
               f'<span class="cat-actions"><button type="button" class="link-btn" id="cats-all">{bi("בחר הכל", "Select all")}</button>'
               f'<button type="button" class="link-btn" id="cats-none">{bi("נקה הכל", "Clear all")}</button></span></div>\n    <div class="cat-tree">\n')
    # a tree: each top category with its subcategories indented under it
    for k, f in fields.items():
        if not f.get("parent"):
            out.append('    <div class="cat-group">\n' + "".join(cat_tree(k, fields)) + "    </div>\n")
    out.append("    </div>\n  </div>\n</div>\n")

    out.append('<ul class="grid" id="grid">\n')
    order = list(fields)
    for i, m in enumerate(models):
        search = " ".join([m["name"]["he"], m["name"]["en"], m["full"]["he"], m["full"]["en"]]
                          + [fields[f][l] for f in m["fields"] for l in ("he", "en")]).lower()
        href = f'models/{m["id"]}/'
        out.append(
            f'<li class="card" data-i="{i}" data-year="{m["year"]}" data-fields="{" ".join(leaf_fields(m, fields))}" '
            f'data-field-rank="{order.index(m["fields"][0])}" '
            f'data-name-he="{esc(m["full"]["he"])}" data-name-en="{esc(m["full"]["en"])}" data-search="{esc(search)}">\n'
            f'  <a class="thumb" href="{href}" data-href-en="{href}?lang=en" tabindex="-1" aria-hidden="true">'
            f'<img src="thumbs/{m["id"]}.jpg" alt="{esc(m["full"]["he"])}" width="640" height="640" loading="lazy"></a>\n'
            f'  <h2><a href="{href}" data-href-en="{href}?lang=en">{bi(he_text(m["full"]["he"]), esc(m["full"]["en"]))}</a></h2>\n'
            f'  <p class="meta">{field_links(m, fields, "")} · {m["year"]}</p>\n'
            f"</li>\n")
    out.append("</ul>\n")
    out.append(f'<p class="empty" id="empty" hidden>{bi("אין מודלים שמתאימים לחיפוש.", "No models match the search.")}</p>\n')
    out.append("</main>\n")
    out.append('<script src="assets/gallery.js" defer></script>\n</body>\n</html>\n')
    return "".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--downloads", type=Path, help="the To_print folder of the archive")
    args = ap.parse_args()
    d = json.loads((ROOT / "data" / "models.json").read_text())
    fields, models = d["fields"], d["models"]
    BY_ID.update({m["id"]: m for m in models})
    if args.downloads:
        make_downloads(models, args.downloads)
    # a model marked "hidden" gets its page, but no card in the gallery
    (ROOT / "index.html").write_text(index_page([m for m in models if not m.get("hidden")], fields))
    for m in models:
        p = ROOT / "models" / m["id"] / "index.html"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(model_page(m, fields))
    print(f"built index.html and {len(models)} model pages")


if __name__ == "__main__":
    main()
