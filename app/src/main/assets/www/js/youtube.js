/* youtube.js — фолбэк для SoundCloud SNIP/DRM */
(function () {
  "use strict";
  var UM = (window.UM = window.UM || {});
  var cache = Object.create(null);

  function norm(value) {
    return String(value || "").toLowerCase().replace(/[^a-zа-я0-9]+/gi, " ").replace(/\s+/g, " ").trim();
  }

  UM.youtube = {
    resolve: function (track) {
      var key = track && track.id ? String(track.id) : "";
      if (key && cache[key]) return Promise.resolve(cache[key]);
      var query = [track && track.artist, track && track.title].filter(Boolean).join(" ").trim();
      if (!query) return Promise.reject(new Error("empty query"));
      return fetch("/api/soundcloud-stream?ytq=" + encodeURIComponent(query))
        .then(function (response) { return response.json(); })
        .then(function (data) {
          if (!data || !data.ok || !Array.isArray(data.items) || !data.items.length) {
            throw new Error("not found");
          }
          var wantedTitle = norm(track.title);
          var wantedArtist = norm(track.artist);
          var best = data.items[0];
          var bestScore = -1;
          data.items.forEach(function (item) {
            var title = norm(item.title);
            var artist = norm(item.artist);
            var score = 0;
            if (wantedTitle && title.indexOf(wantedTitle) !== -1) score += 5;
            if (wantedTitle && wantedTitle.indexOf(title) !== -1) score += 2;
            if (wantedArtist && artist.indexOf(wantedArtist) !== -1) score += 3;
            if (score > bestScore) {
              bestScore = score;
              best = item;
            }
          });
          return fetch("/api/soundcloud-stream?yt=" + encodeURIComponent(best.id))
            .then(function (response) { return response.json(); })
            .then(function (stream) {
              if (!stream || !stream.ok) throw new Error("no stream");
              var result = {
                ok: true,
                id: stream.id,
                title: stream.title,
                artist: stream.artist,
                duration: stream.duration,
                image: stream.image,
                url: stream.url,
                proxy: stream.proxy
              };
              if (key) cache[key] = result;
              return result;
            });
        });
    }
  };
})();
