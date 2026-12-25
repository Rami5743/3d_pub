// Shows this site's gallery, or one model's page, inside another page:
//   <div data-3d-gallery data-lang="en"></div>
//   <div data-3d-model="boy-surface" data-lang="en"></div>
// data-lang is "he", "en", or "follow": the language of the page around it.
//   <script src="https://rami5743.github.io/3d_pub/assets/embed.js" defer></script>
// The markup, the style and the scripts are read from this site at each
// visit, so what is embedded is always the current version. It lives in a
// shadow root, where the two pages' styles cannot reach each other. The
// embedding page keeps its own background and its own heading: the title is
// left out.
//
// Links: by default a model opens here, in a new tab. A host may instead name
// pages of its own site that embed the gallery and the models:
//   data-gallery-href="index.html"      the gallery (also ?cat=<category>)
//   data-model-href="model.html?m="     a model, by appending its name
// A model host may take the model's name from its page's address:
//   data-3d-model-param="m"             model.html?m=boy-surface
//   data-title-target="<id>"            an element that gets the model's title
(function () {
  "use strict";
  var base = new URL("../", document.currentScript.src);
  function abs(u, from) { return new URL(u, from || base).href; }
  function get(u) {
    return fetch(abs(u)).then(function (r) {
      if (!r.ok) throw new Error(r.status + " " + u);
      return r.text();
    });
  }

  // The embedding page is light, so the dark scheme is dropped.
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
  function pageStyles(page, siteCss) {
    return scoped(siteCss) + Array.prototype.map.call(page.querySelectorAll("head style"), function (s) {
      return scoped(s.textContent);
    }).join("\n") + "\n:host { display: block; background: transparent; color-scheme: light; }\n";
  }

  // One language only; the other one's text is removed.
  function oneLanguage(main, lang) {
    main.querySelectorAll("[data-l]").forEach(function (e) {
      if (e.getAttribute("data-l") !== lang) e.remove();
    });
  }

  // Each link goes where the host says: a model or the gallery to the host's
  // own pages, everything else here or outside, in a new tab. A host that
  // follows its page's language gets both targets of each link, and the
  // link changes with the language.
  // A link to the host's own pages names the language when it is not the
  // host site's default (data-default-lang, Hebrew unless it says otherwise).
  function withLang(href, lang, host) {
    if (!lang || lang === (host.getAttribute("data-default-lang") || "he")) return href;
    return href + (href.indexOf("?") >= 0 ? "&" : "?") + "lang=" + lang;
  }
  function target(a, lang, from, host, tagged) {
    var gallery = host.getAttribute("data-gallery-href");
    var model = host.getAttribute("data-model-href");
    var u = new URL(a.getAttribute("data-href-" + lang) || a.getAttribute("data-href-he") || a.getAttribute("href"), from);
    var path = u.href.indexOf(base.href) === 0 ? u.pathname.slice(base.pathname.length) : null;
    var m = path !== null && /^models\/([^/]+)\/$/.exec(path);
    if (m && model) return { href: withLang(model + encodeURIComponent(m[1]), tagged && lang, host) };
    if (path === "" && gallery) {
      var cat = u.searchParams.get("cat");
      return { href: withLang(gallery + (cat ? "?cat=" + encodeURIComponent(cat) : ""), tagged && lang, host) };
    }
    if (u.hash && u.href.split("#")[0] === new URL(from).href.split("#")[0]) return { href: u.hash };
    return { href: u.href, outside: true };
  }
  function relink(main, lang, from, host) {
    main.querySelectorAll("a[href]").forEach(function (a) {
      if (!a.hasAttribute("data-href-he")) a.setAttribute("data-href-he", a.getAttribute("href"));
      var t;
      if (lang === "follow") {
        var he = target(a, "he", from, host, true), en = target(a, "en", from, host, true);
        a.setAttribute("data-to-he", he.href);
        a.setAttribute("data-to-en", en.href);
        t = he;
      } else {
        t = target(a, lang, from, host);
      }
      a.removeAttribute("data-href-he");
      a.removeAttribute("data-href-en");
      a.setAttribute("href", t.href);
      if (t.outside) { a.target = "_blank"; a.rel = "noopener"; }
    });
    main.querySelectorAll("img[src]").forEach(function (i) { i.setAttribute("src", abs(i.getAttribute("src"), from)); });
  }

  // data-lang="follow": the embedded page shows the language of the page
  // around it (its <html lang>), and turns when that page's "langchange"
  // event says the language changed.
  function pageLang() { return document.documentElement.lang.indexOf("en") === 0 ? "en" : "he"; }
  function follow(host, root) {
    function turn() {
      var lang = pageLang();
      host.lang = lang === "en" ? "en-US" : "he";
      host.dir = lang === "en" ? "ltr" : "rtl";
      root.querySelectorAll("a[data-to-he]").forEach(function (a) { a.setAttribute("href", a.getAttribute("data-to-" + lang)); });
    }
    turn();
    document.addEventListener("langchange", turn);
  }

  function mount(host, lang, css, main) {
    if (lang !== "follow") {
      host.lang = lang === "en" ? "en-US" : "he";
      host.dir = lang === "en" ? "ltr" : "rtl";
    }
    var root = host.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = css;
    root.append(style, document.importNode(main, true));
    return root;
  }

  function langOf(host) {
    var l = host.getAttribute("data-lang");
    return l === "follow" ? "follow" : l === "he" ? "he" : "en";
  }
  function oneOrBoth(main, lang) { if (lang !== "follow") oneLanguage(main, lang); }

  var siteCss = null;
  function css() { return siteCss || (siteCss = get("assets/site.css")); }

  // ---- the gallery ----
  var galleries = document.querySelectorAll("[data-3d-gallery]");
  if (galleries.length) {
    var galleryScript = new Promise(function (ok, fail) {
      var s = document.createElement("script");
      s.src = abs("assets/gallery.js");
      s.onload = ok; s.onerror = fail;
      document.head.appendChild(s);
    });
    Promise.all([get("index.html"), css()]).then(function (got) {
      var page = new DOMParser().parseFromString(got[0], "text/html");
      var style = pageStyles(page, got[1]) +
        // The rule above the controls separated them from the title, which is left out.
        ".controls { border-block-start: none; padding-block-start: 0; }\n";
      galleries.forEach(function (host) {
        var lang = langOf(host);
        var main = page.querySelector("main").cloneNode(true);
        main.querySelectorAll("h1").forEach(function (e) { e.remove(); });
        oneOrBoth(main, lang);
        relink(main, lang, base.href, host);
        // data-search-input="<id>": the embedding page's own search box, with
        // its own look, filters the gallery, and the gallery's box is left out.
        var outer = document.getElementById(host.getAttribute("data-search-input") || "");
        var search = main.querySelector(".search");
        if (outer && search) search.remove();
        var root = mount(host, lang, style, main);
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
        if (lang === "follow") follow(host, root);
        galleryScript.then(function () { window.gallery3d(root, lang === "follow" ? undefined : lang); });
      });
    });
  }

  // ---- a model's page ----
  document.querySelectorAll("[data-3d-model], [data-3d-model-param]").forEach(function (host) {
    var lang = langOf(host);
    var param = host.getAttribute("data-3d-model-param");
    var id = host.getAttribute("data-3d-model") || (param && new URLSearchParams(location.search).get(param)) || "";
    var title = document.getElementById(host.getAttribute("data-title-target") || "");
    if (!/^[a-z0-9-]+$/.test(id)) { if (title) title.textContent = "Model not found"; return; }
    var from = abs("models/" + id + "/");
    Promise.all([get("models/" + id + "/"), css()]).then(function (got) {
      var page = new DOMParser().parseFromString(got[0], "text/html");
      var main = page.querySelector("main").cloneNode(true);
      main.querySelectorAll(".back").forEach(function (e) { e.remove(); });
      oneOrBoth(main, lang);
      var h1 = main.querySelector("h1");
      if (h1) {
        var names = {};
        ["he", "en"].forEach(function (l) {
          names[l] = (h1.querySelector('[data-l="' + l + '"]') || h1).textContent.trim();
        });
        if (title) { title.innerHTML = ""; title.append.apply(title, Array.prototype.slice.call(h1.childNodes)); h1.remove(); }
        // the page's titles end with the model's name, in each language
        ["he", "en"].forEach(function (l) {
          var at = "data-title-" + l, t = document.documentElement.getAttribute(at);
          if (t !== null) document.documentElement.setAttribute(at, t.replace(/[^-]*$/, " ") + names[l]);
        });
        document.title = document.title.replace(/[^-]*$/, " ") + names[lang === "follow" ? pageLang() : lang];
      }
      relink(main, lang, from, host);

      // the model's data, with its files' addresses made absolute
      var data = JSON.parse(page.getElementById("model-data").textContent);
      (data.versions || []).forEach(function (v) { if (v.glb) v.glb = abs(v.glb, from); });

      // the viewer's modules are found through the model page's import map
      var map = page.querySelector('script[type="importmap"]');
      if (map && !document.querySelector('script[type="importmap"]')) {
        var imports = JSON.parse(map.textContent).imports || {};
        Object.keys(imports).forEach(function (k) { imports[k] = abs(imports[k], from); });
        var s = document.createElement("script");
        s.type = "importmap";
        s.textContent = JSON.stringify({ imports: imports });
        document.head.appendChild(s);
      }

      var root = mount(host, lang, pageStyles(page, got[1]), main);
      if (lang === "follow") follow(host, root);
      return import(abs("assets/model.js")).then(function (m) { m.initModel(root, data); });
    }).catch(function (err) {
      if (title) title.textContent = "Model not found";
      console.error(err);
    });
  });
})();
