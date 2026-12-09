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
    if (!track) return true;
    var title = String(track.title || "").trim().toLowerCase();
    var artist = String(track.artist || "").trim().toLowerCase();
    if (!title || title === "без названия" || title === "unknown") return true;
    if (!artist || artist === "неизвестный" || artist === "unknown" || artist === "va") return true;
    var duration = Number(track.duration) || 0;
    if (duration && (duration < 45 || duration > 1200)) return true;
    var hay = title + " " + artist;
    if (/conet project|numbers station|test tone|white noise|silence|lecture|audiobook|podcast|radio show|interview/.test(hay)) return true;
    if (track.genres && track.genres.some(function (genre) {
      return /spoken|lecture|audiobook|podcast|interview/.test(genre);
    })) return true;
    return false;
  }

  function topKeys(map, limit, positiveOnly) {
    return Object.keys(map || {})
      .filter(function (key) {
        return !positiveOnly || Number(map[key]) > 0;
      })
      .sort(function (a, b) {
        return Number(map[b] || 0) - Number(map[a] || 0);
      })
      .slice(0, limit || 8);
  }

  function hasAny(list, set) {
    if (!list || !list.length || !set || !set.size) return false;
    for (var i = 0; i < list.length; i++) {
      if (set.has(list[i])) return true;
    }
    return false;
  }

  function pushUnique(list, seen, track, limit) {
    if (!track || seen.has(track.id) || list.length >= limit) return;
    seen.add(track.id);
    list.push(track);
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
    _pool: null,
    _poolCount: 0,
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
      this._pool = null;
      this._poolCount = 0;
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

    buildPool: function (all) {
      var p = this.profile;
      var topArtists = topKeys(p.artists, 14, true);
      var topGenres = topKeys(p.genres, 10, true);
      var topMoods = topKeys(p.moods, 6, true);

      var seed = this.seed ? UM.catalog.get(this.seed) : null;
      if (seed) {
        if (seed.artist) topArtists.push(seed.artist);
        (seed.genres || []).forEach(function (genre) { topGenres.push(genre); });
        (seed.moods || []).forEach(function (mood) { topMoods.push(mood); });
      }

      var hasTaste = topArtists.length || topGenres.length || topMoods.length || Object.keys(p.likes).length;
      if (!hasTaste) {
        var coldSample = sampleTracks(all, 1400);
        var coldPool = [];
        var coldSeen = new Set();
        coldSample.forEach(function (track) {
          if (!isJunkTrack(track)) pushUnique(coldPool, coldSeen, track, 1400);
        });
        return coldPool;
      }

      Object.keys(p.likes).slice(-30).forEach(function (id) {
        var liked = UM.catalog.get(id);
        if (!liked) return;
        if (liked.artist) topArtists.push(liked.artist);
        (liked.genres || []).forEach(function (genre) { topGenres.push(genre); });
      });

      var artistSet = new Set(topArtists.filter(Boolean));
      var genreSet = new Set(topGenres.filter(Boolean));
      var moodSet = new Set(topMoods.filter(Boolean));
      var likedIds = new Set(Object.keys(p.likes));

      var matched = [];
      var matchedSeen = new Set();
      var quality = [];
      var explore = [];
      var matchedLimit = 700;
      var qualityLimit = 240;
      var exploreLimit = 620;
      var i = 0;

      for (; i < all.length; i++) {
        var track = all[i];
        if (!track || isJunkTrack(track)) continue;

        var isLiked = likedIds.has(track.id);
        var artistMatch = artistSet.has(track.artist);
        var genreMatch = hasAny(track.genres, genreSet);
        var moodMatch = hasAny(track.moods, moodSet);

        if (isLiked || artistMatch || genreMatch || moodMatch) {
          pushUnique(matched, matchedSeen, track, matchedLimit);
        }

        if (explore.length < exploreLimit) {
          explore.push(track);
        } else {
          var exploreIndex = Math.floor(Math.random() * (i + 1));
          if (exploreIndex < exploreLimit) explore[exploreIndex] = track;
        }

        var duration = Number(track.duration) || 0;
        var goodDuration = !duration || (duration >= 75 && duration <= 600);
        var hasIdentity = track.image || track.verified || track.officialProfile || track.playbackCount > 0;
        if (goodDuration && hasIdentity) {
          if (quality.length < qualityLimit) {
            quality.push(track);
          } else {
            var qualityIndex = Math.floor(Math.random() * (i + 1));
            if (qualityIndex < qualityLimit) quality[qualityIndex] = track;
          }
        }
      }

      var pool = [];
      var seen = new Set();
      matched.forEach(function (track) { pushUnique(pool, seen, track, 1400); });
      quality.forEach(function (track) { pushUnique(pool, seen, track, 1600); });
      explore.forEach(function (track) { pushUnique(pool, seen, track, 1900); });
      return pool;
    },

    pick: function (exclude, artistCounts) {
      var all = UM.catalog.all();
      if (!all.length) return null;

      if (!this._pool || this._poolCount !== all.length) {
        this._pool = this.buildPool(all);
        this._poolCount = all.length;
      }

      var base = this._pool.filter(function (track) {
        return track && !exclude.has(track.id) && !isJunkTrack(track);
      });
      if (!base.length) {
        this._pool = this.buildPool(all);
        this._poolCount = all.length;
        base = this._pool.filter(function (track) {
          return track && !exclude.has(track.id) && !isJunkTrack(track);
        });
      }
      if (!base.length) return null;

      var recentWindow = Math.max(6, Math.min(60, Math.round(all.length * 0.12)));
      var recent = new Set(this.history.slice(0, recentWindow));

      if (artistCounts) {
        var diverse = base.filter(function (track) {
          return (artistCounts[track.artist] || 0) < 1;
        });
        if (diverse.length >= 6) base = diverse;
      }

      var lastArtists = {};
      this.history.slice(0, 2).forEach(function (id) {
        var track = UM.catalog.get(id);
        if (track) lastArtists[track.artist] = true;
      });
      if (Object.keys(lastArtists).length) {
        var freshArtists = base.filter(function (track) {
          return !lastArtists[track.artist];
        });
        if (freshArtists.length >= 6) base = freshArtists;
      }

      var undisliked = base.filter(function (track) {
        return !W.profile.dislikes[track.id];
      });
      if (undisliked.length >= 2) base = undisliked;

      var freshPool = base.filter(function (track) {
        return !recent.has(track.id);
      });
      var pool = freshPool.length >= 6 ? freshPool : base;
      if (!pool.length) return null;

      var scored = pool
        .map(function (track) {
          return { track: track, score: W.score(track) };
        })
        .sort(function (a, b) {
          return b.score - a.score;
        });

      var top = scored.slice(0, Math.min(12, scored.length));
      var max = top[0].score;
      var temperature = 0.16 + this.profile.novelty * 0.18;
      var weights = top.map(function (entry) {
        return Math.exp((entry.score - max) / temperature);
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
      var artistAff = Math.tanh((p.artists[track.artist] || 0) * 1.35);
      var genreAff = average(
        (track.genres || []).map(function (genre) {
          return Math.tanh((p.genres[genre] || 0) * 1.15);
        })
      );
      var moodAff = average(
        (track.moods || []).map(function (mood) {
          return Math.tanh((p.moods[mood] || 0) * 1.1);
        })
      );

      var energyFit = 1 - Math.abs((track.energy == null ? 0.5 : track.energy) - p.energy);
      var plays = p.plays[track.id] || 0;
      var skips = p.skips[track.id] || 0;
      var novelty = p.novelty * (1 - Math.min(plays / 2, 1));
      var familiar = (1 - p.novelty) * Math.min(plays / 2, 1);
      var jitter = (Math.random() * 2 - 1) * (0.08 + p.novelty * 0.2);

      var score =
        0.35 +
        artistAff * 0.45 +
        genreAff * 0.95 +
        moodAff * 0.55 +
        energyFit * 0.6 +
        novelty * 0.78 +
        familiar * 0.2 +
        jitter;

      score += Math.min(plays, 3) * 0.08;
      score -= Math.min(skips, 3) * 0.55;

      if (track.verified || track.officialProfile) score += 0.12;
      if (track.image) score += 0.04;
      if (track.source === "archive") score -= 0.08;
      if (track.playbackCount > 0) score += Math.min(Math.log(track.playbackCount + 1) / 20, 0.12);

      var duration = Number(track.duration) || 0;
      if (duration && (duration < 60 || duration > 900)) score -= 0.25;
      else if (duration >= 90 && duration <= 480) score += 0.06;

      var sameArtist = 0;
      var queuedGenres = {};
      this.queue.forEach(function (item) {
        var queued = UM.catalog.get(item.id);
        if (!queued) return;
        if (queued.artist === track.artist) sameArtist++;
        (queued.genres || []).forEach(function (genre) {
          queuedGenres[genre] = (queuedGenres[genre] || 0) + 1;
        });
      });
      score -= sameArtist * 0.3;
      var genreOverlap = (track.genres || []).filter(function (genre) {
        return queuedGenres[genre];
      }).length;
      score -= genreOverlap * 0.07;

      var historyIndex = this.history.indexOf(track.id);
      if (historyIndex >= 0) {
        if (historyIndex < 8) score -= 0.9;
        else if (historyIndex < 25) score -= 0.35;
        else score -= 0.12;
      }

      var recentArtist = this.history.slice(0, 5).some(function (id) {
        var played = UM.catalog.get(id);
        return played && played.artist === track.artist;
      });
      if (recentArtist) score -= 0.35;

      var lastItem = this.queue.length ? this.queue[this.queue.length - 1] : null;
      var lastTrack = lastItem ? UM.catalog.get(lastItem.id) : this.currentTrack();
      if (lastTrack && lastTrack.id !== track.id) {
        var jump = Math.abs((track.energy == null ? 0.5 : track.energy) - (lastTrack.energy == null ? 0.5 : lastTrack.energy));
        score -= jump * 0.24;
        var flowOverlap = (track.genres || []).some(function (genre) {
          return (lastTrack.genres || []).indexOf(genre) >= 0;
        });
        if (flowOverlap) score += 0.08;
      }

      if (p.likes[track.id]) score += 0.3;
      if (p.dislikes[track.id]) score -= 3;

      if (this.seed) {
        var seedTrack = UM.catalog.get(this.seed);
        if (seedTrack && seedTrack.id !== track.id) {
          var seedGenres = seedTrack.genres || [];
          var seedOverlap = 0;
          (track.genres || []).forEach(function (genre) {
            if (seedGenres.indexOf(genre) >= 0) seedOverlap++;
          });
          score += Math.min(seedOverlap, 2) * 0.35;
          score += (1 - Math.abs((track.energy == null ? 0.5 : track.energy) - (seedTrack.energy == null ? 0.5 : seedTrack.energy))) * 0.22;
        }
      }

      return score;
    },

    reasonFor: function (track) {
      var p = this.profile;
      if (p.likes[track.id]) return "ИИ: трек из ваших лайков";

      var artistScore = p.artists[track.artist] || 0;
      if (artistScore > 0.55) return "ИИ: вы часто слушаете " + track.artist;

      var bestGenre = "";
      var bestScore = 0;
      (track.genres || []).forEach(function (genre) {
        var value = p.genres[genre] || 0;
        if (value > bestScore) {
          bestScore = value;
          bestGenre = genre;
        }
      });
      if (bestScore > 0.35) return "ИИ: ваш жанр — " + bestGenre;

      var bestMood = "";
      var bestMoodScore = 0;
      (track.moods || []).forEach(function (mood) {
        var value = p.moods[mood] || 0;
        if (value > bestMoodScore) {
          bestMoodScore = value;
          bestMood = mood;
        }
      });
      if (bestMoodScore > 0.35) return "ИИ: настроение — " + bestMood;

      if (this.seed) {
        var seedTrack = UM.catalog.get(this.seed);
        if (seedTrack && seedTrack.id !== track.id) {
          var overlap = (track.genres || []).some(function (genre) {
            return (seedTrack.genres || []).indexOf(genre) >= 0;
          });
          if (overlap) return "ИИ: похоже на " + (seedTrack.artist || "ваш трек");
        }
      }

      if (p.novelty > 0.6) return "ИИ: новое, но в вашем вкусе";
      if (Math.abs((track.energy == null ? 0.5 : track.energy) - p.energy) < 0.1) return "ИИ: попадает в темп волны";
      return "ИИ: продолжает вашу волну";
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

      this._pool = null;
      this._poolCount = 0;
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
      this._pool = null;
      this._poolCount = 0;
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
