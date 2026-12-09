/* jamendo.js — легальный каталог Jamendo (Creative Commons) */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;

  var API = "https://api.jamendo.com/v3.0/tracks/";
  var PROXY = "/api/jamendo";
  var PAGE_SIZE = 200;
  var PAGES_PER_GENRE = 3;
  var CACHE_KEY = "jamendoTracksV4";
  var OLD_CACHE_KEYS = ["jamendoTracks", "jamendoTracksV2", "jamendoTracksV3"];
  var CLIENT_KEY = "jamendoClientId";
  var PROXY_KEY = "jamendoProxy";

  /* Жанры, по которым собираем каталог. Jamendo отдаёт до 200 треков
     на запрос, поэтому два прохода по 12 жанрам — это до ~4800 треков
     до дедупликации. */
  var GENRES = [
    "rock",
    "pop",
    "electronic",
    "hiphop",
    "jazz",
    "classical",
    "folk",
    "ambient",
    "metal",
    "soundtrack",
    "lounge",
    "world",
    "edm",
    "trap",
    "dubstep"
  ];

  var SPEED_ENERGY = {
    verylow: 0.15,
    low: 0.32,
    medium: 0.5,
    high: 0.7,
    veryhigh: 0.88
  };

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function normTag(value) {
    return String(value || "")
      .toLowerCase()
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 24);
  }

  function mapTrack(raw, seedGenre) {
    if (!raw || !raw.audio || !/^https?:\/\//i.test(raw.audio)) return null;

    var music = raw.musicinfo || {};
    var tags = music.tags || {};
    var genres = (Array.isArray(tags.genres) ? tags.genres : [])
      .map(normTag)
      .filter(Boolean)
      .slice(0, 4);
    var moods = (Array.isArray(tags.vartags) ? tags.vartags : [])
      .map(normTag)
      .filter(Boolean)
      .slice(0, 4);

    if (!genres.length) genres = [seedGenre];
    var id = "jam-" + raw.id;

    return {
      id: id,
      title: String(raw.name || "Без названия").trim() || "Без названия",
      artist: String(raw.artist_name || "Jamendo artist").trim(),
      album: String(raw.album_name || "").trim(),
      url: raw.audio,
      genres: genres,
      moods: moods,
      energy: SPEED_ENERGY[music.speed] != null ? SPEED_ENERGY[music.speed] : 0.5,
      year: raw.releasedate ? parseInt(String(raw.releasedate).slice(0, 4), 10) || null : null,
      duration: isFinite(Number(raw.duration)) ? Number(raw.duration) : null,
      image: String(raw.image || raw.album_image || ""),
      cover: parseInt(U.hash(id), 36) % 7,
      source: "jamendo",
      shareUrl: String(raw.shareurl || ""),
      license: String(raw.license_ccurl || ""),
      added: Date.now()
    };
  }

  async function fetchPage(options) {
    var params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(options.offset),
      order: "popularity_total",
      tags: options.genre,
      include: "musicinfo",
      audioformat: "mp32",
      type: "single albumtrack",
      imagesize: "500"
    });

    var url;
    if (options.useProxy) {
      url = PROXY + "?" + params.toString();
    } else {
      params.set("client_id", options.clientId);
      params.set("format", "json");
      url = API + "?" + params.toString();
    }

    var res = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" }
    });

    var text = await res.text();
    var data = null;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error(
        "Некорректный ответ " + (options.useProxy ? "прокси" : "Jamendo") + " (HTTP " + res.status + ")"
      );
    }

    if (!res.ok || !data || !data.headers || data.headers.status !== "success") {
      var message = data && data.headers && data.headers.error_message;
      throw new Error(message || "Jamendo API error (HTTP " + res.status + ")");
    }

    return Array.isArray(data.results) ? data.results : [];
  }

  var J = (UM.jamendo = {
    clientId: "",
    loading: false,
    proxy: false,
    autoTried: false,

    init: function () {
      this.clientId = String(UM.store.get(CLIENT_KEY, "") || "");
      this.proxy = !!UM.store.get(PROXY_KEY, false);

      var cached = UM.store.get(CACHE_KEY, []);
      if (Array.isArray(cached) && cached.length) {
        UM.catalog.addTracks(cached, "jamendo");
      }

      // Если каталога нет — пробуем поднять его через серверный прокси.
      if (!cached.length) {
        OLD_CACHE_KEYS.forEach(function (key) {
          UM.store.remove(key);
        });
        var self = this;
        setTimeout(function () {
          self.bootstrap();
        }, 1000);
      }
    },

    count: function () {
      return UM.catalog.all().filter(function (track) {
        return track.source === "jamendo";
      }).length;
    },

    bootstrap: async function () {
      if (this.loading || this.count() || this.autoTried) return;
      this.autoTried = true;
      this.proxy = true;
      UM.store.set(PROXY_KEY, true);

      try {
        await this.loadCatalog({ useProxy: true });
        this.proxy = true;
        UM.store.set(PROXY_KEY, true);
        UM.bus.emit("jamendo:proxy-ready", {});
      } catch (err) {
        this.proxy = false;
        UM.store.set(PROXY_KEY, false);
        UM.bus.emit("jamendo:unavailable", { message: String((err && err.message) || err) });
      }
    },

    connect: async function (rawId) {
      var clientId = String(rawId || "").trim();
      if (!clientId) throw new Error("Укажите Jamendo Client ID.");
      if (this.loading) return { added: 0, busy: true, total: this.count() };

      this.clientId = clientId;
      UM.store.set(CLIENT_KEY, clientId);
      this.proxy = false;
      UM.store.set(PROXY_KEY, false);

      return this.loadCatalog({ useProxy: false, clientId: clientId });
    },

    refresh: async function () {
      if (this.loading) return { added: 0, busy: true, total: this.count() };
      if (this.proxy) return this.loadCatalog({ useProxy: true });
      if (this.clientId) return this.connect(this.clientId);
      throw new Error("Каталог не подключён.");
    },

    loadCatalog: async function (options) {
      options = options || {};
      if (this.loading) return { added: 0, busy: true, total: this.count() };

      this.loading = true;
      this.lastError = "";
      var totalSteps = GENRES.length * PAGES_PER_GENRE;
      var step = 0;
      var added = 0;
      var errors = [];
      var fatal = null;

      UM.bus.emit("jamendo:start", { steps: totalSteps });

      try {
        for (var g = 0; g < GENRES.length; g++) {
          var genre = GENRES[g];

          for (var page = 0; page < PAGES_PER_GENRE; page++) {
            step++;
            var results = null;
            var attempt = 0;

            while (attempt < 2) {
              attempt++;
              try {
                results = await fetchPage({
                  useProxy: !!options.useProxy,
                  clientId: options.clientId,
                  genre: genre,
                  offset: page * PAGE_SIZE
                });
                break;
              } catch (err) {
                var message = String((err && err.message) || err);
                this.lastError = message;
                if (attempt < 2) {
                  await delay(700);
                  continue;
                }

                errors.push({ genre: genre, page: page + 1, message: message });
                console.warn("[jamendo] page failed", genre, page + 1, message);

                // Прокси не настроен/недоступен — нет смысла повторять 23 раза.
                if (options.useProxy && step === 1) {
                  fatal = new Error("Серверный каталог недоступен: " + message);
                  break;
                }

                // Неверный Client ID при ручном подключении.
                if (!options.useProxy && /client.?id|credential|not authorized/i.test(message)) {
                  fatal = new Error("Jamendo отклонил Client ID. Проверьте ключ в devportal.jamendo.com.");
                  break;
                }
              }
            }

            if (fatal) break;

            if (results) {
              var mapped = results
                .map(function (item) {
                  return mapTrack(item, genre);
                })
                .filter(Boolean);

              if (mapped.length) {
                added += UM.catalog.addTracks(mapped, "jamendo");
              }
            }

            UM.bus.emit("jamendo:progress", {
              step: step,
              totalSteps: totalSteps,
              added: added,
              count: this.count(),
              genre: genre,
              errors: errors.length
            });
            await delay(180);
          }

          this.persist();

          if (fatal) break;

          UM.bus.emit("jamendo:progress", {
            step: step,
            totalSteps: totalSteps,
            added: added,
            count: this.count(),
            genre: genre,
            errors: errors.length
          });
        }
      } finally {
        this.loading = false;
      }

      this.persist();

      if (fatal) throw fatal;

      var total = this.count();

      if (!added) {
        throw new Error(
          "Jamendo не вернул треков. " + (this.lastError ? "Причина: " + this.lastError : "Проверьте подключение к сети.")
        );
      }

      UM.bus.emit("jamendo:done", { added: added, total: total, errors: errors.length });
      return { added: added, total: total, errors: errors };
    },

    persist: function () {
      var list = UM.catalog.all()
        .filter(function (track) {
          return track.source === "jamendo";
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
            year: track.year,
            duration: track.duration,
            image: track.image,
            cover: track.cover,
            source: "jamendo",
            shareUrl: track.shareUrl,
            license: track.license,
            added: track.added
          };
        });

      var ok = UM.store.set(CACHE_KEY, list);
      if (!ok) console.warn("[jamendo] не удалось сохранить каталог в localStorage");
      return ok;
    }
  });
})();
