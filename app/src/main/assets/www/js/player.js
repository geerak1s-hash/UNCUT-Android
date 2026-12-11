/* player.js — <audio> для каталога и SoundCloud Widget для официальных треков */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;

  var P = (UM.player = {
    el: null,
    track: null,
    pendingSeek: 0,
    _lastPositionUpdate: 0,
    hls: null,
    volume: 1,
    muted: false,
    outputLevel: 1,
    _fadeInPending: false,
    _fadeRaf: null,
    _fadeToken: 0,
    _switchToken: 0,
    scLoading: false,
    _audioTimer: null,
    _preloadTimer: null,
    _preloadEl: null,
    _preloadUrl: "",
    sc: {
      active: false,
      frame: null,
      widget: null,
      host: null,
      duration: 0,
      position: 0,
      playing: false,
      wantPlay: false,
      token: 0,
      blockTimer: null,
      readyTimer: null,
      watchdog: null,
      stage: "",
      candidates: [],
      candidateIndex: 0,
      escalated: false,
      jsonTried: false,
      nativeId: "",
      native: false,
      streamCache: Object.create(null)
    },

    init: function () {
      var audio = document.getElementById("audio");
      if (!audio) return;
      this.el = audio;
      audio.preload = "auto";
      var setBuffering = function (on) {
        try { document.body.classList.toggle("is-buffering", !!on); } catch (err) {}
      };

      var savedVolume = Number(UM.store.get("volume", 1));
      this.volume = isFinite(savedVolume) ? U.clamp(savedVolume, 0, 1) : 1;
      this.muted = !!UM.store.get("muted", false);
      this.applyVolume();

      audio.addEventListener("loadedmetadata", function () {
        P.clearAudioWatchdog();
        if (P.pendingSeek > 0) {
          try {
            audio.currentTime = P.pendingSeek;
          } catch (err) {
            /* noop */
          }
        }
        P.pendingSeek = 0;
        UM.bus.emit("player:meta", { duration: P.duration() });
        P.updatePositionState();
      });

      audio.addEventListener("timeupdate", function () {
        if (audio.currentTime > 0.5) P.clearScWatchdog();
        UM.bus.emit("player:time", {
          time: audio.currentTime || 0,
          duration: P.duration()
        });
        var now = Date.now();
        if (now - P._lastPositionUpdate > 1000) {
          P._lastPositionUpdate = now;
          P.updatePositionState();
        }
      });

      audio.addEventListener("play", function () {
        P.clearAudioWatchdog();
        P.clearScWatchdog();
        P.scLoading = false;
        if (P.sc.blockTimer) {
          clearTimeout(P.sc.blockTimer);
          P.sc.blockTimer = null;
        }
        if (P._fadeInPending) {
          P._fadeInPending = false;
          P.fadeTo(P.baseVolume(), 260);
        }
        UM.bus.emit("player:state", { playing: true });
        P.updatePositionState();
      });

      audio.addEventListener("waiting", function () { setBuffering(true); });
      audio.addEventListener("stalled", function () { setBuffering(true); });
      audio.addEventListener("canplay", function () { setBuffering(false); });
      audio.addEventListener("playing", function () { setBuffering(false); });

      audio.addEventListener("pause", function () {
        setBuffering(false);
        UM.bus.emit("player:state", { playing: false });
        P.updatePositionState();
      });

      audio.addEventListener("ended", function () {
        UM.bus.emit("player:ended", { track: P.track });
      });

      audio.addEventListener("error", function () {
        setBuffering(false);
        P.clearAudioWatchdog();
        if (P.sc.active || P.hls) return;
        if (P.scLoading && !P.sc.nativeId) return;

        // Нативный HLS на iOS/Telegram не завёлся — пробуем JSON-путь,
        // затем следующий источник и только потом SoundCloud Widget.
        // Трек не должен висеть в «загружается» вечно.
        if (P.track && P.track.source === "soundcloud" && P.sc.nativeId) {
          var failedTrack = P.track;
          var failedAt = audio.currentTime || 0;
          P.sc.nativeId = "";
          P.sc.native = false;
          P.scLoading = false;
          if (!P.sc.jsonTried) {
            P.sc.jsonTried = true;
            P.loadSoundcloudStream(failedTrack, {
              autoplay: true,
              position: failedAt > 1 ? failedAt : 0,
              forceJson: true
            });
            return;
          }
          P.scLoading = false;
          UM.bus.emit("player:error", { track: failedTrack, code: 0 });
          return;
        }

        UM.bus.emit("player:error", {
          track: P.track,
          code: audio.error ? audio.error.code : 0
        });
      });

      this.bindMediaSession();
    },

    bindMediaSession: function () {
      if (!("mediaSession" in navigator)) return;
      var session = navigator.mediaSession;

      var bind = function (action, handler) {
        try {
          session.setActionHandler(action, handler);
        } catch (err) {
          /* действие не поддерживается */
        }
      };

      bind("play", function () {
        P.play();
      });
      bind("pause", function () {
        P.pause();
      });
      bind("nexttrack", function () {
        UM.bus.emit("media:next");
      });
      bind("previoustrack", function () {
        UM.bus.emit("media:prev");
      });
      bind("seekto", function (details) {
        if (details && isFinite(details.seekTime)) P.seek(details.seekTime);
      });
      bind("seekbackward", function (details) {
        P.seek(P.time() - ((details && details.seekOffset) || 10));
      });
      bind("seekforward", function (details) {
        P.seek(P.time() + ((details && details.seekOffset) || 10));
      });
    },

    setMetadata: function (track) {
      if (!track) return;
      if (!("mediaSession" in navigator) || typeof window.MediaMetadata !== "function") return;
      try {
        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album || "UNCUT"
        });
      } catch (err) {
        /* noop */
      }
    },

    updatePositionState: function () {
      if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
      var duration = this.duration();
      if (!duration || !isFinite(duration) || duration <= 0) return;
      var position = this.sc.active ? this.sc.position : (this.el ? this.el.currentTime || 0 : 0);
      try {
        navigator.mediaSession.setPositionState({
          duration: duration,
          playbackRate: (this.el && this.el.playbackRate) || 1,
          position: Math.min(position, duration)
        });
      } catch (err) {
        /* noop */
      }
    },

    /* ---------- SoundCloud ---------- */

    ensureScHost: function () {
      var host = document.getElementById("waveScHost");
      if (!host) {
        host = document.createElement("div");
        host.id = "waveScHost";
        host.className = "sc-wave-host";
        host.setAttribute("aria-hidden", "true");
        document.body.appendChild(host);
      }
      this.sc.host = host;
      return host;
    },

    destroySoundcloud: function () {
      var sc = this.sc;
      sc.token++;
      sc.wantPlay = false;
      sc.playing = false;
      if (sc.blockTimer) {
        clearTimeout(sc.blockTimer);
        sc.blockTimer = null;
      }
      if (sc.readyTimer) {
        clearTimeout(sc.readyTimer);
        sc.readyTimer = null;
      }
      if (sc.watchdog) {
        clearTimeout(sc.watchdog);
        sc.watchdog = null;
      }
      sc.stage = "";
      sc.candidates = [];
      sc.candidateIndex = 0;
      sc.escalated = false;
      sc.jsonTried = false;
      if (sc.widget) {
        try {
          sc.widget.pause();
        } catch (err) {
          /* noop */
        }
      }
      sc.widget = null;
      sc.frame = null;
      sc.active = false;
      sc.duration = 0;
      sc.position = 0;
      sc.nativeId = "";
      sc.native = false;
      if (sc.host) sc.host.innerHTML = "";
      var fallback = document.getElementById("scWaveFallback");
      if (fallback) {
        fallback.hidden = true;
        fallback.innerHTML = "";
      }
      var sheet = document.getElementById("nowSheet");
      if (sheet) sheet.classList.remove("sc-fallback-mode");
    },

    showScFallback: function (frame) {
      if (this.sc.blockTimer) {
        clearTimeout(this.sc.blockTimer);
        this.sc.blockTimer = null;
      }
      if (this.sc.readyTimer) {
        clearTimeout(this.sc.readyTimer);
        this.sc.readyTimer = null;
      }
      this.clearScWatchdog();
      var fallback = document.getElementById("scWaveFallback");
      if (!fallback || !frame) {
        UM.bus.emit("player:error", { track: this.track, code: 0 });
        return;
      }
      this.sc.escalated = true;
      fallback.hidden = false;
      if (frame.parentNode !== fallback) fallback.appendChild(frame);
      var sheet = document.getElementById("nowSheet");
      if (sheet) sheet.classList.add("sc-fallback-mode");
      UM.bus.emit("player:fallback", { track: this.track });
    },

    clearAudioWatchdog: function () {
      if (this._audioTimer) {
        clearTimeout(this._audioTimer);
        this._audioTimer = null;
      }
    },

    armAudioWatchdog: function (track, ms) {
      var self = this;
      this.clearAudioWatchdog();
      this._audioTimer = setTimeout(function () {
        self._audioTimer = null;
        if (!self.track || self.track.id !== track.id) return;
        if (self.playing() || (self.el && self.el.readyState >= 2)) return;
        UM.bus.emit("player:error", { track: track, code: 0 });
      }, ms || 15000);
    },

    destroyHls: function () {
      if (this.hls) {
        try {
          this.hls.destroy();
        } catch (err) {
          /* noop */
        }
        this.hls = null;
      }
    },

    clearScWatchdog: function () {
      if (this.sc.watchdog) {
        clearTimeout(this.sc.watchdog);
        this.sc.watchdog = null;
      }
    },

    armScWatchdog: function (track, options, ms) {
      options = options || {};
      var shouldPlay = options.autoplay === true || options.keepPlaying === true;
      this.clearScWatchdog();
      if (!shouldPlay) return;
      var self = this;
      var token = this.sc.token;
      this.sc.watchdog = setTimeout(function () {
        self.sc.watchdog = null;
        if (token !== self.sc.token || self.sc.escalated) return;
        if (self.playing() || (self.el && self.el.currentTime > 0.5)) return;
        self.scLoading = false;
        if (self.sc.stage === "native" && !self.sc.jsonTried) {
          self.sc.jsonTried = true;
          self.loadSoundcloudStream(track, {
            autoplay: true,
            position: options.position,
            forceJson: true
          });
          return;
        }
        self.sc.escalated = true;
        UM.bus.emit("player:error", { track: track, code: 0 });
      }, ms || 10000);
    },

    buildScCandidates: function (data) {
      var list =
        Array.isArray(data.candidates) && data.candidates.length
          ? data.candidates
          : [{ url: data.url, proxy: data.proxy, protocol: data.protocol || "hls" }];
      var expanded = [];
      list.forEach(function (item) {
        if (!item) return;
        if (item.proxy && item.proxy !== item.url) {
          expanded.push({ url: item.proxy, protocol: item.protocol || "hls" });
        }
        if (item.url) {
          expanded.push({ url: item.url, protocol: item.protocol || "hls" });
        }
      });
      return expanded;
    },

    playScCandidate: function (track, options, index) {
      options = options || {};
      var self = this;
      var sc = this.sc;
      var token = sc.token;
      var candidates = sc.candidates || [];
      var candidate = candidates[index];
      if (!candidate) {
        this.skipUnplayable(track);
        return;
      }

      var shouldPlay = options.autoplay === true || options.keepPlaying === true;
      sc.stage = candidate.protocol || "hls";
      sc.candidateIndex = index;
      sc.nativeId = "";
      sc.native = false;
      this.destroyHls();

      if (this.el) {
        try {
          this.el.pause();
          this.el.removeAttribute("src");
          this.el.load();
        } catch (err) {
          /* noop */
        }
      }

      if (candidate.protocol === "progressive") {
        sc.nativeId = String(track.id || "").replace(/^sc-/, "");
        this.el.src = candidate.url;
        this.pendingSeek = options.position && options.position > 0 ? options.position : 0;
        try {
          this.el.load();
        } catch (err) {
          /* noop */
        }
        if (shouldPlay) this.play();
        return;
      }

      if (window.Hls && window.Hls.isSupported()) {
        var hls = new window.Hls({
          enableWorker: false,
          backBufferLength: 30,
          maxBufferLength: 30,
          manifestLoadingTimeOut: 9000,
          levelLoadingTimeOut: 9000,
          fragLoadingTimeOut: 15000
        });
        this.hls = hls;
        hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
          if (token !== self.sc.token) return;
          self.scLoading = false;
          self.clearScWatchdog();
          if (!shouldPlay) return;
          self.play();
          if (self.sc.blockTimer) clearTimeout(self.sc.blockTimer);
          self.sc.blockTimer = setTimeout(function () {
            if (token !== self.sc.token || !self.el.paused) return;
            self.clearScWatchdog();
            UM.bus.emit("player:blocked");
          }, 3200);
        });
        hls.on(window.Hls.Events.ERROR, function (event, info) {
          if (token !== self.sc.token) return;
          if (!info || !info.fatal) return;
          self.destroyHls();
          // Подписанная ссылка могла истечь — один раз берём свежую.
          if (!options.refreshed && info.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
            delete self.sc.streamCache[String(track.id || "").replace(/^sc-/, "")];
            self.loadSoundcloudStream(track, {
              autoplay: shouldPlay,
              position: self.time(),
              refresh: true,
              refreshed: true
            });
            return;
          }
          if (index + 1 < candidates.length) {
            self.playScCandidate(track, options, index + 1);
            return;
          }
          self.scLoading = false;
          UM.bus.emit("player:error", { track: track, code: 0 });
        });
        hls.loadSource(candidate.url);
        hls.attachMedia(this.el);
        return;
      }

      if (this.el.canPlayType("application/vnd.apple.mpegurl")) {
        sc.native = true;
        sc.nativeId = String(track.id || "").replace(/^sc-/, "");
        this.el.src = candidate.url;
        this.pendingSeek = options.position && options.position > 0 ? options.position : 0;
        try {
          this.el.load();
        } catch (err) {
          /* noop */
        }
        if (shouldPlay) this.play();
        return;
      }

      this.skipUnplayable(track);
      return;
    },

    loadSoundcloudStream: function (track, options) {
      options = options || {};
      var self = this;
      var jsonTried = this.sc.jsonTried === true || options.forceJson === true;
      this.clearAudioWatchdog();
      this.destroyHls();
      this.destroySoundcloud();
      this.sc.jsonTried = jsonTried;
      this.track = track;
      this.scLoading = true;

      var token = this.sc.token;
      var shouldPlay = options.autoplay === true || options.keepPlaying === true;

      this.setMetadata(track);
      UM.bus.emit("track:change", { track: track, same: false });
      UM.bus.emit("player:time", {
        time: 0,
        duration: Number(track.duration) || 0
      });

      var id = String(track.id || "").replace(/^sc-/, "");
      var quality = UM.premium && UM.premium.quality ? UM.premium.quality() : "high";
      var cached = this.sc.streamCache[id];
      if (cached && !options.refresh && Date.now() - cached.ts < 120000) {
        var cachedCandidates = this.buildScCandidates(cached.data);
        if (cachedCandidates.length) {
          this.scLoading = false;
          if (cached.data.duration) track.duration = cached.data.duration;
          this.sc.candidates = cachedCandidates;
          this.playScCandidate(track, options, 0);
          return;
        }
        delete this.sc.streamCache[id];
      }
      this.armScWatchdog(track, options, 9000);

      // iOS/Telegram WebView: нативный HLS запускаем сразу, без fetch.
      // Это сохраняет пользовательский жест и не даёт браузеру заблокировать звук.
      // Важно: в Chrome canPlayType тоже отвечает "maybe", но HLS там не работает,
      // поэтому нативный путь включаем только когда MSE/HLS.js недоступны.
      var hlsJsReady = !!(window.Hls && window.Hls.isSupported());
      if (
        !options.forceJson &&
        !hlsJsReady &&
        this.el.canPlayType("application/vnd.apple.mpegurl")
      ) {
        this.sc.native = true;
        this.sc.nativeId = id;
        this.sc.stage = "native";
        this.el.src =
          "/api/soundcloud-stream?id=" + encodeURIComponent(id) +
          "&redirect=1&quality=" + encodeURIComponent(quality);
        this.pendingSeek = options.position && options.position > 0 ? options.position : 0;
        try {
          this.el.load();
        } catch (err) {
          /* noop */
        }
        if (shouldPlay) this.play();
        return;
      }

      var controller =
        typeof AbortController === "function" ? new AbortController() : null;
      var timer = controller
        ? setTimeout(function () {
            controller.abort();
          }, 9000)
        : null;

      fetch("/api/soundcloud-stream?id=" + encodeURIComponent(id) + "&quality=" + encodeURIComponent(quality), {
        headers: { Accept: "application/json" },
        signal: controller ? controller.signal : undefined
      })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (data) {
          if (timer) clearTimeout(timer);
          if (token !== self.sc.token) return;
          if (!data || !data.ok) {
            var streamError = new Error("no stream");
            streamError.data = data;
            throw streamError;
          }
          self.scLoading = false;
          self.sc.streamCache[id] = { data: data, ts: Date.now() };
          if (data.duration) track.duration = data.duration;
          if (data.preview) {
            track.drmConfirmed = true;
            if (UM.toast) UM.toast("Полной версии нет — пропускаю");
            self.scLoading = false;
            setTimeout(function () {
              var next = document.querySelector('[data-action="next"]');
              if (next) next.click();
            }, 350);
            return;
          }

          self.sc.candidates = self.buildScCandidates(data);
          if (!self.sc.candidates.length) throw new Error("no candidates");
          self.playScCandidate(track, options, 0);
        })
        .catch(function (err) {
          if (timer) clearTimeout(timer);
          if (token !== self.sc.token) return;
          self.scLoading = false;
          if (err && err.data && err.data.error === "drm") {
            track.drmConfirmed = true;
            if (UM.toast) UM.toast("Полной версии нет — пропускаю");
            self.scLoading = false;
            setTimeout(function () {
              var next = document.querySelector('[data-action="next"]');
              if (next) next.click();
            }, 350);
            return;
          }
          UM.bus.emit("player:error", { track: track, code: 0 });
        });
    },

    loadYoutubeFallback: function (track, options) {
      options = options || {};
      var self = this;
      if (!UM.youtube || !UM.youtube.resolve) {
        this.skipUnplayable(track);
        return;
      }
      if (track.youtubeTried) {
        this.skipUnplayable(track);
        return;
      }
      track.youtubeTried = true;
      if (UM.toast) UM.toast("Ищу трек в другом источнике…");
      UM.youtube.resolve(track)
        .then(function (data) {
          if (!data || !data.ok) throw new Error("no data");
          self.stopOutput();
          track.youtubeTried = false;
          track.youtubeId = data.id;
          track.duration = data.duration || track.duration;
          if (data.image) track.image = data.image;
          self.track = track;
          if (self.el) {
            self.el.src = data.proxy || data.url;
            self.pendingSeek = options.position && options.position > 0 ? options.position : 0;
            try { self.el.load(); } catch (err) {}
          }
          self.setMetadata(track);
          UM.bus.emit("track:change", { track: track, same: false });
          UM.bus.emit("player:time", { time: 0, duration: data.duration || 0 });
          if (options.autoplay === true) self.play();
        })
        .catch(function () {
          track.youtubeTried = false;
          self.skipUnplayable(track);
        });
    },

    skipUnplayable: function (track, message) {
      this.scLoading = false;
      if (this.clearScWatchdog) this.clearScWatchdog();
      if (UM.toast) UM.toast(message || "Нет полной версии — пропускаю");
      setTimeout(function () {
        var next = document.querySelector('[data-action="next"]');
        if (next) next.click();
      }, 320);
    },

    loadSoundcloudWidget: function (track, options) {
      this.clearAudioWatchdog();
      this.destroyHls();
      this.scLoading = false;
      var sc = this.sc;
      var same = sc.active && this.track && this.track.id === track.id && sc.widget;

      if (same) {
        this.track = track;
        UM.bus.emit("track:change", { track: track, same: true });
        if (options.position != null && options.position > 0) this.seek(options.position);
        if (options.autoplay === true || (options.keepPlaying && sc.playing)) {
          this.play();
        }
        return;
      }

      if (this.el) {
        try {
          this.el.pause();
        } catch (err) {
          /* noop */
        }
      }

      this.destroySoundcloud();
      this.track = track;

      var token = sc.token;
      sc.active = true;
      sc.wantPlay = options.autoplay === true || options.keepPlaying === true;

      var fallback = document.getElementById("scWaveFallback");
      if (fallback) {
        fallback.hidden = true;
        fallback.innerHTML = "";
      }
      var sheet = document.getElementById("nowSheet");
      if (sheet) sheet.classList.remove("sc-fallback-mode");

      var host = this.ensureScHost();
      host.innerHTML = "";

      var frame = document.createElement("iframe");
      frame.className = "sc-wave-iframe";
      frame.title = "SoundCloud";
      frame.src = UM.official.soundcloudEmbed(track, sc.wantPlay);
      frame.setAttribute("allow", "autoplay; encrypted-media");
      frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
      if (options.visible === true && fallback) {
        fallback.hidden = false;
        fallback.innerHTML = "";
        fallback.appendChild(frame);
        sc.escalated = true;
        if (sheet) sheet.classList.add("sc-fallback-mode");
        UM.bus.emit("player:fallback", { track: track });
      } else {
        host.appendChild(frame);
      }
      sc.frame = frame;

      sc.readyTimer = setTimeout(function () {
        if (token === P.sc.token && !P.sc.playing) P.showScFallback(frame);
      }, 6000);

      this.setMetadata(track);
      UM.bus.emit("track:change", { track: track, same: false });
      UM.bus.emit("player:time", {
        time: 0,
        duration: Number(track.duration) || 0
      });

      if (!UM.scPlayer) {
        this.showScFallback(frame);
        return;
      }

      UM.scPlayer
        .create(frame)
        .then(function (result) {
          if (token !== P.sc.token) return;
          var SC = result.SC;
          var widget = result.widget;
          P.sc.widget = widget;
          P.applyVolume();

          widget.bind(SC.Widget.Events.READY, function () {
            if (token !== P.sc.token) return;
            if (sc.readyTimer) {
              clearTimeout(sc.readyTimer);
              sc.readyTimer = null;
            }
            P.applyVolume();

            widget.getDuration(function (ms) {
              if (token !== P.sc.token) return;
              P.sc.duration = (Number(ms) || 0) / 1000;
              UM.bus.emit("player:meta", { duration: P.sc.duration });
              P.updatePositionState();
              if (P.sc.wantPlay) {
                P.sc.wantPlay = false;
                try {
                  widget.play();
                } catch (err) {
                  /* noop */
                }
                sc.blockTimer = setTimeout(function () {
                  if (token !== P.sc.token || P.sc.playing) return;
                  UM.bus.emit("player:blocked", { track: track });
                  // Автозапуск в iframe мог быть заблокирован — показываем
                  // официальный плеер, где кнопка play нажимается вручную.
                  setTimeout(function () {
                    if (token === P.sc.token && !P.sc.playing) P.showScFallback(frame);
                  }, 1200);
                }, 2600);
              }
            });
          });

          widget.bind(SC.Widget.Events.PLAY, function () {
            if (token !== P.sc.token) return;
            P.clearScWatchdog();
            P.scLoading = false;
            if (sc.blockTimer) {
              clearTimeout(sc.blockTimer);
              sc.blockTimer = null;
            }
            P.sc.playing = true;
            if (P._fadeInPending) {
              P._fadeInPending = false;
              P.fadeTo(P.baseVolume(), 260);
            }
            UM.bus.emit("player:state", { playing: true });
            P.updatePositionState();
          });

          widget.bind(SC.Widget.Events.PAUSE, function () {
            if (token !== P.sc.token) return;
            P.sc.playing = false;
            UM.bus.emit("player:state", { playing: false });
            P.updatePositionState();
          });

          widget.bind(SC.Widget.Events.PLAY_PROGRESS, function (event) {
            if (token !== P.sc.token) return;
            P.sc.position = ((event && event.currentPosition) || 0) / 1000;
            var duration = P.sc.duration || Number(track.duration) || 0;
            UM.bus.emit("player:time", {
              time: P.sc.position,
              duration: duration
            });
            var now = Date.now();
            if (now - P._lastPositionUpdate > 1000) {
              P._lastPositionUpdate = now;
              P.updatePositionState();
            }
          });

          widget.bind(SC.Widget.Events.FINISH, function () {
            if (token !== P.sc.token) return;
            P.sc.playing = false;
            UM.bus.emit("player:state", { playing: false });
            UM.bus.emit("player:ended", { track: track });
          });

          widget.bind(SC.Widget.Events.ERROR, function () {
            if (token !== P.sc.token) return;
            P.showScFallback(frame);
          });
        })
        .catch(function () {
          if (token !== P.sc.token) return;
          P.showScFallback(frame);
        });
    },

    /* ---------- загрузка ---------- */

    load: function (track, options) {
      options = options || {};
      if (!track) return;

      var self = this;
      var same = this.track && this.track.id === track.id;
      if (same) {
        this.loadNow(track, options);
        return;
      }

      if (this.track && this.track.id !== track.id) {
        this.stopOutput();
      }

      var token = ++this._switchToken;
      var drm = track.source === "soundcloud" && track.drmConfirmed === true;
      var shouldPlay =
        options.autoplay === true ||
        (options.keepPlaying && this.playing());

      // DRM-трек: виджет создаём сразу, пока жив пользовательский жест.
      if (drm || !shouldPlay) {
        this._fadeInPending = false;
        this.loadNow(track, options);
        return;
      }

      var hidden = false;
      try {
        hidden = document.visibilityState === "hidden" || document.hidden === true;
      } catch (err) {}
      this._fadeInPending = !hidden;
      if (this.playing() && !hidden) {
        this.fadeTo(0, 160, function () {
          if (token !== self._switchToken) return;
          self.loadNow(track, options);
        });
      } else {
        this.setOutput(hidden ? this.baseVolume() : 0);
        this.loadNow(track, options);
      }
    },

    loadNow: function (track, options) {
      options = options || {};
      if (!track) return;

      var cachedUrl = UM.downloads && UM.downloads.urlFor(track.id);
      if (cachedUrl) {
        this.clearAudioWatchdog();
        this.destroyHls();
        this.scLoading = false;
        this.destroySoundcloud();
        var sameCached = this.track && this.track.id === track.id && this.el.src === cachedUrl;
        this.track = track;
        if (!sameCached) {
          this.el.src = cachedUrl;
          this.pendingSeek = options.position && options.position > 0 ? options.position : 0;
          try { this.el.load(); } catch (err) {}
          this.setMetadata(track);
        } else if (options.position != null && options.position > 0) {
          this.seek(options.position);
        }
        UM.bus.emit("track:change", { track: track, same: sameCached });
        UM.bus.emit("player:time", { time: this.time(), duration: this.duration() });
        var shouldPlayCached = options.autoplay === true || (options.keepPlaying && !this.el.paused);
        if (shouldPlayCached) this.play();
        this.schedulePreload();
        return;
      }

      if (track.source === "soundcloud" || track.playback === "soundcloud") {
        if (track.drmConfirmed) {
          this.skipUnplayable(track);
          return;
        }
        this.loadSoundcloudStream(track, options);
        return;
      }

      if (!this.el) return;
      this.destroyHls();
      this.scLoading = false;
      this.destroySoundcloud();

      var same = this.track && this.track.id === track.id;
      var wasPlaying = !this.el.paused && !this.el.ended;
      this.track = track;

      if (!same) {
        this.el.src = track.url;
        this.pendingSeek = options.position && options.position > 0 ? options.position : 0;
        try {
          this.el.load();
        } catch (err) {
          /* noop */
        }
        this.armAudioWatchdog(track, 15000);
        this.setMetadata(track);
      } else if (options.position != null && options.position > 0) {
        var delta = Math.abs((this.el.currentTime || 0) - options.position);
        if (delta > 2) this.seek(options.position);
      }

      UM.bus.emit("track:change", { track: track, same: same });
      UM.bus.emit("player:time", {
        time: this.time(),
        duration: this.duration()
      });

      var shouldPlay = options.autoplay === true || (options.keepPlaying && wasPlaying);
      if (shouldPlay) this.play();
      this.schedulePreload();
    },

    schedulePreload: function () {
      var self = this;
      clearTimeout(this._preloadTimer);
      this._preloadTimer = setTimeout(function () {
        self._preloadTimer = null;
        self.preloadNext();
      }, 1600);
    },

    preloadNext: function () {
      if (!UM.wave || !UM.wave.upcoming || !UM.catalog) return;
      var item = UM.wave.upcoming(1)[0];
      if (!item) return;
      var track = UM.catalog.get(item.id);
      if (!track) return;
      if (track.source === "soundcloud" || track.playback === "soundcloud") return;
      var url = track.url;
      if (UM.downloads && UM.downloads.urlFor) {
        var cached = UM.downloads.urlFor(track.id);
        if (cached) url = cached;
      }
      if (!url || url === this._preloadUrl) return;
      this._preloadUrl = url;
      var el = this._preloadEl;
      if (!el) {
        el = document.createElement("audio");
        el.preload = "auto";
        el.muted = true;
        el.setAttribute("playsinline", "");
        el.style.cssText = "position:absolute;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;";
        document.body.appendChild(el);
        this._preloadEl = el;
      }
      try {
        el.src = url;
        el.load();
      } catch (err) {
        /* noop */
      }
    },

    /* ---------- управление ---------- */

    baseVolume: function () {
      return this.muted ? 0 : this.volume;
    },

    setOutput: function (level) {
      level = U.clamp(Number(level) || 0, 0, 1);
      this.outputLevel = level;
      if (this.el) {
        try {
          this.el.volume = level;
        } catch (err) {
          /* iOS может игнорировать громкость элемента */
        }
      }
      if (this.sc && this.sc.widget) {
        try {
          this.sc.widget.setVolume(Math.round(level * 100));
        } catch (err) {
          /* виджет ещё не готов */
        }
      }
      return level;
    },

    applyVolume: function () {
      this._fadeToken++;
      if (this._fadeRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._fadeRaf);
      }
      this._fadeRaf = null;
      var level = this.baseVolume();
      if (this._fadeInPending) level = 0;
      this.setOutput(level);
      UM.bus.emit("player:volume", {
        volume: this.volume,
        muted: this.muted,
        level: level
      });
      return level;
    },

    fadeTo: function (target, ms, done) {
      var self = this;
      target = U.clamp(Number(target) || 0, 0, 1);
      if (this._fadeRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._fadeRaf);
      }
      this._fadeRaf = null;
      var token = ++this._fadeToken;
      var start = Number(this.outputLevel);
      if (!isFinite(start)) start = this.baseVolume();
      var duration = Math.max(0, Number(ms) || 0);
      var now =
        window.performance && performance.now
          ? performance.now()
          : Date.now();

      var hidden = false;
      try {
        hidden = document.visibilityState === "hidden" || document.hidden === true;
      } catch (err) {}

      // В фоне requestAnimationFrame замирает: применяем громкость сразу,
      // иначе next/prev из шторки переключают трек без звука.
      if (hidden || typeof requestAnimationFrame !== "function") {
        this.setOutput(target);
        if (done) done();
        return;
      }

      function step(timestamp) {
        if (token !== self._fadeToken) return;
        var elapsed = Math.max(0, (timestamp || now) - now);
        var t = duration ? Math.min(1, elapsed / duration) : 1;
        var eased = t * t * (3 - 2 * t);
        self.setOutput(start + (target - start) * eased);
        if (t < 1) {
          self._fadeRaf = requestAnimationFrame(step);
        } else {
          self._fadeRaf = null;
          if (done) done();
        }
      }

      this._fadeRaf = requestAnimationFrame(step);
    },

    setVolume: function (value) {
      var level = U.clamp(Number(value) || 0, 0, 1);
      this.volume = level;
      if (level > 0) this.muted = false;
      var self = this;
      clearTimeout(this._volumeSaveTimer);
      this._volumeSaveTimer = setTimeout(function () {
        UM.store.set("volume", self.volume);
        UM.store.set("muted", self.muted);
      }, 180);
      return this.applyVolume();
    },

    toggleMute: function () {
      this.muted = !this.muted;
      UM.store.set("muted", this.muted);
      return this.applyVolume();
    },

    volumeState: function () {
      return { volume: this.volume, muted: this.muted };
    },

    play: function () {
      if (this.sc.active) {
        var self = this;
        this.sc.wantPlay = true;
        if (this.sc.widget) {
          try {
            this.sc.widget.play();
          } catch (err) {
            /* noop */
          }
          if (this.sc.blockTimer) clearTimeout(this.sc.blockTimer);
          this.sc.blockTimer = setTimeout(function () {
            if (self.sc.playing) return;
            UM.bus.emit("player:blocked", { track: self.track });
            if (self.sc.frame && !self.sc.escalated) self.showScFallback(self.sc.frame);
          }, 2600);
        } else if (this.sc.frame) {
          this.showScFallback(this.sc.frame);
        }
        return;
      }

      if (!this.el || !this.track) return;
      var self = this;
      var promise = this.el.play();
      // Страховка от «застрявшей» громкости: если fade не сработал,
      // трек играет, но его не слышно. Возвращаем слышимый уровень.
      setTimeout(function () {
        if (!self.track || !self.playing()) return;
        if (self.outputLevel <= 0.001 && self.baseVolume() > 0) {
          self._fadeInPending = false;
          self.setOutput(self.baseVolume());
        }
      }, 420);
      if (promise && promise.catch) {
        promise.catch(function (err) {
          if (err && err.name === "NotAllowedError") {
            P.clearScWatchdog();
            UM.bus.emit("player:blocked", { error: err });
          } else if (err && err.name !== "AbortError") {
            UM.bus.emit("player:playfail", { error: err });
          }
        });
      }
      this.schedulePreload();
    },

    pause: function () {
      if (this.sc.active) {
        this.sc.wantPlay = false;
        if (this.sc.widget) {
          try {
            this.sc.widget.pause();
          } catch (err) {
            /* noop */
          }
        }
        return;
      }
      if (this.el) this.el.pause();
    },

    toggle: function () {
      if (this.sc.active) {
        if (this.sc.playing) this.pause();
        else this.play();
        return;
      }
      if (!this.el) return;
      if (this.el.paused || this.el.ended) this.play();
      else this.pause();
    },

    seek: function (seconds) {
      var duration = this.duration();
      var target = U.clamp(seconds, 0, duration || 0);

      if (this.sc.active) {
        this.sc.position = target;
        if (this.sc.widget) {
          try {
            this.sc.widget.seekTo(target * 1000);
          } catch (err) {
            /* noop */
          }
        }
        UM.bus.emit("player:time", { time: target, duration: duration });
        this.updatePositionState();
        return;
      }

      if (!this.el) return;
      try {
        this.el.currentTime = target;
      } catch (err) {
        /* noop */
      }
      UM.bus.emit("player:time", { time: target, duration: duration });
    },

    seekRatio: function (ratio) {
      var duration = this.duration();
      if (!duration) return;
      this.seek(duration * U.clamp(ratio, 0, 1));
    },

    time: function () {
      if (this.sc.active) return this.sc.position || 0;
      return this.el ? this.el.currentTime || 0 : 0;
    },

    duration: function () {
      if (this.sc.active) {
        return this.sc.duration || (this.track && Number(this.track.duration)) || 0;
      }
      if (!this.el) return 0;
      return isFinite(this.el.duration) && this.el.duration > 0 ? this.el.duration : 0;
    },

    playing: function () {
      if (this.sc.active) return !!this.sc.playing;
      return !!this.el && !this.el.paused && !this.el.ended;
    },

    stopOutput: function () {
      this.clearAudioWatchdog();
      this.destroyHls();
      this.scLoading = false;
      if (this.el) {
        try {
          this.el.pause();
          this.el.removeAttribute("src");
          this.el.load();
        } catch (err) {
          /* noop */
        }
      }
      this.destroySoundcloud();
      this.sc.playing = false;
      this.sc.wantPlay = false;
    },

    clear: function () {
      this.clearAudioWatchdog();
      this.clearScWatchdog();
      this.destroyHls();
      this.scLoading = false;
      this.destroySoundcloud();
      if (this.el) {
        try {
          this.el.pause();
          this.el.removeAttribute("src");
          this.el.load();
        } catch (err) {
          /* noop */
        }
      }
      this.track = null;
      this.pendingSeek = 0;
      if ("mediaSession" in navigator) {
        try {
          navigator.mediaSession.metadata = null;
        } catch (err) {
          /* noop */
        }
      }
      UM.bus.emit("player:time", { time: 0, duration: 0 });
    }
  });
})();
