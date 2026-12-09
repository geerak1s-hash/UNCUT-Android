/* downloads.js — скачивание треков в кэш приложения */
(function () {
  "use strict";
  var UM = (window.UM = window.UM || {});
  var CACHE_NAME = "uncut-audio-v2";
  var STORE_KEY = "downloadsV2";
  var manifest = [];
  var urls = Object.create(null);
  var busy = Object.create(null);
  var cachePromise = null;
  function load() {
    var saved = UM.store.get(STORE_KEY, []);
    manifest = Array.isArray(saved) ? saved.filter(function (item) { return item && item.id; }) : [];
  }
  function save() { UM.store.set(STORE_KEY, manifest); }
  function entry(id) { return manifest.find(function (item) { return item.id === id; }) || null; }
  function has(id) { return !!entry(id); }
  function list() { return manifest.slice(); }
  function urlFor(id) { return urls[id] || ""; }
  function fmtBytes(value) {
    var n = Number(value) || 0;
    if (n < 1024) return n + " Б";
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " КБ";
    return (n / (1024 * 1024)).toFixed(1) + " МБ";
  }
  function cacheKey(id) { return "/audio/" + encodeURIComponent(id); }
  function openCache() {
    if (cachePromise) return cachePromise;
    if (typeof caches === "undefined") return Promise.reject(new Error("Кэш недоступен"));
    cachePromise = caches.open(CACHE_NAME);
    return cachePromise;
  }
  function emit() { UM.bus.emit("downloads:changed", { items: list() }); }
  function fetchBlob(url, onProgress) {
    return fetch(url, { mode: "cors", credentials: "omit" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      var total = Number(res.headers.get("content-length")) || 0;
      if (!res.body || !res.body.getReader) return res.blob();
      var reader = res.body.getReader();
      var chunks = [];
      var loaded = 0;
      function step() {
        return reader.read().then(function (part) {
          if (part.done) {
            var blob = new Blob(chunks, { type: res.headers.get("content-type") || "audio/mpeg" });
            if (onProgress) onProgress(1);
            return blob;
          }
          chunks.push(part.value);
          loaded += part.value.length;
          if (onProgress) onProgress(total ? Math.min(0.99, loaded / total) : 0);
          return step();
        });
      }
      return step();
    });
  }
  function fetchHls(playlistUrl, onProgress) {
    return fetch(playlistUrl, { mode: "cors", credentials: "omit" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.text();
    }).then(function (text) {
      var lines = text.split(/\r?\n/).filter(Boolean);
      var encrypted = lines.some(function (line) {
        return line.indexOf("#EXT-X-KEY") === 0 && line.indexOf("METHOD=NONE") === -1;
      });
      if (encrypted) throw new Error("Зашифрованный поток");
      var initUrl = "";
      lines.forEach(function (line) {
        if (line.indexOf("#EXT-X-MAP:") !== 0) return;
        var m = line.match(/URI="([^"]+)"/);
        if (m) initUrl = new URL(m[1], playlistUrl).toString();
      });
      var segments = lines.filter(function (line) { return line && line.charAt(0) !== "#"; }).map(function (line) {
        return new URL(line, playlistUrl).toString();
      });
      if (!segments.length) throw new Error("Нет сегментов");
      var offset = initUrl ? 1 : 0;
      var parts = new Array(segments.length + offset);
      var total = parts.length;
      var done = 0;
      var start = Promise.resolve();
      if (initUrl) {
        start = fetchBlob(initUrl).then(function (blob) {
          parts[0] = blob;
          done++;
          onProgress(done / total);
        });
      }
      return start.then(function () {
        var next = 0;
        function worker() {
          if (next >= segments.length) return Promise.resolve();
          var current = next++;
          return fetchBlob(segments[current]).then(function (blob) {
            parts[current + offset] = blob;
            done++;
            onProgress(done / total);
            return worker();
          });
        }
        var workers = [];
        for (var i = 0; i < 5; i++) workers.push(worker());
        return Promise.all(workers);
      }).then(function () {
        return new Blob(parts, { type: "audio/mp4" });
      });
    });
  }
  function download(track) {
    if (!track || !track.id) return Promise.resolve({ ok: false });
    if (has(track.id)) return Promise.resolve({ ok: true, already: true });
    if (busy[track.id]) return Promise.resolve({ ok: false, busy: true });
    if (UM.premium && !UM.premium.canDownload(manifest.length)) {
      UM.bus.emit("download:limit", { limit: UM.premium.limit() });
      return Promise.resolve({ ok: false, limit: true });
    }
    busy[track.id] = true;
    UM.bus.emit("download:start", { track: track });
    var progress = function (value) { UM.bus.emit("download:progress", { track: track, progress: value }); };
    var job;
    if (track.source === "soundcloud" || track.playback === "soundcloud") {
      var scId = String(track.id).replace(/^sc-/, "");
      job = fetch("/api/soundcloud-stream?id=" + encodeURIComponent(scId) +
        "&quality=" + encodeURIComponent(UM.premium && UM.premium.quality ? UM.premium.quality() : "high"), { headers: { Accept: "application/json" } })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (!data || !data.ok) {
            if (data && data.error === "drm") throw new Error("DRM-трек нельзя скачать");
            throw new Error("Поток недоступен");
          }
          if (data.protocol === "progressive") return fetchBlob(data.proxy || data.url, progress);
          var candidate = data.candidates && data.candidates[0];
          var url = (candidate && (candidate.proxy || candidate.url)) || data.proxy || data.url;
          if (!url) throw new Error("Нет ссылки на поток");
          return fetchHls(url, progress);
        });
    } else {
      job = fetchBlob(track.url, progress);
    }
    return job.then(function (blob) {
      if (!blob || !blob.size) throw new Error("Пустой файл");
      return openCache().then(function (cache) {
        return cache.put(cacheKey(track.id), new Response(blob, {
          headers: { "Content-Type": blob.type || "audio/mpeg", "Content-Length": String(blob.size) }
        })).then(function () {
          var item = {
            id: track.id, title: track.title, artist: track.artist, album: track.album || "",
            duration: Number(track.duration) || 0, image: track.image || "", source: track.source || "",
            url: track.url || "", size: blob.size, added: Date.now()
          };
          manifest = manifest.filter(function (x) { return x.id !== track.id; });
          manifest.unshift(item);
          save();
          if (urls[track.id]) URL.revokeObjectURL(urls[track.id]);
          urls[track.id] = URL.createObjectURL(blob);
          UM.bus.emit("download:done", { track: track, item: item });
          emit();
          return { ok: true, item: item };
        });
      });
    }).catch(function (err) {
      UM.bus.emit("download:error", { track: track, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }).then(function (result) {
      busy[track.id] = false;
      return result;
    });
  }
  function remove(id) {
    if (!id) return Promise.resolve(false);
    return openCache().then(function (cache) { return cache.delete(cacheKey(id)); }).then(function () {
      manifest = manifest.filter(function (item) { return item.id !== id; });
      save();
      if (urls[id]) { URL.revokeObjectURL(urls[id]); delete urls[id]; }
      emit();
      return true;
    });
  }
  function clear() {
    return openCache().then(function (cache) {
      return Promise.all(manifest.map(function (item) { return cache.delete(cacheKey(item.id)); }));
    }).then(function () {
      Object.keys(urls).forEach(function (id) { URL.revokeObjectURL(urls[id]); });
      urls = Object.create(null);
      manifest = [];
      save();
      emit();
      return true;
    });
  }
  function hydrate() {
    load();
    if (!manifest.length) { emit(); return Promise.resolve(); }
    return openCache().then(function (cache) {
      return Promise.all(manifest.map(function (item) {
        if (urls[item.id]) return null;
        return cache.match(cacheKey(item.id)).then(function (res) {
          if (!res) return null;
          return res.blob().then(function (blob) { urls[item.id] = URL.createObjectURL(blob); return null; });
        }).catch(function () { return null; });
      }));
    }).then(function () {
      manifest.forEach(function (item) {
        if (UM.catalog.get(item.id)) return;
        UM.catalog.addTracks([{
          id: item.id, title: item.title, artist: item.artist, album: item.album || "Скачанное",
          url: item.url || "https://uncutmusic.vercel.app/", genres: ["download"], moods: ["offline"],
          energy: 0.5, duration: item.duration || 0, image: item.image || "", cover: 0,
          source: item.source || "download"
        }], "download");
      });
      emit();
    }).catch(function () { emit(); });
  }
  function init() { hydrate(); }
  UM.downloads = { init: init, download: download, remove: remove, clear: clear, has: has, list: list, urlFor: urlFor, entry: entry, fmtBytes: fmtBytes };
})();
