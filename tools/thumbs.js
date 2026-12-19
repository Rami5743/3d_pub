#!/usr/bin/env node
// Renders one picture per model version (or per model) with tools/thumbs.html.
//   node tools/thumbs.js [all|cards] [outdir]
// "cards" renders thumbs/<id>.jpg from the model's "thumb" settings in data/models.json.
"use strict";
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..");
const mode = process.argv[2] || "cards";
const outdir = path.resolve(process.argv[3] || path.join(ROOT, "thumbs"));
const data = JSON.parse(fs.readFileSync(path.join(ROOT, "data/models.json"), "utf8"));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".glb": "model/gltf-binary" };
(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 640 }, deviceScaleFactor: 1 });
  page.on("console", m => { if (m.type() === "error") console.error(m.text()); });
  page.on("pageerror", e => console.error(e));
  await page.route("http://site.local/**", route => {
    const p = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: "" });
    route.fulfill({ status: 200, body: fs.readFileSync(p), contentType: TYPES[path.extname(p)] || "application/octet-stream" });
  });
  fs.mkdirSync(outdir, { recursive: true });
  const jobs = [];
  for (const m of data.models) {
    if (mode === "all") for (const v of m.versions) jobs.push({ out: `${m.id}--${v.key}.jpg`, flip: v.flip, src: `/files/${m.id}/${v.key}.glb`, color: (v.glb || (v.src || "").endsWith(".wrl")) ? "original" : m.color, t: m.thumb || {} });
    else { const t = m.thumb || {}; const key = t.version || m.versions[0].key; const v = m.versions.find(x => x.key === key);
      jobs.push({ out: `${m.id}.jpg`, flip: v.flip, src: `/files/${m.id}/${key}.glb`, color: t.color || ((v.glb || (v.src || "").endsWith(".wrl")) ? "original" : m.color), t }); }
  }
  for (const j of jobs) {
    const q = new URLSearchParams({ src: j.src, color: j.color, flip: j.flip ? "1" : "0" });
    for (const k of ["az", "el", "zoom", "bg"]) if (j.t[k] !== undefined) q.set(k, j.t[k]);
    await page.goto("http://site.local/tools/thumbs.html?" + q);
    await page.waitForFunction(() => window.done === true, null, { timeout: 120000 });
    await page.screenshot({ path: path.join(outdir, j.out), type: "jpeg", quality: 86 });
    console.log(j.out);
  }
  await browser.close();
})();
