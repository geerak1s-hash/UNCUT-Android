/* ux.js — тактильные мелочи, тилт обложки, скролл-шапка, пульс */
(function () {
  "use strict";

  var UM = window.UM;
  if (!UM) return;

  var app = document.getElementById("app");
  var views = document.getElementById("views");
  if (app && views) {
    views.addEventListener("scroll", function () {
      app.classList.toggle("is-scrolled", views.scrollTop > 6);
    }, { passive: true });
  }

  var cover = document.getElementById("waveCover");
  var finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  if (cover && finePointer) {
    cover.addEventListener("pointermove", function (event) {
      var rect = cover.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var x = (event.clientX - rect.left) / rect.width - 0.5;
      var y = (event.clientY - rect.top) / rect.height - 0.5;
      cover.style.setProperty("--tilt-x", (-y * 5).toFixed(2) + "deg");
      cover.style.setProperty("--tilt-y", (x * 5).toFixed(2) + "deg");
    });
    cover.addEventListener("pointerleave", function () {
      cover.style.setProperty("--tilt-x", "0deg");
      cover.style.setProperty("--tilt-y", "0deg");
    });
  }

  function buzz(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (err) {}
  }

  document.addEventListener("click", function (event) {
    var target = event.target.closest
      ? event.target.closest('[data-action="like"],[data-action="dislike"],[data-action="next"],[data-action="prev"]')
      : null;
    if (target) buzz(8);
  }, true);

  if (UM.bus && UM.bus.on) {
    UM.bus.on("player:time", function (data) {
      var seconds = Number(data && data.time) || 0;
      var track = UM.player && UM.player.track;
      var bpm = Number(track && track.bpm) || 120;
      if (bpm < 60 || bpm > 200) bpm = 120;
      var phase = (seconds * bpm / 60) % 1;
      document.documentElement.style.setProperty("--beat", Math.pow(1 - phase, 3).toFixed(3));
    });
    UM.bus.on("player:state", function (state) {
      if (!state || !state.playing) document.documentElement.style.setProperty("--beat", "0");
    });
  }
})();
