// The main page: search, filter by category, sort.
// Categories are tags: a model can have several. A model is shown when at
// least one of its categories is checked; at first all of them are.
// The gallery runs in this page (root = document) or, through embed.js,
// inside a shadow root in another page, in a language fixed by that page.
(function () {
  "use strict";
  function init(root, fixedLang) {
  var grid = root.getElementById("grid");
  var cards = Array.prototype.slice.call(grid.children);
  var q = root.getElementById("q");
  var empty = root.getElementById("empty");
  var state = { sort: "field", text: "" };
  var boxes = Array.prototype.slice.call(root.querySelectorAll(".cats input[type=checkbox]"));

  function lang() { return fixedLang || (document.documentElement.lang.indexOf("en") === 0 ? "en" : "he"); }

  function name(c) { return c.getAttribute("data-name-" + lang()); }

  function compare(a, b) {
    var l = lang();
    var byName = name(a).localeCompare(name(b), l);
    var ya = +a.getAttribute("data-year"), yb = +b.getAttribute("data-year");
    if (state.sort === "name") return byName;
    if (state.sort === "new") return yb - ya || byName;
    if (state.sort === "old") return ya - yb || byName;
    return (+a.getAttribute("data-field-rank") - +b.getAttribute("data-field-rank")) ||
      (+a.getAttribute("data-i") - +b.getAttribute("data-i"));
  }

  function render() {
    var words = state.text.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    cards.slice().sort(compare).forEach(function (c) {
      var fields = c.getAttribute("data-fields").split(" ");
      var hay = c.getAttribute("data-search");
      var ok = boxes.some(function (b) { return b.checked && fields.indexOf(b.value) >= 0; }) &&
        words.every(function (w) { return hay.indexOf(w) >= 0; });
      c.hidden = !ok;
      if (ok) shown++;
      grid.appendChild(c);
    });
    empty.hidden = shown > 0;
  }

  function pressSort() {
    root.querySelectorAll("[data-sort]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-sort") === state.sort));
    });
  }


  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-sort], #cats-all, #cats-none");
    if (!b) return;
    if (b.id === "cats-all" || b.id === "cats-none") {
      boxes.forEach(function (x) { x.checked = b.id === "cats-all"; });
    } else { state.sort = b.getAttribute("data-sort"); pressSort(); }
    render();
  });
  // The categories form a tree, of any depth. A model counts only under its
  // deepest categories (data-fields), so clearing a subcategory removes the
  // models that are in it and in no other checked category, even while the
  // category above it stays checked. Checking a category checks everything
  // below it; clearing it leaves the boxes below as they are.
  function below(p) {
    var out = [];
    boxes.forEach(function (x) {
      if (x.getAttribute("data-parent") === p.value) out.push(x, ...below(x));
    });
    return out;
  }
  boxes.forEach(function (x) {
    x.addEventListener("change", function () {
      if (x.checked) below(x).forEach(function (c) { c.checked = true; });
      render();
    });
  });
  // ?cat=<category>: show that category, with everything below it, and nothing else
  var only = new URLSearchParams(location.search).get("cat");
  var start = boxes.filter(function (x) { return x.value === only; })[0];
  if (start) {
    boxes.forEach(function (x) { x.checked = false; });
    [start].concat(below(start)).forEach(function (x) { x.checked = true; });
  }

  q.addEventListener("input", function () { state.text = q.value; render(); });

  // names sort differently in the two languages
  if (root === document) new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  render();
  }
  window.gallery3d = init;
  if (document.getElementById("grid")) init(document);
})();
