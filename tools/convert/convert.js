#!/usr/bin/env node
// Converts every model version listed in data/models.json to files/<id>/<key>.glb.
//   node tools/convert/convert.js <folder holding the To_print files>
// Needs Playwright with Chromium.
"use strict";
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "../..");
const SRC = path.resolve(process.argv[2] || "");
const only = process.argv[3];
const data = JSON.parse(fs.readFileSync(path.join(ROOT, "data/models.json"), "utf8"));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".stl": "application/octet-stream", ".wrl": "model/vrml" };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("console", m => { if (m.type() === "error") console.error(m.text()); });
  await page.route("http://conv.local/**", async route => {
    const u = new URL(route.request().url());
    const p = u.pathname.startsWith("/src/") ? path.join(SRC, decodeURIComponent(u.pathname.slice(5))) : path.join(ROOT, decodeURIComponent(u.pathname));
    if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: "" });
    route.fulfill({ status: 200, body: fs.readFileSync(p), contentType: TYPES[path.extname(p)] || "application/octet-stream" });
  });
  await page.goto("http://conv.local/tools/convert/convert.html");
  await page.waitForFunction(() => window.ready === true);
  const report = {};
  for (const m of data.models) for (const v of m.versions) {
    if (only && m.id !== only) continue;
    if (!v.src) continue;                // made by another script (tools/psolids.py)
    const r = await page.evaluate(u => window.convert(u), "http://conv.local/src/" + encodeURIComponent(v.src));
    const out = path.join(ROOT, "files", m.id, v.key + ".glb");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(r.b64, "base64"));
    // fixes listed in models.json ("glbfix"), done by tools/glbfix.py
    for (const f of v.glbfix || []) require("child_process").execFileSync("python3", [path.join(ROOT, "tools/glbfix.py"), out, ...f], { stdio: "inherit" });
    report[m.id + "/" + v.key] = { tris: r.tris, verts: r.verts, colored: r.colored, box: r.box, kb: Math.round(fs.statSync(out).size / 1024) };
    console.log(m.id, v.key, r.tris, "tris", report[m.id + "/" + v.key].kb, "KB");
  }
  fs.writeFileSync(path.join(ROOT, "tools/convert/last-report.json"), JSON.stringify(report, null, 1));
  await browser.close();
})();
