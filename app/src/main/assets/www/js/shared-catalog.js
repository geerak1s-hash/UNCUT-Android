/* shared-catalog.js — общий каталог и импорт по ссылке */
(function () {
  "use strict";

  var UM = window.UM;
  if (!UM) return;

  var KEY_STORE = "catalogKey";
  var MAX_RESOLVE = 12;
  var loaded = false;
  var busy = false;
  var results = [];

  function $(id) { return document.getElementById(id); }
  function text(value) { return String(value == null ? "" : value).trim(); }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtTime(seconds) {
    var total = Math.max(0, Math.round(Number(seconds) || 0));
    var min = Math.floor(total / 60);
    var sec = total % 60;
    return min + ":" + (sec < 10 ? "0" : "") + sec;
  }

  function setStatus(message, isError) {
    var node = $("linkImportStatus");
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("link-status-error", !!isError);
  }

  function getKey() {
    try { return text(UM.store.get(KEY_STORE, "")); } catch (err) { return ""; }
  }

  function saveKey(value) {
    try { UM.store.set(KEY_STORE, text(value)); } catch (err) {}
  }

  function showKeyBlock() {
    var block = $("catalogKeyBlock");
    if (block) {
      block.hidden = false;
      block.open = true;
    }
    var input = $("catalogKey");
    if (input && !input.value) input.value = getKey();
  }

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
      .replace(/[^a-z0-9а-яё]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function words(value) {
    return normalize(value).split(" ").filter(function (item) { return item.length > 1; });
  }

  function score(meta, item) {
    var titleWords = words(meta.title);
    var itemWords = words(item.title);
    var artistWords = words(meta.artist);
    var itemArtist = words(String(item.artist || "") + " " + String(item.username || ""));
    var titleHits = 0;
    var artistHits = 0;
    titleWords.forEach(function (word) { if (itemWords.indexOf(word) >= 0) titleHits++; });
    artistWords.forEach(function (word) { if (itemArtist.indexOf(word) >= 0) artistHits++; });
    var value = (titleHits / Math.max(1, titleWords.length)) * 0.62;
    value += (artistHits / Math.max(1, artistWords.length)) * 0.3;
    if (normalize(item.title) === normalize(meta.title)) value += 0.2;
    var metaDuration = Number(meta.duration) || 0;
    var itemDuration = Number(item.duration) || 0;
    if (metaDuration && itemDuration) {
      var diff = Math.abs(metaDuration - itemDuration);
      if (diff <= 5) value += 0.15;
      else if (diff <= 15) value += 0.06;
      else if (diff > 50) value -= 0.15;
    }
    return value;
  }

  function findMatches(tracks) {
    var rows = [];
    var queue = tracks.slice(0, MAX_RESOLVE).map(function (meta, index) {
      return { meta: meta, index: index };
    });
    var cursor = 0;

    function worker() {
      if (cursor >= queue.length) return Promise.resolve();
      var job = queue[cursor++];
      var query = [job.meta.title, job.meta.artist].filter(Boolean).join(" ");
      return fetch("/api/soundcloud?tracks=1&q=" + encodeURIComponent(query) + "&limit=8", {
        headers: { Accept: "application/json" }
      })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          var items = data && Array.isArray(data.items) ? data.items : [];
          var best = null;
          items.forEach(function (item) {
            var value = score(job.meta, item);
            if (!best || value > best.score) best = { score: value, item: item };
          });
          if (best && best.score >= 0.45) {
            rows.push({ meta: job.meta, match: best.item, score: best.score, index: job.index, added: false });
          } else {
            rows.push({ meta: job.meta, match: null, score: 0, index: job.index, added: false });
          }
        })
        .catch(function () {
          rows.push({ meta: job.meta, match: null, score: 0, index: job.index, added: false });
        })
        .then(worker);
    }

    var workers = [];
    for (var i = 0; i < 3; i++) workers.push(worker());
    return Promise.all(workers).then(function () {
      rows.sort(function (a, b) { return a.index - b.index; });
      return rows;
    });
  }

  function trackFromMatch(meta, item) {
    return {
      id: "sc-" + String(item.id),
      title: item.title || meta.title || "Без названия",
      artist: item.artist || meta.artist || "SoundCloud",
      album: "SoundCloud",
      url: item.url || item.permalink_url || "",
      genres: ["soundcloud"],
      moods: [],
      energy: 0.62,
      duration: Number(item.duration) || Number(meta.duration) || null,
      image: /^https?:\/\//i.test(String(item.artwork || "")) ? String(item.artwork) : "",
      cover: 0,
      source: "soundcloud",
      shareUrl: item.url || "",
      license: "SoundCloud",
      monetized: !!item.monetized,
      isrc: item.isrc || "",
      added: Date.now()
    };
  }

  function renderResults() {
    var box = $("linkImportResults");
    var actions = $("linkImportActions");
    if (!box) return;
    if (!results.length) {
      box.hidden = true;
      box.innerHTML = "";
      if (actions) actions.hidden = true;
      return;
    }
    var available = 0;
    var html = "";
    results.forEach(function (row, index) {
      var match = row.match;
      var meta = row.meta || {};
      var title = match ? match.title : meta.title || "Без названия";
      var artist = match ? match.artist : meta.artist || "";
      var image = match ? match.artwork || "" : meta.image || "";
      var duration = Number(match ? match.duration : meta.duration) || 0;
      if (match && !row.added) available++;
      html += '<div class="link-result' + (row.added ? " is-added" : "") + '" data-index="' + index + '">';
      if (image) html += '<img class="link-result-cover" src="' + esc(image) + '" alt="" loading="lazy">';
      else html += '<span class="link-result-cover"></span>';
      html += '<div class="link-result-info"><strong>' + esc(title) + "</strong>";
      html += "<span>" + esc(artist) + (duration ? " · " + fmtTime(duration) : "") + "</span>";
      html += '<em class="link-result-tag">' + (match ? (match.monetized ? "SoundCloud · превью" : "SoundCloud") : "не найдено") + "</em></div>";
      if (match) {
        html += '<button class="btn btn-sm" type="button" data-link-action="publish" data-index="' + index + '"' + (row.added ? " disabled" : "") + ">";
        html += row.added ? "Добавлено" : "Добавить";
        html += "</button>";
      }
      html += "</div>";
    });
    box.innerHTML = html;
    box.hidden = false;
    if (actions) actions.hidden = !available;
  }

  function find() {
    if (busy) return;
    var input = $("linkImportUrl");
    var url = input ? text(input.value) : "";
    if (!url) {
      setStatus("Вставь ссылку на трек, альбом или плейлист.", true);
      return;
    }
    busy = true;
    results = [];
    renderResults();
    setStatus("Разбираю ссылку…", false);
    var button = $("linkFindBtn");
    if (button) {
      button.disabled = true;
      button.textContent = "Ищу…";
    }
    fetch("/api/catalog?resolve=" + encodeURIComponent(url), { headers: { Accept: "application/json" } })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data || !data.ok) {
          setStatus((data && data.message) || "Не удалось разобрать ссылку.", true);
          return null;
        }
        var tracks = (data.tracks || []).slice(0, MAX_RESOLVE);
        if (!tracks.length) {
          setStatus("В ссылке не нашлось треков.", true);
          return null;
        }
        setStatus("Ищу играбельные версии: " + tracks.length + "…", false);
        return findMatches(tracks);
      })
      .then(function (rows) {
        if (!rows) return;
        results = rows;
        var found = rows.filter(function (row) { return !!row.match; }).length;
        setStatus(
          found
            ? "Найдено " + found + " из " + rows.length + ". Проверь совпадения и добавь в общий каталог."
            : "Совпадений на SoundCloud нет. Попробуй другую ссылку или добавь трек вручную ниже.",
          !found
        );
        renderResults();
      })
      .catch(function () {
        setStatus("Сеть не ответила. Попробуй ещё раз.", true);
      })
      .then(function () {
        busy = false;
        if (button) {
          button.disabled = false;
          button.textContent = "Найти";
        }
      });
  }

  function publish(rows) {
    var list = rows
      .filter(function (row) { return row.match && !row.added; })
      .map(function (row) { return trackFromMatch(row.meta, row.match); })
      .filter(function (track) { return !!track.url; });
    if (!list.length) return;
    var key = getKey();
    if (!key) {
      showKeyBlock();
      setStatus("Введи ключ публикации — и треки уйдут в общий каталог для всех.", true);
      return;
    }
    setStatus("Публикую " + list.length + "…", false);
    fetch("/api/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: key, tracks: list })
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { status: res.status, data: data };
        });
      })
      .then(function (result) {
        var data = result.data || {};
        if (!data.ok) {
          if (result.status === 403) {
            showKeyBlock();
            setStatus("Ключ не подошёл. Проверь и сохрани заново.", true);
          } else {
            setStatus(data.message || "Не получилось опубликовать. Попробуй ещё раз.", true);
          }
          return;
        }
        if (UM.catalog && UM.catalog.addTracks) UM.catalog.addTracks(list);
        rows.forEach(function (row) { if (row.match) row.added = true; });
        renderResults();
        setStatus("Готово: добавлено " + data.added + ", всего в общем каталоге " + data.count + ".", false);
        if (UM.toast) UM.toast("В общий каталог: +" + data.added);
      })
      .catch(function () {
        setStatus("Сеть не ответила. Попробуй ещё раз.", true);
      });
  }

  function onClick(event) {
    var target = event.target.closest ? event.target.closest("[data-link-action]") : null;
    if (!target) return;
    event.preventDefault();
    var action = target.getAttribute("data-link-action");
    if (action === "find") {
      find();
      return;
    }
    if (action === "publish") {
      var index = Number(target.getAttribute("data-index"));
      if (results[index]) publish([results[index]]);
      return;
    }
    if (action === "publish-all") {
      publish(results);
      return;
    }
    if (action === "save-key") {
      var input = $("catalogKey");
      saveKey(input ? input.value : "");
      setStatus("Ключ сохранён. Теперь можно публиковать.", false);
      var block = $("catalogKeyBlock");
      if (block) block.open = false;
    }
  }

  function init() {
    if (init.done) return;
    init.done = true;
    document.addEventListener("click", onClick);
    var input = $("linkImportUrl");
    if (input) {
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          find();
        }
      });
    }
  }

  function load(force) {
    if (loaded && !force) return Promise.resolve(0);
    loaded = true;
    var read = fetch("/api/catalog?x=" + Date.now(), { headers: { Accept: "application/json" } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && data.ok && Array.isArray(data.tracks)) return data.tracks;
        return null;
      })
      .catch(function () { return null; });
    return read
      .then(function (list) {
        if (list) return list;
        return fetch("https://raw.githubusercontent.com/geerak1s-hash/UNCUT-Catalog/main/shared.json?x=" + Date.now())
          .then(function (res) { return res.ok ? res.json() : []; })
          .catch(function () { return []; });
      })
      .then(function (list) {
        if (!Array.isArray(list) || !list.length) return 0;
        if (!UM.catalog || !UM.catalog.addTracks) return 0;
        return UM.catalog.addTracks(list);
      })
      .catch(function () { return 0; });
  }

  UM.sharedCatalog = {
    init: init,
    load: load,
    find: find,
    publish: publish,
    refresh: function () { return load(true); }
  };
})();
