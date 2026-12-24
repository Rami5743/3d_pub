// Shows this site's gallery inside another page:
//   <div data-3d-gallery data-lang="en"></div>
//   <script src="https://rami5743.github.io/3d_pub/assets/embed.js" defer></script>
// The markup, the style and the script are read from this site at each
// visit, so the embedded gallery is always the current one. It lives in a
// shadow root, where the two pages' styles cannot reach each other. The
// embedding page keeps its own background and its own heading: the
// gallery's title is left out, and each model opens here, in a new tab.
(function () {
  "use strict";
  var base = new URL("../", document.currentScript.src);
  function abs(u) { return new URL(u, base).href; }
  function get(u) { return fetch(abs(u)).then(function (r) { return r.text(); }); }

  // The embedding page is light, so the gallery's dark scheme is dropped.
  function lightOnly(css) {
    var at = css.search(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{/);
    while (at >= 0) {
      var i = css.indexOf("{", at) + 1, depth = 1;
      while (depth && i < css.length) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; i++; }
      css = css.slice(0, at) + css.slice(i);
      at = css.search(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{/);
    }
    return css;
  }
  // Rules written for the whole page apply to the shadow root's host instead;
  // html[lang] and html[dir] become :host([lang]) and :host([dir]).
  function scoped(css) {
    return lightOnly(css).replace(/:root\b/g, ":host").replace(/(^|[}\s])body\s*\{/g, "$1:host {")
      .replace(/\bhtml(\[[^\]]*\])/g, ":host($1)");
  }

  var script = new Promise(function (ok, fail) {
    var s = document.createElement("script");
    s.src = abs("assets/gallery.js");
    s.onload = ok; s.onerror = fail;
    document.head.appendChild(s);
  });

  Promise.all([get("index.html"), get("assets/site.css")]).then(function (got) {
    var page = new DOMParser().parseFromString(got[0], "text/html");
    var css = scoped(got[1]) + Array.prototype.map.call(page.querySelectorAll("head style"), function (s) {
      return scoped(s.textContent);
    }).join("\n") + "\n:host { display: block; background: transparent; color-scheme: light; }\n" +
      // The rule above the controls separated them from the title, which is left out.
      ".controls { border-block-start: none; padding-block-start: 0; }\n";

    document.querySelectorAll("[data-3d-gallery]").forEach(function (host) {
      var lang = host.getAttribute("data-lang") === "he" ? "he" : "en";
      var main = page.querySelector("main").cloneNode(true);
      main.querySelectorAll("h1").forEach(function (e) { e.remove(); });
      main.querySelectorAll("[data-l]").forEach(function (e) {
        if (e.getAttribute("data-l") !== lang) e.remove();
      });
      main.querySelectorAll("a[href]").forEach(function (a) {
        a.setAttribute("href", abs(a.getAttribute("data-href-" + lang) || a.getAttribute("href")));
        a.target = "_blank";
        a.rel = "noopener";
      });
      main.querySelectorAll("img[src]").forEach(function (i) { i.setAttribute("src", abs(i.getAttribute("src"))); });
      // data-search-input="<id>": the embedding page's own search box, with
      // its own look, filters the gallery, and the gallery's box is left out.
      var outer = document.getElementById(host.getAttribute("data-search-input") || "");
      var search = main.querySelector(".search");
      if (outer && search) search.remove();

      host.lang = lang === "en" ? "en-US" : "he";
      host.dir = lang === "en" ? "ltr" : "rtl";
      var root = host.attachShadow({ mode: "open" });
      var style = document.createElement("style");
      style.textContent = css;
      root.append(style, document.importNode(main, true));
      if (outer && search) {
        // the gallery reads its search text from the box that it keeps hidden
        search.style.display = "none";
        root.appendChild(search);
        var inner = search.querySelector("input");
        outer.addEventListener("input", function () {
          inner.value = outer.value;
          inner.dispatchEvent(new Event("input"));
        });
        if (outer.form) outer.form.addEventListener("submit", function (e) { e.preventDefault(); });
      }
      script.then(function () { window.gallery3d(root, lang); });
    });
  });
})();
