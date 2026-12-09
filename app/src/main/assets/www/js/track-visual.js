/* track-visual.js — цвет трека из обложки (или детерминированный fallback) */
(function () {
  "use strict";
  var UM = window.UM;
  if (!UM) return;
  var cache = {};

  function hash(value) {
    var h = 2166136261;
    var s = String(value || "");
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 360;
  }

  function fallback(track) {
    var hue = hash((track && (track.id || track.title)) || "uncut");
    return {
      a: "hsl(" + hue + ", 62%, 58%)",
      b: "hsl(" + ((hue + 46) % 360) + ", 72%, 54%)",
      glow: "hsla(" + hue + ", 70%, 52%, .38)"
    };
  }

  function applyColors(colors) {
    var root = document.documentElement;
    root.style.setProperty("--track-a", colors.a);
    root.style.setProperty("--track-b", colors.b);
    root.style.setProperty("--track-glow", colors.glow);
  }

  function fromImage(url) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          var canvas = document.createElement("canvas");
          canvas.width = 24;
          canvas.height = 24;
          var ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, 24, 24);
          var data = ctx.getImageData(0, 0, 24, 24).data;
          var r = 0, g = 0, b = 0, n = 0;
          for (var i = 0; i < data.length; i += 4) {
            var rr = data[i], gg = data[i + 1], bb = data[i + 2];
            var max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
            if (max < 30 || min > 235) continue;
            if (max - min < 12) continue;
            r += rr; g += gg; b += bb; n++;
          }
          if (!n) { resolve(null); return; }
          r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
          var a = "rgb(" + r + "," + g + "," + b + ")";
          var br = Math.min(255, Math.round(r * 1.2 + 24));
          var bg = Math.min(255, Math.round(g * 1.2 + 12));
          var bb2 = Math.min(255, Math.round(b * 1.25 + 30));
          resolve({ a: a, b: "rgb(" + br + "," + bg + "," + bb2 + ")", glow: "rgba(" + r + "," + g + "," + b + ",.4)" });
        } catch (err) { resolve(null); }
      };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }

  function apply(track) {
    if (!track) { applyColors(fallback(null)); return; }
    var colors = fallback(track);
    applyColors(colors);
    var url = String(track.image || "");
    if (!url) return;
    if (window.UncutAndroid && url.indexOf("/api/") === 0) url = "https://uncutmusic.vercel.app" + url;
    if (cache[url]) { applyColors(cache[url]); return; }
    fromImage(url).then(function (palette) {
      if (!palette) return;
      cache[url] = palette;
      applyColors(palette);
    }).catch(function () {});
  }

  UM.trackVisual = { apply: apply };
})();
