/* archive-worker.js — парсит 15-мегабайтный каталог Archive в фоне */
self.window = self;

try {
  importScripts("https://uncutmusic.vercel.app/catalog-archive.js");
  var list = Array.isArray(self.UM_EXTRA_TRACKS) ? self.UM_EXTRA_TRACKS : [];
  self.postMessage({ ok: true, list: list });
} catch (error) {
  self.postMessage({ ok: false, error: String(error) });
}
