/* stats.js — время прослушивания: всего и по артистам */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;
  var KEY = "listenStatsV1";

  var data = {
    total: 0,
    artists: {},
    tracks: {},
    updated: 0
  };

  var lastTime = 0;

  function normalize(raw) {
    var next = { total: 0, artists: {}, tracks: {}, updated: 0 };
    if (!raw || typeof raw !== "object") return next;

    next.total = isFinite(Number(raw.total)) ? Math.max(0, Number(raw.total)) : 0;
    ["artists", "tracks"].forEach(function (name) {
      if (raw[name] && typeof raw[name] === "object") {
        Object.keys(raw[name]).forEach(function (key) {
          var value = Number(raw[name][key]);
          if (isFinite(value) && value > 0) next[name][key] = value;
        });
      }
    });
    next.updated = Number(raw.updated) || 0;
    return next;
  }

  var save = U.debounce(function () {
    data.updated = Date.now();
    UM.store.set(KEY, data);
  }, 1500);

  function add(seconds, track) {
    if (!isFinite(seconds) || seconds <= 0) return;
    data.total += seconds;

    if (track && track.artist) {
      data.artists[track.artist] = (data.artists[track.artist] || 0) + seconds;
    }
    if (track && track.id) {
      data.tracks[track.id] = (data.tracks[track.id] || 0) + seconds;
    }

    data.updated = Date.now();
    save();
  }

  function format(seconds) {
    seconds = Math.max(0, Number(seconds) || 0);
    if (seconds < 1) return "0 мин";
    if (seconds < 60) return Math.max(1, Math.round(seconds)) + " сек";

    var minutes = Math.round(seconds / 60);
    if (minutes < 60) return minutes + " мин";

    var hours = Math.floor(minutes / 60);
    var rest = minutes % 60;
    return hours + " ч" + (rest ? " " + rest + " мин" : "");
  }

  var S = (UM.stats = {
    init: function () {
      data = normalize(UM.store.get(KEY, null));

      UM.bus.on("track:change", function () {
        lastTime = 0;
      });

      UM.bus.on("player:state", function () {
        lastTime = UM.player.time();
      });

      UM.bus.on("player:time", function (event) {
        var time = event && isFinite(event.time) ? event.time : UM.player.time();

        if (!UM.player.playing()) {
          lastTime = time;
          return;
        }

        var delta = time - lastTime;
        if (delta > 0 && delta < 2.5) {
          add(delta, UM.player.track);
        }
        lastTime = time;
      });

      window.addEventListener("pagehide", function () {
        data.updated = Date.now();
        UM.store.set(KEY, data);
      });
    },

    total: function () {
      return data.total;
    },

    artists: function () {
      return Object.keys(data.artists)
        .map(function (name) {
          return { name: name, seconds: data.artists[name] };
        })
        .filter(function (item) {
          return item.seconds > 0;
        })
        .sort(function (a, b) {
          return b.seconds - a.seconds;
        });
    },

    tracks: function () {
      return Object.keys(data.tracks)
        .map(function (id) { return { id: id, seconds: data.tracks[id] }; })
        .filter(function (item) { return item.seconds > 0; })
        .sort(function (a, b) { return b.seconds - a.seconds; });
    },

    trackCount: function () {
      return Object.keys(data.tracks).filter(function (id) { return data.tracks[id] > 0; }).length;
    },

    format: format,

    add: function (seconds, track) {
      add(seconds, track);
    },

    reset: function () {
      data = { total: 0, artists: {}, tracks: {}, updated: Date.now() };
      UM.store.set(KEY, data);
    }
  });
})();
