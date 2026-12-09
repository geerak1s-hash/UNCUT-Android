/* official-player.js — SoundCloud Widget API для кастомного плеера */
(function () {
  "use strict";

  var UM = (window.UM = window.UM || {});
  var apiPromise = null;

  function load() {
    if (window.SC && window.SC.Widget) return Promise.resolve(window.SC);
    if (apiPromise) return apiPromise;

    apiPromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = "https://w.soundcloud.com/player/api.js";
      script.async = true;
      script.onload = function () {
        if (window.SC && window.SC.Widget) resolve(window.SC);
        else reject(new Error("SoundCloud API unavailable"));
      };
      script.onerror = function () {
        reject(new Error("SoundCloud API failed"));
      };
      document.head.appendChild(script);
    });

    return apiPromise;
  }

  UM.scPlayer = {
    load: load,
    create: function (frame) {
      return load().then(function (SC) {
        return { SC: SC, widget: SC.Widget(frame) };
      });
    }
  };
})();
