/* app.js — состояние, рендер и вся интерактивность */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;

  var state = {
    tab: "wave",
    libTab: "likes",
    premiumPlan: "month",
    tabHistory: [],
    query: "",
    genre: "all",
    statsQuery: "",
    officialQuery: "",
    officialArtist: null,
    officialResults: null,
    officialLoading: false,
    officialError: "",
    officialToken: 0,
    officialLimit: 40,
    officialCurrent: null,
    officialIndex: -1,
    officialWidget: null,
    officialPlaying: false,
    officialDuration: 0,
    officialSeeking: false,
    officialMountToken: 0,
    soundcloudImported: false,
    archiveLoading: false,
    archiveLoaded: false,
    randomSearchItems: null,
    prevArmedAt: 0,
    lastManualPick: 0,
    currentId: null,
    openSheet: null,
    openPlaylistId: null,
    playlistTrackId: null,
    playlistEditId: null,
    playlistFromPicker: false,
    artistName: "",
    seeking: false,
    volumeDragging: false,
    restoring: false,
    suppressSessionSave: false,
    errorStreak: 0,
    lastAdvanceAt: 0
  };

  var pressedPlayId = "";

  var PROFILE_NAME_KEY = "profileName";
  var PROFILE_AVATAR_KEY = "profileAvatar";
  var PROFILE_TG_NAME_KEY = "profileTgName";
  var PROFILE_TG_AVATAR_KEY = "profileTgAvatar";
  var PROFILE_TG_LINKED_KEY = "profileTgLinked";
  var PRIVACY_KEY = "profilePrivacyV1";
  var THEME_KEY = "themeV1";
  var THEME_GLOBAL_KEY = "uncut:theme";
  var THEMES = [
    { id: "vinyl", name: "Винил", desc: "тёплый тёмный", colors: ["#100d0a", "#e8b26b", "#f4e9d8"], meta: "#100d0a" },
    { id: "black", name: "Чёрная", desc: "полный чёрный", colors: ["#000000", "#f5f5f5", "#2a2a2a"], meta: "#000000" },
    { id: "gray", name: "Серая", desc: "графит", colors: ["#101113", "#d7dbe3", "#343a44"], meta: "#101113" },
    { id: "red", name: "Красная", desc: "чёрный + красный", colors: ["#070304", "#ff5c63", "#ffdadd"], meta: "#070304" },
    { id: "light", name: "Бумага", desc: "светлая", colors: ["#f7f0e4", "#8a4f1d", "#241a10"], meta: "#f7f0e4" },
    { id: "neon", name: "Неон", desc: "ночной кибер", colors: ["#090b16", "#67e8f9", "#c4b5fd"], meta: "#090b16" },
    { id: "sage", name: "Шалфей", desc: "тихий лес", colors: ["#0d120d", "#a9c89a", "#d7c4a8"], meta: "#0d120d" },
    { id: "ember", name: "Уголь", desc: "тёплый огонь", colors: ["#120b08", "#ff9a62", "#ffd8c2"], meta: "#120b08" },
    { id: "ocean", name: "Океан", desc: "глубокий синий", colors: ["#061017", "#5fd4ff", "#c9f2ff"], meta: "#061017" },
    { id: "violet", name: "Фиалка", desc: "ночной фиолет", colors: ["#0d0916", "#c4a7ff", "#eadcff"], meta: "#0d0916" },
    { id: "forest", name: "Лес", desc: "мох и хвоя", colors: ["#08100a", "#9fd68a", "#d8f5cc"], meta: "#08100a" },
    { id: "gold", name: "Золото", desc: "чёрное золото", colors: ["#0c0a05", "#f2c94c", "#fff0b8"], meta: "#0c0a05" },
    { id: "rose", name: "Роза", desc: "пудровый закат", colors: ["#12080b", "#ff9db5", "#ffd9e1"], meta: "#12080b" },
    { id: "glass", name: "Жидкое стекло", desc: "liquid glass", colors: ["#08111f", "#8be9ff", "#e8f7ff"], meta: "#08111f", premium: true }
  ];
  var privacy = {
    enabled: true,
    name: true,
    genres: true,
    artists: true,
    stats: true,
    likes: false
  };
  var sharedProfile = null;
  var suppressTabClick = false;
  var suppressLibClick = false;
  var avatarCache = { url: "", loading: false, failed: false };

  var el = {};
  var prefsSave = U.debounce(function () {
    UM.store.set("prefs", { tab: state.tab, libTab: state.libTab });
  }, 200);
  var nameSave = U.debounce(function (value) {
    UM.store.set(PROFILE_NAME_KEY, value);
  }, 250);
  var officialTimer = null;
  var searchRenderTimer = null;
  var searchScTimer = null;
  var searchScToken = 0;
  var catalogRenderTimer = null;
  var trackSwitchTimer = null;

  function scheduleSearchRender() {
    if (searchRenderTimer) clearTimeout(searchRenderTimer);
    searchRenderTimer = setTimeout(function () {
      searchRenderTimer = null;
      renderSearch();
    }, 120);
  }

  function ensureArchive() {
    if (state.archiveLoaded || state.archiveLoading) return;
    state.archiveLoading = true;
    renderSearch();

    var finished = false;
    var fallbackStarted = false;

    function complete(list) {
      if (finished) return;
      finished = true;
      var job =
        UM.catalog && UM.catalog.ingestArchive
          ? UM.catalog.ingestArchive(list)
          : Promise.resolve(0);
      Promise.resolve(job).then(function () {
        state.archiveLoading = false;
        state.archiveLoaded = true;
        state.randomSearchItems = null;
        renderSearch();
      });
    }

    function loadScriptFallback() {
      if (finished || fallbackStarted) return;
      fallbackStarted = true;
      var script = document.createElement("script");
      script.src = "https://uncutmusic.vercel.app/catalog-archive.js";
      script.async = true;
      script.onload = function () {
        complete(window.UM_EXTRA_TRACKS);
      };
      script.onerror = function () {
        if (finished) return;
        finished = true;
        state.archiveLoading = false;
        renderSearch();
      };
      document.head.appendChild(script);
    }

    if (window.Worker) {
      try {
        var worker = new Worker("js/archive-worker.js");
        worker.onmessage = function (event) {
          if (finished || fallbackStarted) return;
          var data = event.data || {};
          if (data.ok && Array.isArray(data.list)) {
            worker.terminate();
            complete(data.list);
          } else {
            worker.terminate();
            finished = false;
            loadScriptFallback();
          }
        };
        worker.onerror = function () {
          if (finished) return;
          try {
            worker.terminate();
          } catch (err) {
            /* noop */
          }
          loadScriptFallback();
        };
      } catch (err) {
        loadScriptFallback();
      }
    } else {
      loadScriptFallback();
    }
  }

  function runSoundcloudSearch(query) {
    var q = String(query || "").trim();
    if (q.length < 2 || !UM.soundcloud || !UM.soundcloud.searchTracks) return;
    var token = ++searchScToken;
    var artist = UM.official && UM.official.resolve ? UM.official.resolve(q) : null;
    var jobs = [UM.soundcloud.searchTracks(q, 40)];
    if (artist && !artist.custom && UM.soundcloud.importArtist) {
      jobs.push(UM.soundcloud.importArtist(artist, 40));
    }

    Promise.allSettled(jobs)
      .then(function (results) {
        if (token !== searchScToken) return;
        var added = results.reduce(function (sum, item) {
          return sum + (item.status === "fulfilled" ? Number(item.value) || 0 : 0);
        }, 0);
        if (added && state.tab === "search" && state.query.trim().toLowerCase() === q.toLowerCase()) {
          renderSearch();
        }
      })
      .catch(function () {
        /* локальный поиск уже показан */
      });
  }

  function scheduleSoundcloudSearch(query) {
    clearTimeout(searchScTimer);
    var q = String(query || "").trim();
    if (q.length < 2) return;
    searchScTimer = setTimeout(function () {
      runSoundcloudSearch(q);
    }, 500);
  }

  function scheduleOfficialSearch(value) {
    clearTimeout(officialTimer);
    officialTimer = setTimeout(function () {
      officialTimer = null;
      runOfficialSearch(value);
    }, 500);
  }

  function cancelOfficialSearch() {
    clearTimeout(officialTimer);
    officialTimer = null;
  }

  /* ------------------------------------------------------------
     Инициализация
     ------------------------------------------------------------ */

  async function init() {
    UM.tg.init();

    var tgId = UM.tg.userId();
    UM.store.setNamespace(tgId ? "tg-" + tgId : "guest");
    if (UM.premium) UM.premium.init();
    loadTheme();

    UM.catalog.init();
    if (UM.downloads) UM.downloads.init();
    if (UM.playlists) UM.playlists.init();
    UM.player.init();
    if (UM.trackVisual) {
      UM.bus.on("track:change", function (event) {
        try { UM.trackVisual.apply(event && event.track); } catch (err) {}
        animateTrackSwitch();
      });
    }
    UM.stats.init();
    UM.wave.init();

    cacheElements();
    loadProfileSettings();
    migrateTelegramProfile();
    refreshTelegramProfile(false);
    bindEvents();
    bindPlaylistEvents();
    bindPlayerEvents();
    bindNowVolume();
    bindSystemMixer();
    bindSheetDrag();
    if (window.UncutAndroid) document.documentElement.classList.add("uncut-android");
    bindDownloadsEvents();
    bindPremiumEvents();
    bindSwipe();
    bindCoverSwipe();
    bindTabDrag();
    bindLibDrag();
    bindCatalogEvents();
    bindJamendoEvents();
    bindAudiusEvents();
    restorePrefs();
    syncViewportHeight();
    window.addEventListener("resize", function () {
      syncViewportHeight();
      updateLibIndicator();
    });

    state.currentId = UM.wave.current() ? UM.wave.current().id : null;
    updateTabUI();
    renderAll();
    renderJamendo();
    renderAudius();
    renderArtistChips();
    renderThemeChoices();
    renderPremium();
    renderProfileButton();
    restoreSession();
    setupBackButton();
    hideBootSplash();

    setTimeout(function () {
      if (UM.soundcloud) { try { UM.soundcloud.init(); } catch (err) {} }
    }, 120);
    setTimeout(function () {
      if (UM.sharedCatalog) {
        try { UM.sharedCatalog.init(); } catch (err) {}
        try { UM.sharedCatalog.load(); } catch (err) {}
      }
      if (UM.remoteCatalog) { try { UM.remoteCatalog.init(); } catch (err) {} }
    }, 300);
    setTimeout(function () {
      try { UM.importer.init(); } catch (err) {}
      loadOfflineBundled();
    }, 520);
    setTimeout(function () {
      if (UM.jamendo) UM.jamendo.init();
      if (UM.audius) UM.audius.init();
    }, 760);

    if (location.hash === "#premium") {
      setTimeout(function () {
        openSheet("premiumSheet");
        renderPremium();
      }, 300);
    }

    sharedProfile = readSharedProfile();
    if (sharedProfile) {
      renderProfile(sharedProfile);
      openSheet("profileSheet");
      UM.toast("Профиль открыт по ссылке");
    }

    setInterval(function () {
      if (UM.player.playing()) saveSession();
    }, 4000);
    setInterval(function () {
      if (document.visibilityState === "visible") refreshTelegramProfile(true);
    }, 5 * 60 * 1000);

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        saveSession();
        return;
      }
      refreshTelegramProfile(false);
      refreshCoverImages();
      updateLibIndicator();
    });
    window.addEventListener("focus", function () {
      refreshTelegramProfile(false);
      refreshCoverImages();
      updateLibIndicator();
    });
    window.addEventListener("pagehide", saveSession);
  }

  function cacheElements() {
    el.views = U.$("#views");
    el.tabIndicator = U.$("#tabIndicator");
    el.downloadsList = U.$("#downloadsList");
    el.downloadsEmpty = U.$("#downloadsEmpty");
    el.downloadsSub = U.$("#downloadsSub");
    el.downloadsCount = U.$("#downloadsCount");
    el.downloadsSize = U.$("#downloadsSize");
    el.downloadsSummary = U.$("#downloadsSummary");
    el.downloadsPremium = U.$("#downloadsPremium");
    el.premiumStatus = U.$("#premiumStatus");
    el.premiumBuy = U.$("#premiumBuy");
    el.premiumCancel = U.$("#premiumCancel");
    el.premiumCode = U.$("#premiumCode");
    el.premiumPlans = U.$("#premiumPlans");
    el.waveCover = U.$("#waveCover");
    el.waveCoverImg = U.$("#waveCoverImg");
    el.waveAura = U.$("#waveAura");
    el.appAura = U.$("#appAura");
    el.waveGlyph = U.$("#waveGlyph");
    el.waveTitle = U.$("#waveTitle");
    el.waveArtist = U.$("#waveArtist");
    el.waveReason = U.$("#waveReason");
    el.waveTime = U.$("#waveTime");
    el.waveDuration = U.$("#waveDuration");
    el.waveParams = U.$("#waveParams");
    el.seekWave = U.$("#seekWave");
    el.seekNow = U.$("#seekNow");
    el.nowTime = U.$("#nowTime");
    el.nowDuration = U.$("#nowDuration");
    el.nextCover = U.$("#nextCover");
    el.nextCoverImg = U.$("#nextCoverImg");
    el.nextGlyph = U.$("#nextGlyph");
    el.nextTitle = U.$("#nextTitle");
    el.nextArtist = U.$("#nextArtist");

    el.miniCover = U.$("#miniCover");
    el.miniCoverImg = U.$("#miniCoverImg");
    el.miniGlyph = U.$("#miniGlyph");
    el.miniTitle = U.$("#miniTitle");
    el.miniArtist = U.$("#miniArtist");
    el.seekMini = U.$("#seekMini");
    el.tabVolumeIcon = U.$("#tabVolumeIcon");
    el.volumeCover = U.$("#volumeCover");
    el.volumeCoverImg = U.$("#volumeCoverImg");
    el.volumeGlyph = U.$("#volumeGlyph");
    el.volumeTitle = U.$("#volumeTitle");
    el.volumeArtist = U.$("#volumeArtist");
    el.muteBtn = U.$("#muteBtn");
    el.nowVolume = U.$("#nowVolume");
    el.nowVolumeValue = U.$("#nowVolumeValue");
    el.nowVolumeIcon = U.$("#nowVolumeIcon");
    el.nowVolumeMute = U.$(".now-volume-mute");
    el.muteIcon = U.$("#muteIcon");
    el.volTrack = U.$("#volTrack");
    el.volFill = U.$("#volFill");
    el.volThumb = U.$("#volThumb");
    el.volumeValue = U.$("#volumeValue");
    el.systemMixer = U.$("#systemMixer");
    el.mixerMusic = U.$("#mixerMusic");
    el.mixerMusicValue = U.$("#mixerMusicValue");
    el.mixerNotification = U.$("#mixerNotification");
    el.mixerNotificationValue = U.$("#mixerNotificationValue");
    el.mixerAlarm = U.$("#mixerAlarm");
    el.mixerAlarmValue = U.$("#mixerAlarmValue");

    el.nowCover = U.$("#nowCover");
    el.nowCoverImg = U.$("#nowCoverImg");
    el.nowGlyph = U.$("#nowGlyph");
    el.nowBackdrop = U.$("#nowBackdrop");
    el.nowTitle = U.$("#nowTitle");
    el.nowArtist = U.$("#nowArtist");
    el.nowAlbum = U.$("#nowAlbum");
    el.nowSource = U.$("#nowSource");
    el.whyText = U.$("#whyText");
    el.queueList = U.$("#queueList");

    el.searchInput = U.$("#searchInput");
    el.clearSearch = U.$(".clear-search");
    el.artistChips = U.$("#artistChips");
    el.genreChips = U.$("#genreChips");
    el.searchResults = U.$("#searchResults");
    el.searchEmpty = U.$("#searchEmpty");
    el.searchLabel = U.$("#searchLabel");

    el.likesList = U.$("#likesList");
    el.likesEmpty = U.$("#likesEmpty");
    el.recentList = U.$("#recentList");
    el.recentEmpty = U.$("#recentEmpty");
    el.playlistStrip = U.$("#playlistStrip");
    el.playlistCover = U.$("#playlistCover");
    el.playlistCoverImg = U.$("#playlistCoverImg");
    el.playlistCoverGlyph = U.$("#playlistCoverGlyph");
    el.playlistTitle = U.$("#playlistTitle");
    el.playlistMeta = U.$("#playlistMeta");
    el.playlistTracks = U.$("#playlistTracks");
    el.playlistEmpty = U.$("#playlistEmpty");
    el.deletePlaylistBtn = U.$("#deletePlaylistBtn");
    el.playlistPickerTrack = U.$("#playlistPickerTrack");
    el.playlistPickerList = U.$("#playlistPickerList");
    el.playlistNameTitle = U.$("#playlistNameTitle");
    el.playlistNameInput = U.$("#playlistNameInput");
    el.playlistNameSave = U.$("#playlistNameSave");
    el.artistCoverImg = U.$("#artistCoverImg");
    el.artistCoverGlyph = U.$("#artistCoverGlyph");
    el.artistName = U.$("#artistName");
    el.artistMeta = U.$("#artistMeta");
    el.artistTracks = U.$("#artistTracks");
    el.artistEmpty = U.$("#artistEmpty");
    el.playArtistBtn = U.$("#playArtistBtn");
    el.findArtistBtn = U.$("#findArtistBtn");
    el.importMsg = U.$("#importMsg");
    el.fileInput = U.$("#fileInput");
    el.urlForm = U.$("#urlForm");
    el.jsonInput = U.$("#jsonInput");
    el.jamendoId = U.$("#jamendoId");
    el.jamendoBtn = U.$("#jamendoBtn");
    el.jamendoStatus = U.$("#jamendoStatus");
    el.audiusBtn = U.$("#audiusBtn");
    el.audiusStatus = U.$("#audiusStatus");

    el.statLikes = U.$("#statLikes");
    el.statDislikes = U.$("#statDislikes");
    el.statPlays = U.$("#statPlays");
    el.themeGrid = U.$("#themeGrid");
    el.genreProfile = U.$("#genreProfile");
    el.localFiles = U.$("#localFiles");
    el.externalCount = U.$("#externalCount");
    el.resetProfileBtn = U.$("#resetProfileBtn");
    el.settingsTotalTime = U.$("#settingsTotalTime");
    el.statsTotal = U.$("#statsTotal");
    el.statsSearch = U.$("#statsSearch");
    el.statsArtists = U.$("#statsArtists");
    el.statsEmpty = U.$("#statsEmpty");
    el.resetStatsBtn = U.$("#resetStatsBtn");

    el.profileBtnInitials = U.$("#profileBtnInitials");
    el.profileBtnAvatar = U.$("#profileBtnAvatar");
    el.profileAvatar = U.$("#profileAvatar");
    el.profileAvatarImg = U.$("#profileAvatarImg");
    el.profileAvatarInitials = U.$("#profileAvatarInitials");
    el.profileNameInput = U.$("#profileNameInput");
    el.socialLogin = U.$("#socialLogin");
    el.profileAvatarUrl = U.$("#profileAvatarUrl");
    el.profileSocialUrl = U.$("#profileSocialUrl");
    el.socialImport = U.$('[data-action="import-social"]');
    el.profileAvatarField = el.profileAvatarUrl ? el.profileAvatarUrl.closest(".profile-avatar-field") : null;
    el.profileNameTitle = U.$("#profileNameTitle");
    el.profileNote = U.$("#profileNote");
    el.profileActions = U.$("#profileActions");
    el.profileGenresSection = U.$("#profileGenresSection");
    el.profileGenres = U.$("#profileGenres");
    el.profileArtistsSection = U.$("#profileArtistsSection");
    el.profileArtists = U.$("#profileArtists");
    el.profileStats = U.$("#profileStats");
    el.profileStatTotal = U.$("#profileStatTotal");
    el.profileStatLikes = U.$("#profileStatLikes");
    el.profileTotalTime = U.$("#profileTotalTime");
    el.profileLikesCount = U.$("#profileLikesCount");
    el.profileEmpty = U.$("#profileEmpty");
    el.wrappedCardTime = U.$("#wrappedCardTime");
    el.wrappedCardGenre = U.$("#wrappedCardGenre");
    el.wrappedCardArtist = U.$("#wrappedCardArtist");
    el.wrappedAvatar = U.$("#wrappedAvatar");
    el.wrappedAvatarImg = U.$("#wrappedAvatarImg");
    el.wrappedAvatarInitials = U.$("#wrappedAvatarInitials");
    el.wrappedName = U.$("#wrappedName");
    el.wrappedTime = U.$("#wrappedTime");
    el.wrappedArtistsCount = U.$("#wrappedArtistsCount");
    el.wrappedLikes = U.$("#wrappedLikes");
    el.wrappedTracksCount = U.$("#wrappedTracksCount");
    el.wrappedGenre = U.$("#wrappedGenre");
    el.wrappedArtist = U.$("#wrappedArtist");
    el.wrappedTrack = U.$("#wrappedTrack");
    el.wrappedPreview = U.$("#wrappedPreview");

    el.officialSearch = U.$("#officialSearch");
    el.officialChips = U.$("#officialChips");
    el.officialResults = U.$("#officialResults");
    el.officialLabel = U.$("#officialLabel");
    el.officialCover = U.$("#officialCover");
    el.officialCoverImg = U.$("#officialCoverImg");
    el.officialCoverGlyph = U.$("#officialCoverGlyph");
    el.officialBackdrop = U.$("#officialBackdrop");
    el.officialFrameWrap = U.$("#officialFrameWrap");
    el.officialFallback = U.$("#officialFallback");
    el.officialTitle = U.$("#officialTitle");
    el.officialChannel = U.$("#officialChannel");
    el.officialTime = U.$("#officialTime");
    el.officialDuration = U.$("#officialDuration");
    el.seekOfficial = U.$("#seekOfficial");
    el.officialNote = U.$("#officialNote");
    el.officialQueue = U.$("#officialQueue");

    el.energyRange = U.$("#energyRange");
    el.noveltyRange = U.$("#noveltyRange");
    el.energyValue = U.$("#energyValue");
    el.noveltyValue = U.$("#noveltyValue");
    el.waveSummary = U.$("#waveSummary");


  }

  /* ------------------------------------------------------------
     Общие рендеры
     ------------------------------------------------------------ */

  function currentTrack() {
    return UM.wave.currentTrack();
  }

  function glyphFor(track) {
    var first = Array.from(String(track.title || "?")).filter(function (ch) {
      return ch.trim();
    })[0];
    return U.esc((first || "?").toUpperCase());
  }

  var COVER_CONCURRENCY = 5;
  var coverLoaded = Object.create(null);
  var coverFailed = Object.create(null);
  var coverLoading = Object.create(null);
  var coverCallbacks = Object.create(null);
  var coverResolved = Object.create(null);
  var coverQueue = [];
  var coverQueued = Object.create(null);
  var coverActive = 0;
  var coverObserver = null;
  var coverObserved = new Set();

  function updateCoverImages(url) {
    var src = coverResolved[url] || url;
    U.$$('img.cover-img[data-cover-src]').forEach(function (img) {
      if (img.getAttribute("data-cover-src") !== url) return;
      img.hidden = false;
      img.src = src;
    });
  }

  function finishCover(url, ok) {
    coverLoading[url] = false;
    coverActive = Math.max(0, coverActive - 1);
    var callbacks = coverCallbacks[url] || [];
    delete coverCallbacks[url];
    if (ok) {
      coverLoaded[url] = true;
      updateCoverImages(url);
    } else {
      coverFailed[url] = true;
    }
    callbacks.forEach(function (fn) {
      fn(ok);
    });
    pumpCoverQueue();
  }

  function loadCover(url, attempt) {
    var requestUrl = url;
    if (attempt) {
      requestUrl += (url.indexOf("?") === -1 ? "?" : "&") + "uncut_retry=1";
    }
    var image = new Image();
    image.referrerPolicy = "no-referrer";
    try {
      image.fetchPriority = "low";
    } catch (err) {
      /* noop */
    }
    image.onload = function () {
      if (attempt) coverResolved[url] = requestUrl;
      finishCover(url, true);
    };
    image.onerror = function () {
      if (!attempt) {
        loadCover(url, 1);
        return;
      }
      finishCover(url, false);
    };
    image.src = requestUrl;
  }

  function pumpCoverQueue() {
    while (coverActive < COVER_CONCURRENCY && coverQueue.length) {
      var url = coverQueue.shift();
      coverQueued[url] = false;
      if (coverLoaded[url] || coverFailed[url] || coverLoading[url]) continue;
      coverLoading[url] = true;
      coverActive++;
      loadCover(url, 0);
    }
  }

  function preloadCover(url, callback, priority) {
    if (!url) return;
    if (coverLoaded[url]) {
      if (callback) callback(true);
      return;
    }
    if (coverFailed[url]) {
      if (callback) callback(false);
      return;
    }
    if (callback) (coverCallbacks[url] = coverCallbacks[url] || []).push(callback);
    if (coverLoading[url] || coverQueued[url]) return;
    coverQueued[url] = true;
    if (priority) coverQueue.unshift(url);
    else coverQueue.push(url);
    pumpCoverQueue();
  }

  function coverImage(track) {
    var real = track && track.image ? track.image : "";
    var fallback = track ? generatedCover(track) : "";
    var src = real || fallback;
    return (
      '<img class="cover-img" src="' +
      U.esc(src) +
      '" data-cover-id="' +
      U.esc(track ? track.id : "") +
      '" data-cover-src="' +
      U.esc(real) +
      '" data-fallback="' +
      U.esc(fallback) +
      '" alt="" decoding="async" referrerpolicy="no-referrer">'
    );
  }

  function refreshCoverImages() {
    U.$$("img.cover-img[data-cover-id]").forEach(function (img) {
      var track = UM.catalog.get(img.getAttribute("data-cover-id"));
      if (!track || !track.image) return;
      if (img.getAttribute("data-cover-src") === track.image) return;
      var fallback = generatedCover(track);
      img.setAttribute("data-cover-src", track.image);
      img.setAttribute("data-fallback", fallback);
      img.hidden = false;
      img.src = track.image || fallback;
    });
    hydrateCovers();
  }

  function requestCoverBackfill(tracks) {
    if (!UM.soundcloud || !UM.soundcloud.backfill || !tracks) return;
    var ids = [];
    tracks.forEach(function (track) {
      if (track && track.source === "soundcloud" && !track.image) {
        ids.push(track.id);
      }
    });
    if (ids.length) UM.soundcloud.backfill(ids.slice(0, 40));
  }

  function hydrateCovers() {
    return;
    var images = U.$$("img.cover-img[data-cover-src]");
    if (!("IntersectionObserver" in window)) {
      images.forEach(function (img) {
        var real = img.getAttribute("data-cover-src");
        if (!real) return;
        if (coverLoaded[real]) {
          img.hidden = false;
          img.src = coverResolved[real] || real;
          return;
        }
        preloadCover(real);
      });
      return;
    }

    if (!coverObserver) {
      coverObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            var real = entry.target.getAttribute("data-cover-src");
            if (real) preloadCover(real);
            coverObserver.unobserve(entry.target);
            coverObserved.delete(entry.target);
          });
        },
        { rootMargin: "280px 0px" }
      );
    }

    coverObserved.forEach(function (node) {
      if (node.isConnected) return;
      coverObserver.unobserve(node);
      coverObserved.delete(node);
    });

    images.forEach(function (img) {
      var real = img.getAttribute("data-cover-src");
      if (!real) return;
      if (coverLoaded[real]) {
        var ready = coverResolved[real] || real;
        if (img.getAttribute("src") !== ready) {
          img.hidden = false;
          img.src = ready;
        }
        return;
      }
      if (coverFailed[real] || coverObserved.has(img)) return;
      coverObserved.add(img);
      coverObserver.observe(img);
    });
  }

  function setCoverImage(img, track) {
    if (!img) return;
    var fallback = track ? generatedCover(track) : "";
    var real = track && track.image ? track.image : "";
    var initial = real || fallback;

    img.setAttribute("referrerpolicy", "no-referrer");
    img.setAttribute("data-fallback", fallback);
    img.setAttribute("data-cover-id", track ? track.id : "");
    img.setAttribute("data-cover-src", real);
    img.onerror = function () {
      if (fallback && img.getAttribute("src") !== fallback) {
        img.hidden = false;
        img.src = fallback;
      } else {
        img.hidden = true;
      }
    };

    if (initial) {
      if (img.getAttribute("src") !== initial) img.src = initial;
      img.hidden = false;
    } else {
      img.hidden = true;
      img.removeAttribute("src");
    }

    if (track && track.source === "soundcloud" && !real && UM.soundcloud && UM.soundcloud.backfill) {
      UM.soundcloud.backfill([track.id]);
    }
  }

  var generatedCovers = {};
  var generatedCoverCount = 0;

  function generatedCover(track) {
    if (!track) return "";
    var key = String(track.id || track.title || "cover");
    if (generatedCovers[key]) return generatedCovers[key];

    var palettes = [
      ["#332015", "#94633a", "#f4e9d8"],
      ["#17221d", "#4f7160", "#e8f0e5"],
      ["#241626", "#795178", "#f4e4f2"],
      ["#241c12", "#8d7541", "#fff1d2"],
      ["#1b1b21", "#596273", "#eef1f8"],
      ["#291612", "#934b42", "#ffe7df"]
    ];
    var hash = parseInt(U.hash(key), 36) || 0;
    var palette = palettes[hash % palettes.length];
    var title = String(track.title || "UNCUT");
    var artist = String(track.artist || "Unknown");
    var letters = Array.from(title.replace(/\s+/g, ""))
      .slice(0, 2)
      .join("")
      .toUpperCase() || "U";
    var mark = U.esc(letters);
    var sub = U.esc(artist.slice(0, 28));
    var small = U.esc(title.slice(0, 30));

    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop stop-color="' + palette[0] + '"/><stop offset="1" stop-color="' + palette[1] + '"/>' +
      "</linearGradient></defs>" +
      '<rect width="600" height="600" fill="url(#g)"/>' +
      '<circle cx="300" cy="300" r="238" fill="none" stroke="' + palette[2] + '" stroke-opacity=".12" stroke-width="2"/>' +
      '<circle cx="300" cy="300" r="190" fill="none" stroke="' + palette[2] + '" stroke-opacity=".09" stroke-width="2"/>' +
      '<circle cx="300" cy="300" r="142" fill="none" stroke="' + palette[2] + '" stroke-opacity=".07" stroke-width="2"/>' +
      '<text x="300" y="330" text-anchor="middle" font-family="Georgia,serif" font-size="150" font-weight="600" fill="' + palette[2] + '" fill-opacity=".9">' + mark + "</text>" +
      '<text x="300" y="492" text-anchor="middle" font-family="Arial,sans-serif" font-size="25" letter-spacing="2" fill="' + palette[2] + '" fill-opacity=".7">' + small + "</text>" +
      '<text x="300" y="530" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" letter-spacing="1" fill="' + palette[2] + '" fill-opacity=".45">' + sub + "</text>" +
      "</svg>";

    var url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    generatedCovers[key] = url;
    generatedCoverCount++;
    if (generatedCoverCount > 500) {
      generatedCovers = {};
      generatedCoverCount = 0;
    }
    return url;
  }

  function plural(n, one, few, many) {
    var mod10 = n % 10;
    var mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
  }

  function renderAll() {
    renderWave();
    renderSearch();
    renderLibrary();
    renderMini();
    renderSheetData();
    syncProfileUI();
    updatePlaybackIcons(UM.player.playing());
    markCurrentRows();
    hydrateCovers();
  }

  // При смене трека не перестраиваем поиск и библиотеку целиком:
  // иначе список прыгает под пальцем и можно случайно включить соседний трек.
  function renderPlaybackState() {
    renderWave();
    renderMini();
    renderSheetData();
    syncProfileUI();
    updatePlaybackIcons(UM.player.playing());
    markCurrentRows();
    hydrateCovers();
  }

  function markCurrentRows() {
    U.$$(".track-row[data-id]").forEach(function (row) {
      row.classList.toggle("is-current", row.dataset.id === state.currentId);
    });
  }

  function renderWave() {
    var track = currentTrack();
    var item = UM.wave.current();
    var params = UM.wave.paramSummary();

    var queueKind = UM.wave.queueKind === "artist" ? "артист" : "плейлист";
    el.waveParams.textContent =
      UM.wave.mode === "playlist"
        ? queueKind + " · " + (UM.wave.index + 1) + "/" + UM.wave.queue.length
        : "темп " + params.energy + "% · новизна " + params.novelty + "%";

    if (!track) {
      var loadingCatalog = !!(UM.jamendo && UM.jamendo.loading);
      el.waveTitle.textContent = loadingCatalog ? "Загружаю каталог…" : "Нет треков";
      el.waveArtist.textContent = loadingCatalog
        ? "Jamendo · тысячи треков"
        : "Добавьте музыку в библиотеке";
      el.waveReason.textContent = loadingCatalog
        ? "Первые треки появятся через несколько секунд"
        : "Импортируйте файлы или добавьте ссылку на аудио";
      el.waveGlyph.textContent = "?";
      el.waveCover.dataset.cover = "0";
      setCoverImage(el.waveCoverImg, null);
      if (el.waveAura) el.waveAura.style.backgroundImage = "none";
      if (el.appAura) el.appAura.style.backgroundImage = "none";
      el.nextTitle.textContent = loadingCatalog ? "Загружаю…" : "—";
      el.nextArtist.textContent = "—";
      el.nextGlyph.textContent = "?";
      setCoverImage(el.nextCoverImg, null);
      document.title = "UNCUT — моя волна";
      return;
    }

    el.waveCover.dataset.cover = String(track.cover);
    el.waveGlyph.textContent = glyphFor(track);
    setCoverImage(el.waveCoverImg, track);
    if (el.waveAura) {
      el.waveAura.style.backgroundImage = track.image
        ? 'url("' + track.image.replace(/"/g, "%22") + '")'
        : "none";
    }
    if (el.appAura) {
      var auraImage = String(track.image || "");
      if (window.UncutAndroid && auraImage.indexOf("/api/") === 0) {
        auraImage = "https://uncutmusic.vercel.app" + auraImage;
      }
      el.appAura.style.backgroundImage = auraImage
        ? 'url("' + auraImage.replace(/"/g, "%22") + '")'
        : "none";
      var auraSeed = 0;
      var auraKey = String(track.id || track.title || "");
      for (var auraIndex = 0; auraIndex < auraKey.length; auraIndex++) {
        auraSeed = (auraSeed * 31 + auraKey.charCodeAt(auraIndex)) >>> 0;
      }
      document.documentElement.style.setProperty("--track-hue", String(auraSeed % 360));
      el.appAura.style.setProperty("--aura-hue", ((auraSeed % 70) - 35) + "deg");
      el.appAura.style.setProperty("--aura-opacity", String(0.15 + (Number(track.energy) || 0.5) * 0.18));
      document.body.classList.add("track-change");
      clearTimeout(window.__uncutAuraTimer);
      window.__uncutAuraTimer = setTimeout(function () {
        document.body.classList.remove("track-change");
      }, 650);
    }
    el.waveTitle.textContent = track.title;
    el.waveArtist.textContent = track.artist;
    el.waveReason.textContent =
      UM.wave.mode === "playlist"
        ? (UM.wave.queueKind === "artist" ? "Треки артиста «" : "Из плейлиста «") +
          (UM.wave.playlistLabel || "Плейлист") +
          "»"
        : UM.wave.reasonText(item);

    var nextItem = UM.wave.upcoming(1)[0];
    var nextTrack = nextItem ? UM.catalog.get(nextItem.id) : null;
    if (nextTrack) {
      el.nextCover.dataset.cover = String(nextTrack.cover);
      el.nextGlyph.textContent = glyphFor(nextTrack);
      setCoverImage(el.nextCoverImg, nextTrack);
      el.nextTitle.textContent = nextTrack.title;
      el.nextArtist.textContent = nextTrack.artist;
    } else {
      el.nextGlyph.textContent = "…";
      setCoverImage(el.nextCoverImg, null);
      el.nextTitle.textContent = "Волна продолжится";
      el.nextArtist.textContent = "Нажмите «далее»";
    }

    document.title = "UNCUT — " + track.title;
  }

  function renderVolumeNow() {
    if (!el.volumeCover) return;
    refreshSystemMixer();
    var track = currentTrack();
    if (!track) {
      el.volumeTitle.textContent = "Моя волна";
      el.volumeArtist.textContent = "нет треков";
      el.volumeGlyph.textContent = "U";
      el.volumeCover.dataset.cover = "0";
      setCoverImage(el.volumeCoverImg, null);
      return;
    }
    el.volumeCover.dataset.cover = String(track.cover);
    el.volumeGlyph.textContent = glyphFor(track);
    setCoverImage(el.volumeCoverImg, track);
    el.volumeTitle.textContent = track.title;
    el.volumeArtist.textContent = track.artist;
  }

  function renderMini() {
    var track = currentTrack();
    if (!track) {
      var loadingMini = !!(UM.jamendo && UM.jamendo.loading);
      el.miniTitle.textContent = loadingMini ? "Загружаю каталог…" : "Моя волна";
      el.miniArtist.textContent = loadingMini ? "Jamendo" : "нет треков";
      el.miniGlyph.textContent = "U";
      el.miniCover.dataset.cover = "0";
      setCoverImage(el.miniCoverImg, null);
      return;
    }
    el.miniCover.dataset.cover = String(track.cover);
    el.miniGlyph.textContent = glyphFor(track);
    setCoverImage(el.miniCoverImg, track);
    el.miniTitle.textContent = track.title;
    el.miniArtist.textContent = track.artist;
  }

  function syncVolumeUI() {
    if (!UM.player || !UM.player.volumeState) return;
    var volume = UM.player.volumeState();
    var percent = Math.round((Number(volume.volume) || 0) * 100);

    if (el.volFill) el.volFill.style.height = percent + "%";
    if (el.volThumb) el.volThumb.style.bottom = percent + "%";
    if (el.volTrack) {
      el.volTrack.setAttribute("aria-valuenow", String(percent));
      el.volTrack.setAttribute(
        "aria-valuetext",
        volume.muted ? "звук выключен" : percent + "%"
      );
      el.volTrack.classList.toggle(
        "is-muted",
        volume.muted || percent === 0
      );
    }

    var text = volume.muted ? "выкл" : percent + "%";
    if (el.volumeValue) el.volumeValue.textContent = text;

    var icon = volume.muted || percent === 0 ? "#i-volume-off" : "#i-volume";
    if (el.muteIcon) el.muteIcon.setAttribute("href", icon);
    if (el.tabVolumeIcon) el.tabVolumeIcon.setAttribute("href", icon);
    if (el.muteBtn) {
      el.muteBtn.classList.toggle("is-muted", volume.muted || percent === 0);
      el.muteBtn.setAttribute("aria-pressed", String(volume.muted));
      el.muteBtn.setAttribute(
        "aria-label",
        volume.muted ? "Включить звук" : "Выключить звук"
      );
    }

    if (el.nowVolume) {
      setRange(el.nowVolume, volume.muted ? 0 : (Number(volume.volume) || 0));
      el.nowVolume.setAttribute("aria-valuetext", volume.muted ? "звук выключен" : percent + "%");
      if (el.nowVolumeValue) el.nowVolumeValue.textContent = volume.muted ? "выкл" : percent + "%";
      if (el.nowVolumeIcon) el.nowVolumeIcon.setAttribute("href", icon);
      if (el.nowVolumeMute) {
        el.nowVolumeMute.classList.toggle("is-muted", volume.muted || percent === 0);
        el.nowVolumeMute.setAttribute("aria-pressed", String(volume.muted));
      }
    }

    var volLevel = volume.muted ? 0 : (Number(volume.volume) || 0);
    var nowSheet = document.getElementById("nowSheet");
    if (nowSheet) nowSheet.style.setProperty("--vol", volLevel);
    document.documentElement.style.setProperty("--vol", volLevel);
  }

  var volumeFrame = 0;
  var volumePointerY = 0;

  function setVolumeFromPointer(clientY) {
    volumePointerY = clientY;
    if (volumeFrame) return;
    volumeFrame = requestAnimationFrame(function () {
      volumeFrame = 0;
      if (!el.volTrack) return;
      var rect = el.volTrack.getBoundingClientRect();
      if (!rect.height) return;
      var ratio = 1 - (volumePointerY - rect.top) / rect.height;
      UM.player.setVolume(U.clamp(ratio, 0, 1));
    });
  }

  function renderSheetData() {
    var track = currentTrack();
    var item = UM.wave.current();

    if (!track) {
      var loadingSheet = !!(UM.jamendo && UM.jamendo.loading);
      el.nowTitle.textContent = loadingSheet ? "Загружаю каталог…" : "Нет треков";
      el.nowArtist.textContent = loadingSheet ? "Jamendo" : "Библиотека пуста";
      el.nowAlbum.textContent = "";
      if (el.nowSource) el.nowSource.hidden = true;
      el.nowGlyph.textContent = "?";
      setCoverImage(el.nowCoverImg, null);
      if (el.nowBackdrop) el.nowBackdrop.style.backgroundImage = "none";
      el.whyText.textContent = loadingSheet
        ? "Загружаю несколько тысяч треков Creative Commons. Это займёт до 30 секунд."
        : "Добавьте музыку в разделе «Библиотека → Импорт».";
      el.queueList.innerHTML = '<p class="empty-note">Очередь пуста.</p>';
      return;
    }

    el.nowCover.dataset.cover = String(track.cover);
    el.nowGlyph.textContent = glyphFor(track);
    setCoverImage(el.nowCoverImg, track);
    if (el.nowBackdrop && state.openSheet === "nowSheet") {
      el.nowBackdrop.style.backgroundImage = track.image
        ? 'url("' + track.image.replace(/"/g, "%22") + '")'
        : "none";
    }
    el.nowTitle.textContent = track.title;
    el.nowArtist.textContent = track.artist;

    var meta = [];
    if (track.album && track.source !== "soundcloud") meta.push(track.album);
    if (track.year) meta.push(String(track.year));
    var displayGenres = track.genres.filter(function (genre) {
      return genre !== "soundcloud";
    });
    if (displayGenres.length) meta.push(displayGenres.join(", "));
    if (track.bpm) meta.push(track.bpm + " BPM");
    if (track.source === "jamendo") meta.push("Jamendo");
    if (track.source === "audius") meta.push("Audius");
    if (track.source === "archive") meta.push("Archive");
    el.nowAlbum.textContent = meta.join(" · ");

    if (el.nowSource) {
      var hasSource =
        (track.source === "jamendo" || track.source === "audius" || track.source === "archive") &&
        !!track.shareUrl;
      el.nowSource.hidden = !hasSource;
      if (hasSource) {
        el.nowSource.textContent =
          track.source === "audius"
            ? "Открыть на Audius ↗"
            : track.source === "archive"
              ? "Открыть на Archive.org ↗"
              : "Открыть на Jamendo ↗";
      }
    }

    var why = [UM.wave.reasonText(item)];
    if (displayGenres.length) why.push("жанры: " + displayGenres.join(", "));
    if (track.moods.length) why.push("настроение: " + track.moods.join(", "));
    why.push("энергия " + Math.round(track.energy * 100) + "%");
    if (track.source === "jamendo") why.push("источник: Jamendo, Creative Commons");
    if (track.source === "audius") why.push("источник: Audius");
    if (track.source === "archive") why.push("источник: Internet Archive");
    el.whyText.textContent = why.join(" · ") + ".";

    renderQueue();
  }

  function renderQueue() {
    var items = UM.wave.upcoming(5);
    if (!items.length) {
      el.queueList.innerHTML = '<p class="empty-note">Дальше — новая порция волны.</p>';
      hydrateCovers();
      return;
    }

    el.queueList.innerHTML = items
      .map(function (item, index) {
        var track = UM.catalog.get(item.id);
        if (!track) return "";
        return (
          '<button class="queue-row" type="button" data-action="play-queue" data-id="' +
          U.esc(track.id) +
          '">' +
          '<span class="queue-index">' + String(index + 1).padStart(2, "0") + "</span>" +
          '<span class="cover cover-xs queue-cover" data-cover="' + track.cover + '">' +
          coverImage(track) +
          '<span class="cover-glyph">' + glyphFor(track) + "</span>" +
          "</span>" +
          '<span class="queue-meta"><strong>' + U.esc(track.title) + "</strong><span>" + U.esc(track.artist) + "</span></span>" +
          '<svg class="icon"><use href="#i-play"/></svg>' +
          "</button>"
        );
      })
      .join("");
    hydrateCovers();
  }

  function renderArtistChips() {
    if (!el.artistChips || !UM.official) return;
    el.artistChips.innerHTML = UM.official.artists
      .map(function (artist) {
        return (
          '<button class="chip artist-chip" type="button" data-action="artist-chip" data-id="' +
          U.esc(artist.id) +
          '">' +
          U.esc(artist.name) +
          "</button>"
        );
      })
      .join("");
  }

  function randomTracks(limit) {
    var all = UM.catalog.all();
    if (!all.length) return [];
    var count = Math.min(Math.max(Number(limit) || 80, 1), all.length);
    var indices = new Array(all.length);
    for (var i = 0; i < all.length; i++) indices[i] = i;
    for (var j = 0; j < count; j++) {
      var k = j + Math.floor(Math.random() * (all.length - j));
      var tmp = indices[j];
      indices[j] = indices[k];
      indices[k] = tmp;
    }
    return indices.slice(0, count).map(function (index) {
      return all[index];
    });
  }

  function renderSearch() {
    var available = UM.catalog.genres();
    if (state.genre !== "all" && available.indexOf(state.genre) === -1) {
      state.genre = "all";
    }

    el.genreChips.innerHTML =
      '<button class="chip' + (state.genre === "all" ? " is-active" : "") + '" type="button" data-action="genre" data-genre="all">Все</button>' +
      available
        .slice(0, 12)
        .map(function (genre) {
          return (
            '<button class="chip' + (state.genre === genre ? " is-active" : "") + '" type="button" data-action="genre" data-genre="' +
            U.esc(genre) +
            '">' +
            U.esc(U.capitalize(genre)) +
            "</button>"
          );
        })
        .join("");

    var randomMode = !state.query.trim() && state.genre === "all";
    var total = UM.catalog.count();
    var shown;

    if (randomMode) {
      if (!state.randomSearchItems || !state.randomSearchItems.length) {
        state.randomSearchItems = randomTracks(80);
      }
      shown = state.randomSearchItems;
      el.searchLabel.textContent = "случайные треки · " + total + " · показано " + shown.length;
    } else {
      // С тысячами треков нет смысла сортировать и рисовать всё сразу:
      // по умолчанию показываем начало каталога, при поиске — до 80 совпадений.
      var results;
      if (!state.query.trim() && state.genre === "all") {
        results = UM.catalog.all().slice();
      } else {
        results = UM.catalog.search(state.query, state.genre);
      }

      total = results.length;
      shown = results.slice(0, 80);

      if (state.query.trim()) {
        el.searchLabel.textContent = "найдено: " + total;
      } else if (state.genre !== "all") {
        el.searchLabel.textContent = U.capitalize(state.genre) + " · " + total;
      } else {
        el.searchLabel.textContent = "все треки · " + total;
      }
      if (total > shown.length) {
        el.searchLabel.textContent += " · показано " + shown.length;
      }
    }

    if (state.archiveLoading) {
      el.searchLabel.textContent += " · архив загружается…";
    }

    el.searchResults.innerHTML = shown
      .map(function (track) {
        return trackRow(track);
      })
      .join("");

    el.searchEmpty.hidden = total > 0;
    el.searchResults.hidden = total === 0;
    hydrateCovers();
    requestCoverBackfill(shown);
  }

  function initialsFor(name) {
    return String(name || "")
      .split(/\s+/)
      .slice(0, 2)
      .map(function (word) {
        return Array.from(word)[0] || "";
      })
      .join("")
      .toUpperCase() || "?";
  }

  function themeById(id) {
    return (
      THEMES.find(function (theme) {
        return theme.id === id;
      }) || THEMES[0]
    );
  }

  function applyTheme(id, silent) {
    var theme = themeById(id);
    if (theme.premium && !(UM.premium && UM.premium.active())) theme = themeById("vinyl");
    document.documentElement.setAttribute("data-theme", theme.id);
    document.documentElement.style.colorScheme = theme.id === "light" ? "light" : "dark";
    // Тяжёлые BMP-текстуры (6,75 МБ каждая) грузили память и роняли WebView.
    // Оставляем лёгкие CSS-градиенты и зерно.
    document.documentElement.style.setProperty("--theme-texture", "none");

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme.meta);
    var scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute("content", theme.id === "light" ? "light" : "dark");

    try {
      localStorage.setItem(THEME_GLOBAL_KEY, theme.id);
    } catch (err) {
      /* noop */
    }
    try {
      UM.store.set(THEME_KEY, theme.id);
    } catch (err) {
      /* noop */
    }

    var wa = UM.tg.app();
    if (wa) {
      try {
        if (wa.setHeaderColor) wa.setHeaderColor(theme.meta);
        if (wa.setBackgroundColor) wa.setBackgroundColor(theme.meta);
      } catch (err) {
        /* старые клиенты */
      }
    }

    if (!silent) {
      document.documentElement.classList.add("theme-switching");
      setTimeout(function () {
        document.documentElement.classList.remove("theme-switching");
      }, 320);
    }
  }

  function loadTheme() {
    var saved = "";
    try {
      saved = localStorage.getItem(THEME_GLOBAL_KEY) || "";
    } catch (err) {
      /* noop */
    }

    if (!saved) {
      saved = UM.store.get(THEME_KEY, "");
    }

    if (!saved) {
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var name = localStorage.key(i) || "";
          if (name.indexOf(":themeV1") === -1) continue;
          var value = JSON.parse(localStorage.getItem(name));
          if (value) {
            saved = value;
            break;
          }
        }
      } catch (err) {
        /* noop */
      }
    }

    applyTheme(saved || "vinyl", true);
  }

  function renderThemeChoices() {
    if (!el.themeGrid) return;
    var current = document.documentElement.getAttribute("data-theme") || "vinyl";
    el.themeGrid.innerHTML = THEMES.map(function (theme) {
      var active = theme.id === current;
      var locked = theme.premium && !(UM.premium && UM.premium.active());
      var desc = theme.desc + (theme.premium ? (locked ? " · premium" : " · premium ✓") : "");
      return (
        '<button class="theme-choice' +
        (active ? " is-active" : "") +
        (locked ? " is-locked" : "") +
        '" type="button" data-action="theme" data-theme="' +
        theme.id +
        '" aria-pressed="' +
        active +
        '">' +
        '<span class="theme-swatch">' +
        theme.colors
          .map(function (color) {
            return '<i style="background:' + color + '"></i>';
          })
          .join("") +
        "</span>" +
        '<span class="theme-choice-copy"><strong>' +
        U.esc(theme.name) +
        "</strong><small>" +
        U.esc(desc) +
        "</small></span>" +
        "</button>"
      );
    }).join("");
  }

  function currentAvatarUrl() {
    var custom = String(UM.store.get(PROFILE_AVATAR_KEY, "") || "");
    return custom || telegramAvatarUrl();
  }

  function vkLoginFromHash() {
    if (!location.hash || location.hash.indexOf("access_token=") === -1) return;
    var params = {};
    location.hash.replace(/^#/, "").split("&").forEach(function (part) {
      var p = part.split("=");
      params[p[0]] = decodeURIComponent(p[1] || "");
    });
    var token = params.access_token;
    if (!token) return;
    history.replaceState(null, "", location.pathname + location.search);
    fetch("https://api.vk.com/method/users.get?fields=photo_200&access_token=" + encodeURIComponent(token) + "&v=5.131")
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var user = data && data.response && data.response[0];
        if (!user) return;
        var name = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
        if (name) {
          UM.store.set(PROFILE_NAME_KEY, name);
          if (el.profileNameInput) el.profileNameInput.value = name;
        }
        if (user.photo_200) UM.store.set(PROFILE_AVATAR_KEY, user.photo_200);
        renderProfile(null);
        renderProfileButton();
        UM.toast("Вошёл через VK");
      })
      .catch(function () {});
  }



  var lastClipboardProfile = "";

  function applyTelegramProfile(name, username) {
    name = String(name || "").trim();
    username = String(username || "").replace(/^@/, "").trim();
    if (name) UM.store.set(PROFILE_NAME_KEY, name);
    if (username) {
      UM.store.set(PROFILE_AVATAR_KEY, "https://t.me/i/userpic/320/" + encodeURIComponent(username) + ".jpg");
    }
    if (el.profileNameInput) el.profileNameInput.value = currentProfileName();
    renderProfileButton();
    if (state.openSheet === "profileSheet") renderProfile(null);
    UM.toast("Профиль Telegram обновлён");
  }

  function applyClipboardProfile() {
    try {
      if (!window.UncutAndroid || !window.UncutAndroid.readClipboard) return false;
      var raw = String(window.UncutAndroid.readClipboard() || "").trim();
      if (raw.indexOf("UNCUT|") !== 0 || raw === lastClipboardProfile) return false;
      var parts = raw.split("|");
      if (parts.length < 3) return false;
      lastClipboardProfile = raw;
      applyTelegramProfile(parts[1], parts[2]);
      return true;
    } catch (err) {
      return false;
    }
  }

  function telegramUser() {
    var tg = UM.tg.app();
    return tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  }

  function migrateTelegramProfile() {
    if (isTelegramLinked()) return;
    // До 2.8.9 профиль подтягивался сам. Убираем только авто-данные,
    // чтобы имя и аватар снова подключались лишь по кнопке.
    var autoName = String(UM.store.get(PROFILE_TG_NAME_KEY, "") || "").trim();
    var name = String(UM.store.get(PROFILE_NAME_KEY, "") || "").trim();
    if (autoName && name && name === autoName) {
      UM.store.remove(PROFILE_NAME_KEY);
      UM.store.remove(PROFILE_TG_NAME_KEY);
    }
    var autoAvatar = String(UM.store.get(PROFILE_TG_AVATAR_KEY, "") || "").trim();
    var avatar = String(UM.store.get(PROFILE_AVATAR_KEY, "") || "").trim();
    if (autoAvatar && avatar && avatar === autoAvatar) {
      UM.store.remove(PROFILE_AVATAR_KEY);
      UM.store.remove(PROFILE_TG_AVATAR_KEY);
    }
  }

  function isTelegramLinked() {
    return UM.store.get(PROFILE_TG_LINKED_KEY, false) === true;
  }

  function refreshTelegramProfile(forceAvatar) {
    if (!isTelegramLinked()) return false;
    var user = telegramUser();
    if (!user) return false;
    var name = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
    var photo = telegramAvatarUrl();
    var storedName = String(UM.store.get(PROFILE_NAME_KEY, "") || "").trim();
    var storedAvatar = String(UM.store.get(PROFILE_AVATAR_KEY, "") || "").trim();
    var autoName = String(UM.store.get(PROFILE_TG_NAME_KEY, "") || "").trim();
    var autoAvatar = String(UM.store.get(PROFILE_TG_AVATAR_KEY, "") || "").trim();
    var changed = false;

    if (name && (!storedName || storedName === autoName || storedName === "Слушатель") && name !== storedName) {
      UM.store.set(PROFILE_NAME_KEY, name);
      UM.store.set(PROFILE_TG_NAME_KEY, name);
      changed = true;
    }
    if (photo && (forceAvatar === true || !storedAvatar || storedAvatar === autoAvatar) && photo !== storedAvatar) {
      UM.store.set(PROFILE_AVATAR_KEY, photo);
      UM.store.set(PROFILE_TG_AVATAR_KEY, photo);
      changed = true;
    }
    if (changed) {
      if (el.profileNameInput) el.profileNameInput.value = currentProfileName();
      renderProfileButton();
      if (state.openSheet === "profileSheet") renderProfile(null);
      UM.toast("Профиль Telegram обновлён");
    }

    // Даже если ссылка на аватар не изменилась, Telegram мог обновить картинку.
    var bust = telegramAvatarUrl(true);
    if (bust) {
      if (el.profileBtnAvatar) setAvatarImage(el.profileBtnAvatar, el.profileBtnInitials, bust, currentProfileName());
      if (state.openSheet === "profileSheet" && !sharedProfile && el.profileAvatarImg) {
        setAvatarImage(el.profileAvatarImg, el.profileAvatarInitials, bust, currentProfileName());
      }
    }
    return changed;
  }

  function linkTelegramProfile() {
    var user = telegramUser();
    if (!user) {
      UM.toast("Открой UNCUT через Telegram и нажми кнопку ещё раз", "error");
      return false;
    }
    UM.store.set(PROFILE_TG_LINKED_KEY, true);
    avatarCache.failed = false;
    var name = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
    var photo = telegramAvatarUrl();
    if (name) {
      UM.store.set(PROFILE_NAME_KEY, name);
      UM.store.set(PROFILE_TG_NAME_KEY, name);
    }
    if (photo) {
      UM.store.set(PROFILE_AVATAR_KEY, photo);
      UM.store.set(PROFILE_TG_AVATAR_KEY, photo);
    }
    if (el.profileNameInput) el.profileNameInput.value = currentProfileName();
    renderProfileButton();
    if (state.openSheet === "profileSheet") renderProfile(null);
    UM.toast("Telegram подключён");
    return true;
  }

  var bootStartedAt = Date.now();

  function animateTrackSwitch() {
    var nodes = document.querySelectorAll(".wave-stage, .now-body, .mini-body");
    for (var i = 0; i < nodes.length; i++) {
      (function (node) {
        node.classList.remove("track-switch");
        void node.offsetWidth;
        node.classList.add("track-switch");
        clearTimeout(node._trackSwitchTimer);
        node._trackSwitchTimer = setTimeout(function () {
          node.classList.remove("track-switch");
        }, 620);
      })(nodes[i]);
    }
  }

  function hideBootSplash() {
    var splash = document.getElementById("bootSplash");
    if (!splash || splash.classList.contains("is-hidden")) return;
    var wait = Math.max(0, 450 - (Date.now() - bootStartedAt));
    setTimeout(function () {
      splash.classList.add("is-hidden");
      setTimeout(function () {
        if (splash.parentNode) splash.parentNode.removeChild(splash);
      }, 420);
    }, wait);
  }

  function telegramAvatarUrl(bust) {
    if (!isTelegramLinked()) return "";
    var user = UM.tg.user();
    var url = "";
    if (user && user.username) {
      // Ник в TG не меняется, а картинка по этому URL всегда актуальная.
      url = "https://t.me/i/userpic/320/" + encodeURIComponent(user.username) + ".jpg";
    } else if (user && user.photo_url) {
      url = String(user.photo_url);
    } else {
      url = avatarCache.url || "";
    }
    if (url && bust && /^https?:\/\//i.test(url)) {
      url += (url.indexOf("?") >= 0 ? "&" : "?") + "v=" + Date.now();
    }
    return url;
  }

  function loadTelegramAvatar() {
    if (!isTelegramLinked()) return;
    if (avatarCache.url || avatarCache.loading || avatarCache.failed) return;

    var user = UM.tg.user();
    var wa = UM.tg.app();
    if (!user || !user.id || !wa || !wa.initData) return;
    if (user.photo_url || user.username) return;

    avatarCache.loading = true;
    fetch("/api/avatar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: wa.initData })
    })
      .then(function (res) {
        if (!res.ok || res.status === 204) throw new Error("avatar unavailable");
        return res.blob();
      })
      .then(function (blob) {
        if (!blob || !blob.size) throw new Error("empty avatar");
        avatarCache.url = URL.createObjectURL(blob);
        avatarCache.loading = false;
        renderProfileButton();
        if (state.openSheet === "profileSheet" && !sharedProfile) renderProfile(null);
      })
      .catch(function () {
        avatarCache.loading = false;
        avatarCache.failed = true;
      });
  }

  function setAvatarImage(img, fallback, url, name) {
    if (fallback) {
      fallback.textContent = initialsFor(name);
      fallback.hidden = false;
    }
    if (!img) return;

    if (!url) {
      img.hidden = true;
      img.removeAttribute("src");
      return;
    }

    img.onload = function () {
      img.hidden = false;
      if (fallback) fallback.hidden = true;
    };
    img.onerror = function () {
      img.hidden = true;
      img.removeAttribute("src");
      if (fallback) fallback.hidden = false;
    };

    if (img.getAttribute("src") !== url) {
      img.src = url;
    } else if (img.complete && img.naturalWidth) {
      img.hidden = false;
      if (fallback) fallback.hidden = true;
    }
  }

  function openExternal(url) {
    if (!/^https:\/\//i.test(String(url || ""))) return;
    var wa = UM.tg.app();
    if (wa && wa.openLink) {
      wa.openLink(url);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function defaultProfileName() {
    if (!isTelegramLinked()) return "Слушатель";
    var user = UM.tg.user();
    return (user && (user.first_name || user.username)) || "Слушатель";
  }

  function currentProfileName() {
    var saved = String(UM.store.get(PROFILE_NAME_KEY, "") || "").trim();
    return saved || defaultProfileName();
  }

  function loadProfileSettings() {
    var saved = UM.store.get(PRIVACY_KEY, null);
    if (saved && typeof saved === "object") {
      Object.keys(privacy).forEach(function (key) {
        if (typeof saved[key] === "boolean") privacy[key] = saved[key];
      });
    }
  }

  function wrappedData() {
    var total = Number(UM.stats.total()) || 0;
    var artists = UM.stats.artists();
    var genres = UM.wave.topGenres ? UM.wave.topGenres(6) : [];
    var likes = UM.wave.likeCount ? UM.wave.likeCount() : 0;
    var trackList = UM.stats.tracks ? UM.stats.tracks() : [];
    var topTrack = trackList.length ? UM.catalog.get(trackList[0].id) : null;
    return {
      name: currentProfileName() || "Слушатель",
      avatar: currentAvatarUrl(),
      total: total,
      artists: artists,
      genres: genres,
      likes: likes,
      trackCount: UM.stats.trackCount ? UM.stats.trackCount() : trackList.length,
      topTrack: topTrack
    };
  }

  function renderWrappedSummary() {
    var d = wrappedData();
    if (el.wrappedCardTime) el.wrappedCardTime.textContent = d.total ? UM.stats.format(d.total) : "0 мин";
    if (el.wrappedCardGenre) el.wrappedCardGenre.textContent = d.genres[0] ? d.genres[0].name : "—";
    if (el.wrappedCardArtist) el.wrappedCardArtist.textContent = d.artists[0] ? d.artists[0].name : "—";
  }

  function renderWrapped() {
    var d = wrappedData();
    if (el.wrappedName) el.wrappedName.textContent = d.name;
    if (el.wrappedAvatar) setAvatarImage(el.wrappedAvatarImg, el.wrappedAvatarInitials, d.avatar, d.name);
    if (el.wrappedTime) el.wrappedTime.textContent = d.total ? UM.stats.format(d.total) : "0 мин";
    if (el.wrappedArtistsCount) el.wrappedArtistsCount.textContent = String(d.artists.length);
    if (el.wrappedLikes) el.wrappedLikes.textContent = String(d.likes);
    if (el.wrappedTracksCount) el.wrappedTracksCount.textContent = String(d.trackCount);
    if (el.wrappedGenre) el.wrappedGenre.textContent = d.genres[0] ? d.genres[0].name : "—";
    if (el.wrappedArtist) el.wrappedArtist.textContent = d.artists[0] ? d.artists[0].name : "—";
    if (el.wrappedTrack) el.wrappedTrack.textContent = d.topTrack ? d.topTrack.title + " — " + d.topTrack.artist : "—";
    if (el.wrappedPreview) {
      el.wrappedPreview.hidden = true;
      el.wrappedPreview.removeAttribute("src");
    }
  }

  function fitText(ctx, value, max) {
    var text = String(value || "");
    if (ctx.measureText(text).width <= max) return text;
    while (text.length > 3 && ctx.measureText(text + "…").width > max) text = text.slice(0, -1);
    return text + "…";
  }

  function generateWrappedCard(callback) {
    var d = wrappedData();
    var canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    var ctx = canvas.getContext("2d");
    if (!ctx) { callback(null); return; }

    var g = ctx.createLinearGradient(0, 0, 1080, 1350);
    g.addColorStop(0, "#20113f");
    g.addColorStop(.48, "#5a2871");
    g.addColorStop(1, "#10224a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1080, 1350);

    var glow = ctx.createRadialGradient(220, 180, 20, 220, 180, 460);
    glow.addColorStop(0, "rgba(255,110,160,.45)");
    glow.addColorStop(1, "rgba(255,110,160,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1080, 700);
    var glow2 = ctx.createRadialGradient(900, 980, 20, 900, 980, 520);
    glow2.addColorStop(0, "rgba(90,120,255,.4)");
    glow2.addColorStop(1, "rgba(90,120,255,0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 500, 1080, 850);

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 40px -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText("UNCUT", 80, 110);
    ctx.font = "500 28px -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.globalAlpha = .6;
    ctx.fillText("2026", 920, 110);
    ctx.globalAlpha = 1;

    ctx.font = "700 78px -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText("Твой год", 80, 270);
    ctx.fillText("в музыке", 80, 360);

    function body() {
      ctx.save();
      ctx.beginPath();
      ctx.arc(160, 540, 72, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "rgba(255,255,255,.16)";
      ctx.fillRect(88, 468, 144, 144);
      ctx.fillStyle = "rgba(255,255,255,.75)";
      ctx.font = "700 58px -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(initialsFor(d.name).slice(0, 2), 160, 560);
      ctx.restore();
      ctx.textAlign = "left";
      ctx.font = "600 42px -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText(fitText(ctx, d.name, 640), 270, 525);
      ctx.globalAlpha = .6;
      ctx.font = "400 26px -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText("слушатель UNCUT", 270, 570);
      ctx.globalAlpha = 1;

      var stats = [
        [UM.stats.format(d.total) || "0 мин", "прослушано"],
        [String(d.artists.length), "артистов"],
        [String(d.likes), "лайков"],
        [String(d.trackCount), "треков"]
      ];
      stats.forEach(function (item, index) {
        var x = 80 + (index % 2) * 500;
        var y = 720 + Math.floor(index / 2) * 180;
        ctx.fillStyle = "rgba(255,255,255,.09)";
        ctx.strokeStyle = "rgba(255,255,255,.14)";
        ctx.lineWidth = 2;
        roundRect(ctx, x, y, 440, 140, 28);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = "700 42px -apple-system, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText(fitText(ctx, item[0], 380), x + 28, y + 68);
        ctx.globalAlpha = .55;
        ctx.font = "500 22px -apple-system, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText(item[1].toUpperCase(), x + 28, y + 106);
        ctx.globalAlpha = 1;
      });

      var top = [
        ["ТОП-ЖАНР", d.genres[0] ? d.genres[0].name : "—"],
        ["ТОП-АРТИСТ", d.artists[0] ? d.artists[0].name : "—"],
        ["ЧАЩЕ ВСЕГО", d.topTrack ? d.topTrack.title : "—"]
      ];
      var y = 1100;
      top.forEach(function (row) {
        ctx.globalAlpha = .5;
        ctx.font = "500 20px -apple-system, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText(row[0], 80, y);
        ctx.globalAlpha = 1;
        ctx.font = "600 28px -apple-system, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText(fitText(ctx, row[1], 620), 330, y);
        y += 54;
      });

      ctx.globalAlpha = .4;
      ctx.font = "500 20px -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText("UNCUT · РАЗБУДИ ВОЛНУ", 80, 1290);
      ctx.globalAlpha = 1;

      if (el.wrappedPreview) {
        try {
          el.wrappedPreview.src = canvas.toDataURL("image/png");
          el.wrappedPreview.hidden = false;
        } catch (err) {}
      }
      callback(canvas);
    }

    if (d.avatar) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          ctx.save();
          ctx.beginPath();
          ctx.arc(160, 540, 72, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(img, 88, 468, 144, 144);
          ctx.restore();
          ctx.textAlign = "left";
          ctx.font = "600 42px -apple-system, 'Segoe UI', Roboto, sans-serif";
          ctx.fillStyle = "#fff";
          ctx.fillText(fitText(ctx, d.name, 640), 270, 525);
          ctx.globalAlpha = .6;
          ctx.font = "400 26px -apple-system, 'Segoe UI', Roboto, sans-serif";
          ctx.fillText("слушатель UNCUT", 270, 570);
          ctx.globalAlpha = 1;
          var stats = [
            [UM.stats.format(d.total) || "0 мин", "прослушано"],
            [String(d.artists.length), "артистов"],
            [String(d.likes), "лайков"],
            [String(d.trackCount), "треков"]
          ];
          stats.forEach(function (item, index) {
            var x = 80 + (index % 2) * 500;
            var yy = 720 + Math.floor(index / 2) * 180;
            ctx.fillStyle = "rgba(255,255,255,.09)";
            ctx.strokeStyle = "rgba(255,255,255,.14)";
            ctx.lineWidth = 2;
            roundRect(ctx, x, yy, 440, 140, 28);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#fff";
            ctx.font = "700 42px -apple-system, 'Segoe UI', Roboto, sans-serif";
            ctx.fillText(fitText(ctx, item[0], 380), x + 28, yy + 68);
            ctx.globalAlpha = .55;
            ctx.font = "500 22px -apple-system, 'Segoe UI', Roboto, sans-serif";
            ctx.fillText(item[1].toUpperCase(), x + 28, yy + 106);
            ctx.globalAlpha = 1;
          });
          var top = [
            ["ТОП-ЖАНР", d.genres[0] ? d.genres[0].name : "—"],
            ["ТОП-АРТИСТ", d.artists[0] ? d.artists[0].name : "—"],
            ["ЧАЩЕ ВСЕГО", d.topTrack ? d.topTrack.title : "—"]
          ];
          var ty = 1100;
          top.forEach(function (row) {
            ctx.globalAlpha = .5;
            ctx.font = "500 20px -apple-system, 'Segoe UI', Roboto, sans-serif";
            ctx.fillText(row[0], 80, ty);
            ctx.globalAlpha = 1;
            ctx.font = "600 28px -apple-system, 'Segoe UI', Roboto, sans-serif";
            ctx.fillText(fitText(ctx, row[1], 620), 330, ty);
            ty += 54;
          });
          ctx.globalAlpha = .4;
          ctx.font = "500 20px -apple-system, 'Segoe UI', Roboto, sans-serif";
          ctx.fillText("UNCUT · РАЗБУДИ ВОЛНУ", 80, 1290);
          ctx.globalAlpha = 1;
          if (el.wrappedPreview) {
            try {
              el.wrappedPreview.src = canvas.toDataURL("image/png");
              el.wrappedPreview.hidden = false;
            } catch (err) {}
          }
          callback(canvas);
        } catch (err) { body(); }
      };
      img.onerror = body;
      img.src = d.avatar;
    } else {
      body();
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function downloadWrappedCanvas(canvas) {
    try {
      var link = document.createElement("a");
      link.download = "uncut-wrapped.png";
      link.href = canvas.toDataURL("image/png");
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {}
  }

  function renderProfileButton() {
    setAvatarImage(
      el.profileBtnAvatar,
      el.profileBtnInitials,
      currentAvatarUrl(),
      currentProfileName()
    );
    loadTelegramAvatar();
  }

  function profileTopArtists() {
    var map = new Map();

    UM.stats.artists().forEach(function (artist) {
      map.set(artist.name, { name: artist.name, seconds: artist.seconds, score: 0 });
    });

    var affinity = UM.wave.profile.artists;
    Object.keys(affinity).forEach(function (name) {
      var score = Number(affinity[name]) || 0;
      if (score <= 0) return;
      var item = map.get(name) || { name: name, seconds: 0, score: 0 };
      item.score = score;
      map.set(name, item);
    });

    return Array.from(map.values())
      .sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return b.seconds - a.seconds;
      })
      .slice(0, 6);
  }

  function buildOwnProfile() {
    return {
      name: currentProfileName(),
      genres: UM.wave.topGenres(6).map(function (item) {
        return item.name;
      }),
      artists: profileTopArtists(),
      total: UM.stats.total(),
      likes: UM.wave.likeCount()
    };
  }

  function makeProfilePayload() {
    if (!privacy.enabled) return null;

    var own = buildOwnProfile();
    var out = { v: 1, ts: Date.now() };
    var filled = false;

    if (privacy.name) {
      out.n = own.name;
      filled = true;
    }
    if (privacy.genres && own.genres.length) {
      out.g = own.genres.slice(0, 6);
      filled = true;
    }
    if (privacy.artists && own.artists.length) {
      out.a = own.artists.map(function (artist) {
        var item = { n: artist.name };
        if (privacy.stats) item.t = Math.round(artist.seconds || 0);
        return item;
      });
      filled = true;
    }
    if (privacy.stats) {
      out.t = Math.round(own.total);
      filled = true;
    }
    if (privacy.likes) {
      out.l = own.likes;
      filled = true;
    }

    return filled ? out : null;
  }

  function encodeProfilePayload(payload) {
    var bytes = new TextEncoder().encode(JSON.stringify(payload));
    var binary = "";
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeProfilePayload(value) {
    var binary = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    while (binary.length % 4) binary += "=";
    var decoded = atob(binary);
    var bytes = new Uint8Array(decoded.length);
    for (var i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function sanitizeSharedProfile(raw) {
    if (!raw || typeof raw !== "object" || raw.v !== 1) return null;

    var out = { v: 1 };

    if (typeof raw.n === "string" && raw.n.trim()) out.n = raw.n.trim().slice(0, 40);
    if (Array.isArray(raw.g)) {
      out.g = raw.g
        .filter(function (item) { return typeof item === "string"; })
        .map(function (item) { return item.trim().slice(0, 24); })
        .filter(Boolean)
        .slice(0, 8);
    }
    if (Array.isArray(raw.a)) {
      out.a = raw.a
        .filter(function (item) { return item && typeof item.n === "string" && item.n.trim(); })
        .map(function (item) {
          return {
            n: item.n.trim().slice(0, 40),
            t: isFinite(item.t) ? Math.max(0, Math.min(Number(item.t), 1e9)) : null
          };
        })
        .slice(0, 8);
    }
    if (isFinite(raw.t)) out.t = Math.max(0, Math.min(Number(raw.t), 1e9));
    if (isFinite(raw.l)) out.l = Math.max(0, Math.min(Number(raw.l), 1e9));

    var hasSomething =
      out.n ||
      (out.g && out.g.length) ||
      (out.a && out.a.length) ||
      isFinite(out.t) ||
      isFinite(out.l);

    return hasSomething ? out : null;
  }

  function readSharedProfile() {
    var raw = "";
    try {
      raw = new URLSearchParams(location.search).get("p") || "";
    } catch (err) {
      return null;
    }
    if (!raw) return null;
    if (raw.length > 6000) {
      UM.toast("Ссылка на профиль слишком длинная", "error");
      return null;
    }
    try {
      return sanitizeSharedProfile(decodeProfilePayload(raw));
    } catch (err) {
      UM.toast("Не удалось открыть профиль по ссылке", "error");
      return null;
    }
  }

  function renderProfile(data) {
    renderWrappedSummary();
    var isPublic = !!data;
    var own = isPublic ? data : buildOwnProfile();
    var name = isPublic ? own.n || "Аноним" : own.name;
    var genres = isPublic ? own.g || [] : own.genres;
    var artists = isPublic
      ? (own.a || []).map(function (item) {
          return { name: item.n, seconds: item.t };
        })
      : own.artists.map(function (item) {
          return { name: item.name, seconds: item.seconds };
        });

    var total = isPublic ? own.t : own.total;
    var likes = isPublic ? own.l : own.likes;
    var hasTotal = isFinite(total);
    var hasLikes = isFinite(likes);

    if (el.profileAvatar) {
      setAvatarImage(
        el.profileAvatarImg,
        el.profileAvatarInitials,
        isPublic ? "" : currentAvatarUrl(),
        name
      );
    }
    if (el.profileNameInput) {
      el.profileNameInput.hidden = isPublic;
      if (!isPublic) el.profileNameInput.value = currentProfileName();
    }
    if (el.profileNote && !isPublic) {
      var tgUser = isTelegramLinked() ? UM.tg.user() : null;
      el.profileNote.textContent = tgUser && tgUser.username ? "@" + tgUser.username : "Твой профиль";
    }
    if (el.socialLogin) el.socialLogin.hidden = isPublic;
    var tgLinkBtn = document.querySelector('[data-action="login-telegram"]');
    if (tgLinkBtn) tgLinkBtn.textContent = isTelegramLinked() ? "Обновить из Telegram" : "Подключить из Telegram";
    if (el.profileNameTitle) {
      el.profileNameTitle.hidden = !isPublic;
      el.profileNameTitle.textContent = name;
    }
    if (el.profileNote) {
      el.profileNote.textContent = isPublic
        ? "Профиль по ссылке · снимок"
        : privacy.enabled
          ? "Так тебя увидят по ссылке"
          : "Профиль скрыт в приватности";
    }
    if (el.profileActions) el.profileActions.hidden = isPublic;

    if (el.profileGenresSection) {
      el.profileGenresSection.hidden = !genres.length;
      if (el.profileGenres) {
        el.profileGenres.innerHTML = genres
          .map(function (genre) {
            return '<span class="chip">' + U.esc(genre) + "</span>";
          })
          .join("");
      }
    }

    if (el.profileArtistsSection) {
      el.profileArtistsSection.hidden = !artists.length;
      if (el.profileArtists) {
        el.profileArtists.innerHTML = artists
          .map(function (artist) {
            var time = isFinite(artist.seconds) && artist.seconds > 0
              ? UM.stats.format(artist.seconds)
              : "";
            return (
              '<button class="stats-row artist-profile-row" type="button" data-action="open-artist" data-artist="' + U.esc(artist.name) + '">' +
              '<span class="artist-avatar stats-avatar">' + U.esc(initialsFor(artist.name)) + "</span>" +
              '<span class="stats-row-main"><strong>' + U.esc(artist.name) + "</strong><span>" +
              (time ? "время прослушивания" : "артист") +
              "</span></span>" +
              (time ? '<span class="stats-row-time">' + U.esc(time) + "</span>" : "") +
              '<span class="stats-row-arrow">›</span>' +
              "</button>"
            );
          })
          .join("");
      }
    }

    if (el.profileStats) el.profileStats.hidden = !hasTotal && !hasLikes;
    if (el.profileStatTotal) el.profileStatTotal.hidden = !hasTotal;
    if (el.profileStatLikes) el.profileStatLikes.hidden = !hasLikes;
    if (hasTotal && el.profileTotalTime) el.profileTotalTime.textContent = UM.stats.format(total);
    if (hasLikes && el.profileLikesCount) el.profileLikesCount.textContent = String(likes);

    var empty = !genres.length && !artists.length && !hasTotal && !hasLikes;
    if (el.profileEmpty) {
      el.profileEmpty.hidden = !empty;
      el.profileEmpty.textContent = isPublic
        ? "Автор скрыл данные профиля"
        : "Пока нечем поделиться — послушайте волну и поставьте лайки.";
    }

    if (!isPublic && el.profileActions) {
      var shareButton = el.profileActions.querySelector('[data-action="share-profile"]');
      if (shareButton) {
        shareButton.disabled = !privacy.enabled;
        shareButton.textContent = privacy.enabled ? "Поделиться профилем" : "Профиль скрыт";
      }
    }
  }

  function shareProfile() {
    if (!privacy.enabled) {
      UM.toast("Профиль скрыт — включите его в приватности", "error");
      syncPrivacyUI();
      openSheet("privacySheet");
      return;
    }

    var payload = makeProfilePayload();
    if (!payload) {
      UM.toast("Нечего показывать: включите поля в приватности", "error");
      syncPrivacyUI();
      openSheet("privacySheet");
      return;
    }

    var base = /^https?:$/.test(location.protocol)
      ? location.origin + "/"
      : "https://uncutmusic.vercel.app/";
    var url = base + "?p=" + encodeProfilePayload(payload);
    var text = "Мой профиль в UNCUT — посмотри, что я слушаю";
    var tg = UM.tg.app();

    if (tg && tg.openTelegramLink) {
      tg.openTelegramLink(
        "https://t.me/share/url?url=" + encodeURIComponent(url) + "&text=" + encodeURIComponent(text)
      );
      return;
    }

    if (navigator.share) {
      navigator.share({ title: "UNCUT", text: text, url: url }).catch(function () {});
      return;
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(function () {
          UM.toast("Ссылка на профиль скопирована");
        })
        .catch(function () {
          UM.toast("Не удалось скопировать ссылку", "error");
        });
      return;
    }

    UM.toast("Ссылка: " + url);
  }

  function syncPrivacyUI() {
    U.$$("[data-privacy]").forEach(function (input) {
      input.checked = !!privacy[input.dataset.privacy];
    });
  }

  function renderLibrary() {
    renderPlaylists();
    var profile = UM.wave.profile;

    var liked = Object.keys(profile.likes)
      .map(function (id) {
        return { id: id, at: profile.likes[id], track: UM.catalog.get(id) };
      })
      .filter(function (entry) {
        return entry.track;
      })
      .sort(function (a, b) {
        return b.at - a.at;
      })
      .map(function (entry) {
        return entry.track;
      });

    el.likesList.innerHTML = liked
      .map(function (track) {
        return trackRow(track);
      })
      .join("");
    el.likesEmpty.hidden = liked.length > 0;
    el.likesList.hidden = liked.length === 0;

    var seen = new Set();
    var recent = [];
    UM.wave.history.forEach(function (id) {
      if (seen.has(id)) return;
      seen.add(id);
      var track = UM.catalog.get(id);
      if (track) recent.push(track);
    });
    recent = recent.slice(0, 30);

    el.recentList.innerHTML = recent
      .map(function (track) {
        return trackRow(track);
      })
      .join("");
    el.recentEmpty.hidden = recent.length > 0;
    el.recentList.hidden = recent.length === 0;
    hydrateCovers();
    requestCoverBackfill(liked.concat(recent));
  }

  function renderPlaylists() {
    if (!el.playlistStrip || !UM.playlists) return;

    var cards = UM.playlists.all().map(function (playlist) {
      var tracks = playlist.trackIds
        .map(function (id) {
          return UM.catalog.get(id);
        })
        .filter(Boolean);
      var first = tracks[0];
      var count = tracks.length;
      var art = first
        ? coverImage(first)
        : '<span class="playlist-art-glyph"><svg class="icon"><use href="#i-queue"/></svg></span>';

      return (
        '<button class="playlist-card" type="button" data-action="open-playlist" data-id="' + U.esc(playlist.id) + '">' +
        '<span class="playlist-art">' +
        art +
        (count ? '<span class="playlist-art-count">' + count + "</span>" : "") +
        "</span>" +
        '<span class="playlist-card-name">' + U.esc(playlist.name) + "</span>" +
        '<span class="playlist-card-sub">' +
        (count ? count + " " + plural(count, "трек", "трека", "треков") : "пока пусто") +
        "</span>" +
        "</button>"
      );
    });

    cards.push(
      '<button class="playlist-card is-create" type="button" data-action="create-playlist">' +
      '<span class="playlist-art"><span class="playlist-art-glyph"><svg class="icon"><use href="#i-plus"/></svg></span></span>' +
      '<span class="playlist-card-name">Новый плейлист</span>' +
      '<span class="playlist-card-sub">Собери свой набор</span>' +
      "</button>"
    );

    el.playlistStrip.innerHTML = cards.join("");
    hydrateCovers();
  }

  function playlistTrackRow(track, playlistId, index) {
    var active = state.currentId === track.id;
    return (
      '<div class="track-row playlist-track-row' + (active ? " is-current" : "") + '" data-action="play-playlist-track" data-playlist="' + U.esc(playlistId) + '" data-index="' + index + '" data-id="' + U.esc(track.id) + '" role="button" tabindex="0" aria-label="' + U.esc(track.title) + ' — ' + U.esc(track.artist) + '">' +
      '<div class="cover cover-xs" data-cover="' + track.cover + '">' +
      coverImage(track) +
      '<span class="cover-glyph">' + glyphFor(track) + "</span>" +
      '<span class="row-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
      "</div>" +
      '<div class="track-row-meta">' +
      '<div class="track-row-title">' + U.esc(track.title) + "</div>" +
      '<div class="track-row-sub">' + U.esc(track.artist) + "</div>" +
      "</div>" +
      '<div class="track-row-actions">' +
      '<button class="icon-btn row-remove" type="button" data-action="remove-playlist-track" data-playlist="' + U.esc(playlistId) + '" data-id="' + U.esc(track.id) + '" aria-label="Убрать из плейлиста">' +
      '<svg class="icon"><use href="#i-trash"/></svg>' +
      "</button>" +
      "</div>" +
      "</div>"
    );
  }

  function renderPlaylistSheet() {
    if (!el.playlistTitle || !UM.playlists) return;
    if (el.deletePlaylistBtn) {
      clearTimeout(el.deletePlaylistBtn._armTimer);
      el.deletePlaylistBtn.dataset.armed = "";
      el.deletePlaylistBtn.classList.remove("is-armed");
      el.deletePlaylistBtn.textContent = "Удалить";
    }
    var playlist = UM.playlists.get(state.openPlaylistId);
    var tracks = playlist
      ? playlist.trackIds
          .map(function (id) {
            return UM.catalog.get(id);
          })
          .filter(Boolean)
      : [];

    el.playlistTitle.textContent = playlist ? playlist.name : "Плейлист";
    el.playlistMeta.textContent =
      tracks.length + " " + plural(tracks.length, "трек", "трека", "треков");
    setCoverImage(el.playlistCoverImg, tracks[0] || null);
    el.playlistCoverGlyph.textContent = tracks[0] ? glyphFor(tracks[0]) : "≡";
    el.playlistTracks.innerHTML = playlist
      ? tracks
          .map(function (track, index) {
            return playlistTrackRow(track, playlist.id, index);
          })
          .join("")
      : "";
    el.playlistEmpty.hidden = tracks.length > 0;
    el.playlistTracks.hidden = tracks.length === 0;
    hydrateCovers();
    requestCoverBackfill(tracks);
  }

  function renderPlaylistPicker() {
    if (!el.playlistPickerList || !UM.playlists) return;
    var track = UM.catalog.get(state.playlistTrackId);
    el.playlistPickerTrack.textContent = track
      ? track.title + " — " + track.artist
      : "Выберите трек";

    var playlists = UM.playlists.all();
    if (!playlists.length) {
      el.playlistPickerList.innerHTML =
        '<p class="empty-note">Плейлистов пока нет — создайте первый.</p>';
      return;
    }

    el.playlistPickerList.innerHTML = playlists
      .map(function (playlist) {
        var added = UM.playlists.hasTrack(playlist.id, state.playlistTrackId);
        var count = UM.playlists.trackCount(playlist.id);
        return (
          '<button class="picker-row' + (added ? " is-added" : "") + '" type="button" data-action="pick-playlist" data-id="' + U.esc(playlist.id) + '">' +
          '<span class="picker-icon">' +
          '<svg class="icon"><use href="#' + (added ? "i-check" : "i-plus") + '"/></svg>' +
          "</span>" +
          '<span class="picker-meta">' +
          "<strong>" + U.esc(playlist.name) + "</strong>" +
          "<span>" + count + " " + plural(count, "трек", "трека", "треков") + (added ? " · уже добавлен" : "") + "</span>" +
          "</span>" +
          "</button>"
        );
      })
      .join("");
  }

  function openPlaylistNameSheet(title, actionLabel, value) {
    el.playlistNameTitle.textContent = title;
    el.playlistNameSave.textContent = actionLabel;
    el.playlistNameInput.value = value || "";
    openSheet("playlistNameSheet");
    setTimeout(function () {
      el.playlistNameInput.focus();
    }, 160);
  }

  function playPlaylist(playlistId, startIndex) {
    var playlist = UM.playlists.get(playlistId);
    if (!playlist) return;
    state.lastManualPick = Date.now();
    var tracks = playlist.trackIds
      .map(function (id) {
        return UM.catalog.get(id);
      })
      .filter(Boolean);
    if (!tracks.length) {
      UM.toast("В плейлисте пока нет треков", "error");
      return;
    }

    var index = U.clamp(Number(startIndex) || 0, 0, tracks.length - 1);
    var track = tracks[index];
    UM.wave.startQueue(
      tracks.map(function (item) {
        return item.id;
      }),
      index,
      playlist.name
    );
    state.currentId = track.id;
    UM.player.load(track, { autoplay: true, position: 0 });
    renderPlaybackState();
    closeSheets();
    UM.tg.haptic("light");
    UM.toast("Плейлист: " + playlist.name);
  }

  function artistKey(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^a-zа-я0-9]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function officialArtistFor(name) {
    var key = artistKey(name);
    if (!key || !UM.official || !Array.isArray(UM.official.artists)) return null;
    return (
      UM.official.artists.find(function (artist) {
        if (artistKey(artist.name) === key) return true;
        return (artist.aliases || []).some(function (alias) {
          return artistKey(alias) === key;
        });
      }) || null
    );
  }

  function artistKeysFor(name) {
    var keys = new Set();
    var base = artistKey(name);
    if (base) keys.add(base);
    var official = officialArtistFor(name);
    if (official) {
      keys.add(artistKey(official.name));
      (official.aliases || []).forEach(function (alias) {
        var key = artistKey(alias);
        if (key) keys.add(key);
      });
    }
    return keys;
  }

  function artistTracksFor(name) {
    var keys = artistKeysFor(name);
    if (!keys.size) return [];
    return UM.catalog
      .all()
      .filter(function (track) {
        return keys.has(artistKey(track.artist));
      })
      .sort(function (a, b) {
        var aPlays = Number(a.playbackCount) || 0;
        var bPlays = Number(b.playbackCount) || 0;
        if (aPlays !== bPlays) return bPlays - aPlays;
        return String(a.title).localeCompare(String(b.title), "ru");
      });
  }

  function renderArtistSheet() {
    if (!el.artistName) return;
    var name = state.artistName;
    var official = officialArtistFor(name);
    var display = official ? official.name : name || "Артист";
    var tracks = artistTracksFor(display);
    var shown = tracks.slice(0, 100);

    el.artistName.textContent = display;
    el.artistMeta.textContent =
      tracks.length + " " + plural(tracks.length, "трек", "трека", "треков") +
      (tracks.length > shown.length ? " · показано " + shown.length : "");
    el.artistTracks.innerHTML = shown
      .map(function (track) {
        return trackRow(track);
      })
      .join("");
    el.artistEmpty.hidden = tracks.length > 0;
    el.artistTracks.hidden = tracks.length === 0;
    if (el.playArtistBtn) el.playArtistBtn.disabled = tracks.length === 0;
    setCoverImage(el.artistCoverImg, tracks[0] || null);
    el.artistCoverGlyph.textContent = initialsFor(display);
    hydrateCovers();
    requestCoverBackfill(tracks.slice(0, 100));
  }

  function playArtistByName(name) {
    var official = officialArtistFor(name);
    var display = official ? official.name : name;
    var tracks = artistTracksFor(display).slice(0, 100);
    if (!tracks.length) {
      UM.toast("У артиста пока нет треков — нажмите «Найти ещё»", "error");
      return;
    }
    state.lastManualPick = Date.now();
    UM.wave.startQueue(
      tracks.map(function (track) {
        return track.id;
      }),
      0,
      display,
      "artist"
    );
    state.currentId = tracks[0].id;
    UM.player.load(tracks[0], { autoplay: true, position: 0 });
    renderPlaybackState();
    closeSheets();
    UM.tg.haptic("light");
    UM.toast("Артист: " + display);
  }

  function findArtistTracks(silent) {
    var name = state.artistName;
    if (!name || !UM.soundcloud) return;
    var official = officialArtistFor(name);
    var job =
      official && UM.soundcloud.importArtist
        ? UM.soundcloud.importArtist(official, 60)
        : UM.soundcloud.searchTracks
          ? UM.soundcloud.searchTracks(name, 60)
          : null;

    if (!job) {
      if (!silent) UM.toast("Поиск треков недоступен", "error");
      return;
    }

    if (el.findArtistBtn) el.findArtistBtn.disabled = true;
    if (!silent) UM.toast("Ищу треки артиста…");

    job
      .then(function (added) {
        if (el.findArtistBtn) el.findArtistBtn.disabled = false;
        renderArtistSheet();
        if (!silent) {
          UM.toast(
            added
              ? "Добавлено: " + added
              : "Новых треков не нашлось"
          );
        }
      })
      .catch(function () {
        if (el.findArtistBtn) el.findArtistBtn.disabled = false;
        if (!silent) UM.toast("Не удалось загрузить треки", "error");
      });
  }

  function openArtistByName(name) {
    if (!name) return;
    state.artistName = String(name).trim();
    renderArtistSheet();
    openSheet("artistSheet");
    if (!artistTracksFor(state.artistName).length) {
      findArtistTracks(true);
    }
  }

  function trackRow(track) {
    var active = state.currentId === track.id;
    var liked = !!UM.wave.profile.likes[track.id];
    var sub = track.artist;
    if (track.source === "soundcloud") {
      sub = track.artist;
    } else if (track.genres && track.genres.length) {
      sub += " · " + track.genres[0];
    }

    return (
      '<div class="track-row' + (active ? " is-current" : "") + '" data-action="play-track" data-id="' + U.esc(track.id) + '" role="button" tabindex="0" aria-label="' + U.esc(track.title) + ' — ' + U.esc(track.artist) + '">' +
      '<div class="cover cover-xs" data-cover="' + track.cover + '">' +
      coverImage(track) +
      '<span class="cover-glyph">' + glyphFor(track) + "</span>" +
      '<span class="row-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
      "</div>" +
      '<div class="track-row-meta">' +
      '<div class="track-row-title">' + U.esc(track.title) + "</div>" +
      '<div class="track-row-sub">' + U.esc(sub) + "</div>" +
      "</div>" +
      '<div class="track-row-actions">' +
      '<button class="icon-btn row-download' + (UM.downloads && UM.downloads.has(track.id) ? " is-done" : "") + '" type="button" data-action="download" data-id="' + U.esc(track.id) + '" aria-label="Скачать">' +
      '<svg class="icon"><use href="#i-download"/></svg>' +
      "</button>" +
      '<button class="icon-btn row-add" type="button" data-action="add-to-playlist" data-id="' + U.esc(track.id) + '" aria-label="Добавить в плейлист">' +
      '<svg class="icon"><use href="#i-plus"/></svg>' +
      "</button>" +
      '<button class="icon-btn row-like' + (liked ? " is-active" : "") + '" type="button" data-action="like" data-id="' + U.esc(track.id) + '" aria-label="Нравится" aria-pressed="' + liked + '">' +
      '<svg class="icon"><use href="#i-heart' + (liked ? "-fill" : "") + '"/></svg>' +
      "</button>" +
      "</div>" +
      "</div>"
    );
  }

  function syncProfileUI() {
    var track = currentTrack();
    var liked = track ? !!UM.wave.profile.likes[track.id] : false;
    var disliked = track ? !!UM.wave.profile.dislikes[track.id] : false;

    U.$$('[data-action="like"]').forEach(function (btn) {
      if (btn.dataset.id) return;
      btn.classList.toggle("is-active", liked);
      btn.setAttribute("aria-pressed", String(liked));
      var use = btn.querySelector("use");
      if (use) use.setAttribute("href", liked ? "#i-heart-fill" : "#i-heart");
      var label = btn.querySelector("span");
      if (label) label.textContent = liked ? "в лайках" : "нравится";
    });

    U.$$('[data-action="dislike"]').forEach(function (btn) {
      if (btn.dataset.id) return;
      btn.classList.toggle("is-active", disliked);
      btn.setAttribute("aria-pressed", String(disliked));
      var label = btn.querySelector("span");
      if (label) label.textContent = disliked ? "скрыто" : "не то";
    });
  }

  function updatePlaybackIcons(playing) {
    document.body.classList.toggle("is-playing", !!playing);
    var label = playing ? "Пауза" : "Играть";
    U.$$('[data-action="playpause"]').forEach(function (btn) {
      btn.setAttribute("aria-label", label);
    });
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.playbackState = playing ? "playing" : "paused";
      } catch (err) {
        /* noop */
      }
    }
  }

  function updateProgress(time, duration) {
    var ratio = duration > 0 ? U.clamp(time / duration, 0, 1) : 0;

    if (!state.seeking) {
      setRange(el.seekWave, ratio);
      setRange(el.seekNow, ratio);
      setRange(el.seekMini, ratio);
      el.waveTime.textContent = U.fmtTime(time);
      el.nowTime.textContent = U.fmtTime(time);
    }

    el.waveDuration.textContent = U.fmtTime(duration);
    el.nowDuration.textContent = U.fmtTime(duration);
  }

  function setRange(input, ratio) {
    if (!input) return;
    input.value = String(Math.round(ratio * 1000));
    input.style.setProperty("--p", (ratio * 100).toFixed(2) + "%");
  }

  function previewSeek(ratio) {
    setRange(el.seekWave, ratio);
    setRange(el.seekNow, ratio);
    setRange(el.seekMini, ratio);
    var duration = UM.player.duration();
    el.waveTime.textContent = U.fmtTime(duration * ratio);
    el.nowTime.textContent = U.fmtTime(duration * ratio);
  }

  /* ------------------------------------------------------------
     Вкладки и шторки
     ------------------------------------------------------------ */


  function syncViewportHeight() {
    var height = window.innerHeight || document.documentElement.clientHeight || 0;
    if (height > 0) {
      document.documentElement.style.setProperty("--app-height", height + "px");
    }
  }

  function switchTab(tab, direction, fromBack) {
    if (["wave", "search", "library", "downloads"].indexOf(tab) === -1) tab = "wave";
    if (tab !== state.tab && !fromBack) {
      state.tabHistory.push(state.tab);
      if (state.tabHistory.length > 12) state.tabHistory.shift();
    }
    state.tab = tab;
    updateTabUI();
    prefsSave();
    updateBackButton();
    if (el.views) el.views.scrollTop = 0;
    if (tab === "search") {
      renderSearch();
      setTimeout(function () {
        if (el.searchInput && window.innerWidth > 700) el.searchInput.focus();
      }, 50);
    }
    if (tab === "library") renderLibrary();
    if (tab === "downloads") renderDownloads();
    if (direction && el.views) {
      var activeView = el.views.querySelector(".view.is-active");
      if (activeView) {
        activeView.classList.remove("tab-slide-left", "tab-slide-right");
        void activeView.offsetWidth;
        activeView.classList.add(direction > 0 ? "tab-slide-left" : "tab-slide-right");
        setTimeout(function () {
          activeView.classList.remove("tab-slide-left", "tab-slide-right");
        }, 320);
      }
    }
    UM.tg.haptic("light");
  }

  function updateTabUI() {
    U.$$("[data-action='tab']").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.tab === state.tab);
      btn.setAttribute("aria-selected", String(btn.dataset.tab === state.tab));
    });
    U.$$(".view").forEach(function (view) {
      view.classList.toggle("is-active", view.dataset.view === state.tab);
    });
    var mini = document.getElementById("miniplayer");
    if (mini) mini.classList.toggle("is-hidden", state.tab === "wave");
    var activeBtn = U.$("[data-action='tab'].is-active");
    if (el.tabIndicator && activeBtn && !document.querySelector(".tabbar.is-dragging")) {
      var center = activeBtn.offsetLeft + activeBtn.offsetWidth / 2;
      var width = 22;
      el.tabIndicator.style.width = width + "px";
      el.tabIndicator.style.transform = "translateX(" + (center - width / 2) + "px)";
    }
  }

  function switchLibTab(tab) {
    state.libTab = tab;
    U.$$("[data-action='lib-tab']").forEach(function (btn) {
      var active = btn.dataset.lib === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    U.$$(".lib-panel").forEach(function (panel) {
      panel.classList.toggle("is-active", panel.id === "panel" + tab.charAt(0).toUpperCase() + tab.slice(1));
    });
    updateLibIndicator();
    prefsSave();
  }

  function syncLibTab() {
    switchLibTab(state.libTab);
  }

  function openSheet(name) {
    U.$$(".sheet").forEach(function (sheet) {
      sheet.classList.toggle("is-open", sheet.id === name);
      sheet.setAttribute("aria-hidden", String(sheet.id !== name));
    });
    state.openSheet = name;
    document.body.classList.add("sheet-open");
    updateBackButton();
    UM.tg.haptic("light");

    if (name !== "officialSheet") clearOfficialPlayer();
    if (name === "nowSheet") renderSheetData();
    if (name === "volumeSheet") renderVolumeNow();
    if (name === "profileSheet") refreshTelegramProfile();
    if (name === "premiumSheet") renderPremium();
    if (name === "waveSheet") syncWaveSheet();
    if (name === "settingsSheet") renderSettings();
  }

  function closeSheets() {
    U.$$(".sheet").forEach(function (sheet) {
      sheet.classList.remove("is-open");
      sheet.setAttribute("aria-hidden", "true");
    });
    clearOfficialPlayer();
    state.openSheet = null;
    document.body.classList.remove("sheet-open");
    updateBackButton();
  }

  function updateBackButton() {
    var need = !!state.openSheet || state.tab !== "wave";
    UM.tg.backButton(need);
  }

  function onBack() {
    if (state.openSheet) {
      closeSheets();
      return;
    }
    if (state.tab !== "wave") {
      switchTab("wave");
      return;
    }
    UM.tg.close();
  }

  function setupBackButton() {
    var wa = UM.tg.app();
    if (!wa || !wa.BackButton) return;
    try {
      if (wa.isVersionAtLeast && !wa.isVersionAtLeast("6.1")) return;
      wa.BackButton.onClick(onBack);
    } catch (err) {
      /* noop */
    }
    updateBackButton();
  }

  /* ------------------------------------------------------------
     Воспроизведение
     ------------------------------------------------------------ */

  function playCurrent(options) {
    options = options || {};
    var track = currentTrack();
    if (!track) {
      UM.toast("Добавьте треки в библиотеке", "error");
      return;
    }
    UM.player.load(track, {
      autoplay: options.autoplay === true,
      position: 0
    });
    renderPlaybackState();
  }

  function startTrack(id, autoplay) {
    var track = UM.catalog.get(id);
    if (!track) return;

    state.lastManualPick = Date.now();

    if (state.currentId === id && UM.player.track && UM.player.track.id === id) {
      if (!UM.player.playing()) UM.player.play();
      return;
    }

    UM.wave.startFrom(id);
    if (track.source === "soundcloud" && UM.soundcloud && UM.soundcloud.search) {
      UM.soundcloud.search(track.artist, 14).then(function (added) {
        if (added && state.currentId === id) UM.wave.refreshUpcoming();
      }).catch(function () {});
    }
    state.currentId = id;
    UM.player.load(track, { autoplay: autoplay === true, position: 0 });
    UM.tg.haptic("light");
    renderPlaybackState();
  }

  function playQueued(id) {
    state.lastManualPick = Date.now();
    var index = UM.wave.queue.findIndex(function (item) {
      return item.id === id;
    });
    if (index === -1) {
      startTrack(id, true);
      return;
    }
    UM.wave.index = index;
    UM.wave.saveQueue();
    playCurrent({ autoplay: true });
    UM.tg.haptic("light");
  }

  function playPreviousFromHistory() {
    var historyId = (UM.wave.history || []).find(function (id) {
      var track = UM.catalog.get(id);
      return id !== state.currentId && track && (!UM.wave.isJunkTrack || !UM.wave.isJunkTrack(track));
    });
    if (historyId) {
      startTrack(historyId, true);
      return true;
    }
    return false;
  }

  function advance(direction, manual) {
    if (direction > 0 && manual) {
      var advanceNow = Date.now();
      if (advanceNow - state.lastAdvanceAt < 350) return;
      state.lastAdvanceAt = advanceNow;
    }
    var track = currentTrack();

    if (direction > 0) {
      state.prevArmedAt = 0;
      if (manual && track) {
        UM.wave.noteSkip(track.id, UM.player.time(), UM.player.duration());
      }
      var item = UM.wave.next();
      if (!item) {
        UM.toast(
          UM.wave.mode === "playlist"
            ? UM.wave.queueKind === "artist"
              ? "Треки артиста закончились"
              : "Плейлист закончился"
            : "Волна закончилась — добавьте треки"
        );
        return;
      }
      playCurrent({ autoplay: true });
    } else {
      state.prevArmedAt = 0;
      var prev = UM.wave.prev();
      var current = UM.wave.current();
      if (prev && (!current || prev.id !== current.id)) {
        playCurrent({ autoplay: true });
      } else {
        playPreviousFromHistory();
      }
    }
    UM.tg.haptic("light");
  }

  function togglePlay() {
    if (!currentTrack()) {
      UM.toast("Сначала добавьте треки", "error");
      return;
    }
    UM.player.toggle();
    UM.tg.haptic("light");
  }

  function toggleLike(id) {
    id = id || state.currentId;
    if (!id) return;
    var liked = UM.wave.toggleLike(id);
    renderAll();

    if (liked) {
      UM.tg.haptic("success");
      UM.toast("Добавлено в «Мне нравится»");
    } else {
      UM.tg.haptic("light");
      UM.toast("Убрано из «Мне нравится»");
    }
    syncAndroidPlayback(UM.player.playing(), true);
  }

  function toggleDislike(id) {
    id = id || state.currentId;
    if (!id) return;
    var disliked = UM.wave.toggleDislike(id);
    var isCurrent = id === state.currentId;
    renderAll();

    if (disliked) {
      UM.tg.haptic("warning");
      UM.toast(isCurrent ? "Убираем из волны — играет следующий" : "Больше не попадётся в волне");
      if (isCurrent) {
        setTimeout(function () {
          if (state.currentId === id) advance(1, false);
        }, 280);
      }
    } else {
      UM.tg.haptic("light");
      UM.toast("Дизлайк убран");
    }
    syncAndroidPlayback(UM.player.playing(), true);
  }

  function refreshWave() {
    if (!currentTrack()) return;
    UM.wave.refreshUpcoming();
    renderAll();
    UM.tg.haptic("light");
    UM.toast("Волна обновлена");
  }

  function rebuildWave() {
    var id = state.currentId;
    UM.wave.rebuild(id);
    if (currentTrack()) {
      playCurrent({ autoplay: UM.player.playing() });
    }
    renderAll();
    closeSheets();
    UM.toast("Волна пересобрана");
  }

  function shareCurrent() {
    var track = currentTrack();
    var text = track ? track.title + " — " + track.artist + " · UNCUT" : "UNCUT — моя волна";
    var url = location.href.split("#")[0];
    var wa = UM.tg.app();

    if (wa && wa.openTelegramLink) {
      var shareUrl = "https://t.me/share/url?url=" + encodeURIComponent(url) + "&text=" + encodeURIComponent(text);
      wa.openTelegramLink(shareUrl);
      return;
    }
    if (navigator.share) {
      navigator.share({ title: "UNCUT", text: text, url: url }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(function () {
          UM.toast("Ссылка скопирована");
        })
        .catch(function () {
          UM.toast("Не удалось скопировать ссылку", "error");
        });
      return;
    }
    UM.toast("Ссылка: " + url);
  }

  /* ------------------------------------------------------------
     Профиль / настройки
     ------------------------------------------------------------ */

  function renderSettings() {
    renderThemeChoices();
    el.statLikes.textContent = String(UM.wave.likeCount());
    el.statDislikes.textContent = String(UM.wave.dislikeCount());
    el.statPlays.textContent = String(UM.wave.playCount());
    if (el.settingsTotalTime) el.settingsTotalTime.textContent = UM.stats.format(UM.stats.total());

    var genres = UM.wave.topGenres(4);
    if (!genres.length) {
      el.genreProfile.innerHTML = '<p class="empty-note">Пока нет данных — ставьте лайки и слушайте волну.</p>';
    } else {
      var max = Math.max.apply(
        null,
        genres.map(function (entry) {
          return entry.score;
        })
      );
      el.genreProfile.innerHTML = genres
        .map(function (entry) {
          var width = Math.max(8, Math.round((entry.score / max) * 100));
          return (
            '<div class="genre-row">' +
            '<span class="genre-name">' + U.esc(entry.name) + "</span>" +
            '<span class="genre-track"><span class="genre-fill" style="width:' + width + '%"></span></span>' +
            '<span class="genre-score">' + entry.score.toFixed(1) + "</span>" +
            "</div>"
          );
        })
        .join("");
    }

    var locals = UM.catalog.localTracks();
    if (!locals.length) {
      el.localFiles.innerHTML = '<p class="empty-note">Локальных файлов нет.</p>';
    } else {
      el.localFiles.innerHTML =
        locals
          .map(function (track) {
            return (
              '<div class="file-row">' +
              '<div class="file-meta"><div class="file-name">' + U.esc(track.title) + "</div>" +
              '<div class="file-sub">' + U.esc(track.artist) + "</div></div>" +
              '<button class="icon-btn" type="button" data-action="remove-local" data-id="' + U.esc(track.id) + '" aria-label="Удалить файл">' +
              '<svg class="icon"><use href="#i-trash"/></svg></button>' +
              "</div>"
            );
          })
          .join("") +
        (locals.length > 1
          ? '<button class="btn btn-ghost btn-sm local-clear" type="button" data-action="clear-local">Удалить все файлы</button>'
          : "");
    }

    var externalCount = UM.catalog.externalCount();
    el.externalCount.textContent =
      externalCount + " " + plural(externalCount, "трек", "трека", "треков");

    if (el.resetProfileBtn && !el.resetProfileBtn.dataset.armed) {
      el.resetProfileBtn.textContent = "Сбросить профиль вкуса";
    }
  }

  function renderStats() {
    if (!el.statsArtists) return;

    var total = UM.stats.total();
    el.statsTotal.textContent = UM.stats.format(total);

    var query = state.statsQuery.trim().toLowerCase();
    var artists = UM.stats.artists().filter(function (item) {
      return !query || item.name.toLowerCase().indexOf(query) !== -1;
    });

    if (!artists.length) {
      el.statsArtists.innerHTML = "";
      el.statsEmpty.hidden = false;
      el.statsEmpty.textContent = total
        ? "Ничего не найдено"
        : "Пока нет прослушиваний. Включите волну — время начнёт считаться.";
      return;
    }

    el.statsEmpty.hidden = true;
    el.statsArtists.innerHTML = artists
      .map(function (item) {
        var percent = total > 0 ? Math.round((item.seconds / total) * 100) : 0;
        return (
          '<div class="stats-row">' +
          '<span class="artist-avatar stats-avatar">' + U.esc(initialsFor(item.name)) + "</span>" +
          '<span class="stats-row-main">' +
          "<strong>" + U.esc(item.name) + "</strong>" +
          "<span>" + percent + "% всего времени</span>" +
          "</span>" +
          '<span class="stats-row-time">' + U.esc(UM.stats.format(item.seconds)) + "</span>" +
          "</div>"
        );
      })
      .join("");
  }

  function syncWaveSheet() {
    var profile = UM.wave.profile;
    var energy = Math.round(profile.energy * 100);
    var novelty = Math.round(profile.novelty * 100);

    el.energyRange.value = String(energy);
    el.noveltyRange.value = String(novelty);
    el.energyRange.style.setProperty("--p", energy + "%");
    el.noveltyRange.style.setProperty("--p", novelty + "%");
    el.energyValue.textContent = energy + "%";
    el.noveltyValue.textContent = novelty + "%";
    el.waveSummary.textContent = summaryText(energy, novelty);
  }

  function summaryText(energy, novelty) {
    var energyText =
      energy < 35 ? "спокойный" : energy > 68 ? "энергичный" : "средний";
    var noveltyText =
      novelty < 30 ? "знакомые треки" : novelty > 65 ? "много нового" : "иногда что-то новое";
    return "Волна держит " + energyText + " темп и подмешивает " + noveltyText + ".";
  }

  function armButton(btn, label, action) {
    if (!btn) return;
    if (btn.dataset.armed === "1") {
      btn.dataset.armed = "";
      btn.textContent = label;
      btn.classList.remove("is-armed");
      clearTimeout(btn._armTimer);
      action();
      return;
    }
    btn.dataset.armed = "1";
    btn.textContent = "Нажмите ещё раз";
    btn.classList.add("is-armed");
    clearTimeout(btn._armTimer);
    btn._armTimer = setTimeout(function () {
      btn.dataset.armed = "";
      btn.textContent = label;
      btn.classList.remove("is-armed");
    }, 3500);
  }

  function renderJamendo() {
    if (!el.jamendoId) return;

    var count = UM.jamendo.count();
    var proxied = !!UM.jamendo.proxy;
    var field = el.jamendoId.closest(".jam-field");

    if (field) field.hidden = proxied;
    if (!proxied && document.activeElement !== el.jamendoId) {
      el.jamendoId.value = UM.jamendo.clientId || "";
    }

    el.jamendoBtn.disabled = !!UM.jamendo.loading;
    el.jamendoBtn.textContent = UM.jamendo.loading
      ? "Загружаю каталог…"
      : count
        ? "Обновить каталог"
        : "Подключить каталог";

    if (UM.jamendo.loading) return;

    el.jamendoStatus.classList.remove("is-error");

    if (proxied) {
      el.jamendoStatus.textContent = count
        ? "Подключено · " + count + " " + plural(count, "трек", "трека", "треков") + " · Jamendo, Creative Commons."
        : "Каталог Jamendo загружается автоматически.";
      return;
    }

    el.jamendoStatus.textContent = count
      ? "Подключено · " + count + " " + plural(count, "трек", "трека", "треков") + " · Jamendo, Creative Commons."
      : "Client ID выдаётся бесплатно на devportal.jamendo.com.";
  }

  function renderAudius() {
    if (!el.audiusBtn) return;

    var count = UM.audius.count();

    el.audiusBtn.disabled = !!UM.audius.loading;
    el.audiusBtn.textContent = UM.audius.loading
      ? "Загружаю каталог…"
      : count
        ? "Обновить каталог"
        : "Подключить каталог";

    if (UM.audius.loading) return;

    el.audiusStatus.classList.remove("is-error");
    el.audiusStatus.textContent = count
      ? "Подключено · " + count + " " + plural(count, "трек", "трека", "треков") + " · Audius."
      : "Каталог Audius загружается автоматически.";
  }

  /* ------------------------------------------------------------
     SoundCloud
     ------------------------------------------------------------ */

  function firstGlyph(value) {
    var chars = Array.from(String(value || "?"));
    for (var i = 0; i < chars.length; i++) {
      if (chars[i].trim()) return chars[i].toUpperCase();
    }
    return "S";
  }

  function scArtwork(item, glyphClass) {
    var image = item.artwork
      ? '<img class="official-thumb-img" src="' + U.esc(item.artwork) + '" alt="" decoding="async">'
      : "";
    return image + '<span class="' + glyphClass + '">' + U.esc(firstGlyph(item.title)) + "</span>";
  }

  function renderOfficialChips() {
    if (!el.officialChips) return;
    el.officialChips.innerHTML = UM.official.artists
      .map(function (artist) {
        return (
          '<button class="chip' +
          (state.officialArtist === artist.id ? " is-active" : "") +
          '" type="button" data-action="official-artist" data-id="' +
          U.esc(artist.id) +
          '">' +
          U.esc(artist.name) +
          "</button>"
        );
      })
      .join("");
  }

  function scHero(item) {
    var bg = item.artwork
      ? ' style="background-image:url(&quot;' + U.esc(item.artwork) + '&quot;)"'
      : "";
    var current = state.currentId === (UM.soundcloud ? UM.soundcloud.idFor(item) : "sc-" + item.id);
    return (
      '<button class="sc-hero' + (current ? " is-current" : "") + '" type="button" data-action="play-official" data-id="' + U.esc(item.id) + '">' +
      '<span class="sc-hero-bg"' + bg + "></span>" +
      '<span class="sc-hero-shade"></span>' +
      '<span class="sc-hero-art">' + scArtwork(item, "sc-hero-glyph") + "</span>" +
      '<span class="sc-hero-meta">' +
      '<span class="sc-hero-kicker">' +
      (item.officialProfile ? "официальный профиль" : "полный трек") +
      "</span>" +
      '<strong class="sc-hero-name">' + U.esc(item.title) + "</strong>" +
      '<span class="sc-hero-sub">' +
      U.esc(item.artist || "SoundCloud") +
      " · " +
      U.fmtTime(item.duration) +
      "</span>" +
      "</span>" +
      '<span class="sc-hero-play"><svg class="icon"><use href="#i-play"/></svg></span>' +
      "</button>"
    );
  }

  function scTrackRow(item) {
    var current = state.currentId === (UM.soundcloud ? UM.soundcloud.idFor(item) : "sc-" + item.id);
    return (
      '<button class="sc-track' + (current ? " is-current" : "") + '" type="button" data-action="play-official" data-id="' + U.esc(item.id) + '">' +
      '<span class="sc-track-art">' + scArtwork(item, "sc-track-glyph") + "</span>" +
      '<span class="sc-track-meta">' +
      '<strong class="sc-track-title">' + U.esc(item.title) + "</strong>" +
      '<span class="sc-track-sub">' +
      U.esc(item.artist || "SoundCloud") +
      (item.officialProfile ? " · официальный профиль" : "") +
      "</span>" +
      "</span>" +
      '<span class="sc-track-time">' + U.fmtTime(item.duration) + "</span>" +
      '<span class="sc-track-play"><svg class="icon"><use href="#i-play"/></svg></span>' +
      "</button>"
    );
  }

  function renderOfficial() {
    if (!el.officialResults) return;

    var artist = state.officialArtist
      ? UM.official.artists.find(function (item) {
          return item.id === state.officialArtist;
        })
      : null;

    if (state.officialLoading) {
      el.officialLabel.textContent = "ищу «" + (state.officialQuery || "…") + "»";
    } else if (artist) {
      el.officialLabel.textContent = artist.name;
    } else if (state.officialQuery) {
      el.officialLabel.textContent = "результаты · " + state.officialQuery;
    } else {
      el.officialLabel.textContent = "выберите артиста";
    }

    if (state.officialLoading) {
      el.officialResults.innerHTML =
        '<div class="sc-loading" role="status"><span class="sc-loader"></span>' +
        "<p>Ищу полные треки на SoundCloud…</p>" +
        '<div class="sc-skeleton"><i></i><i></i><i></i></div></div>';
      return;
    }

    if (state.officialError) {
      el.officialResults.innerHTML =
        '<div class="sc-empty">' +
        '<svg class="icon"><use href="#i-cloud"/></svg>' +
        '<p class="sc-empty-title">Не удалось загрузить</p>' +
        '<span class="sc-empty-text">' + U.esc(state.officialError) + "</span>" +
        '<button class="btn btn-ghost btn-sm" type="button" data-action="official-retry">Повторить</button>' +
        "</div>";
      return;
    }

    var result = state.officialResults;
    if (!result) {
      el.officialResults.innerHTML =
        '<div class="sc-empty">' +
        '<svg class="icon"><use href="#i-cloud"/></svg>' +
        '<p class="sc-empty-title">Выберите артиста</p>' +
        '<span class="sc-empty-text">Или введите имя в поиск. Полные треки откроются в плеере внутри приложения.</span>' +
        "</div>";
      return;
    }

    var allTracks = result.soundcloud || [];
    if (!allTracks.length) {
      var notes = (result.errors || []).filter(Boolean);
      el.officialResults.innerHTML =
        '<div class="sc-empty">' +
        '<svg class="icon"><use href="#i-cloud"/></svg>' +
        '<p class="sc-empty-title">Ничего не нашлось</p>' +
        '<span class="sc-empty-text">Попробуйте другое имя или напишите его латиницей. Цензурные версии скрыты.</span>' +
        (notes.length ? '<span class="sc-empty-text">' + U.esc(notes.join(" · ")) + "</span>" : "") +
        '<button class="btn btn-ghost btn-sm" type="button" data-action="official-retry">Повторить</button>' +
        "</div>";
      return;
    }

    var limit = Math.max(2, state.officialLimit || 40);
    var tracks = allTracks.slice(0, limit);
    var hero = tracks[0];
    var rest = tracks.slice(1);
    var html = '<div class="sc-featured">' + scHero(hero);
    if (rest.length) {
      html +=
        '<div class="sc-list-head"><span>ещё треки</span><b>' + (allTracks.length - 1) + "</b></div>" +
        '<div class="sc-list">' + rest.map(scTrackRow).join("") + "</div>";
    }
    if (allTracks.length > tracks.length) {
      html +=
        '<button class="btn btn-ghost sc-more" type="button" data-action="official-more">' +
        "Показать ещё " +
        Math.min(60, allTracks.length - tracks.length) +
        "</button>";
    }
    html += "</div>";
    el.officialResults.innerHTML = html;
  }

  function runOfficialSearch(value) {
    var query = String(value == null ? state.officialQuery : value).trim();
    state.officialQuery = query;

    if (!query) {
      state.officialLoading = false;
      state.officialError = "";
      state.officialResults = null;
      state.officialArtist = null;
      state.officialLimit = 40;
      renderOfficialChips();
      renderOfficial();
      return;
    }

    var artist = UM.official.resolve(query);
    state.officialArtist = artist && !artist.custom ? artist.id : null;
    state.officialLimit = 40;
    state.officialLoading = true;
    state.officialError = "";
    var token = ++state.officialToken;
    renderOfficialChips();
    renderOfficial();

    UM.official
      .search(query)
      .then(function (result) {
        if (token !== state.officialToken) return;
        state.officialLoading = false;
        state.officialResults = result;
        state.officialArtist = result.artist && !result.artist.custom ? result.artist.id : null;
        if (UM.soundcloud) UM.soundcloud.add(result.soundcloud, result.artist);
        renderOfficialChips();
        renderOfficial();
        setTimeout(scrollToOfficialResults, 80);
      })
      .catch(function (err) {
        if (token !== state.officialToken) return;
        state.officialLoading = false;
        state.officialResults = null;
        state.officialError = (err && err.message) || "Не удалось загрузить";
        renderOfficial();
        setTimeout(scrollToOfficialResults, 80);
      });
  }

  function scrollToOfficialResults() {
    if (state.tab !== "official" || !el.views || !el.officialLabel) return;
    var viewsBox = el.views.getBoundingClientRect();
    var labelBox = el.officialLabel.getBoundingClientRect();
    var top = el.views.scrollTop + (labelBox.top - viewsBox.top) - 14;
    if (top > 40) {
      try {
        el.views.scrollTo({ top: top, behavior: "smooth" });
      } catch (err) {
        el.views.scrollTop = top;
      }
    }
  }

  function playOfficialTrack(id) {
    var result = state.officialResults;
    var list = result ? result.soundcloud || [] : [];
    var item = list.find(function (track) {
      return track.id === id;
    });
    if (!item) return;

    if (UM.soundcloud) UM.soundcloud.add([item], result.artist);
    var catalogId = UM.soundcloud ? UM.soundcloud.idFor(item) : "sc-" + item.id;
    var track = UM.catalog.get(catalogId);
    if (!track) {
      track = UM.catalog.all().find(function (entry) {
        return entry.url === item.url;
      });
      if (track) catalogId = track.id;
    }
    if (!track) {
      UM.toast("Не удалось добавить трек в волну", "error");
      return;
    }

    startTrack(catalogId, true);
    renderOfficial();
    UM.toast("Играет в волне");
  }

  function updateOfficialPlayUI(playing) {
    var button = U.$('[data-action="official-playpause"]');
    if (!button) return;
    button.classList.toggle("is-playing", !!playing);
    button.setAttribute("aria-label", playing ? "Пауза" : "Играть");
  }

  function updateOfficialTimeline(position, duration) {
    if (!isFinite(position)) position = 0;
    if (!isFinite(duration)) duration = state.officialDuration || 0;
    state.officialDuration = duration || 0;
    if (el.officialTime) el.officialTime.textContent = U.fmtTime(position);
    if (el.officialDuration) el.officialDuration.textContent = U.fmtTime(duration);
    if (el.seekOfficial && !state.officialSeeking) {
      setRange(el.seekOfficial, duration > 0 ? position / duration : 0);
    }
  }

  function renderOfficialSheet() {
    var item = state.officialCurrent;
    if (!item) return;

    if (el.officialCoverImg) {
      if (item.artwork) {
        if (el.officialCoverImg.getAttribute("src") !== item.artwork) el.officialCoverImg.src = item.artwork;
        el.officialCoverImg.hidden = false;
      } else {
        el.officialCoverImg.hidden = true;
        el.officialCoverImg.removeAttribute("src");
      }
    }
    if (el.officialCoverGlyph) el.officialCoverGlyph.textContent = firstGlyph(item.title);
    if (el.officialBackdrop) {
      el.officialBackdrop.style.backgroundImage = item.artwork
        ? 'url("' + item.artwork.replace(/"/g, "%22") + '")'
        : "none";
    }
    if (el.officialTitle) el.officialTitle.textContent = item.title;
    if (el.officialChannel) {
      el.officialChannel.textContent =
        (item.artist || "SoundCloud") + (item.officialProfile ? " · официальный профиль" : "");
    }
    if (el.officialNote) {
      el.officialNote.textContent = item.officialProfile
        ? "Трек из официального профиля SoundCloud. Права остаются у правообладателя."
        : "Трек на SoundCloud. Права остаются у загрузившего или правообладателя.";
    }
    state.officialDuration = item.duration || 0;
    state.officialPlaying = false;
    state.officialSeeking = false;
    updateOfficialPlayUI(false);
    updateOfficialTimeline(0, state.officialDuration);
    renderOfficialQueue();
  }

  function renderOfficialQueue() {
    if (!el.officialQueue) return;
    var list = state.officialResults ? state.officialResults.soundcloud || [] : [];
    if (list.length < 2) {
      el.officialQueue.innerHTML = "";
      return;
    }

    var index = state.officialIndex < 0 ? 0 : state.officialIndex;
    var items = [];
    for (var i = 1; i < list.length && items.length < 3; i++) {
      items.push(list[(index + i) % list.length]);
    }

    el.officialQueue.innerHTML =
      '<div class="sc-queue-head"><span>далее</span><b>' + (list.length - 1) + "</b></div>" +
      items
        .map(function (item) {
          return (
            '<button class="sc-queue-row" type="button" data-action="play-official" data-id="' +
            U.esc(item.id) +
            '">' +
            '<span class="sc-queue-art">' + scArtwork(item, "sc-queue-glyph") + "</span>" +
            '<span class="sc-queue-meta"><strong>' + U.esc(item.title) + "</strong><span>" +
            U.esc(item.artist || "SoundCloud") +
            "</span></span>" +
            '<span class="sc-queue-time">' + U.fmtTime(item.duration) + "</span>" +
            '<svg class="icon"><use href="#i-play"/></svg>' +
            "</button>"
          );
        })
        .join("");
  }

  function destroyOfficialWidget() {
    if (state.officialWidget) {
      try {
        state.officialWidget.pause();
      } catch (err) {
        /* noop */
      }
      state.officialWidget = null;
    }
    state.officialPlaying = false;
    state.officialMountToken++;
    updateOfficialPlayUI(false);
  }

  function showOfficialFallback(frame) {
    if (!el.officialFallback || !frame) return;
    el.officialFallback.hidden = false;
    el.officialFallback.appendChild(frame);
    var sheet = U.$("#officialSheet");
    if (sheet) sheet.classList.add("is-fallback");
    if (el.officialNote) el.officialNote.textContent = "Плеер SoundCloud. Управление — в виджете.";
  }

  function mountOfficialWidget(item, autoplay) {
    destroyOfficialWidget();

    var wrap = el.officialFrameWrap;
    if (!wrap) return;
    wrap.innerHTML = "";
    if (el.officialFallback) {
      el.officialFallback.hidden = true;
      el.officialFallback.innerHTML = "";
    }
    var sheet = U.$("#officialSheet");
    if (sheet) sheet.classList.remove("is-fallback");

    var frame = document.createElement("iframe");
    frame.className = "sc-widget-iframe";
    frame.title = "SoundCloud";
    frame.src = UM.official.embedFor(item, autoplay);
    frame.setAttribute("allow", "autoplay; encrypted-media");
    frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    wrap.appendChild(frame);

    if (!UM.scPlayer) {
      showOfficialFallback(frame);
      return;
    }

    var mountToken = state.officialMountToken;

    UM.scPlayer
      .create(frame)
      .then(function (result) {
        if (mountToken !== state.officialMountToken) return;
        var SC = result.SC;
        var widget = result.widget;
        state.officialWidget = widget;

        widget.bind(SC.Widget.Events.READY, function () {
          if (mountToken !== state.officialMountToken) return;
          widget.getDuration(function (ms) {
            if (mountToken !== state.officialMountToken) return;
            state.officialDuration = (Number(ms) || 0) / 1000;
            updateOfficialTimeline(0, state.officialDuration);
          });
          if (autoplay) {
            try {
              widget.play();
            } catch (err) {
              /* noop */
            }
          }
        });

        widget.bind(SC.Widget.Events.PLAY, function () {
          if (mountToken !== state.officialMountToken) return;
          state.officialPlaying = true;
          updateOfficialPlayUI(true);
        });

        widget.bind(SC.Widget.Events.PAUSE, function () {
          if (mountToken !== state.officialMountToken) return;
          state.officialPlaying = false;
          updateOfficialPlayUI(false);
        });

        widget.bind(SC.Widget.Events.PLAY_PROGRESS, function (event) {
          if (mountToken !== state.officialMountToken || state.officialSeeking) return;
          var position = (event && event.currentPosition ? event.currentPosition : 0) / 1000;
          updateOfficialTimeline(position, state.officialDuration);
        });

        widget.bind(SC.Widget.Events.FINISH, function () {
          if (mountToken !== state.officialMountToken) return;
          officialStep(1);
        });

        widget.bind(SC.Widget.Events.ERROR, function () {
          if (mountToken !== state.officialMountToken) return;
          UM.toast("SoundCloud не дал воспроизвести трек", "error");
          showOfficialFallback(frame);
        });
      })
      .catch(function () {
        if (mountToken !== state.officialMountToken) return;
        showOfficialFallback(frame);
      });
  }

  function openOfficialItem(id) {
    var list = state.officialResults ? state.officialResults.soundcloud || [] : [];
    var index = list.findIndex(function (item) {
      return item.id === id;
    });
    if (index === -1) return;

    if (UM.player.playing()) UM.player.pause();

    state.officialIndex = index;
    state.officialCurrent = list[index];
    renderOfficialSheet();
    openSheet("officialSheet");
    mountOfficialWidget(state.officialCurrent, true);
    UM.tg.haptic("light");
  }

  function toggleOfficialPlay() {
    if (!state.officialWidget) return;
    if (state.officialPlaying) state.officialWidget.pause();
    else state.officialWidget.play();
  }

  function seekOfficial(ratio) {
    if (!state.officialWidget || !state.officialDuration) return;
    var value = U.clamp(ratio, 0, 1);
    state.officialWidget.seekTo(value * state.officialDuration * 1000);
    updateOfficialTimeline(value * state.officialDuration, state.officialDuration);
  }

  function officialStep(delta) {
    var list = state.officialResults ? state.officialResults.soundcloud || [] : [];
    if (!list.length) return;
    var index = state.officialIndex < 0 ? 0 : state.officialIndex;
    var next = (index + delta + list.length) % list.length;
    openOfficialItem(list[next].id);
  }

  function clearOfficialPlayer() {
    destroyOfficialWidget();
    state.officialCurrent = null;
    state.officialIndex = -1;
    state.officialDuration = 0;
    if (el.officialFrameWrap) el.officialFrameWrap.innerHTML = "";
    if (el.officialFallback) {
      el.officialFallback.hidden = true;
      el.officialFallback.innerHTML = "";
    }
    var sheet = U.$("#officialSheet");
    if (sheet) sheet.classList.remove("is-fallback");
    updateOfficialPlayUI(false);
  }

  /* ------------------------------------------------------------
     Импорт
     ------------------------------------------------------------ */

  function importNote(text, isError) {
    if (!el.importMsg) return;
    el.importMsg.textContent = text || "";
    el.importMsg.classList.toggle("is-error", !!isError);
  }

  function afterTracksRemoved(removedCurrent) {
    if (removedCurrent) {
      UM.player.pause();
      var track = UM.wave.rebuild();
      if (track) {
        state.currentId = track.id;
        UM.player.load(track, { autoplay: false });
      } else {
        state.currentId = null;
        UM.player.clear();
      }
    } else {
      UM.wave.refreshUpcoming();
    }
    renderAll();
  }

  /* ------------------------------------------------------------
     События
     ------------------------------------------------------------ */

  var actions = {
    tab: function (btn) {
      if (suppressTabClick) return;
      switchTab(btn.dataset.tab);
    },
    download: function (btn) {
      var id = btn.dataset.id || state.currentId;
      var track = id ? UM.catalog.get(id) : currentTrack();
      if (!track || !UM.downloads) return;
      if (UM.downloads.has(track.id)) { UM.toast("Уже скачано"); return; }
      if (UM.premium && !UM.premium.canDownload(UM.downloads.list().length)) {
        UM.toast("Лимит 30 треков. Оформи Premium за 99 ₽/мес", "error");
        openSheet("premiumSheet");
        renderPremium();
        return;
      }
      UM.downloads.download(track);
      UM.tg.haptic("light");
    },
    "play-download": function (btn) {
      var id = btn.dataset.id;
      if (!id) return;
      var user = UM.downloads ? UM.downloads.list() : [];
      var bundled = Array.isArray(UM.offlineBundled) ? UM.offlineBundled : [];
      var all = bundled.concat(user);
      var index = all.findIndex(function (item) { return item.id === id; });
      if (index === -1) return;
      var ids = all.map(function (item) { return item.id; });
      UM.wave.startQueue(ids, index, "Скачанное");
      var track = UM.catalog.get(id);
      if (track) UM.player.load(track, { autoplay: true, position: 0 });
      state.currentId = id;
      renderDownloads();
    },
    "remove-download": function (btn) {
      if (!UM.downloads) return;
      UM.downloads.remove(btn.dataset.id).then(function () { renderDownloads(); });
    },
    "clear-downloads": function () {
      if (!UM.downloads) return;
      UM.downloads.clear().then(function () { renderDownloads(); });
    },
    "open-premium": function () {
      openSheet("premiumSheet");
      renderPremium();
    },
    "login-telegram": function () {
      linkTelegramProfile();
    },
    "login-other": function () {
      if (el.profileSocialUrl) el.profileSocialUrl.focus();
      UM.toast("Вставь ссылку на профиль соцсети");
    },
    "paste-telegram": function () {
      if (applyClipboardProfile()) return;
      UM.toast("В боте нажми «Скопировать профиль», потом вернись сюда", "error");
    },
    "import-social": function () {
      var value = el.profileSocialUrl ? String(el.profileSocialUrl.value || "").trim() : "";
      if (!value) {
        if (el.profileSocialUrl) el.profileSocialUrl.focus();
        UM.toast("Вставь ссылку на профиль VK, Telegram или Instagram", "error");
        return;
      }
      UM.toast("Ищу профиль…");
      fetch("/api/social-avatar?url=" + encodeURIComponent(value))
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (!data || !data.ok || !data.image) throw new Error("not_found");
          UM.store.set(PROFILE_AVATAR_KEY, data.image);
          if (data.name) {
            UM.store.set(PROFILE_NAME_KEY, data.name);
            if (el.profileNameInput) el.profileNameInput.value = data.name;
          }
          renderProfile(null);
          renderProfileButton();
          UM.toast("Имя и аватар обновлены");
        })
        .catch(function () {
          UM.toast("Не нашёл аватар. Вставь прямую ссылку на картинку ниже", "error");
        });
    },
    "premium-plan": function (btn) {
      state.premiumPlan = btn.dataset.plan || "month";
      renderPremium();
      UM.tg.haptic("light");
    },
    "premium-buy": function () {
      if (!UM.premium) return;
      UM.premium.pay(state.premiumPlan);
      UM.toast("Оплата подключается. Активируй код или напиши в поддержку");
    },
    "premium-code": function () {
      if (!UM.premium) return;
      var code = el.premiumCode ? el.premiumCode.value : "";
      if (UM.premium.redeem(code, state.premiumPlan)) {
        if (el.premiumCode) el.premiumCode.value = "";
        UM.toast("Premium активирован");
        renderPremium();
      } else {
        UM.toast("Неверный код", "error");
      }
    },
    "premium-cancel": function () {
      if (!UM.premium) return;
      UM.premium.cancel();
      renderPremium();
      UM.toast("Premium отключён");
    },
    "official-artist": function (btn) {
      var artist = UM.official.artists.find(function (item) {
        return item.id === btn.dataset.id;
      });
      if (!artist) return;
      cancelOfficialSearch();
      state.officialArtist = artist.id;
      state.officialQuery = artist.name;
      if (el.officialSearch) el.officialSearch.value = artist.name;
      runOfficialSearch(artist.name);
    },
    "official-retry": function () {
      var query = state.officialQuery;
      if (!query && state.officialArtist) {
        var artist = UM.official.artists.find(function (item) {
          return item.id === state.officialArtist;
        });
        if (artist) query = artist.name;
      }
      if (query) runOfficialSearch(query);
    },
    "official-more": function () {
      state.officialLimit = Math.max(40, state.officialLimit || 40) + 60;
      renderOfficial();
    },
    theme: function (btn) {
      var theme = themeById(btn.dataset.theme);
      if (theme.premium && !(UM.premium && UM.premium.active())) {
        UM.toast("Тема «" + theme.name + "» доступна в Premium", "error");
        openSheet("premiumSheet");
        renderPremium();
        return;
      }
      applyTheme(theme.id);
      renderThemeChoices();
      UM.tg.haptic("light");
      UM.toast("Тема: " + theme.name);
    },
    "play-official": function (btn) {
      playOfficialTrack(btn.dataset.id);
    },
    "official-playpause": function () {
      toggleOfficialPlay();
    },
    "official-next": function () {
      officialStep(1);
    },
    "official-prev": function () {
      officialStep(-1);
    },
    "open-official-source": function () {
      if (!state.officialCurrent) return;
      openExternal(UM.official.sourceUrl(state.officialCurrent));
    },
    "lib-tab": function (btn) {
      if (suppressLibClick) return;
      switchLibTab(btn.dataset.lib);
      UM.tg.haptic("light");
    },
    "open-artist": function (btn) {
      var track = currentTrack();
      var name = btn.dataset.artist || (track ? track.artist : "");
      openArtistByName(name);
    },
    "play-artist": function () {
      playArtistByName(state.artistName);
    },
    "find-artist-tracks": function () {
      findArtistTracks(false);
    },
    "open-playlist": function (btn) {
      state.openPlaylistId = btn.dataset.id;
      renderPlaylistSheet();
      openSheet("playlistSheet");
    },
    "create-playlist": function () {
      if (state.openSheet !== "playlistPickerSheet") {
        state.playlistTrackId = null;
        state.playlistFromPicker = false;
      }
      state.playlistEditId = null;
      openPlaylistNameSheet("Новый плейлист", "Создать", "");
    },
    "rename-playlist": function () {
      var playlist = UM.playlists.get(state.openPlaylistId);
      if (!playlist) return;
      state.playlistFromPicker = false;
      state.playlistEditId = playlist.id;
      openPlaylistNameSheet("Переименовать", "Сохранить", playlist.name);
    },
    "save-playlist-name": function () {
      var value = String(el.playlistNameInput.value || "").trim();
      if (!value) {
        UM.toast("Введите название", "error");
        el.playlistNameInput.focus();
        return;
      }

      var playlist;
      if (state.playlistEditId) {
        playlist = UM.playlists.rename(state.playlistEditId, value);
        if (!playlist) {
          UM.toast("Не удалось переименовать", "error");
          return;
        }
        state.playlistEditId = null;
        state.playlistTrackId = null;
        state.playlistFromPicker = false;
        state.openPlaylistId = playlist.id;
        renderPlaylistSheet();
        openSheet("playlistSheet");
        UM.toast("Плейлист переименован");
        return;
      }

      playlist = UM.playlists.create(value);
      if (!playlist) {
        UM.toast("Лимит плейлистов: 100", "error");
        return;
      }

      var pendingTrack = state.playlistFromPicker ? state.playlistTrackId : null;
      state.playlistTrackId = null;
      state.playlistFromPicker = false;
      if (pendingTrack) {
        UM.playlists.addTrack(playlist.id, pendingTrack);
        renderPlaylists();
        closeSheets();
        UM.toast("Добавлено в «" + playlist.name + "»");
        return;
      }

      state.openPlaylistId = playlist.id;
      renderPlaylistSheet();
      openSheet("playlistSheet");
      UM.toast("Плейлист создан");
    },
    "delete-playlist": function (btn) {
      var playlist = UM.playlists.get(state.openPlaylistId);
      if (!playlist) return;
      armButton(btn, "Удалить", function () {
        UM.playlists.remove(playlist.id);
        state.openPlaylistId = null;
        closeSheets();
        renderPlaylists();
        UM.toast("Плейлист удалён");
      });
    },
    "play-playlist": function () {
      playPlaylist(state.openPlaylistId, 0);
    },
    "play-playlist-track": function (btn) {
      playPlaylist(btn.dataset.playlist, Number(btn.dataset.index) || 0);
    },
    "remove-playlist-track": function (btn) {
      var removed = UM.playlists.removeTrack(btn.dataset.playlist, btn.dataset.id);
      if (!removed) return;
      renderPlaylistSheet();
      UM.toast("Трек убран из плейлиста");
    },
    "add-to-playlist": function (btn) {
      var trackId = btn.dataset.id || state.currentId;
      var track = UM.catalog.get(trackId);
      if (!track) {
        UM.toast("Трек недоступен", "error");
        return;
      }
      state.playlistTrackId = track.id;
      state.playlistFromPicker = true;
      renderPlaylistPicker();
      openSheet("playlistPickerSheet");
    },
    "pick-playlist": function (btn) {
      var playlist = UM.playlists.get(btn.dataset.id);
      if (!playlist || !state.playlistTrackId) return;
      if (UM.playlists.hasTrack(playlist.id, state.playlistTrackId)) {
        UM.playlists.removeTrack(playlist.id, state.playlistTrackId);
        UM.toast("Убрано из «" + playlist.name + "»");
      } else {
        UM.playlists.addTrack(playlist.id, state.playlistTrackId);
        UM.toast("Добавлено в «" + playlist.name + "»");
      }
      renderPlaylistPicker();
    },
    "play-track": function (btn) {
      // На телефоне список может перерисоваться между касанием и click.
      // Запоминаем трек, который был под пальцем, чтобы не включить соседний.
      var id = btn.dataset.id;
      if (pressedPlayId && pressedPlayId !== id && UM.catalog.get(pressedPlayId)) {
        id = pressedPlayId;
      }
      pressedPlayId = "";
      startTrack(id, true);
    },
    "play-queue": function (btn) {
      playQueued(btn.dataset.id);
    },
    playpause: function () {
      togglePlay();
    },
    "toggle-mute": function () {
      UM.player.toggleMute();
      UM.tg.haptic("light");
    },
    "open-volume": function () {
      syncVolumeUI();
      openSheet("volumeSheet");
    },
    next: function () {
      advance(1, true);
    },
    prev: function () {
      advance(-1, false);
    },
    like: function (btn) {
      toggleLike(btn.dataset.id);
    },
    dislike: function (btn) {
      toggleDislike(btn.dataset.id);
    },
    "open-now": function () {
      openSheet("nowSheet");
    },
    "close-sheet": function () {
      closeSheets();
    },
    "open-settings": function () {
      openSheet("settingsSheet");
    },
    "open-profile": function () {
      sharedProfile = null;
      renderProfile(null);
      openSheet("profileSheet");
    },
    "open-wrapped": function () {
      renderWrapped();
      openSheet("wrappedSheet");
    },
    "share-wrapped": function () {
      generateWrappedCard(function (canvas) {
        if (!canvas) return;
        canvas.toBlob(function (blob) {
          if (!blob) return;
          var file = null;
          try { file = new File([blob], "uncut-wrapped.png", { type: "image/png" }); } catch (err) {}
          if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
            navigator.share({ files: [file], title: "Мой UNCUT 2026" }).catch(function () {});
            return;
          }
          downloadWrappedCanvas(canvas);
          UM.toast("Картинка сохранена — можно запостить в сторис");
        }, "image/png");
      });
    },
    "download-wrapped": function () {
      generateWrappedCard(function (canvas) {
        if (!canvas) return;
        downloadWrappedCanvas(canvas);
        UM.toast("Картинка сохранена");
      });
    },
    "share-profile": function () {
      shareProfile();
    },
    "open-privacy": function () {
      syncPrivacyUI();
      openSheet("privacySheet");
    },
    "open-stats": function () {
      state.statsQuery = "";
      if (el.statsSearch) el.statsSearch.value = "";
      renderStats();
      openSheet("statsSheet");
    },
    "reset-stats": function (btn) {
      armButton(btn, "Сбросить статистику", function () {
        UM.stats.reset();
        renderStats();
        renderSettings();
        UM.toast("Статистика прослушивания сброшена");
      });
    },
    "wave-from-track": function (btn) {
      var id = btn && btn.dataset ? btn.dataset.id : "";
      var track = id ? UM.catalog.get(id) : currentTrack();
      if (!track) {
        UM.toast("Нет трека для волны", "error");
        return;
      }
      switchTab("wave");
      var first = UM.wave.rebuild(track.id);
      if (first) {
        state.currentId = first.id;
        UM.player.load(first, { autoplay: true });
      }
      renderAll();
      UM.toast("Волна по треку: " + track.title);
    },
    "open-wave-settings": function () {
      openSheet("waveSheet");
    },
    "refresh-wave": function () {
      refreshWave();
    },
    "rebuild-wave": function () {
      rebuildWave();
    },
    "reset-wave-params": function () {
      UM.wave.setParams(0.55, 0.35);
      syncWaveSheet();
      renderAll();
      UM.toast("Настройки волны сброшены");
    },
    share: function () {
      shareCurrent();
    },
    "open-source": function () {
      var track = currentTrack();
      if (!track || !track.shareUrl) return;
      openExternal(track.shareUrl);
    },
    "clear-search": function () {
      state.query = "";
      el.searchInput.value = "";
      el.clearSearch.hidden = true;
      searchScToken++;
      clearTimeout(searchScTimer);
      clearTimeout(searchRenderTimer);
      renderSearch();
      el.searchInput.focus();
    },
    genre: function (btn) {
      state.genre = btn.dataset.genre || "all";
      state.randomSearchItems = null;
      renderSearch();
    },
    "shuffle-search": function () {
      state.randomSearchItems = null;
      renderSearch();
      UM.tg.haptic("light");
    },
    "artist-chip": function (btn) {
      var artist = UM.official.artists.find(function (item) {
        return item.id === btn.dataset.id;
      });
      if (!artist) return;
      state.query = artist.name;
      state.genre = "all";
      if (el.searchInput) el.searchInput.value = artist.name;
      if (el.clearSearch) el.clearSearch.hidden = false;
      renderSearch();
      UM.tg.haptic("light");
      if (UM.soundcloud && UM.soundcloud.importArtist) {
        UM.toast("Подгружаю " + artist.name + "…");
        setTimeout(function () {
          UM.soundcloud.importArtist(artist, 40).then(function () {
            if (state.query.trim() === artist.name) renderSearch();
          }).catch(function () {});
        }, 60);
      }
    },
    "pick-files": function () {
      if (el.fileInput) el.fileInput.click();
    },
    "connect-jamendo": function () {
      if (UM.jamendo.loading) return;

      var fail = function (err) {
        el.jamendoBtn.disabled = false;
        el.jamendoBtn.textContent = UM.jamendo.count() ? "Обновить каталог" : "Подключить каталог";
        el.jamendoStatus.textContent = err.message || "Не удалось загрузить каталог Jamendo.";
        el.jamendoStatus.classList.add("is-error");
        UM.toast("Jamendo: ошибка загрузки", "error");
      };

      if (UM.jamendo.proxy) {
        UM.jamendo.refresh().catch(fail);
        return;
      }

      var id = el.jamendoId.value.trim();
      if (!id) {
        el.jamendoStatus.textContent = "Вставьте Client ID из devportal.jamendo.com.";
        el.jamendoStatus.classList.add("is-error");
        UM.toast("Нужен Jamendo Client ID", "error");
        return;
      }

      UM.jamendo.connect(id).catch(fail);
    },
    "refresh-audius": function () {
      if (UM.audius.loading) return;
      UM.audius.refresh().catch(function (err) {
        el.audiusBtn.disabled = false;
        el.audiusBtn.textContent = UM.audius.count() ? "Обновить каталог" : "Подключить каталог";
        el.audiusStatus.textContent = err.message || "Не удалось загрузить каталог Audius.";
        el.audiusStatus.classList.add("is-error");
        UM.toast("Audius: ошибка загрузки", "error");
      });
    },
    "import-json": function () {
      var text = el.jsonInput ? el.jsonInput.value : "";
      if (!text.trim()) {
        importNote("Вставьте JSON-массив треков.", true);
        return;
      }
      var result = UM.importer.importJson(text);
      if (!result.ok) {
        importNote(result.error, true);
        UM.toast(result.error, "error");
        return;
      }
      el.jsonInput.value = "";
      importNote(
        "Добавлено в каталог: " + result.added + " " + plural(result.added, "трек", "трека", "треков") + ". Уже в поиске и волне."
      );
      UM.toast("Добавлено: " + result.added);
      renderAll();
    },
    "remove-local": function (btn) {
      var id = btn.dataset.id;
      UM.importer.removeLocal(id).then(function () {
        afterTracksRemoved(state.currentId === id);
        renderSettings();
        UM.toast("Файл удалён");
      });
    },
    "clear-local": function (btn) {
      armButton(btn, "Удалить все файлы", function () {
        UM.importer.clearLocal().then(function () {
          afterTracksRemoved(true);
          renderSettings();
          UM.toast("Локальные файлы удалены");
        });
      });
    },
    "clear-external": function (btn) {
      armButton(btn, "Очистить", function () {
        var count = UM.importer.clearExternal();
        afterTracksRemoved(!!(state.currentId && !UM.catalog.get(state.currentId)));
        renderAll();
        renderSettings();
        UM.toast(count ? "Импортированные ссылки удалены" : "Нечего удалять");
      });
    },
    "reset-profile": function (btn) {
      armButton(btn, "Сбросить профиль вкуса", function () {
        UM.wave.reset();
        renderAll();
        renderSettings();
        UM.toast("Профиль вкуса сброшен");
      });
    }
  };

  function bindEvents() {
    document.addEventListener(
      "pointerdown",
      function (event) {
        var actionable = event.target && event.target.closest
          ? event.target.closest("[data-action]")
          : null;
        pressedPlayId =
          actionable && actionable.dataset.action === "play-track"
            ? actionable.dataset.id
            : "";
      },
      true
    );

    document.addEventListener("click", function (event) {
      var target = event.target.closest("[data-action]");
      if (!target) return;
      var action = target.dataset.action;
      if (!actions[action]) return;
      event.preventDefault();
      actions[action](target, event);
    });

    document.addEventListener(
      "error",
      function (event) {
        var target = event.target;
        if (target && target.classList && target.classList.contains("cover-img")) {
          var fallback = target.getAttribute("data-fallback");
          if (fallback && target.getAttribute("src") !== fallback) {
            target.hidden = false;
            target.src = fallback;
          } else {
            target.hidden = true;
          }
        } else if (target && target.classList && target.classList.contains("official-thumb-img")) {
          target.hidden = true;
        }
      },
      true
    );

    document.addEventListener(
      "load",
      function (event) {
        var target = event.target;
        if (target && target.classList && (target.classList.contains("official-thumb-img") || target.classList.contains("cover-img"))) {
          target.classList.add("is-loaded");
        }
      },
      true
    );

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (state.openSheet) closeSheets();
        return;
      }
      if ((event.key === "Enter" || event.key === " ") && event.target.classList && event.target.classList.contains("track-row")) {
        event.preventDefault();
        event.target.click();
      }
    });

    if (el.searchInput) {
      el.searchInput.addEventListener("input", function () {
        state.query = el.searchInput.value;
        el.clearSearch.hidden = !state.query;
        if (!state.query.trim()) {
          searchScToken++;
          clearTimeout(searchScTimer);
          clearTimeout(searchRenderTimer);
          renderSearch();
        } else {
          scheduleSearchRender();
          scheduleSoundcloudSearch(state.query);
        }
      });
      el.searchInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          clearTimeout(searchScTimer);
          renderSearch();
          runSoundcloudSearch(state.query);
        }
      });
    }

    if (el.statsSearch) {
      el.statsSearch.addEventListener("input", function () {
        state.statsQuery = el.statsSearch.value;
        renderStats();
      });
    }

    if (el.officialSearch) {
      el.officialSearch.addEventListener("input", function () {
        var value = el.officialSearch.value;
        state.officialQuery = value;
        state.officialToken++;
        var resolved = UM.official.resolve(value);
        state.officialArtist = resolved && !resolved.custom ? resolved.id : null;
        renderOfficialChips();

        if (!value.trim()) {
          cancelOfficialSearch();
          state.officialToken++;
          state.officialLoading = false;
          state.officialError = "";
          state.officialResults = null;
          renderOfficial();
          return;
        }

        scheduleOfficialSearch(value);
      });

      el.officialSearch.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          cancelOfficialSearch();
          runOfficialSearch(el.officialSearch.value);
        }
      });
    }

    if (el.profileAvatarUrl) {
      el.profileAvatarUrl.addEventListener("change", function () {
        var value = String(el.profileAvatarUrl.value || "").trim();
        if (value && !/^https?:\/\//i.test(value)) {
          UM.toast("Нужна ссылка http(s)", "error");
          return;
        }
        UM.store.set(PROFILE_AVATAR_KEY, value);
        renderProfile(null);
        renderProfileButton();
        UM.toast(value ? "Аватар обновлён" : "Аватар сброшен");
      });
    }
    if (el.profileNameInput) {
      el.profileNameInput.addEventListener("input", function () {
        var value = el.profileNameInput.value.trim().slice(0, 40);
        nameSave(value);
        if (el.profileAvatarInitials) el.profileAvatarInitials.textContent = initialsFor(value || defaultProfileName());
        if (el.profileBtnInitials) el.profileBtnInitials.textContent = initialsFor(value || defaultProfileName());
      });
    }

    U.$$("[data-privacy]").forEach(function (input) {
      input.addEventListener("change", function () {
        var key = input.dataset.privacy;
        privacy[key] = input.checked;
        UM.store.set(PRIVACY_KEY, privacy);
        if (key === "enabled") {
          UM.toast(input.checked ? "Профиль можно шарить" : "Новые ссылки на профиль отключены");
        }
      });
    });

    [el.seekWave, el.seekNow, el.seekMini].forEach(function (input) {
      if (!input) return;
      input.addEventListener("input", function () {
        state.seeking = true;
        var ratio = Number(input.value) / 1000;
        previewSeek(ratio);
      });
      input.addEventListener("change", function () {
        var ratio = Number(input.value) / 1000;
        state.seeking = false;
        UM.player.seekRatio(ratio);
      });
    });

    if (el.volTrack) {
      var endVolumeDrag = function (event) {
        state.volumeDragging = false;
        try {
          if (el.volTrack.hasPointerCapture(event.pointerId)) {
            el.volTrack.releasePointerCapture(event.pointerId);
          }
        } catch (err) {
          /* noop */
        }
      };

      el.volTrack.addEventListener("pointerdown", function (event) {
        event.preventDefault();
        event.stopPropagation();
        state.volumeDragging = true;
        try {
          el.volTrack.setPointerCapture(event.pointerId);
        } catch (err) {
          /* noop */
        }
        setVolumeFromPointer(event.clientY);
      });

      el.volTrack.addEventListener("pointermove", function (event) {
        if (!state.volumeDragging) return;
        event.preventDefault();
        setVolumeFromPointer(event.clientY);
      });

      el.volTrack.addEventListener("pointerup", endVolumeDrag);
      el.volTrack.addEventListener("pointercancel", endVolumeDrag);

      el.volTrack.addEventListener("keydown", function (event) {
        var current = UM.player.volumeState().volume;
        if (event.key === "ArrowUp" || event.key === "ArrowRight") {
          event.preventDefault();
          UM.player.setVolume(current + 0.05);
        } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
          event.preventDefault();
          UM.player.setVolume(current - 0.05);
        } else if (event.key === "Home") {
          event.preventDefault();
          UM.player.setVolume(1);
        } else if (event.key === "End") {
          event.preventDefault();
          UM.player.setVolume(0);
        }
      });
    }

    if (el.seekOfficial) {
      el.seekOfficial.addEventListener("input", function () {
        state.officialSeeking = true;
        var ratio = Number(el.seekOfficial.value) / 1000;
        setRange(el.seekOfficial, ratio);
        if (el.officialTime) el.officialTime.textContent = U.fmtTime((state.officialDuration || 0) * ratio);
      });
      el.seekOfficial.addEventListener("change", function () {
        state.officialSeeking = false;
        seekOfficial(Number(el.seekOfficial.value) / 1000);
      });
    }

    [el.energyRange, el.noveltyRange].forEach(function (input) {
      if (!input) return;
      input.addEventListener("input", function () {
        var energy = Number(el.energyRange.value);
        var novelty = Number(el.noveltyRange.value);
        el.energyRange.style.setProperty("--p", energy + "%");
        el.noveltyRange.style.setProperty("--p", novelty + "%");
        el.energyValue.textContent = energy + "%";
        el.noveltyValue.textContent = novelty + "%";
        el.waveSummary.textContent = summaryText(energy, novelty);
      });
      input.addEventListener("change", function () {
        UM.wave.setParams(Number(el.energyRange.value) / 100, Number(el.noveltyRange.value) / 100);
        renderWave();
        UM.toast("Волна перенастроена");
      });
    });

    if (el.fileInput) {
      el.fileInput.addEventListener("change", async function () {
        var files = el.fileInput.files;
        el.fileInput.value = "";
        if (!files || !files.length) return;

        importNote("Импортирую файлы…");
        try {
          var result = await UM.importer.addFiles(files);
          var parts = [];
          if (result.added) parts.push("добавлено: " + result.added);
          if (result.skipped) parts.push("пропущено: " + result.skipped);
          if (result.failed) parts.push("ошибок: " + result.failed);
          var text = parts.join(" · ") || "Ничего не добавлено";
          importNote(text + (result.added ? ". Треки уже в поиске и волне." : "."), !result.added);
          if (result.added) UM.toast("Добавлено: " + result.added);
          renderAll();
          renderSettings();
        } catch (err) {
          importNote(err.message || "Не удалось импортировать файлы", true);
          UM.toast("Импорт не удался", "error");
        }
      });
    }

    if (el.urlForm) {
      el.urlForm.addEventListener("submit", function (event) {
        event.preventDefault();
        var result = UM.importer.addUrl({
          title: U.$("#urlTitle").value,
          artist: U.$("#urlArtist").value,
          url: U.$("#urlUrl").value,
          genres: U.$("#urlGenres").value,
          energy: U.$("#urlEnergy").value
        });
        if (!result.ok) {
          importNote(result.error, true);
          UM.toast(result.error, "error");
          return;
        }
        el.urlForm.reset();
        importNote("Трек добавлен. Он появится в поиске и может попасть в волну.");
        UM.toast("Трек добавлен");
        renderAll();
        renderSettings();
      });
    }
  }

  function bindPlaylistEvents() {
    UM.bus.on("playlists:changed", function () {
      renderPlaylists();
      if (state.openSheet === "playlistSheet") renderPlaylistSheet();
      if (state.openSheet === "playlistPickerSheet") renderPlaylistPicker();
    });

    UM.bus.on("covers:changed", function () {
      refreshCoverImages();
    });

    if (el.playlistNameInput) {
      el.playlistNameInput.addEventListener("keydown", function (event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        actions["save-playlist-name"]();
      });
    }
  }

  var lastAndroidSyncAt = 0;

  function syncAndroidPlayback(playing, force) {
    try {
      if (!window.UncutAndroid) return;
      var now = Date.now();
      if (!force && now - lastAndroidSyncAt < 850) return;

      var track = currentTrack();
      var id = track ? track.id : "";
      var profile = UM.wave && UM.wave.profile ? UM.wave.profile : null;
      var payload = {
        playing: !!playing,
        title: track ? String(track.title || "") : "",
        artist: track ? String(track.artist || "") : "",
        cover: track && track.image ? String(track.image) : "",
        position: Math.max(0, Math.round((UM.player.time() || 0) * 1000)),
        duration: Math.max(0, Math.round((UM.player.duration() || (track && Number(track.duration)) || 0) * 1000)),
        liked: !!(profile && profile.likes && profile.likes[id]),
        disliked: !!(profile && profile.dislikes && profile.dislikes[id])
      };

      lastAndroidSyncAt = now;
      if (window.UncutAndroid.updatePlayback) {
        window.UncutAndroid.updatePlayback(JSON.stringify(payload));
      } else if (window.UncutAndroid.setPlaying) {
        window.UncutAndroid.setPlaying(payload.playing, payload.title, payload.artist);
      }
    } catch (err) {
      /* веб-версия */
    }
  }

  function loadOfflineBundled() {
    try {
      if (!window.UncutAndroid || !UncutAndroid.offlineTracks) return;
      var raw = UncutAndroid.offlineTracks();
      var items = JSON.parse(raw || "[]");
      if (!Array.isArray(items) || !items.length) return;
      items.forEach(function (item) {
        if (!item || !item.id || !item.url) return;
        UM.catalog.addTracks([{
          id: item.id, title: item.title, artist: item.artist, album: item.album || "Офлайн",
          url: item.url, genres: ["offline"], moods: ["offline"], energy: 0.5,
          duration: item.duration || 0, image: item.image || "", cover: 0,
          source: "offline", shareUrl: "", license: item.license || ""
        }], "offline");
      });
      UM.offlineBundled = items;
      UM.bus.emit("offline:ready", { items: items });
    } catch (err) {}
  }

  function renderDownloads() {
    if (!el.downloadsList) return;
    var user = UM.downloads ? UM.downloads.list() : [];
    var bundled = Array.isArray(UM.offlineBundled) ? UM.offlineBundled : [];
    var items = bundled.concat(user);
    var total = user.reduce(function (sum, item) { return sum + (Number(item.size) || 0); }, 0);
    var totalAll = total + bundled.reduce(function (sum, item) { return sum + (Number(item.size) || 0); }, 0);
    if (el.downloadsSummary) el.downloadsSummary.hidden = !items.length;
    if (el.downloadsCount) el.downloadsCount.textContent = String(items.length);
    if (el.downloadsSize) el.downloadsSize.textContent = UM.downloads ? UM.downloads.fmtBytes(totalAll) : "";
    if (el.downloadsSub) {
      if (UM.premium && UM.premium.active()) {
        el.downloadsSub.textContent = "Premium · без лимита скачиваний";
      } else {
        el.downloadsSub.textContent = "Бесплатно · " + items.length + " из 30 треков";
      }
    }
    if (el.downloadsEmpty) el.downloadsEmpty.hidden = !!items.length;
    if (!items.length) { el.downloadsList.innerHTML = ""; return; }
    el.downloadsList.innerHTML = items.map(function (item) {
      var track = UM.catalog.get(item.id) || item;
      var active = state.currentId === item.id;
      var title = U.esc(item.title || track.title || "Без названия");
      var artist = U.esc(item.artist || track.artist || "");
      var size = item.bundled ? "встроено" : (UM.downloads ? UM.downloads.fmtBytes(item.size) : "");
      return (
        '<div class="track-row download-row' + (active ? " is-current" : "") + '" data-action="play-download" data-id="' + U.esc(item.id) + '" role="button" tabindex="0">' +
        '<div class="cover cover-xs" data-cover="' + (track.cover || 0) + '">' +
        coverImage(track) +
        '<span class="cover-glyph">' + glyphFor(track) + "</span>" +
        '<span class="row-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
        "</div>" +
        '<div class="track-row-meta">' +
        '<div class="track-row-title">' + title + (item.bundled ? ' <span class="offline-badge">офлайн</span>' : "") + "</div>" +
        '<div class="track-row-sub">' + artist + "</div>" +
        "</div>" +
        '<div class="download-row-side">' +
        '<span class="download-size">' + U.esc(size) + "</span>" +
        (item.bundled ? "" : '<button class="icon-btn" type="button" data-action="remove-download" data-id="' + U.esc(item.id) + '" aria-label="Удалить"><svg class="icon"><use href="#i-close"/></svg></button>') +
        "</div>" +
        "</div>"
      );
    }).join("");
    hydrateCovers();
  }

  function renderPremium() {
    if (!UM.premium) return;
    var premium = UM.premium;
    var plan = premium.plans[state.premiumPlan] || premium.plans.month;
    U.$$(".premium-plan").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.plan === state.premiumPlan);
    });
    if (el.premiumBuy) {
      el.premiumBuy.textContent = premium.active()
        ? "Продлить за " + plan.price + " ₽"
        : "Оформить за " + plan.price + " ₽";
    }
    if (el.premiumStatus) {
      el.premiumStatus.textContent = premium.active()
        ? premium.label() + " · Hi-Fi · без лимита"
        : "Бесплатный план · 30 треков · 96 kbps";
    }
    if (el.premiumCancel) el.premiumCancel.hidden = !premium.active();
    if (el.downloadsPremium) {
      var isActive = premium.active();
      el.downloadsPremium.classList.toggle("is-active", isActive);
      var strong = el.downloadsPremium.querySelector("strong");
      var span = el.downloadsPremium.querySelector("span");
      var btn = el.downloadsPremium.querySelector("button");
      if (strong) strong.textContent = isActive ? "UNCUT Premium активен" : "UNCUT Premium";
      if (span) span.textContent = isActive ? "Hi-Fi · скачивания без лимита" : "Hi-Fi и скачивания без лимита";
      if (btn) btn.textContent = isActive ? "Управлять" : "99 ₽/мес";
    }
    renderDownloads();
  }

  function bindPremiumEvents() {
    UM.bus.on("premium:changed", function () {
      renderPremium();
      if (!UM.premium.active() && document.documentElement.getAttribute("data-theme") === "glass") {
        applyTheme("vinyl");
        UM.toast("Тема «Жидкое стекло» доступна в Premium");
      }
      renderThemeChoices();
    });
    UM.bus.on("premium:pay", function () { UM.toast("Платёжка подключается. Пока — код активации"); });
  }



  function updateLibIndicator() {
    var indicator = U.$("#libIndicator");
    var active = U.$(".seg.is-active");
    if (!indicator || !active) return;
    var parent = active.parentElement;
    var parentRect = parent.getBoundingClientRect();
    var rect = active.getBoundingClientRect();
    indicator.style.width = rect.width + "px";
    indicator.style.transform = "translateX(" + (rect.left - parentRect.left) + "px)";
  }

  function bindLibDrag() {
    var bar = U.$(".segmented");
    if (!bar) return;
    var tabs = Array.prototype.slice.call(bar.querySelectorAll(".seg[data-lib]"));
    var indicator = U.$("#libIndicator");
    if (!tabs.length || !indicator) return;
    var drag = null;

    function targetAt(x) {
      var best = null;
      var bestDistance = Infinity;
      tabs.forEach(function (tab) {
        var rect = tab.getBoundingClientRect();
        var center = rect.left + rect.width / 2;
        var distance = Math.abs(x - center);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = tab;
        }
      });
      return best;
    }

    function paintAt(x) {
      var barRect = bar.getBoundingClientRect();
      var left = Math.max(8, Math.min(barRect.width - 8, x - barRect.left));
      var width = 30;
      if (drag && drag.moved) {
        width = Math.min(46, 28 + Math.abs(left - drag.startLeft) * 0.14);
      }
      indicator.style.transition = "none";
      indicator.style.width = width + "px";
      indicator.style.transform = "translateX(" + (left - width / 2) + "px)";
      var target = targetAt(x);
      if (target) {
        tabs.forEach(function (tab) {
          tab.classList.toggle("is-drag-target", tab === target);
        });
        if (target !== drag.target) {
          drag.target = target;
          UM.tg.haptic("light");
        }
      }
    }

    function finish() {
      if (!drag) return;
      var moved = drag.moved;
      var target = drag.target;
      drag = null;
      bar.classList.remove("is-dragging");
      tabs.forEach(function (tab) { tab.classList.remove("is-drag-target"); });
      indicator.style.transition = "";
      if (moved && target && target.dataset.lib !== state.libTab) {
        suppressLibClick = true;
        switchLibTab(target.dataset.lib);
        setTimeout(function () { suppressLibClick = false; }, 350);
      } else {
        updateLibIndicator();
      }
    }

    bar.addEventListener("pointerdown", function (event) {
      if (event.button !== 0) return;
      var tab = event.target && event.target.closest ? event.target.closest(".seg[data-lib]") : null;
      if (!tab) return;
      var barRect = bar.getBoundingClientRect();
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startLeft: event.clientX - barRect.left,
        moved: false,
        target: tab
      };
      try { bar.setPointerCapture(event.pointerId); } catch (err) { /* noop */ }
    });

    bar.addEventListener("pointermove", function (event) {
      if (!drag || event.pointerId !== drag.id) return;
      var dx = Math.abs(event.clientX - drag.startX);
      var dy = Math.abs(event.clientY - drag.startY);
      if (!drag.moved && dx > 4 && dx > dy) {
        drag.moved = true;
        bar.classList.add("is-dragging");
        UM.tg.haptic("light");
      }
      if (!drag.moved) return;
      paintAt(event.clientX);
      if (event.cancelable) event.preventDefault();
    }, { passive: false });

    bar.addEventListener("pointerup", finish);
    bar.addEventListener("pointercancel", finish);
    bar.addEventListener("click", function (event) {
      if (!suppressLibClick) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  function bindTabDrag() {
    var bar = U.$(".tabbar");
    if (!bar) return;
    var tabs = Array.prototype.slice.call(bar.querySelectorAll(".tab[data-tab]"));
    if (!tabs.length) return;
    var drag = null;
    var indicator = el.tabIndicator;

    function targetAt(x) {
      var best = null;
      var bestDistance = Infinity;
      tabs.forEach(function (tab) {
        var rect = tab.getBoundingClientRect();
        var center = rect.left + rect.width / 2;
        var distance = Math.abs(x - center);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = tab;
        }
      });
      return best;
    }

    function paintAt(x) {
      if (!indicator) return;
      var barRect = bar.getBoundingClientRect();
      var left = Math.max(8, Math.min(barRect.width - 8, x - barRect.left));
      var width = 30;
      if (drag && drag.moved) {
        var travel = Math.abs(left - drag.startLeft);
        width = Math.min(46, 28 + travel * 0.14);
      }
      indicator.style.transition = "none";
      indicator.style.width = width + "px";
      indicator.style.transform = "translateX(" + (left - width / 2) + "px)";
      var target = targetAt(x);
      if (target) {
        tabs.forEach(function (item) {
          item.classList.toggle("is-drag-target", item === target);
        });
        if (target !== drag.target) {
          drag.target = target;
          UM.tg.haptic("light");
        }
      }
    }

    function finish() {
      if (!drag) return;
      var moved = drag.moved;
      var target = drag.target;
      drag = null;
      bar.classList.remove("is-dragging");
      tabs.forEach(function (item) { item.classList.remove("is-drag-target"); });
      if (indicator) indicator.style.transition = "";
      if (moved && target && target.dataset.tab !== state.tab) {
        suppressTabClick = true;
        var current = U.$("[data-action='tab'].is-active");
        var direction = tabs.indexOf(target) > tabs.indexOf(current) ? 1 : -1;
        switchTab(target.dataset.tab, direction);
        setTimeout(function () { suppressTabClick = false; }, 350);
      } else {
        updateTabUI();
      }
    }

    bar.addEventListener("pointerdown", function (event) {
      if (event.button !== 0) return;
      var tab = event.target && event.target.closest ? event.target.closest(".tab[data-tab]") : null;
      if (!tab) return;
      var barRect = bar.getBoundingClientRect();
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startLeft: event.clientX - barRect.left,
        moved: false,
        target: tab
      };
      try { bar.setPointerCapture(event.pointerId); } catch (err) { /* noop */ }
    });

    bar.addEventListener("pointermove", function (event) {
      if (!drag || event.pointerId !== drag.id) return;
      var dx = Math.abs(event.clientX - drag.startX);
      var dy = Math.abs(event.clientY - drag.startY);
      if (!drag.moved && dx > 4 && dx > dy) {
        drag.moved = true;
        bar.classList.add("is-dragging");
        UM.tg.haptic("light");
      }
      if (!drag.moved) return;
      paintAt(event.clientX);
      if (event.cancelable) event.preventDefault();
    }, { passive: false });

    bar.addEventListener("pointerup", finish);
    bar.addEventListener("pointercancel", finish);
    bar.addEventListener("click", function (event) {
      if (!suppressTabClick) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  function bindSwipe() {
    if (!el.views) return;
    var order = ["wave", "search", "library", "downloads"];
    var swipe = { x: 0, y: 0, dx: 0, active: false };
    var views = el.views;

    function resetView() {
      var view = views.querySelector(".view.is-active");
      if (view) view.style.transform = "";
    }

    views.addEventListener("touchstart", function (event) {
      if (state.openSheet || event.touches.length !== 1) return;
      var target = event.target;
      if (target && target.closest && target.closest(".scroll-x, .range, input, textarea, .sheet, .miniplayer, .segmented")) return;
      swipe.x = event.touches[0].clientX;
      swipe.y = event.touches[0].clientY;
      swipe.dx = 0;
      swipe.active = true;
    }, { passive: true });

    views.addEventListener("touchmove", function (event) {
      if (!swipe.active) return;
      var dx = event.touches[0].clientX - swipe.x;
      var dy = event.touches[0].clientY - swipe.y;
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
      swipe.dx = dx;
      var view = views.querySelector(".view.is-active");
      if (view) {
        var shift = Math.max(-54, Math.min(54, dx * 0.28));
        view.style.transform = "translateX(" + shift + "px)";
      }
      if (event.cancelable) event.preventDefault();
    }, { passive: false });

    views.addEventListener("touchend", function () {
      if (!swipe.active) return;
      swipe.active = false;
      resetView();
      var dx = swipe.dx;
      swipe.dx = 0;
      if (Math.abs(dx) < 56) return;
      var index = order.indexOf(state.tab);
      if (index === -1) return;
      var next = dx < 0 ? index + 1 : index - 1;
      if (next < 0 || next >= order.length) return;
      switchTab(order[next], dx < 0 ? 1 : -1);
    }, { passive: true });

    views.addEventListener("touchcancel", function () {
      swipe.active = false;
      resetView();
    });

    window.addEventListener("resize", updateTabUI);
  }


  function bindCoverSwipe() {
    [el.waveCover, el.nowCover, el.miniCover].forEach(function (cover) {
      if (!cover || cover.dataset.swipeBound) return;
      cover.dataset.swipeBound = "1";

      var startX = 0;
      var startY = 0;
      var dx = 0;
      var active = false;
      var horizontal = false;
      var suppressClick = false;

      function reset() {
        active = false;
        horizontal = false;
        dx = 0;
        cover.classList.remove("is-swiping");
        cover.style.transform = "";
      }

      cover.addEventListener("touchstart", function (event) {
        if (event.touches.length !== 1) return;
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
        dx = 0;
        active = true;
        horizontal = false;
        suppressClick = false;
      }, { passive: true });

      cover.addEventListener("touchmove", function (event) {
        if (!active) return;
        var touch = event.touches[0];
        dx = touch.clientX - startX;
        var dy = touch.clientY - startY;
        if (!horizontal) {
          if (Math.abs(dx) < 12) return;
          if (Math.abs(dx) < Math.abs(dy) * 1.2) {
            active = false;
            dx = 0;
            return;
          }
          horizontal = true;
          cover.classList.add("is-swiping");
        }
        cover.style.transform = "translateX(" + Math.max(-72, Math.min(72, dx * 0.45)) + "px)";
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();
      }, { passive: false });

      function finish(event) {
        if (!active && !horizontal) return;
        var switched = horizontal && Math.abs(dx) >= 42;
        var direction = dx < 0 ? 1 : -1;
        var wasHorizontal = horizontal;
        reset();
        if (wasHorizontal) {
          if (event && event.cancelable) event.preventDefault();
          if (event) event.stopPropagation();
        }
        if (!switched) return;
        suppressClick = true;
        setTimeout(function () {
          suppressClick = false;
        }, 400);
        advance(direction, true);
      }

      cover.addEventListener("touchend", finish, { passive: false });
      cover.addEventListener("touchcancel", finish, { passive: false });

      cover.addEventListener("click", function (event) {
        if (!suppressClick) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }, true);
    });
  }

  function bindDownloadsEvents() {
    var lastToast = 0;
    UM.bus.on("downloads:changed", function () { if (state.tab === "downloads") renderDownloads(); });
    UM.bus.on("download:progress", function (data) {
      var now = Date.now();
      if (now - lastToast < 700) return;
      lastToast = now;
      UM.toast("Скачиваю: " + Math.round((data.progress || 0) * 100) + "%");
    });
    UM.bus.on("download:done", function (data) {
      UM.toast("Скачано: " + (data.track ? data.track.title : "трек"));
      if (state.tab === "downloads") renderDownloads();
    });
    UM.bus.on("download:error", function (data) { UM.toast(data.error || "Не удалось скачать", "error"); });
    UM.bus.on("offline:ready", function () { if (state.tab === "downloads") renderDownloads(); });
    UM.bus.on("download:limit", function () {
      UM.toast("Лимит 30 треков. Оформи Premium за 99 ₽/мес", "error");
      openSheet("premiumSheet");
      renderPremium();
    });
  }




  function refreshSystemMixer() {
    if (!el.systemMixer) return;
    if (!window.UncutAndroid || !window.UncutAndroid.getSystemVolumes) {
      el.systemMixer.hidden = true;
      return;
    }
    try {
      var data = JSON.parse(window.UncutAndroid.getSystemVolumes() || "{}");
      var rows = [
        ["music", el.mixerMusic, el.mixerMusicValue],
        ["notification", el.mixerNotification, el.mixerNotificationValue],
        ["alarm", el.mixerAlarm, el.mixerAlarmValue]
      ];
      var any = false;
      rows.forEach(function (row) {
        var item = data[row[0]];
        if (!item || !row[1]) return;
        any = true;
        var percent = Math.max(0, Math.min(100, Number(item.percent) || 0));
        setRange(row[1], percent / 100);
        if (row[2]) row[2].textContent = percent + "%";
      });
      el.systemMixer.hidden = !any;
    } catch (err) {
      el.systemMixer.hidden = true;
    }
  }

  function bindSystemMixer() {
    [
      ["music", el.mixerMusic],
      ["notification", el.mixerNotification],
      ["alarm", el.mixerAlarm]
    ].forEach(function (row) {
      var input = row[1];
      if (!input) return;
      input.addEventListener("input", function () {
        if (!window.UncutAndroid || !window.UncutAndroid.setSystemVolume) return;
        try {
          window.UncutAndroid.setSystemVolume(row[0], Math.round(Number(input.value) / 10));
        } catch (err) {
          /* noop */
        }
        refreshSystemMixer();
      });
    });
  }

  function bindNowVolume() {
    if (!el.nowVolume) return;
    var frame = 0;
    var pending = 1;
    el.nowVolume.addEventListener("input", function () {
      pending = U.clamp(Number(el.nowVolume.value) / 1000, 0, 1);
      if (frame) return;
      frame = requestAnimationFrame(function () {
        frame = 0;
        UM.player.setVolume(pending);
      });
    });
  }


  function bindSheetDrag() {
    U.$$(".sheet").forEach(function (sheet) {
      var panel = sheet.querySelector(".sheet-panel");
      var grab = sheet.querySelector(".sheet-grab");
      if (!panel || !grab) return;
      var startY = 0;
      var startX = 0;
      var lastY = 0;
      var startedAt = 0;
      var active = false;

      grab.addEventListener("touchstart", function (event) {
        if (state.openSheet !== sheet.id) return;
        var touch = event.touches && event.touches[0];
        if (!touch) return;
        startY = touch.clientY;
        lastY = startY;
        startX = touch.clientX;
        startedAt = Date.now();
        active = true;
        panel.classList.add("is-dragging");
        panel.style.transition = "none";
      }, { passive: true });

      grab.addEventListener("touchmove", function (event) {
        if (!active) return;
        var touch = event.touches && event.touches[0];
        if (!touch) return;
        var dy = Math.max(0, touch.clientY - startY);
        var dx = Math.abs(touch.clientX - startX);
        if (dy > 4 && dy > dx) {
          if (event.cancelable) event.preventDefault();
          lastY = touch.clientY;
          panel.style.transform = "translateY(" + Math.min(dy, window.innerHeight * 0.55) + "px)";
        }
      }, { passive: false });

      function finish(event) {
        if (!active) return;
        active = false;
        var touch = event.changedTouches && event.changedTouches[0];
        var endY = touch ? touch.clientY : lastY;
        var dy = Math.max(0, endY - startY);
        var elapsed = Math.max(1, Date.now() - startedAt);
        var velocity = dy / elapsed;
        panel.classList.remove("is-dragging");
        panel.style.transition = "";
        panel.style.transform = "";
        if (dy > 90 || (dy > 40 && velocity > 0.55)) {
          closeSheets();
        }
      }

      grab.addEventListener("touchend", finish);
      grab.addEventListener("touchcancel", finish);
    });
  }

  function bindNowSheetSwipe() {
    var panel = U.$("#nowPanel");
    if (!panel) return;
    var startY = 0;
    var startX = 0;
    var tracking = false;

    panel.addEventListener("touchstart", function (event) {
      if (state.openSheet !== "nowSheet") return;
      var target = event.target;
      if (target && target.closest && target.closest("button, input, .sheet-body")) return;
      var touch = event.touches && event.touches[0];
      if (!touch) return;
      startY = touch.clientY;
      startX = touch.clientX;
      tracking = startY < 190;
      if (tracking) panel.classList.add("is-dragging");
    }, { passive: true });

    panel.addEventListener("touchmove", function (event) {
      if (!tracking) return;
      var touch = event.touches && event.touches[0];
      if (!touch) return;
      var dy = touch.clientY - startY;
      var dx = Math.abs(touch.clientX - startX);
      if (dy > 0 && dx < 55) {
        panel.style.transform = "translateY(" + Math.min(dy, 150) + "px)";
      }
    }, { passive: true });

    panel.addEventListener("touchend", function (event) {
      if (!tracking) return;
      tracking = false;
      panel.classList.remove("is-dragging");
      var touch = event.changedTouches && event.changedTouches[0];
      var dy = touch ? touch.clientY - startY : 0;
      panel.style.transform = "";
      if (dy > 80) closeSheets();
    }, { passive: true });

    panel.addEventListener("touchcancel", function () {
      tracking = false;
      panel.classList.remove("is-dragging");
      panel.style.transform = "";
    }, { passive: true });
  }

  function bindPlayerEvents() {
    UM.bus.on("track:change", function (data) {
      var track = data.track;
      state.currentId = track.id;
      state.prevArmedAt = 0;
      UM.wave.markPlayed(track.id);
      updateProgress(0, UM.player.duration());
      renderPlaybackState();
      renderVolumeNow();
      if (state.tab === "downloads") renderDownloads();
      syncAndroidPlayback(UM.player.playing(), true);

      var switchNodes = [
        document.querySelector("#viewWave .wave-stage"),
        document.querySelector("#nowSheet .now-body"),
        document.querySelector("#miniplayer .mini-body")
      ].filter(Boolean);
      switchNodes.forEach(function (node) {
        node.classList.remove("track-switch");
        void node.offsetWidth;
        node.classList.add("track-switch");
      });
      clearTimeout(trackSwitchTimer);
      trackSwitchTimer = setTimeout(function () {
        switchNodes.forEach(function (node) {
          node.classList.remove("track-switch");
        });
      }, 520);

      if (!state.suppressSessionSave) saveSession();
      UM.tg.haptic("light");
    });

    UM.bus.on("player:state", function (data) {
      updatePlaybackIcons(data.playing);
      syncAndroidPlayback(data.playing, true);
      if (!data.playing) saveSession();
    });

    UM.bus.on("player:time", function (data) {
      updateProgress(data.time, data.duration);
      if (data.time > 1.5) state.errorStreak = 0;
      syncAndroidPlayback(UM.player.playing(), false);
    });

    UM.bus.on("player:meta", function (data) {
      el.waveDuration.textContent = U.fmtTime(data.duration);
      el.nowDuration.textContent = U.fmtTime(data.duration);
      syncAndroidPlayback(UM.player.playing(), true);
    });

    UM.bus.on("player:ended", function () {
      var track = currentTrack();
      if (track) UM.wave.complete(track.id);
      advance(1, false);
    });

    UM.bus.on("player:error", function (data) {
      state.errorStreak++;
      var failedId = data && data.track ? data.track.id : null;
      var manual = Date.now() - state.lastManualPick < 8000;

      // Не включаем «следующий» трек вместо выбранного.
      // Если трек не запустился, пользователь сам решит, что делать.
      if (manual || (data && data.track && data.track.source === "soundcloud")) {
        UM.toast("Не удалось включить этот трек. Попробуйте ещё раз", "error");
        return;
      }

      UM.toast("Не удалось загрузить трек", "error");
      if (state.errorStreak <= 3) {
        setTimeout(function () {
          if (!failedId || state.currentId === failedId) advance(1, false);
        }, 900);
      } else {
        UM.player.pause();
        UM.toast("Проверьте ссылку или подключение к сети", "error");
      }
    });

    UM.bus.on("player:blocked", function () {
      UM.toast("Нажмите ▶ ещё раз, чтобы включить звук");
    });

    UM.bus.on("player:fallback", function () {
      if (state.openSheet !== "nowSheet") openSheet("nowSheet");
      UM.toast("Официальный плеер SoundCloud");
    });

    UM.bus.on("player:playfail", function () {
      UM.toast("Не удалось запустить воспроизведение", "error");
    });

    UM.bus.on("media:next", function () {
      advance(1, true);
    });
    UM.bus.on("media:prev", function () {
      advance(-1, false);
    });
    UM.bus.on("media:like", function () {
      toggleLike(state.currentId);
      syncAndroidPlayback(UM.player.playing(), true);
    });
    UM.bus.on("media:dislike", function () {
      toggleDislike(state.currentId);
      syncAndroidPlayback(UM.player.playing(), true);
    });
    UM.bus.on("media:rewind", function () {
      UM.player.seek(Math.max(0, UM.player.time() - 15));
      syncAndroidPlayback(UM.player.playing(), true);
    });
    UM.bus.on("media:seek", function (data) {
      var position = data && isFinite(data.position) ? Number(data.position) / 1000 : 0;
      UM.player.seek(position);
      syncAndroidPlayback(UM.player.playing(), true);
    });
    UM.bus.on("media:stop", function () {
      UM.player.pause();
      if (window.UncutAndroid && window.UncutAndroid.stopPlayback) {
        window.UncutAndroid.stopPlayback();
      }
    });

    UM.bus.on("player:volume", syncVolumeUI);
    syncVolumeUI();
  }

  function bindCatalogEvents() {
    UM.bus.on("catalog:changed", function (data) {
      UM.wave.prune();

      if (UM.wave.queue.length === 0 && UM.catalog.count() > 0) {
        var track = UM.wave.rebuild();
        if (track) {
          state.currentId = track.id;
          UM.player.load(track, { autoplay: false });
        }
      }

      clearTimeout(catalogRenderTimer);
      catalogRenderTimer = setTimeout(function () {
        catalogRenderTimer = null;
        if (state.openSheet === "artistSheet") {
          renderArtistSheet();
          renderMini();
          return;
        }
        if (state.tab === "search") {
          renderSearch();
          renderMini();
          if (state.openSheet === "nowSheet") renderSheetData();
          return;
        }
        renderAll();
        if (state.openSheet === "playlistSheet") renderPlaylistSheet();
        if (state.openSheet === "playlistPickerSheet") renderPlaylistPicker();
        if (state.openSheet === "artistSheet") renderArtistSheet();
      }, 90);
    });

    UM.bus.on("profile:changed", function () {
      renderAll();
    });

    UM.bus.on("wave:changed", function () {
      renderWave();
      renderSheetData();
    });
  }

  function bindJamendoEvents() {
    UM.bus.on("jamendo:start", function () {
      if (!el.jamendoBtn) return;
      renderJamendo();
      el.jamendoBtn.disabled = true;
      el.jamendoBtn.textContent = "Загружаю каталог…";
      el.jamendoStatus.classList.remove("is-error");
      el.jamendoStatus.textContent = "Загружаю каталог…";
      renderWave();
      renderMini();
      renderSheetData();
    });

    UM.bus.on("jamendo:progress", function (data) {
      if (!el.jamendoStatus) return;
      el.jamendoStatus.textContent =
        "Загружаю " + data.step + "/" + data.totalSteps + " · добавлено " + data.added;
      el.jamendoBtn.textContent = "Загружаю " + Math.round((data.step / data.totalSteps) * 100) + "%";
      renderWave();
    });

    UM.bus.on("jamendo:done", function (data) {
      renderJamendo();
      renderAll();
      var text =
        "Jamendo: +" + data.added + " " + plural(data.added, "трек", "трека", "треков");
      if (data.errors) text += " · ошибок: " + data.errors;
      UM.toast(text);
    });

    UM.bus.on("jamendo:proxy-ready", function () {
      renderJamendo();
    });

    UM.bus.on("jamendo:unavailable", function () {
      renderJamendo();
      renderAll();
      if (!UM.jamendo.count()) {
        el.jamendoStatus.textContent = "Автозагрузка недоступна. Вставьте Client ID из devportal.jamendo.com.";
      }
    });
  }

  function bindAudiusEvents() {
    UM.bus.on("audius:start", function () {
      if (!el.audiusBtn) return;
      renderAudius();
      el.audiusBtn.disabled = true;
      el.audiusBtn.textContent = "Загружаю каталог…";
      el.audiusStatus.classList.remove("is-error");
      el.audiusStatus.textContent = "Загружаю каталог Audius…";
    });

    UM.bus.on("audius:progress", function (data) {
      if (!el.audiusStatus) return;
      el.audiusStatus.textContent =
        "Загружаю " + data.step + "/" + data.totalSteps + " · добавлено " + data.added;
      el.audiusBtn.textContent = "Загружаю " + Math.round((data.step / data.totalSteps) * 100) + "%";
    });

    UM.bus.on("audius:done", function (data) {
      renderAudius();
      renderAll();
      UM.toast(
        "Audius: +" + data.added + " " + plural(data.added, "трек", "трека", "треков") +
        (data.errors ? " · ошибок: " + data.errors : "")
      );
    });

    UM.bus.on("audius:unavailable", function () {
      renderAudius();
      if (!UM.audius.count()) {
        el.audiusStatus.textContent = "Audius недоступен. Попробуйте «Подключить каталог» позже.";
      }
    });
  }

  /* ------------------------------------------------------------
     Сессия
     ------------------------------------------------------------ */

  function restorePrefs() {
    var prefs = UM.store.get("prefs", null);
    if (prefs) {
      if (["wave", "search", "library", "downloads"].indexOf(prefs.tab) !== -1) state.tab = prefs.tab;
      if (["likes", "recent", "import"].indexOf(prefs.libTab) !== -1) state.libTab = prefs.libTab;
    }
    switchLibTab(state.libTab);
  }

  function restoreSession() {
    var session = UM.store.get("session", null);
    var fresh = session && Date.now() - (session.at || 0) < 7 * 24 * 60 * 60 * 1000;
    var sessionTrack = fresh && session && UM.catalog.get(session.id);
    if (sessionTrack && UM.wave.isJunkTrack && UM.wave.isJunkTrack(sessionTrack)) sessionTrack = null;

    state.restoring = true;

    if (sessionTrack) {
      var index = UM.wave.queue.findIndex(function (item) {
        return item.id === session.id;
      });
      if (index !== -1) {
        UM.wave.index = index;
        UM.wave.saveQueue();
      } else {
        UM.wave.rebuild(session.id);
        index = UM.wave.queue.findIndex(function (item) {
          return item.id === session.id;
        });
        if (index !== -1) UM.wave.index = index;
      }

      state.currentId = sessionTrack.id;
      state.suppressSessionSave = true;
      UM.player.load(sessionTrack, {
        autoplay: false,
        position: session.position || 0
      });
      state.suppressSessionSave = false;
    } else {
      var track = currentTrack();
      if (track) {
        state.currentId = track.id;
        state.suppressSessionSave = true;
        UM.player.load(track, { autoplay: false, position: 0 });
        state.suppressSessionSave = false;
      } else if (UM.catalog.count()) {
        UM.wave.rebuild();
        var first = currentTrack();
        if (first) {
          state.currentId = first.id;
          UM.player.load(first, { autoplay: false });
        }
      }
    }

    state.restoring = false;
    renderAll();
  }

  function saveSession() {
    if (state.suppressSessionSave || state.restoring) return;
    if (!state.currentId) return;
    UM.store.set("session", {
      id: state.currentId,
      position: UM.player.time(),
      at: Date.now()
    });
  }

  /* ------------------------------------------------------------ */

  if (document.readyState === "loading") {
    window.addEventListener("load", function () {
  setTimeout(hideBootSplash, 1600);
});

document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  UM.switchTab = switchTab;
  UM.closeSheets = closeSheets;
  UM.handleBack = function () {
    if (state.openSheet) {
      closeSheets();
      return "handled";
    }
    var history = state.tabHistory || [];
    var prev = null;
    while (history.length) {
      var candidate = history.pop();
      if (candidate && candidate !== state.tab) {
        prev = candidate;
        break;
      }
    }
    if (prev) {
      switchTab(prev, -1, true);
      return "handled";
    }
    if (state.tab !== "wave") {
      switchTab("wave", -1, true);
      return "handled";
    }
    return "exit";
  };
})();