// Service Worker：オフラインでもアプリを開けるようにする
//
// 方針：ネットワーク優先。つながっていれば常に最新のファイルを使い、
//       つながらないとき（オフライン）だけ、前回保存したファイルを使う。
//       → コードを更新したのに古い画面が出る、という事故を防げる。
// GAS など別ドメインへの通信は一切さわらない（データのキャッシュは localStorage 側で行う）。

// ファイル構成を大きく変えたときは、この数字を上げると古いキャッシュが消える
const CACHE = 'schedule-app-v3';

// 最初に保存しておくファイル（アプリ本体）。新しいファイルを追加したらここにも足す
const APP_SHELL = [
  './',
  'index.html',
  'manifest.json',
  'css/style.css',
  'js/app.js',
  'js/config.js',
  'js/store.js',
  'js/util.js',
  'js/timeline.js',
  'js/tasks.js',
  'js/drag.js',
  'js/later.js',
  'js/menu.js',
  'js/sheet.js',
  'js/routines.js',
  'js/memos.js',
  'js/calendar.js',
  'js/gcal.js',
  'js/settings.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

// 古いバージョンのキャッシュを消す
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  // cache: 'no-cache' ＝ ブラウザ自身の一時保存を使わず、毎回サーバーに「更新されていないか」を確認する。
  // これがないと、ファイルごとに古さがバラバラになり、新旧のコードが混ざって画面が真っ白になることがある
  event.respondWith(
    fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }))
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
