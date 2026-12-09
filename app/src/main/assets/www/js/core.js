/* core.js — утилиты, события, хранилище, Telegram, тосты */
(function () {
  "use strict";

  var UM = (window.UM = window.UM || {});

  /* ------------------------------------------------------------
     Утилиты
     ------------------------------------------------------------ */
  var U = (UM.util = {
    $: function (sel, root) {
      return (root || document).querySelector(sel);
    },
    $$: function (sel, root) {
      return Array.prototype.slice.call((root || document).querySelectorAll(sel));
    },
    clamp: function (v, min, max) {
      v = Number(v);
      if (!isFinite(v)) v = min;
      return Math.min(max, Math.max(min, v));
    },
    esc: function (value) {
      return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    },
    fmtTime: function (seconds) {
      if (!isFinite(seconds) || seconds < 0) return "0:00";
      seconds = Math.floor(seconds);
      var m = Math.floor(seconds / 60);
      var s = String(seconds % 60).padStart(2, "0");
      return m + ":" + s;
    },
    hash: function (str) {
      var h = 2166136261;
      str = String(str || "");
      for (var i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(36);
    },
    uid: function () {
      return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    },
    debounce: function (fn, wait) {
      var t = null;
      return function () {
        var args = arguments;
        var self = this;
        clearTimeout(t);
        t = setTimeout(function () {
          fn.apply(self, args);
        }, wait);
      };
    },
    capitalize: function (s) {
      s = String(s || "");
      return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
    },
    array: function (value) {
      if (Array.isArray(value)) return value;
      if (!value) return [];
      return String(value)
        .split(",")
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);
    }
  });

  /* ------------------------------------------------------------
     Шина событий
     ------------------------------------------------------------ */
  var handlers = {};
  UM.bus = {
    on: function (event, fn) {
      (handlers[event] = handlers[event] || []).push(fn);
      return function () {
        UM.bus.off(event, fn);
      };
    },
    off: function (event, fn) {
      var list = handlers[event];
      if (!list) return;
      handlers[event] = list.filter(function (item) {
        return item !== fn;
      });
    },
    emit: function (event, data) {
      var list = handlers[event];
      if (!list) return;
      list.slice().forEach(function (fn) {
        try {
          fn(data);
        } catch (err) {
          console.error("[bus:" + event + "]", err);
        }
      });
    }
  };

  /* ------------------------------------------------------------
     Хранилище (localStorage, с пространством имён Telegram-юзера)
     ------------------------------------------------------------ */
  var BASE_KEY = "uncut:v2";
  var namespace = "guest";

  UM.store = {
    setNamespace: function (value) {
      namespace = String(value || "guest").replace(/[^\w-]/g, "").slice(0, 48) || "guest";
    },
    key: function (name) {
      return BASE_KEY + ":" + namespace + ":" + name;
    },
    get: function (name, fallback) {
      try {
        var raw = localStorage.getItem(this.key(name));
        if (!raw) return fallback;
        return JSON.parse(raw);
      } catch (err) {
        console.warn("[store:get]", name, err);
        return fallback;
      }
    },
    set: function (name, value) {
      try {
        localStorage.setItem(this.key(name), JSON.stringify(value));
        return true;
      } catch (err) {
        console.warn("[store:set]", name, err);
        return false;
      }
    },
    remove: function (name) {
      try {
        localStorage.removeItem(this.key(name));
      } catch (err) {
        /* noop */
      }
    }
  };

  /* ------------------------------------------------------------
     Telegram Mini App
     ------------------------------------------------------------ */
  var tgApp = null;

  UM.tg = {
    init: function () {
      var wa = window.Telegram && window.Telegram.WebApp;
      if (!wa) return;
      tgApp = wa;
      var supports = function (version) {
        try {
          return !wa.isVersionAtLeast || wa.isVersionAtLeast(version);
        } catch (err) {
          return true;
        }
      };

      try {
        wa.ready();
        wa.expand();
        if (supports("6.1") && wa.setHeaderColor) wa.setHeaderColor("#0b0b0c");
        if (supports("6.1") && wa.setBackgroundColor) wa.setBackgroundColor("#0b0b0c");
        if (supports("7.7") && wa.disableVerticalSwipes) wa.disableVerticalSwipes();
      } catch (err) {
        console.warn("[tg:init]", err);
      }

      var applyHeight = function () {
        var h = (wa.viewportStableHeight || wa.viewportHeight || window.innerHeight) + "px";
        document.documentElement.style.setProperty("--app-height", h);
      };
      applyHeight();
      try {
        wa.onEvent("viewportChanged", applyHeight);
      } catch (err) {
        /* старые клиенты */
      }
      document.documentElement.classList.add("is-telegram");
    },
    app: function () {
      return tgApp;
    },
    user: function () {
      return (tgApp && tgApp.initDataUnsafe && tgApp.initDataUnsafe.user) || null;
    },
    userId: function () {
      var user = this.user();
      return user && user.id ? String(user.id) : "";
    },
    haptic: function (type) {
      if (!tgApp || !tgApp.HapticFeedback) return;
      try {
        if (tgApp.isVersionAtLeast && !tgApp.isVersionAtLeast("6.1")) return;
        if (type === "success" || type === "error" || type === "warning") {
          tgApp.HapticFeedback.notificationOccurred(type);
        } else {
          tgApp.HapticFeedback.impactOccurred(type || "light");
        }
      } catch (err) {
        /* noop */
      }
    },
    backButton: function (show) {
      if (!tgApp || !tgApp.BackButton) return;
      try {
        if (tgApp.isVersionAtLeast && !tgApp.isVersionAtLeast("6.1")) return;
        if (show) tgApp.BackButton.show();
        else tgApp.BackButton.hide();
      } catch (err) {
        /* noop */
      }
    },
    close: function () {
      if (tgApp && tgApp.close) tgApp.close();
    }
  };

  /* ------------------------------------------------------------
     Тосты
     ------------------------------------------------------------ */
  var toastTimer = null;

  UM.toast = function (text, kind) {
    var el = U.$("#toast");
    if (!el) return;
    el.textContent = text;
    el.className = "toast is-visible" + (kind === "error" ? " is-error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.className = "toast";
    }, 2600);
  };

  /* ------------------------------------------------------------
     Мелкие помощники DOM
     ------------------------------------------------------------ */
  UM.setIcon = function (buttonOrUse, symbol) {
    if (!buttonOrUse) return;
    var use = buttonOrUse.tagName === "USE" ? buttonOrUse : buttonOrUse.querySelector("use");
    if (use) use.setAttribute("href", symbol);
  };
})();
