/* importer.js — локальные файлы (IndexedDB), ссылки и JSON-каталог */
(function () {
  "use strict";

  var UM = window.UM;
  var U = UM.util;

  var DB_NAME = "uncut-music";
  var DB_STORE = "files";
  var dbPromise = null;
  var objectUrls = new Map();
  var initialized = false;

  var AUDIO_EXTENSIONS = /\.(mp3|m4a|aac|wav|ogg|oga|flac|opus|webm)$/i;

  function openDb() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise(function (resolve) {
      if (!window.indexedDB) {
        resolve(null);
        return;
      }
      var request;
      try {
        request = indexedDB.open(DB_NAME, 1);
      } catch (err) {
        resolve(null);
        return;
      }

      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = function () {
        resolve(request.result);
      };
      request.onerror = function () {
        console.warn("[idb:open]", request.error);
        resolve(null);
      };
      request.onblocked = function () {
        resolve(null);
      };
    });

    return dbPromise;
  }

  function getAllFiles(db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(DB_STORE, "readonly");
      var request = tx.objectStore(DB_STORE).getAll();
      request.onsuccess = function () {
        resolve(request.result || []);
      };
      request.onerror = function () {
        reject(request.error);
      };
    });
  }

  function putFile(db, record) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(DB_STORE, "readwrite");
      tx.objectStore(DB_STORE).put(record);
      tx.oncomplete = function () {
        resolve(true);
      };
      tx.onerror = function () {
        reject(tx.error);
      };
      tx.onabort = function () {
        reject(tx.error || new Error("Транзакция отменена"));
      };
    });
  }

  function deleteFile(db, id) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(DB_STORE, "readwrite");
      tx.objectStore(DB_STORE).delete(id);
      tx.oncomplete = function () {
        resolve(true);
      };
      tx.onerror = function () {
        reject(tx.error);
      };
    });
  }

  function parseFileName(name) {
    var clean = String(name || "Трек")
      .replace(AUDIO_EXTENSIONS, "")
      .replace(/_/g, " ")
      .replace(/^\s*\d{1,3}[\s.\-–—]+/, "")
      .trim();

    var match = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (match) {
      return { artist: match[1].trim(), title: match[2].trim() };
    }
    return { artist: "Мой файл", title: clean || "Трек" };
  }

  function trackFromRecord(record, url) {
    var meta = parseFileName(record.name);
    return {
      id: "local-" + record.id,
      title: meta.title,
      artist: meta.artist,
      album: "Локальный файл",
      url: url,
      genres: ["local"],
      moods: ["personal"],
      energy: 0.5,
      cover: parseInt(U.hash(record.id), 36) % 7,
      source: "local",
      local: true,
      fileName: record.name,
      added: record.added || Date.now()
    };
  }

  function validateAudioUrl(raw) {
    var url;
    try {
      url = new URL(String(raw || "").trim());
    } catch (err) {
      return "";
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.href;
  }

  var I = (UM.importer = {
    init: async function () {
      if (initialized) return;
      initialized = true;

      var db = await openDb();
      if (!db) return;

      var records = [];
      try {
        records = await getAllFiles(db);
      } catch (err) {
        console.warn("[importer:getAll]", err);
        return;
      }

      var list = [];
      records.forEach(function (record) {
        if (!record || !record.id || !record.blob) return;
        var oldUrl = objectUrls.get(record.id);
        if (!oldUrl) {
          oldUrl = URL.createObjectURL(record.blob);
          objectUrls.set(record.id, oldUrl);
        }
        list.push(trackFromRecord(record, oldUrl));
      });

      if (list.length) UM.catalog.addTracks(list, "local");
    },

    addFiles: async function (fileList) {
      var files = Array.prototype.slice.call(fileList || []);
      var result = { added: 0, skipped: 0, failed: 0 };

      if (!files.length) return result;

      var db = await openDb();
      if (!db) {
        throw new Error("Браузер не дал доступ к IndexedDB — файлы не сохранятся.");
      }

      for (var i = 0; i < files.length; i++) {
        var file = files[i];
        var isAudio =
          (file.type && file.type.indexOf("audio/") === 0) || AUDIO_EXTENSIONS.test(file.name || "");
        if (!isAudio) {
          result.skipped++;
          continue;
        }

        var record = {
          id: U.uid(),
          name: file.name || "track.mp3",
          type: file.type || "",
          size: file.size || 0,
          added: Date.now(),
          blob: file
        };

        try {
          await putFile(db, record);
          var url = URL.createObjectURL(file);
          objectUrls.set(record.id, url);
          var added = UM.catalog.addTracks([trackFromRecord(record, url)], "local");
          if (added) result.added++;
          else {
            URL.revokeObjectURL(url);
            objectUrls.delete(record.id);
            result.skipped++;
          }
        } catch (err) {
          console.warn("[importer:add]", err);
          result.failed++;
        }
      }

      return result;
    },

    addUrl: function (data) {
      var url = validateAudioUrl(data && data.url);
      if (!url) {
        return { ok: false, error: "Нужна прямая http(s)-ссылка на аудиофайл." };
      }
      if (!data.title || !String(data.title).trim()) {
        return { ok: false, error: "Укажите название трека." };
      }

      var energy = parseFloat(data.energy);
      var added = UM.catalog.addTracks(
        [
          {
            title: data.title,
            artist: data.artist || "Неизвестный",
            url: url,
            genres: U.array(data.genres),
            moods: ["imported"],
            energy: isFinite(energy) ? energy : 0.5
          }
        ],
        "external",
        { persistExternal: true }
      );

      if (!added) return { ok: false, error: "Такой трек уже есть в каталоге." };
      return { ok: true };
    },

    importJson: function (text) {
      var parsed;
      try {
        parsed = JSON.parse(String(text || "").replace(/^\uFEFF/, ""));
      } catch (err) {
        return { ok: false, error: "Это не валидный JSON." };
      }

      var list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.tracks) ? parsed.tracks : null;
      if (!list) {
        return { ok: false, error: "Ожидается массив треков или объект с полем tracks." };
      }
      if (list.length > 500) list = list.slice(0, 500);

      var added = UM.catalog.addTracks(list, "external", { persistExternal: true });
      if (!added) {
        return { ok: false, error: "Ни один трек не добавлен: проверьте поля url, title и artist." };
      }
      return { ok: true, added: added };
    },

    removeLocal: function (catalogId) {
      var key = String(catalogId || "").replace(/^local-/, "");
      if (!key) return Promise.resolve(false);

      return openDb().then(function (db) {
        var cleanup = function () {
          var url = objectUrls.get(key);
          if (url) {
            URL.revokeObjectURL(url);
            objectUrls.delete(key);
          }
          UM.catalog.removeById("local-" + key);
        };

        if (!db) {
          cleanup();
          return true;
        }
        return deleteFile(db, key)
          .then(function () {
            cleanup();
            return true;
          })
          .catch(function (err) {
            console.warn("[importer:remove]", err);
            cleanup();
            return true;
          });
      });
    },

    clearLocal: function () {
      return openDb().then(function (db) {
        var finish = function () {
          objectUrls.forEach(function (url) {
            URL.revokeObjectURL(url);
          });
          objectUrls.clear();
          UM.catalog.removeBySource("local");
        };

        if (!db) {
          finish();
          return;
        }
        return getAllFiles(db)
          .then(function (records) {
            return Promise.all(
              records.map(function (record) {
                return deleteFile(db, record.id).catch(function () {});
              })
            );
          })
          .then(finish)
          .catch(finish);
      });
    },

    clearExternal: function () {
      var count = UM.catalog.externalCount();
      UM.catalog.removeBySource("external");
      UM.store.remove("externalTracks");
      return count;
    }
  });
})();
