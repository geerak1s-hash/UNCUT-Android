/* soundcloud-catalog.js — SoundCloud-треки как часть общего каталога и волны */
(function () {
  "use strict";

  var UM = (window.UM = window.UM || {});
  var KEY = "soundcloudTracksV1";
  var BROKEN_KEY = "soundcloudBrokenV1";
  var BULK_KEY = "soundcloudBulkV1";
  var MAX_CACHE = 2500;
  var bootstrapping = false;
  var searchCache = {};
  var artistCache = {};
  var persistTimer = null;
  var dedupeTimer = null;
  var broken = null;

  function norm(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^a-zа-я0-9]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function brokenSet() {
    if (broken) return broken;
    var saved = UM.store.get(BROKEN_KEY, []);
    broken = new Set(Array.isArray(saved) ? saved.map(String) : []);
    return broken;
  }

  function saveBroken() {
    UM.store.set(BROKEN_KEY, Array.from(brokenSet()));
  }

  function isBroken(id) {
    return brokenSet().has(String(id || "").replace(/^sc-/, ""));
  }

  function markBroken(id) {
    var value = String(id || "").replace(/^sc-/, "");
    if (!value) return;
    brokenSet().add(value);
    saveBroken();
    scheduleDedupe();
    persist();
  }

  function dedupeKeyFor(track) {
    if (!track) return "";
    return "t:" + norm(track.title);
  }

  function quality(track) {
    var score = 0;
    if (!isBroken(track.id)) score += 1000;
    if (track.officialProfile) score += 180;
    if (track.verified) score += 90;
    if (track.image) score += 40;
    score += Math.min(30, Math.log10((track.playbackCount || 0) + 1) * 6);
    score += Math.min(30, (Number(track.duration) || 0) / 20);
    return score;
  }

  function dedupeCatalog() {
    cleanupCatalog();
    var groups = {};
    var all = UM.catalog.all().filter(function (track) {
      return track.source === "soundcloud";
    });
    all.forEach(function (track) {
      var key = dedupeKeyFor(track);
      if (!key) return;
      (groups[key] = groups[key] || []).push(track);
    });

    var remove = [];
    Object.keys(groups).forEach(function (key) {
      var list = groups[key].slice().sort(function (a, b) {
        return quality(b) - quality(a);
      });
      list.forEach(function (track, index) {
        if (index > 0) remove.push(track.id);
      });
    });

    if (remove.length) UM.catalog.removeMany(remove);
    return remove.length;
  }

  function cleanupCatalog() {
    var remove = [];
    UM.catalog.all().forEach(function (track) {
      if (!track || track.source !== "soundcloud") return;
      var duration = Number(track.duration) || 0;
      if ((duration > 0 && duration < 30) || censored(track)) {
        remove.push(track.id);
      }
    });
    if (remove.length) UM.catalog.removeMany(remove);
    return remove.length;
  }

  function idFor(item) {
    return "sc-" + String(item && item.id ? item.id : "");
  }

  function imageUrl(url) {
    var value = String(url || "");
    if (!value) return "";
    if (value.indexOf("/api/soundcloud-image") === 0) return value;
    return "/api/soundcloud-image?url=" + encodeURIComponent(value);
  }

  function censored(item) {
    if (!item) return false;
    if (UM.official && UM.official.isCensored) {
      return UM.official.isCensored([item.title || "", item.artist || ""].join(" "));
    }
    return false;
  }

  function toRaw(item, artist) {
    if (!item || !item.id || !item.url) return null;
    if (String(item.policy || "").toUpperCase() === "SNIP") return null;
    if (censored(item)) return null;
    if (Number(item.duration) > 0 && Number(item.duration) <= 31) return null;
    return {
      id: idFor(item),
      title: item.title || "Без названия",
      artist: item.artist || "SoundCloud",
      album: "SoundCloud",
      url: item.url,
      genres: ["soundcloud"],
      moods: ["official"],
      energy: 0.62,
      duration: item.duration || 0,
      image: imageUrl(item.artwork),
      cover: 0,
      source: "soundcloud",
      shareUrl: item.url,
      license: "SoundCloud",
      officialProfile: !!item.officialProfile,
      verified: !!item.verified,
      dedupeKey: "t:" + norm(item.title),
      isrc: item.isrc || "",
      monetized: !!item.monetized,
      playbackCount: Number(item.playbackCount) || 0
    };
  }

  function toCache(track) {
    return {
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: "SoundCloud",
      url: track.url,
      genres: track.genres,
      moods: track.moods,
      energy: track.energy,
      duration: track.duration,
      image: track.image,
      cover: 0,
      source: "soundcloud",
      shareUrl: track.shareUrl,
      license: "SoundCloud",
      officialProfile: !!track.officialProfile,
      verified: !!track.verified,
      dedupeKey: "t:" + norm(track.title),
      isrc: track.isrc || "",
      monetized: !!track.monetized,
      drmConfirmed: !!track.drmConfirmed,
      playbackCount: Number(track.playbackCount) || 0,
      added: Number(track.added) || Date.now()
    };
  }

  function scheduleDedupe() {
    if (dedupeTimer) clearTimeout(dedupeTimer);
    dedupeTimer = setTimeout(function () {
      dedupeTimer = null;
      dedupeCatalog();
      persist();
    }, 350);
  }

  function persistNow() {
    try {
      var pinned = new Set();
      if (UM.playlists && UM.playlists.all) {
        UM.playlists.all().forEach(function (playlist) {
          (playlist.trackIds || []).forEach(function (id) {
            pinned.add(String(id));
          });
        });
      }

      var all = UM.catalog
        .all()
        .filter(function (track) {
          return track.source === "soundcloud";
        })
        .sort(function (a, b) {
          var aPinned = pinned.has(a.id) ? 1 : 0;
          var bPinned = pinned.has(b.id) ? 1 : 0;
          if (aPinned !== bPinned) return bPinned - aPinned;
          return (Number(b.added) || 0) - (Number(a.added) || 0);
        })
        .slice(0, MAX_CACHE)
        .map(toCache);
      UM.store.set(KEY, all);
    } catch (err) {
      /* noop */
    }
  }

  function persist() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      persistTimer = null;
      persistNow();
    }, 800);
  }

  var artQueue = [];
  var artQueued = Object.create(null);
  var artTried = Object.create(null);
  var artTimer = null;

  function scheduleArtFlush() {
    if (artTimer) return;
    artTimer = setTimeout(function () {
      artTimer = null;
      flushArt();
    }, 180);
  }

  function flushArt() {
    if (!artQueue.length) return;
    var batch = artQueue.splice(0, 50);
    fetch("/api/soundcloud?art=1&ids=" + encodeURIComponent(batch.join(",")))
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        batch.forEach(function (id) {
          delete artQueued[id];
          artTried[id] = true;
        });
        var changed = 0;
        (data && data.items ? data.items : []).forEach(function (item) {
          var track = UM.catalog.map.get("sc-" + item.id);
          if (track && !track.image && item.artwork) {
            track.image = imageUrl(item.artwork);
            changed++;
          }
        });
        if (changed) {
          persist();
          UM.bus.emit("covers:changed");
        }
        if (artQueue.length) scheduleArtFlush();
      })
      .catch(function () {
        batch.forEach(function (id) {
          delete artQueued[id];
        });
        if (artQueue.length) scheduleArtFlush();
      });
  }

  function backfill(ids) {
    (ids || []).forEach(function (raw) {
      var value = String(raw || "").replace(/^sc-/, "");
      if (!/^\d+$/.test(value) || artQueued[value] || artTried[value]) return;
      var track = UM.catalog.map.get("sc-" + value);
      if (!track || track.image) return;
      artQueued[value] = true;
      artQueue.push(value);
    });
    if (artQueue.length) scheduleArtFlush();
  }

  function add(items, artist) {
    if (!Array.isArray(items) || !items.length) return 0;

    items.forEach(function (item) {
      if (!item || !item.id) return;
      var existing = UM.catalog.map.get(idFor(item));
      if (!existing) return;
      if (item.artwork) existing.image = imageUrl(item.artwork);
      if (item.monetized) existing.monetized = true;
    });

    var raws = items
      .filter(function (item) {
        return !!item;
      })
      .map(function (item) {
        return toRaw(item, artist);
      })
      .filter(Boolean);
    if (!raws.length) return 0;

    var added = UM.catalog.addTracks(raws, "soundcloud");
    scheduleDedupe();
    if (added) persist();
    return added;
  }

  function init() {
    var saved = UM.store.get(KEY, []);
    if (Array.isArray(saved) && saved.length) {
      saved = saved.slice(0, MAX_CACHE);
      UM.catalog.addTracks(
        saved
          .filter(function (track) {
            return !censored(track);
          })
          .map(function (track) {
            return Object.assign({}, track, {
              image: imageUrl(track.image)
            });
          }),
        "soundcloud"
      );
    }
    dedupeCatalog();
    scheduleBulkImport();
  }

  function search(query, limit) {
    var q = String(query || "").trim();
    if (q.length < 2) return Promise.resolve(0);
    var count = Math.max(2, Math.min(Number(limit) || 12, 200));
    var key = q.toLowerCase();
    if (searchCache[key] && searchCache[key] >= count) return Promise.resolve(0);

    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, 15000);

    return fetch(
      "/api/soundcloud?q=" + encodeURIComponent(q) + "&limit=" + count,
      {
        signal: controller ? controller.signal : undefined,
        headers: { Accept: "application/json" }
      }
    )
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        clearTimeout(timer);
        if (!data || !data.ok || !Array.isArray(data.items)) return 0;
        searchCache[key] = Math.max(searchCache[key] || 0, count);
        return add(data.items.slice(0, count), null);
      })
      .catch(function () {
        clearTimeout(timer);
        return 0;
      });
  }

  function searchTracks(query, limit) {
    var q = String(query || "").trim();
    if (q.length < 2) return Promise.resolve(0);
    var count = Math.max(2, Math.min(Number(limit) || 40, 200));
    var key = "trk:" + q.toLowerCase();
    if (searchCache[key] && searchCache[key] >= count) return Promise.resolve(0);

    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, 15000);

    return fetch(
      "/api/soundcloud?tracks=1&q=" + encodeURIComponent(q) + "&limit=" + count,
      {
        signal: controller ? controller.signal : undefined,
        headers: { Accept: "application/json" }
      }
    )
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        clearTimeout(timer);
        if (!data || !data.ok || !Array.isArray(data.items)) return 0;
        searchCache[key] = Math.max(searchCache[key] || 0, count);
        return add(data.items.slice(0, count), null);
      })
      .catch(function () {
        clearTimeout(timer);
        return 0;
      });
  }

  function importArtist(artist, limit) {
    if (!artist) return Promise.resolve(0);
    var count = Math.max(12, Math.min(Number(limit) || 200, 200));
    if ((artistCache[artist.id] || 0) >= count) return Promise.resolve(0);
    var q = artist.query || artist.name;
    return search(q, count).then(function (added) {
      artistCache[artist.id] = Math.max(artistCache[artist.id] || 0, count);
      return added;
    });
  }

  function importAll() {
    if (bootstrapping || !UM.official || !UM.official.artists) return;
    bootstrapping = true;
    var artists = UM.official.artists.slice();
    var index = 0;

    function next() {
      if (index >= artists.length) {
        bootstrapping = false;
        return;
      }
      var existing = UM.catalog.all().filter(function (track) {
        return track.source === "soundcloud";
      }).length;
      if (existing >= MAX_CACHE - 200) {
        bootstrapping = false;
        return;
      }
      var artist = artists[index++];
      importArtist(artist, 200)
        .catch(function () {
          return 0;
        })
        .then(function () {
          setTimeout(next, 350);
        });
    }

    setTimeout(next, 1800);
  }

  /**
   * Фоновый добор: раз в 12 часов дотягиваем треки по всем официальным
   * артистам, чтобы каталог не упирался в старые 1500.
   */
  function scheduleBulkImport() {
    var last = Number(UM.store.get(BULK_KEY, 0)) || 0;
    if (Date.now() - last < 12 * 60 * 60 * 1000) return;
    var count = UM.catalog.all().filter(function (track) {
      return track.source === "soundcloud";
    }).length;
    if (count >= MAX_CACHE - 200) return;
    UM.store.set(BULK_KEY, Date.now());
    setTimeout(importAll, 2200);
  }

  function bootstrap() {
    if (bootstrapping) return;
    if (!UM.official || !UM.official.artists) return;

    var existing = UM.catalog.all().filter(function (track) {
      return track.source === "soundcloud";
    }).length;
    if (existing >= 40) return;

    var seeds = ["kapsize", "migas", "sexbomba", "kaiangel", "ladygaga", "fimoz", "ksb", "mewmet"];
    var artists = seeds
      .map(function (id) {
        return UM.official.artists.find(function (artist) {
          return artist.id === id;
        });
      })
      .filter(Boolean);

    var index = 0;
    bootstrapping = true;

    function next() {
      if (index >= artists.length) {
        bootstrapping = false;
        return;
      }

      var artist = artists[index++];
      var url =
        "/api/soundcloud?q=" +
        encodeURIComponent(artist.query) +
        "&alt=" +
        encodeURIComponent(artist.name) +
        "&limit=8";

      fetch(url, { headers: { Accept: "application/json" } })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (data) {
          if (data && data.ok && Array.isArray(data.items)) {
            add(data.items.slice(0, 8), artist);
          }
        })
        .catch(function () {
          /* тихо: волна продолжит работать на основном каталоге */
        })
        .then(function () {
          setTimeout(next, 350);
        });
    }

    setTimeout(next, 1000);
  }

  window.addEventListener("pagehide", function () {
    persistNow();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") persistNow();
  });

  UM.soundcloud = {
    init: init,
    add: add,
    search: search,
    searchTracks: searchTracks,
    importArtist: importArtist,
    importAll: importAll,
    dedupe: dedupeCatalog,
    isBroken: isBroken,
    markBroken: markBroken,
    backfill: backfill,
    idFor: idFor,
    bootstrap: importAll
  };
})();
