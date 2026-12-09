/* playlists.js — пользовательские плейлисты, хранятся локально */
(function () {
  "use strict";

  var UM = window.UM;
  var KEY = "playlistsV1";
  var MAX_PLAYLISTS = 100;
  var MAX_TRACKS = 500;
  var list = [];

  function cleanName(value) {
    return String(value || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
  }

  function newId() {
    return (
      "pl-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 7)
    );
  }

  function sanitize(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim();
    if (!id) return null;
    var name = cleanName(raw.name) || "Мой плейлист";
    var trackIds = Array.isArray(raw.trackIds) ? raw.trackIds : [];
    var seen = new Set();
    trackIds = trackIds
      .map(function (value) {
        return String(value || "");
      })
      .filter(function (value) {
        if (!value || seen.has(value)) return false;
        seen.add(value);
        return true;
      })
      .slice(0, MAX_TRACKS);
    return {
      id: id,
      name: name,
      createdAt: Number(raw.createdAt) || Date.now(),
      trackIds: trackIds
    };
  }

  function load() {
    var saved = UM.store.get(KEY, []);
    if (!Array.isArray(saved)) saved = [];
    var seen = new Set();
    list = saved
      .map(sanitize)
      .filter(function (item) {
        if (!item || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
      .slice(0, MAX_PLAYLISTS)
      .sort(function (a, b) {
        return b.createdAt - a.createdAt;
      });
  }

  function save() {
    UM.store.set(KEY, list);
    UM.bus.emit("playlists:changed");
  }

  function get(id) {
    return (
      list.find(function (item) {
        return item.id === id;
      }) || null
    );
  }

  function all() {
    return list.slice();
  }

  function create(name) {
    if (list.length >= MAX_PLAYLISTS) return null;
    var playlist = {
      id: newId(),
      name: cleanName(name) || "Мой плейлист",
      createdAt: Date.now(),
      trackIds: []
    };
    list.unshift(playlist);
    save();
    return playlist;
  }

  function rename(id, name) {
    var playlist = get(id);
    if (!playlist) return null;
    var value = cleanName(name);
    if (!value) return null;
    playlist.name = value;
    save();
    return playlist;
  }

  function remove(id) {
    var before = list.length;
    list = list.filter(function (item) {
      return item.id !== id;
    });
    if (list.length !== before) {
      save();
      return true;
    }
    return false;
  }

  function hasTrack(id, trackId) {
    var playlist = get(id);
    return !!playlist && playlist.trackIds.indexOf(String(trackId)) !== -1;
  }

  function addTrack(id, trackId) {
    var playlist = get(id);
    var value = String(trackId || "");
    if (!playlist || !value) return false;
    if (playlist.trackIds.indexOf(value) !== -1) return false;
    if (playlist.trackIds.length >= MAX_TRACKS) return false;
    playlist.trackIds.push(value);
    save();
    return true;
  }

  function removeTrack(id, trackId) {
    var playlist = get(id);
    var value = String(trackId || "");
    if (!playlist) return false;
    var index = playlist.trackIds.indexOf(value);
    if (index === -1) return false;
    playlist.trackIds.splice(index, 1);
    save();
    return true;
  }

  function trackIds(id) {
    var playlist = get(id);
    return playlist ? playlist.trackIds.slice() : [];
  }

  function trackCount(id) {
    var playlist = get(id);
    if (!playlist) return 0;
    return playlist.trackIds.filter(function (trackId) {
      return !!UM.catalog.get(trackId);
    }).length;
  }

  UM.playlists = {
    init: function () {
      load();
    },
    all: all,
    get: get,
    create: create,
    rename: rename,
    remove: remove,
    addTrack: addTrack,
    removeTrack: removeTrack,
    hasTrack: hasTrack,
    trackIds: trackIds,
    trackCount: trackCount
  };
})();
