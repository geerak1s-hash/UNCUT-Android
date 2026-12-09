/* ux.js — тактильные мелочи, тилт обложки, скролл-шапка */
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
})();
