// The main page: search, filter by field, sort.
(function () {
  "use strict";
  var grid = document.getElementById("grid");
  var cards = Array.prototype.slice.call(grid.children);
  var q = document.getElementById("q");
  var empty = document.getElementById("empty");
  var state = { field: "", sort: "field", text: "" };

  function lang() { return document.documentElement.lang.indexOf("en") === 0 ? "en" : "he"; }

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
      var ok = (!state.field || fields.indexOf(state.field) >= 0) &&
        words.every(function (w) { return hay.indexOf(w) >= 0; });
      c.hidden = !ok;
      if (ok) shown++;
      grid.appendChild(c);
    });
    empty.hidden = shown > 0;
  }

  function press(attr, value) {
    document.querySelectorAll("[" + attr + "]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute(attr) === value));
    });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-field], [data-sort]");
    if (!b) return;
    if (b.hasAttribute("data-field")) { state.field = b.getAttribute("data-field"); press("data-field", state.field); }
    else { state.sort = b.getAttribute("data-sort"); press("data-sort", state.sort); }
    render();
  });
  q.addEventListener("input", function () { state.text = q.value; render(); });

  // names sort differently in the two languages
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  render();
})();
