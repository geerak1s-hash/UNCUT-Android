/* audius.js — второй легальный каталог: независимые артисты Audius */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;

  var API = "https://api.audius.co/v1";
  var APP_NAME = "UNCUT";
  var CACHE_KEY = "audiusTracksV1";

  /* Жанры Audius. По одному запросу на жанр, до 100 треков. */
  var GENRES = [
    "Electronic",
    "Hip-Hop/Rap",
    "Rock",
    "Pop",
    "R&B/Soul",
    "Latin",
    "Ambient",
    "Classical",
    "Jazz",
    "Metal",
    "Folk",
    "House",
    "Techno",
    "Dubstep",
    "Dancehall",
    "Trap",
    "Soundtrack",
    "World"
  ];

  var GENRE_ENERGY = {
    electronic: 0.7,
    house: 0.75,
    techno: 0.8,
    dubstep: 0.85,
    trap: 0.75,
    "hip-hop/rap": 0.65,
    rock: 0.65,
    metal: 0.85,
    pop: 0.6,
    "r&b/soul": 0.5,
    latin: 0.65,
    dancehall: 0.7,
    ambient: 0.25,
    classical: 0.3,
    jazz: 0.4,
    folk: 0.35,
    country: 0.45,
    soundtrack: 0.4,
    world: 0.5
  };

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function mapTrack(raw, seedGenre) {
    if (!raw || !raw.id || raw.is_streamable === false) return null;

    var genre = String(raw.genre || seedGenre || "electronic").trim();
    var mood = raw.mood ? String(raw.mood).trim() : "";
    var artwork = raw.artwork || {};
    var year = null;

    if (raw.release_date) year = parseInt(String(raw.release_date).slice(0, 4), 10) || null;
    else if (raw.created_at) year = parseInt(String(raw.created_at).slice(0, 4), 10) || null;

    var id = "aud-" + raw.id;
    var artist = (raw.user && (raw.user.name || raw.user.handle)) || "Audius artist";

    return {
      id: id,
      title: String(raw.title || "Без названия").trim() || "Без названия",
      artist: String(artist).trim(),
      album: String(raw.album_name || "").trim(),
      url: API + "/tracks/" + encodeURIComponent(raw.id) + "/stream?app_name=" + encodeURIComponent(APP_NAME),
      genres: [genre.toLowerCase()].filter(Boolean),
      moods: mood ? [mood.toLowerCase()] : [],
      energy: GENRE_ENERGY[genre.toLowerCase()] != null ? GENRE_ENERGY[genre.toLowerCase()] : 0.55,
      year: year,
      duration: isFinite(Number(raw.duration)) ? Number(raw.duration) : null,
      image: String(artwork["480x480"] || artwork["1000x1000"] || artwork["150x150"] || ""),
      cover: parseInt(U.hash(id), 36) % 7,
      source: "audius",
      shareUrl: raw.permalink ? "https://audius.co" + raw.permalink : "https://audius.co",
      license: "",
      added: Date.now()
    };
  }

  async function fetchGenre(genre) {
    var params = new URLSearchParams({
      app_name: APP_NAME,
      limit: "100",
      offset: "0",
      genre: genre
    });
    var res = await fetch(API + "/tracks/trending?" + params.toString(), {
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    if (!res.ok) throw new Error("Audius HTTP " + res.status);
    var data = await res.json();
    if (!data || !Array.isArray(data.data)) throw new Error("Audius API error");
    return data.data;
  }

  var A = (UM.audius = {
    loading: false,
    lastError: "",

    init: function () {
      var cached = UM.store.get(CACHE_KEY, []);
      if (Array.isArray(cached) && cached.length) {
        UM.catalog.addTracks(cached, "audius");
      }

      // Audius API сейчас отдаёт Cloudflare 403, поэтому автозагрузка
      // отключена. Модуль оставлен на случай, если доступ снова появится.
    },

    count: function () {
      return UM.catalog.all().filter(function (track) {
        return track.source === "audius";
      }).length;
    },

    bootstrap: async function () {
      if (this.loading || this.count()) return;
      try {
        await this.load();
      } catch (err) {
        this.lastError = String((err && err.message) || err);
        UM.bus.emit("audius:unavailable", { message: this.lastError });
      }
    },

    load: async function () {
      if (this.loading) return { added: 0, busy: true, total: this.count() };

      this.loading = true;
      this.lastError = "";
      var added = 0;
      var errors = 0;
      var totalSteps = GENRES.length;

      UM.bus.emit("audius:start", { steps: totalSteps });

      try {
        for (var i = 0; i < GENRES.length; i++) {
          var genre = GENRES[i];
          try {
            var results = await fetchGenre(genre);
            var mapped = results.map(function (item) {
              return mapTrack(item, genre);
            }).filter(Boolean);

            if (mapped.length) {
              added += UM.catalog.addTracks(mapped, "audius");
            }
          } catch (err) {
            errors++;
            this.lastError = String((err && err.message) || err);
            console.warn("[audius] genre failed", genre, this.lastError);
          }

          UM.bus.emit("audius:progress", {
            step: i + 1,
            totalSteps: totalSteps,
            added: added,
            count: this.count(),
            genre: genre
          });

          if ((i + 1) % 4 === 0) this.persist();
          await delay(150);
        }
      } finally {
        this.loading = false;
      }

      this.persist();
      var total = this.count();

      if (!added) {
        throw new Error("Audius не вернул треков. " + (this.lastError || "Проверьте сеть."));
      }

      UM.bus.emit("audius:done", { added: added, total: total, errors: errors });
      return { added: added, total: total, errors: errors };
    },

    refresh: async function () {
      if (this.loading) return { added: 0, busy: true, total: this.count() };
      try {
        return await this.load();
      } catch (err) {
        this.lastError = String((err && err.message) || err);
        UM.bus.emit("audius:unavailable", { message: this.lastError });
        throw err;
      }
    },

    persist: function () {
      var list = UM.catalog.all()
        .filter(function (track) {
          return track.source === "audius";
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
            source: "audius",
            shareUrl: track.shareUrl,
            license: track.license,
            added: track.added
          };
        });
      UM.store.set(CACHE_KEY, list);
      return list.length;
    }
  });
})();
