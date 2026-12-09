/* official.js — официальные треки SoundCloud */
(function () {
  "use strict";

  var UM = (window.UM = window.UM || {});
  var U = UM.util;

  /* ------------------------------------------------------------
     Артисты — подписи как в официальных профилях
     ------------------------------------------------------------ */

  var ARTISTS = [
    { id: "kapsize", name: "CUPSIZE", hint: "Капсайз", query: "CUPSIZE", aliases: ["капсайз", "kapsize", "cupsize"] },
    { id: "madkid", name: "madk1d", hint: "МэдКид", query: "madk1d", aliases: ["мэд кид", "мэдкид", "madkid", "madk1d"] },
    { id: "migas", name: "MIGAS", hint: "Мигас", query: "MIGAS", aliases: ["мигас", "migas"] },
    { id: "kreed", name: "Егор Крид", hint: "Egor Kreed", query: "Егор Крид", aliases: ["егор крид", "egor kreed", "egor krid", "kreed"] },
    { id: "mazellov", name: "Mazellov", hint: "Мазеллов", query: "MAZELLOV", aliases: ["мазеллов", "mazellov"] },
    { id: "lifelover", name: "Lifelover", hint: "Лайфловер", query: "Lifelover", aliases: ["лайфловер", "lifelover"] },
    { id: "fortuna", name: "FORTUNA 812", hint: "Фотруна", query: "FORTUNA 812", aliases: ["фотруна", "фортуна", "fotruna", "fortuna", "fortuna 812"] },
    { id: "blazer", name: "БЛЭЙЗЕР", hint: "Блейзер", query: "БЛЭЙЗЕР", aliases: ["блейзер", "blazer", "blejzer"] },
    { id: "flameboy", name: "dj trippie flameboy", hint: "Диджей Трипл Флембой", query: "dj trippie flameboy", aliases: ["диджей трипл флембой", "dj triple flameboy", "dj trippie flameboy", "трипл флембой"] },
    { id: "sexbomba", name: "SEXBOMBA31", hint: "Сексбомба 31", query: "SEXBOMBA31", aliases: ["сексбомба 31", "сексбомба", "sexbomba31", "sexbomba 31"] },
    { id: "babypills", name: "babypills", hint: "Бейбипиллс", query: "Babypills", aliases: ["бейбипиллс", "бейби пиллс", "babypills", "baby pills"] },
    { id: "mewmet", name: "5mewmet", hint: "Файвмювмет", query: "5mewmet", aliases: ["файвмювмет", "файв мювмет", "5mewmet"] },
    { id: "ksb", name: "KSB muzic", hint: "КСБ Мьюзик", query: "KSB muzic", aliases: ["ксб мьюзик", "ксб музик", "ksb music", "ksb muzic"] },
    { id: "kamzoner", name: "KAMZ0NER", hint: "Камзонер", query: "KAMZ0NER", aliases: ["камзонер", "kamzoner", "kamz0ner"] },
    { id: "fimoz", name: "YUNG FIMOZ", hint: "Янг Фимоз", query: "YUNG FIMOZ", aliases: ["янг фимоз", "фимозик", "young fimoz", "yung fimoz", "фимоз"] },
    { id: "ladygaga", name: "Lady Gaga", hint: "Леди Гага", query: "Lady Gaga", aliases: ["леди гага", "lady gaga"] },
    { id: "hazbin", name: "Hazbin Hotel", hint: "Отель Хазбин", query: "Hazbin Hotel", aliases: ["отель хазбин", "хазбин", "hazbin hotel"] },
    { id: "funk", name: "Funk", hint: "Фанк", query: "funk", aliases: ["фанк", "funk music", "funk"] },
    { id: "phonk", name: "Phonk", hint: "Фонк", query: "phonk", aliases: ["фонк", "phonk music", "phonk"] },
    { id: "milancore", name: "mylancore", hint: "Миланкоры", query: "mylancore", aliases: ["миланкоры", "milancores", "milancore", "mylancore"] },
    { id: "alanwalker", name: "Alan Walker", hint: "Алан Уокер", query: "Alan Walker", aliases: ["алан уокер", "alan walker"] },
    { id: "kaiangel", name: "Kai Angel", hint: "Кай Ангел", query: "Kai Angel", aliases: ["кай ангел", "kai angel"] },
    { id: "livingtombstone", name: "The Living Tombstone", hint: "The Living Tombstone", query: "The Living Tombstone", aliases: ["the living tombstone", "living tombstone", "tlt", "томбстоун"] }
  ];

  /* ------------------------------------------------------------
     Кэш
     ------------------------------------------------------------ */

  var CACHE_TTL = 10 * 60 * 1000;
  var memory = {};

  function norm(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^a-zа-я0-9]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isCensored(value) {
    var text = String(value || "").toLowerCase();
    if (!text) return false;
    if (/\*/.test(text)) return true;
    return (
      /(?<!un)censored/.test(text) ||
      /(?<!без )цензур/.test(text) ||
      /без\s+мат(?:а|ер|ерш)/.test(text) ||
      /матершин|матерн/.test(text) ||
      /clean\s+(?:version|edit|mix|radio|track)/.test(text) ||
      /\((?:clean|radio edit|edited|family friendly)\)/.test(text) ||
      /\[(?:clean|radio edit|edited|family friendly)\]/.test(text) ||
      /radio\s+edit|radio\s+version|family\s+friendly|kidz\s+bop|edited\s+version/.test(text)
    );
  }

  function aliasesFor(artist) {
    var list = [artist.name, artist.query].concat(artist.aliases || []);
    var seen = {};
    return list
      .map(norm)
      .filter(function (value) {
        if (!value || seen[value]) return false;
        seen[value] = true;
        return true;
      });
  }

  /* ------------------------------------------------------------
     Поиск
     ------------------------------------------------------------ */

  function resolve(query) {
    var raw = String(query || "").trim();
    if (!raw) return null;
    var wanted = norm(raw);
    var found = ARTISTS.find(function (artist) {
      if (norm(artist.name) === wanted || norm(artist.query) === wanted) return true;
      return (artist.aliases || []).some(function (alias) {
        return norm(alias) === wanted;
      });
    });
    if (found) return found;
    return {
      id: "q-" + U.hash(wanted),
      name: raw,
      hint: raw,
      query: raw,
      aliases: [raw],
      custom: true
    };
  }

  function fetchJson(url) {
    return new Promise(function (resolvePromise, rejectPromise) {
      var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (controller) controller.abort();
        rejectPromise(new Error("timeout"));
      }, 19000);

      fetch(url, {
        signal: controller ? controller.signal : undefined,
        headers: { Accept: "application/json" }
      })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (data) {
          clearTimeout(timer);
          resolvePromise(data);
        })
        .catch(function (err) {
          clearTimeout(timer);
          rejectPromise(err);
        });
    });
  }

  function search(query) {
    var artist = resolve(query);
    if (!artist) {
      return Promise.resolve({
        artist: null,
        query: "",
        soundcloud: [],
        profiles: [],
        errors: []
      });
    }

    var key = artist.id + "|" + norm(artist.query);
    var now = Date.now();
    var cached = memory[key];

    if (cached && now - cached.ts < CACHE_TTL) {
      return Promise.resolve(decorate(cached, artist));
    }

    var url =
      "/api/soundcloud?q=" +
      encodeURIComponent(artist.query) +
      "&alt=" +
      encodeURIComponent(artist.name);

    return fetchJson(url)
      .then(function (data) {
        if (!data || data.ok === false) {
          throw new Error((data && data.message) || "SoundCloud недоступен");
        }
        var payload = {
          ts: Date.now(),
          soundcloud: data.items || [],
          profiles: data.profiles || [],
          errors: data.errors || []
        };
        memory[key] = payload;
        return decorate(payload, artist);
      })
      .catch(function (err) {
        return {
          artist: artist,
          query: artist.query,
          soundcloud: [],
          profiles: [],
          errors: [err.message || "Ошибка сети"]
        };
      });
  }

  /* ------------------------------------------------------------
     Ранжирование
     ------------------------------------------------------------ */

  function scoreSoundcloud(item, aliases) {
    var user = norm(item.artist || item.username);
    var title = norm(item.title);
    var score = item.officialProfile ? 220 : 0;

    aliases.forEach(function (alias) {
      if (user === alias) {
        score = Math.max(score, 160);
      } else if (user.indexOf(alias) !== -1 || (alias.length > 3 && alias.indexOf(user) !== -1)) {
        score = Math.max(score, 90);
      }
      if (title.indexOf(alias) !== -1) score = Math.max(score, 45);
    });

    if (item.verified) score += 40;
    if (item.officialProfile && item.verified) score += 20;
    score += Math.min(20, Math.round(Math.log10((item.playbackCount || 0) + 1) * 4));
    return score;
  }

  function rankSoundcloud(items, aliases) {
    var list = (items || [])
      .filter(function (item) {
        return (
          item &&
          item.id &&
          item.url &&
          item.duration >= 45 &&
          !isCensored([item.title, item.artist].join(" "))
        );
      })
      .map(function (item) {
        return Object.assign({}, item, { score: scoreSoundcloud(item, aliases) });
      });

    list.sort(function (a, b) {
      return (b.score || 0) - (a.score || 0) || (b.playbackCount || 0) - (a.playbackCount || 0);
    });

    var seen = {};
    list = list.filter(function (item) {
      var key = norm(item.title) + "|" + norm(item.artist);
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });

    return list;
  }

  function decorate(payload, artist) {
    var aliases = aliasesFor(artist);
    return {
      artist: artist,
      query: artist.query,
      soundcloud: rankSoundcloud(payload.soundcloud, aliases),
      profiles: payload.profiles || [],
      errors: payload.errors || [],
      ts: payload.ts
    };
  }

  /* ------------------------------------------------------------
     Плеер
     ------------------------------------------------------------ */

  function soundcloudEmbed(item, autoplay) {
    return (
      "https://w.soundcloud.com/player/?url=" +
      encodeURIComponent(item.url) +
      "&color=%23f4f4f6&auto_play=" +
      (autoplay ? "true" : "false") +
      "&enable_api=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false"
    );
  }

  function sourceUrl(item) {
    return item && item.url ? item.url : "";
  }

  function embedFor(item, autoplay) {
    return item ? soundcloudEmbed(item, autoplay !== false) : "";
  }

  UM.official = {
    artists: ARTISTS,
    resolve: resolve,
    search: search,
    embedFor: embedFor,
    sourceUrl: sourceUrl,
    soundcloudEmbed: soundcloudEmbed,
    isCensored: isCensored,
    norm: norm
  };
})();
