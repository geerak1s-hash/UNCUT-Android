/* remote-catalog.js — большой каталог: поиск и радио */
(function () {
  "use strict";

  var UM = window.UM;
  if (!UM) return;

  var lastQuery = "";
  var lastAt = 0;
  var timer = null;
  var radioLoaded = false;

  function api(params) {
    return fetch("/api/catalog?" + params, { headers: { Accept: "application/json" } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .catch(function () { return null; });
  }

  function add(list) {
    if (!Array.isArray(list) || !list.length) return 0;
    if (!UM.catalog || !UM.catalog.addTracks) return 0;
    return UM.catalog.addTracks(list);
  }

  function search(query) {
    var q = String(query || "").trim();
    if (q.length < 2) return Promise.resolve(0);
    var now = Date.now();
    if (q === lastQuery && now - lastAt < 8000) return Promise.resolve(0);
    lastQuery = q;
    lastAt = now;
    return api("q=" + encodeURIComponent(q) + "&limit=40").then(function (data) {
      if (!data || !data.ok) return 0;
      return add(data.tracks);
    });
  }

  function radio(limit) {
    return api("radio=1&limit=" + (limit || 150)).then(function (data) {
      if (!data || !data.ok) return 0;
      return add(data.tracks);
    });
  }

  function init() {
    if (init.done) return;
    init.done = true;
    var input = document.getElementById("searchInput");
    if (input) {
      input.addEventListener("input", function () {
        clearTimeout(timer);
        var q = input.value.trim();
        if (q.length < 2) return;
        timer = setTimeout(function () { search(q); }, 650);
      });
    }
    setTimeout(function () {
      if (radioLoaded) return;
      radioLoaded = true;
      radio(160);
    }, 2500);
  }

  UM.remoteCatalog = { init: init, search: search, radio: radio };
})();
