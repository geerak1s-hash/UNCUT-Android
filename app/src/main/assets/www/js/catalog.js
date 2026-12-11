/* catalog.js — каталог треков: демо + импортированные */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;

  function isPlayableUrl(url) {
    return /^https?:\/\//i.test(url) || /^blob:/i.test(url);
  }

  function cleanArchiveText(value) {
    return String(value || "")
      .replace(/_/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s*d\d+\s+/i, "")
      .replace(/^\s*\d{1,3}[.)\-–—\s]+(?=\S)/, "")
      .replace(/\s*\[[\d\s\-–—]+\]\s*$/, "")
      .replace(/\s*\((?:matrix|mx|take|rec)[^)]*\)\s*$/i, "")
      .trim();
  }

  function isArchiveJunk(item) {
    var id = String(item && item.id || "");
    var title = String(item && item.title || "").toLowerCase();
    var artist = String(item && item.artist || "").toLowerCase();
    return (
      id.indexOf("ird059") !== -1 ||
      artist.indexOf("conet project") !== -1 ||
      /^tcp\b/.test(title)
    );
  }

  function normalizeTrack(raw, source) {
    if (!raw || typeof raw !== "object") return null;

    var url = String(raw.url || raw.src || "").trim();
    if (!isPlayableUrl(url)) return null;

    var src = source || raw.source || "external";
    var title = String(raw.title || "").trim() || "Без названия";
    var artist = String(raw.artist || "").trim() || "Неизвестный";
    var album = String(raw.album || "").trim();

    if (src === "archive") {
      title = cleanArchiveText(title) || title;
      artist = cleanArchiveText(artist) || artist;
      album = cleanArchiveText(album);
    }

    var id =
      String(raw.id || "").trim() ||
      (src === "demo" ? "demo-" + U.hash(url) : "trk-" + U.hash(url + "|" + title + "|" + artist));

    if (src === "soundcloud") {
      var lowTitle = title.toLowerCase().replace(/ё/g, "е");
      var isSeventeen = lowTitle === "17" || /^(17|семнадцать)\s+ножевых(?:\s|$)/.test(lowTitle);
      var isAlt = /(remix|cover|live|slowed|speed|instrumental|demo|mashup|edit|hardtekk|nightcore|mylancore)/i.test(lowTitle);
      if (isSeventeen && !isAlt && id !== "sc-2329254749") return null;
    }

    var cover = parseInt(raw.cover, 10);
    if (!isFinite(cover)) cover = parseInt(U.hash(id + title), 36) || 0;

    var energy = parseFloat(raw.energy);
    var bpm = parseInt(raw.bpm, 10);
    var year = parseInt(raw.year, 10);

    return {
      id: id,
      title: title,
      artist: artist,
      album: album,
      url: url,
      genres: U.array(raw.genres).map(function (g) {
        return String(g).toLowerCase().slice(0, 24);
      }).slice(0, 4),
      moods: U.array(raw.moods).map(function (m) {
        return String(m).toLowerCase().slice(0, 24);
      }).slice(0, 4),
      energy: isFinite(energy) ? U.clamp(energy, 0, 1) : 0.5,
      bpm: isFinite(bpm) ? bpm : null,
      year: isFinite(year) ? year : null,
      duration: isFinite(Number(raw.duration)) ? Number(raw.duration) : null,
      image: /^https?:\/\//i.test(String(raw.image || "")) ? String(raw.image) : "",
      cover: Math.abs(cover) % 7,
      source: src,
      local: src === "local",
      fileName: raw.fileName ? String(raw.fileName) : "",
      shareUrl: raw.shareUrl ? String(raw.shareUrl) : "",
      license: raw.license ? String(raw.license) : "",
      officialProfile: !!raw.officialProfile,
      verified: !!raw.verified,
      monetized: !!raw.monetized,
      drmConfirmed: !!raw.drmConfirmed,
      dedupeKey: raw.dedupeKey ? String(raw.dedupeKey) : "",
      playbackCount: Number(raw.playbackCount) || 0,
      added: raw.added || Date.now()
    };
  }

  var TRANSLIT_MAP = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e",
    ж: "zh", з: "z", и: "i", й: "i", к: "k", л: "l", м: "m",
    н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
    ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
    ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya"
  };

  function translitRu(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[а-я]/g, function (ch) {
        return TRANSLIT_MAP[ch] || ch;
      });
  }

  function foldLatin(value) {
    return translitRu(value)
      .replace(/ph/g, "f")
      .replace(/ck/g, "k")
      .replace(/x/g, "ks")
      .replace(/q/g, "k")
      .replace(/w/g, "v")
      .replace(/ee/g, "i")
      .replace(/ie/g, "i")
      .replace(/y/g, "i")
      .replace(/c/g, "k")
      .replace(/(.)\1+/g, "$1")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  var SEARCH_ALIASES = {
    "cupsize": ["капсайз"],
    "egor kreed": ["егор крид"],
    "egor krid": ["егор крид"],
    "timati": ["тимати"],
    "basta": ["баста"],
    "nyusha": ["нюша"],
    "jony": ["джони"],
    "feduk": ["федук"],
    "lsp": ["лсп"],
    "morgenshtern": ["моргенштерн"],
    "og buda": ["ог буда"],
    "artik & asti": ["артик и асти"],
    "niletto": ["нилетто"],
    "mot": ["мот"],
    "guf": ["гуф"],
    "miyagi": ["мияги"],
    "oxxxymiron": ["оксимирон"],
    "bumblebeezy": ["бамблбизи"],
    "kizaru": ["кизару"],
    "big baby tape": ["биг бейби тейп"],
    "shadowraze": ["шадоурейз"],
    "zivert": ["зиверт"]
  };

  function searchVariants(part) {
    var out = [part];
    Object.keys(SEARCH_ALIASES).forEach(function (key) {
      var list = SEARCH_ALIASES[key];
      if (part !== key && list.indexOf(part) === -1) return;
      if (out.indexOf(key) < 0) out.push(key);
      list.forEach(function (item) {
        if (out.indexOf(item) < 0) out.push(item);
      });
    });
    return out;
  }

  var C = (UM.catalog = {
    tracks: [],
    map: new Map(),
    urls: new Set(),
    _genresCache: null,

    init: function () {
      var demo = Array.isArray(window.UM_TRACKS) ? window.UM_TRACKS : [];
      var extra = Array.isArray(window.UM_EXTRA_TRACKS) ? window.UM_EXTRA_TRACKS : [];
      var external = UM.store.get("externalTracks", []);
      if (!Array.isArray(external)) external = [];

      this.tracks = [];
      demo.concat(extra).forEach(function (item) {
        var src = (item && item.source) || "demo";
        if (src === "archive" && isArchiveJunk(item)) return;
        var track = normalizeTrack(item, src);
        if (track && track.source === "soundcloud" && (track.drmConfirmed || (Number(track.duration) > 0 && Number(track.duration) <= 31))) return;
        if (track) C.tracks.push(track);
      });
      external.forEach(function (item) {
        var track = normalizeTrack(item, "external");
        if (track && track.source === "soundcloud" && (track.drmConfirmed || (Number(track.duration) > 0 && Number(track.duration) <= 31))) return;
        if (track) C.tracks.push(track);
      });

      this.rebuild();
    },

    rebuild: function () {
      this.map = new Map();
      this.urls = new Set();
      this.tracks.forEach(function (track) {
        C.map.set(track.id, track);
        C.urls.add(track.url);
      });
      this._genresCache = null;
      UM.bus.emit("catalog:changed", { size: this.tracks.length });
    },

    ingestArchive: function (input) {
      if (this.archiveIngested) return Promise.resolve(0);
      this.archiveIngested = true;
      var list = Array.isArray(input)
        ? input
        : Array.isArray(window.UM_EXTRA_TRACKS)
          ? window.UM_EXTRA_TRACKS
          : [];
      if (!list.length) return Promise.resolve(0);

      var self = this;
      var index = 0;
      var added = 0;

      return new Promise(function (resolve) {
        function step() {
          var end = Math.min(index + 700, list.length);
          for (; index < end; index++) {
            var item = list[index];
            if (!item || isArchiveJunk(item)) continue;
            var track = normalizeTrack(item, "archive");
            if (!track || self.map.has(track.id)) continue;
            self.tracks.push(track);
            self.map.set(track.id, track);
            self.urls.add(track.url);
            added++;
          }

          if (index < list.length) {
            setTimeout(step, 0);
            return;
          }

          if (added) {
            self._genresCache = null;
            UM.bus.emit("catalog:changed", {
              size: self.tracks.length,
              added: added
            });
          }
          resolve(added);
        }

        step();
      });
    },

    get: function (id) {
      return this.map.get(String(id)) || null;
    },

    all: function () {
      return this.tracks;
    },

    count: function () {
      return this.tracks.length;
    },

    addTracks: function (list, source, options) {
      options = options || {};
      if (!Array.isArray(list)) return 0;

      var added = 0;
      var seenUrls = this.urls || new Set();

      list.forEach(function (raw) {
        var track = normalizeTrack(raw, source);
        if (!track) return;
        if (track.source === "soundcloud" && (track.drmConfirmed || (Number(track.duration) > 0 && Number(track.duration) <= 31))) return;
        if (C.map.has(track.id) || seenUrls.has(track.url)) return;
        C.tracks.push(track);
        C.map.set(track.id, track);
        seenUrls.add(track.url);
        added++;
      });

      if (added) {
        this.urls = seenUrls;
        this._genresCache = null;
        if (options.persistExternal) this.persistExternal();
        UM.bus.emit("catalog:changed", { size: this.tracks.length, added: added });
      }
      return added;
    },

    persistExternal: function () {
      var external = this.tracks
        .filter(function (track) {
          return track.source === "external";
        })
        .map(function (track) {
          return {
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            url: track.url,
            genres: track.genres,
            moods: track.moods,
            energy: track.energy,
            bpm: track.bpm,
            year: track.year,
            cover: track.cover,
            added: track.added
          };
        });
      UM.store.set("externalTracks", external);
    },

    removeById: function (id) {
      var before = this.tracks.length;
      this.tracks = this.tracks.filter(function (track) {
        return track.id !== String(id);
      });
      if (this.tracks.length !== before) {
        this.rebuild();
        return true;
      }
      return false;
    },

    removeMany: function (ids) {
      var remove = new Set((ids || []).map(String));
      if (!remove.size) return 0;
      var before = this.tracks.length;
      this.tracks = this.tracks.filter(function (track) {
        return !remove.has(track.id);
      });
      var removed = before - this.tracks.length;
      if (removed) this.rebuild();
      return removed;
    },

    removeBySource: function (source) {
      var before = this.tracks.length;
      this.tracks = this.tracks.filter(function (track) {
        return track.source !== source;
      });
      this.rebuild();
      return before - this.tracks.length;
    },

    externalCount: function () {
      return this.tracks.filter(function (track) {
        return track.source === "external";
      }).length;
    },

    localTracks: function () {
      return this.tracks.filter(function (track) {
        return track.source === "local";
      });
    },

    genres: function () {
      if (this._genresCache) return this._genresCache;
      var counts = new Map();
      this.tracks.forEach(function (track) {
        track.genres.forEach(function (genre) {
          counts.set(genre, (counts.get(genre) || 0) + 1);
        });
      });
      this._genresCache = Array.from(counts.entries())
        .sort(function (a, b) {
          return b[1] - a[1] || a[0].localeCompare(b[0], "ru");
        })
        .map(function (entry) {
          return entry[0];
        });
      return this._genresCache;
    },

    search: function (query, genre) {
      var normalize = function (value) {
        return String(value || "").trim().toLowerCase().replace(/ё/g, "е");
      };
      var q = normalize(query);
      var groups = q
        ? q.split(/\s+/).map(function (part) {
            var variants = searchVariants(part);
            return {
              raw: variants,
              latin: variants.map(function (variant) {
                return foldLatin(variant);
              })
            };
          })
        : [];

      var matches = this.tracks.filter(function (track) {
        if (genre && genre !== "all" && track.genres.indexOf(genre) === -1) return false;
        if (!groups.length) return true;
        var haystack = track._searchText;
        if (!haystack) {
          haystack = normalize(
            track.title +
            " " +
            track.artist +
            " " +
            track.album +
            " " +
            track.genres.join(" ") +
            " " +
            track.moods.join(" ")
          );
          track._searchText = haystack;
        }
        var latinHaystack = track._searchLatin;
        if (!latinHaystack) {
          latinHaystack = foldLatin(haystack);
          track._searchLatin = latinHaystack;
        }
        return groups.every(function (group) {
          for (var i = 0; i < group.raw.length; i++) {
            if (haystack.indexOf(group.raw[i]) !== -1) return true;
            if (latinHaystack.indexOf(group.latin[i]) !== -1) return true;
          }
          return false;
        });
      });

      // На широкий запрос не сортируем десятки тысяч строк.
      if (matches.length > 500) matches = matches.slice(0, 500);
      matches.sort(function (a, b) {
        return a.title.localeCompare(b.title, "ru");
      });
      return matches;
    }
  });

  UM.normalizeTrack = normalizeTrack;
})();
