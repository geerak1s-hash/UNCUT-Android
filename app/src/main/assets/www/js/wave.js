/* wave.js — персональный поток: профиль вкуса, скоринг, очередь */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;

  var DEFAULT_ENERGY = 0.55;
  var DEFAULT_NOVELTY = 0.35;
  var QUEUE_LENGTH = 14;

  function emptyProfile() {
    return {
      likes: {},
      dislikes: {},
      plays: {},
      skips: {},
      artists: {},
      genres: {},
      moods: {},
      energy: DEFAULT_ENERGY,
      novelty: DEFAULT_NOVELTY,
      updated: 0
    };
  }

  function objectMap(value) {
    if (!value) return {};
    if (Array.isArray(value)) {
      var out = {};
      value.forEach(function (key) {
        out[key] = 1;
      });
      return out;
    }
    if (typeof value !== "object") return {};
    var clean = {};
    Object.keys(value).forEach(function (key) {
      var n = Number(value[key]);
      if (isFinite(n)) clean[key] = n;
    });
    return clean;
  }

  function normalizeProfile(raw) {
    var base = emptyProfile();
    if (!raw || typeof raw !== "object") return base;

    base.likes = objectMap(raw.likes);
    base.dislikes = objectMap(raw.dislikes);
    base.plays = objectMap(raw.plays);
    base.skips = objectMap(raw.skips);
    base.artists = objectMap(raw.artists);
    base.genres = objectMap(raw.genres);
    base.moods = objectMap(raw.moods);
    base.energy = isFinite(Number(raw.energy)) ? U.clamp(raw.energy, 0, 1) : DEFAULT_ENERGY;
    base.novelty = isFinite(Number(raw.novelty)) ? U.clamp(raw.novelty, 0, 1) : DEFAULT_NOVELTY;
    base.updated = Number(raw.updated) || 0;
    return base;
  }

  function average(list) {
    if (!list || !list.length) return 0;
    var sum = 0;
    list.forEach(function (n) {
      sum += n;
    });
    return sum / list.length;
  }

  function addToMap(map, key, amount) {
    if (!key) return;
    map[key] = (map[key] || 0) + amount;
  }

  function sampleTracks(list, limit) {
    if (!list.length || list.length <= limit) return list;
    var out = [];
    var used = new Set();
    while (out.length < limit) {
      var index = Math.floor(Math.random() * list.length);
      if (used.has(index)) continue;
      used.add(index);
      out.push(list[index]);
    }
    return out;
  }

  function isJunkTrack(track) {
    return false;
  }

  var W = (UM.wave = {
    profile: emptyProfile(),
    queue: [],
    index: 0,
    seed: null,
    history: [],
    mode: "wave",
    playlistLabel: "",
    queueKind: "",
    isJunkTrack: isJunkTrack,

    init: function () {
      this.profile = normalizeProfile(UM.store.get("profile", null));

      var history = UM.store.get("history", []);
      this.history = Array.isArray(history)
        ? history.filter(function (id) {
            return typeof id === "string";
          }).slice(0, 60)
        : [];

      var saved = UM.store.get("queue", null);
      var savedMode = saved && saved.mode === "playlist" ? "playlist" : "wave";
      var items = [];
      if (saved && Array.isArray(saved.items)) {
        items = saved.items.filter(function (item) {
          if (!item || typeof item.id !== "string") return false;
          var track = UM.catalog.get(item.id);
          if (savedMode === "playlist") return true;
          return !!track && !isJunkTrack(track);
        });
      }

      if (items.length) {
        this.mode = savedMode;
        this.playlistLabel = savedMode === "playlist" ? String(saved.playlistLabel || "Плейлист") : "";
        this.queueKind = savedMode === "playlist" ? String(saved.queueKind || "playlist") : "";
        this.queue = items;
        this.index = U.clamp(saved.index, 0, items.length - 1);
        this.seed = saved.seed || null;
        if (savedMode !== "playlist") {
          this.fill(QUEUE_LENGTH);
          this.balance();
        }
      } else {
        this.rebuild();
      }
    },

    /* ---------- сохранение ---------- */

    saveProfile: U.debounce(function () {
      W.profile.updated = Date.now();
      UM.store.set("profile", W.profile);
    }, 150),

    saveQueue: U.debounce(function () {
      UM.store.set("queue", {
        items: W.queue,
        index: W.index,
        seed: W.seed,
        mode: W.mode,
        playlistLabel: W.playlistLabel,
        queueKind: W.queueKind,
        updated: Date.now()
      });
    }, 200),

    saveHistory: U.debounce(function () {
      UM.store.set("history", W.history.slice(0, 60));
    }, 250),

    /* ---------- очередь ---------- */

    current: function () {
      return this.queue[this.index] || null;
    },

    currentTrack: function () {
      var item = this.current();
      return item ? UM.catalog.get(item.id) : null;
    },

    upcoming: function (count) {
      return this.queue.slice(this.index + 1, this.index + 1 + (count || 5)).filter(function (item) {
        return UM.catalog.get(item.id);
      });
    },

    startFrom: function (id) {
      this.rebuild(id);
      return this.currentTrack();
    },

    startQueue: function (ids, startIndex, label, kind) {
      var items = [];
      (ids || []).forEach(function (id) {
        if (UM.catalog.get(id)) items.push({ id: id, reason: label || "плейлист" });
      });
      if (!items.length) return null;

      this.queue = items;
      this.index = U.clamp(Number(startIndex) || 0, 0, items.length - 1);
      this.seed = null;
      this.mode = "playlist";
      this.playlistLabel = String(label || "Плейлист");
      this.queueKind = kind === "artist" ? "artist" : "playlist";
      this.saveQueue();
      UM.bus.emit("wave:changed", { reason: "playlist" });
      return this.currentTrack();
    },

    rebuild: function (seedId) {
      this.mode = "wave";
      this.playlistLabel = "";
      this.queueKind = "";
      this.queue = [];
      this.index = 0;
      this.seed = seedId || null;

      var seed = seedId ? UM.catalog.get(seedId) : null;
      if (seed) {
        this.queue.push({ id: seed.id, reason: this.reasonFor(seed) });
      }

      this.fill(QUEUE_LENGTH);
      this.saveQueue();
      UM.bus.emit("wave:changed", { reason: "rebuild" });
      return this.currentTrack();
    },

    fill: function (target) {
      target = Math.max(target || QUEUE_LENGTH, this.queue.length);
      var guard = 0;
      var artistCounts = {};

      this.queue.forEach(function (item) {
        var track = UM.catalog.get(item.id);
        if (track) artistCounts[track.artist] = (artistCounts[track.artist] || 0) + 1;
      });

      while (this.queue.length < target && guard < 500) {
        guard++;
        var exclude = new Set(
          this.queue.map(function (item) {
            return item.id;
          })
        );
        var track = this.pick(exclude, artistCounts);
        if (!track) break;
        this.queue.push({ id: track.id, reason: this.reasonFor(track) });
        artistCounts[track.artist] = (artistCounts[track.artist] || 0) + 1;
      }
    },

    balance: function () {
      var counts = {};
      var keep = [];
      var self = this;

      this.queue.forEach(function (item, index) {
        var track = UM.catalog.get(item.id);
        if (!track) return;
        var count = counts[track.artist] || 0;
        if (index > self.index && count >= 2) return;
        counts[track.artist] = count + 1;
        keep.push(item);
      });

      var before = this.queue.length;
      this.queue = keep;
      this.fill(Math.max(QUEUE_LENGTH, keep.length + 4));
      if (this.queue.length !== before) this.saveQueue();
    },

    refreshUpcoming: function () {
      if (this.mode === "playlist") {
        if (this.index >= this.queue.length) {
          this.index = Math.max(0, this.queue.length - 1);
        }
        this.saveQueue();
        UM.bus.emit("wave:changed", { reason: "refresh" });
        return;
      }

      var keep = this.queue.slice(0, this.index + 1);
      this.queue = keep;
      this.balance();
      this.saveQueue();
      UM.bus.emit("wave:changed", { reason: "refresh" });
    },

    next: function () {
      if (this.mode === "playlist") {
        var playlistGuard = 0;
        while (this.index < this.queue.length - 1 && playlistGuard++ < 300) {
          this.index++;
          var nextItem = this.current();
          if (nextItem && UM.catalog.get(nextItem.id)) {
            this.saveQueue();
            return nextItem;
          }
        }
        return null;
      }

      var guard = 0;

      while (guard++ < 300) {
        if (this.index < this.queue.length - 1) {
          this.index++;
          var item = this.current();
          var nextTrack = item ? UM.catalog.get(item.id) : null;
          if (nextTrack && !isJunkTrack(nextTrack)) {
            this.saveQueue();
            return item;
          }
          continue;
        }

        var before = this.queue.length;
        this.fill(before + QUEUE_LENGTH);
        if (this.queue.length > before) {
          this.index = before;
          this.saveQueue();
          return this.current();
        }

        // Каталог закончился (например, демо из 14 треков) — начинаем
        // новый виток волны от последнего доступного трека.
        var currentId = this.current() && UM.catalog.get(this.current().id) ? this.current().id : null;
        if (!currentId) {
          for (var i = this.queue.length - 1; i >= 0; i--) {
            if (UM.catalog.get(this.queue[i].id)) {
              currentId = this.queue[i].id;
              break;
            }
          }
        }

        if (currentId && UM.catalog.count() > 1) {
          this.rebuild(currentId);
          this.index = this.queue.length > 1 ? 1 : 0;
          this.saveQueue();
          return this.current();
        }

        return null;
      }

      return null;
    },

    prev: function () {
      if (this.mode === "playlist") {
        var playlistGuard = 0;
        while (this.index > 0 && playlistGuard++ < 300) {
          this.index--;
          var prevItem = this.current();
          if (prevItem && UM.catalog.get(prevItem.id)) {
            this.saveQueue();
            return prevItem;
          }
        }
        return this.current();
      }

      var guard = 0;
      while (this.index > 0 && guard++ < 200) {
        this.index--;
        var item = this.current();
        var track = item ? UM.catalog.get(item.id) : null;
        if (track && !isJunkTrack(track)) {
          this.saveQueue();
          return item;
        }
      }
      return this.current();
    },

    prune: function () {
      var changed = false;
      var p = this.profile;

      ["likes", "dislikes", "plays", "skips"].forEach(function (name) {
        Object.keys(p[name]).forEach(function (id) {
          if (!UM.catalog.get(id)) {
            delete p[name][id];
            changed = true;
          }
        });
      });

      var historyBefore = this.history.length;
      this.history = this.history.filter(function (id) {
        return !!UM.catalog.get(id);
      });
      if (this.history.length !== historyBefore) this.saveHistory();

      if (changed) this.recompute();
    },

    markPlayed: function (id) {
      if (!id) return;
      this.history = this.history.filter(function (item) {
        return item !== id;
      });
      this.history.unshift(id);
      this.history = this.history.slice(0, 60);
      this.saveHistory();
    },

    /* ---------- подбор ---------- */

    pick: function (exclude, artistCounts) {
      var all = UM.catalog.all();
      if (!all.length) return null;

      var base = all.filter(function (track) {
        return !exclude.has(track.id) && !isJunkTrack(track);
      });
      if (!base.length) return null;

      // На больших каталогах не сортируем десятки тысяч треков на каждый
      // слот волны: берём случайную выборку, этого достаточно для подбора.
      if (base.length > 1200) base = sampleTracks(base, 1200);

      if (artistCounts) {
        var diverse = base.filter(function (track) {
          return (artistCounts[track.artist] || 0) < 2;
        });
        if (diverse.length >= 4) base = diverse;
      }

      // Не ставим подряд треки одного артиста, если есть из чего выбрать.
      var lastArtists = {};
      this.history.slice(0, 3).forEach(function (id) {
        var track = UM.catalog.get(id);
        if (track) lastArtists[track.artist] = true;
      });
      var freshArtists = base.filter(function (track) {
        return !lastArtists[track.artist];
      });
      if (freshArtists.length >= 8) base = freshArtists;

      var windowSize = Math.min(this.history.length, Math.max(2, Math.round(all.length * 0.3)));
      var recent = new Set(this.history.slice(0, windowSize));
      var fresh = base.filter(function (track) {
        return !recent.has(track.id);
      });
      var pool = fresh.length >= 3 ? fresh : base;

      var undisliked = pool.filter(function (track) {
        return !W.profile.dislikes[track.id];
      });
      if (undisliked.length >= 2) pool = undisliked;

      if (!pool.length) return null;

      var scored = pool
        .map(function (track) {
          return { track: track, score: W.score(track) };
        })
        .sort(function (a, b) {
          return b.score - a.score;
        });

      var top = scored.slice(0, Math.min(7, scored.length));
      var max = top[0].score;
      var weights = top.map(function (entry) {
        return Math.exp((entry.score - max) / 0.22);
      });
      var total = weights.reduce(function (sum, weight) {
        return sum + weight;
      }, 0);
      var roll = Math.random() * total;
      var acc = 0;

      for (var i = 0; i < top.length; i++) {
        acc += weights[i];
        if (roll <= acc) return top[i].track;
      }
      return top[top.length - 1].track;
    },

    score: function (track) {
      var p = this.profile;
      var artistAff = Math.tanh((p.artists[track.artist] || 0) * 1.2);
      var genreAff = average(
        track.genres.map(function (genre) {
          return Math.tanh((p.genres[genre] || 0) * 1.1);
        })
      );
      var moodAff = average(
        track.moods.map(function (mood) {
          return Math.tanh((p.moods[mood] || 0) * 1.1);
        })
      );

      var energyFit = 1 - Math.abs(track.energy - p.energy);
      var plays = p.plays[track.id] || 0;
      var novelty = p.novelty * (1 - Math.min(plays / 3, 1));
      var familiar = (1 - p.novelty) * Math.min(plays / 2, 1);
      var jitter = (Math.random() * 2 - 1) * (0.1 + p.novelty * 0.22);

      var score =
        0.55 +
        artistAff * 0.35 +
        genreAff * 0.8 +
        moodAff * 0.5 +
        energyFit * 0.55 +
        novelty * 0.85 +
        familiar * 0.15 +
        jitter;

      var sameArtist = 0;
      this.queue.forEach(function (item) {
        var queued = UM.catalog.get(item.id);
        if (queued && queued.artist === track.artist) sameArtist++;
      });
      score -= sameArtist * 0.22;

      var recentArtist = this.history.slice(0, 6).some(function (id) {
        var played = UM.catalog.get(id);
        return played && played.artist === track.artist;
      });
      if (recentArtist) score -= 0.4;

      if (p.likes[track.id]) score += 0.25;
      if (p.dislikes[track.id]) score -= 2.2;

      if (this.seed) {
        var seedTrack = UM.catalog.get(this.seed);
        if (seedTrack && seedTrack.id !== track.id) {
          var seedGenres = seedTrack.genres || [];
          var seedOverlap = 0;
          (track.genres || []).forEach(function (genre) {
            if (seedGenres.indexOf(genre) >= 0) seedOverlap++;
          });
          score += Math.min(seedOverlap, 2) * 0.35;
          score += (1 - Math.abs((track.energy || 0.5) - (seedTrack.energy || 0.5))) * 0.22;
        }
      }

      return score;
    },

    reasonFor: function (track) {
      var p = this.profile;
      if (p.likes[track.id]) return "Трек из ваших лайков";

      var artistScore = p.artists[track.artist] || 0;
      if (artistScore > 0.55) return "Вы часто слушаете " + track.artist;

      var bestGenre = "";
      var bestScore = 0;
      track.genres.forEach(function (genre) {
        var value = p.genres[genre] || 0;
        if (value > bestScore) {
          bestScore = value;
          bestGenre = genre;
        }
      });
      if (bestScore > 0.35) return "Похоже на " + bestGenre + " — ваш жанр";

      var bestMood = "";
      var bestMoodScore = 0;
      track.moods.forEach(function (mood) {
        var value = p.moods[mood] || 0;
        if (value > bestMoodScore) {
          bestMoodScore = value;
          bestMood = mood;
        }
      });
      if (bestMoodScore > 0.35) return "Настроение: " + bestMood;

      if (p.novelty > 0.6) return "Новое для вас, но в духе волны";
      if (Math.abs(track.energy - p.energy) < 0.1) return "Попадает в темп волны";
      return "Продолжение вашей волны";
    },

    /* ---------- обратная связь ---------- */

    recompute: function () {
      var p = this.profile;
      p.artists = {};
      p.genres = {};
      p.moods = {};

      function use(id, weights, sign) {
        var track = UM.catalog.get(id);
        if (!track) return;
        addToMap(p.artists, track.artist, weights.artist * sign);
        track.genres.forEach(function (genre) {
          addToMap(p.genres, genre, weights.genre * sign);
        });
        track.moods.forEach(function (mood) {
          addToMap(p.moods, mood, weights.mood * sign);
        });
        return track;
      }

      Object.keys(p.likes).forEach(function (id) {
        use(id, { artist: 1, genre: 0.5, mood: 0.4 }, 1);
      });

      Object.keys(p.dislikes).forEach(function (id) {
        use(id, { artist: 1.35, genre: 0.65, mood: 0.5 }, -1);
      });

      Object.keys(p.plays).forEach(function (id) {
        var count = p.plays[id];
        use(id, { artist: 0.12 * Math.min(count, 3), genre: 0.06 * Math.min(count, 3), mood: 0.05 * Math.min(count, 3) }, 1);
      });

      Object.keys(p.skips).forEach(function (id) {
        var count = p.skips[id];
        use(id, { artist: 0.18 * Math.min(count, 2), genre: 0.08 * Math.min(count, 2), mood: 0.06 * Math.min(count, 2) }, -1);
      });

      this.profile.updated = Date.now();
      this.emitProfile();
    },

    emitProfile: function () {
      this.saveProfile();
      UM.bus.emit("profile:changed", { profile: this.profile });
    },

    toggleLike: function (id) {
      var p = this.profile;
      if (!id || !UM.catalog.get(id)) return false;
      var liked = !p.likes[id];

      if (liked) {
        p.likes[id] = Date.now();
        delete p.dislikes[id];
        var track = UM.catalog.get(id);
        if (track) p.energy = U.clamp(p.energy + (track.energy - p.energy) * 0.04, 0, 1);
      } else {
        delete p.likes[id];
      }

      this.recompute();
      this.refreshUpcoming();
      return liked;
    },

    toggleDislike: function (id) {
      var p = this.profile;
      if (!id || !UM.catalog.get(id)) return false;
      var disliked = !p.dislikes[id];

      if (disliked) {
        p.dislikes[id] = Date.now();
        delete p.likes[id];
      } else {
        delete p.dislikes[id];
      }

      this.recompute();
      this.refreshUpcoming();
      return disliked;
    },

    complete: function (id) {
      if (!id) return;
      var p = this.profile;
      p.plays[id] = (p.plays[id] || 0) + 1;
      this.recompute();
    },

    noteSkip: function (id, time, duration) {
      if (!id) return;
      var p = this.profile;
      var ratio = duration > 0 ? time / duration : time < 25 ? 0.1 : 0.6;

      if (time < 20 || ratio < 0.3) {
        p.skips[id] = (p.skips[id] || 0) + 1;
      } else if (ratio > 0.55) {
        p.plays[id] = (p.plays[id] || 0) + 1;
      }

      this.recompute();
    },

    setParams: function (energy, novelty) {
      if (isFinite(energy)) this.profile.energy = U.clamp(energy, 0, 1);
      if (isFinite(novelty)) this.profile.novelty = U.clamp(novelty, 0, 1);
      this.emitProfile();
      this.refreshUpcoming();
    },

    reset: function () {
      this.profile = emptyProfile();
      this.history = [];
      this.saveHistory();
      this.recompute();
      this.rebuild(this.current() ? this.current().id : null);
      UM.bus.emit("wave:reset");
    },

    /* ---------- статистика ---------- */

    likeCount: function () {
      return Object.keys(this.profile.likes).length;
    },

    dislikeCount: function () {
      return Object.keys(this.profile.dislikes).length;
    },

    playCount: function () {
      return Object.keys(this.profile.plays).reduce(function (sum, id) {
        return sum + (W.profile.plays[id] || 0);
      }, 0);
    },

    topGenres: function (limit) {
      var entries = Object.keys(this.profile.genres)
        .map(function (genre) {
          return { name: genre, score: W.profile.genres[genre] };
        })
        .filter(function (entry) {
          return entry.score > 0.1;
        })
        .sort(function (a, b) {
          return b.score - a.score;
        });
      return entries.slice(0, limit || 4);
    },

    reasonText: function (item) {
      if (item && item.reason) return item.reason;
      var track = this.currentTrack();
      return track ? this.reasonFor(track) : "Волна учится на ваших лайках и пропусках";
    },

    paramSummary: function () {
      var energy = Math.round(this.profile.energy * 100);
      var novelty = Math.round(this.profile.novelty * 100);
      return { energy: energy, novelty: novelty };
    }
  });
})();
