# Mathematical models in 3D

A website with 3D models of mathematical objects, made for 3D printing. Every
model can be turned around in the browser, shown in each of its versions and
in several colors, and downloaded. Each model page also explains the
mathematics behind the model. The site is in Hebrew and English: the bare
address is Hebrew, and `?lang=en` gives English.

## Layout

| Path | What it holds |
|---|---|
| `index.html` | The gallery, with search, filtering by field, and sorting. |
| `models/<id>/index.html` | One page per model. |
| `data/models.json` | The list of models: names, fields, year, versions, thumbnail view. |
| `content/<id>.he.html`, `content/<id>.en.html` | The text of each model page. |
| `files/<id>/<version>.glb` | Compact copies of the models, used by the viewer. |
| `files/<id>/download/` | The files offered for download (binary STL, VRML with colors). |
| `thumbs/<id>.jpg` | The gallery pictures. |
| `assets/` | The stylesheet, the scripts and a copy of three.js (MIT license). |
| `tools/` | The scripts that build all of the above. |

`index.html`, the model pages, the `.glb` files, the downloads and the
thumbnails are generated: change `data/models.json` or `content/`, then
rebuild.

## Building

The original model files are not part of this repository. Point the tools at
a folder that holds them, laid out as in `data/models.json`:

```bash
node tools/convert/convert.js /path/to/To_print
```

```bash
python3 tools/build.py --downloads /path/to/To_print
```

```bash
node tools/thumbs.js cards
```

`convert.js` and `thumbs.js` need Node with Playwright and Chromium;
`build.py` needs Python 3 with NumPy. Without `--downloads`, `build.py`
rebuilds only the pages.
