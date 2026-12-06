// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 keiimai

// 電波のない所でも開けるように、このページのファイルを端末に残す（BLS計測器と同じやり方）
'use strict';

// このページで使うファイル。ファイルを足したり消したりしたら、ここも直す
var FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/timer.js',
  'js/clock.js',
  'js/sound.js',
  'js/qrcode.js',
  'js/wheel.js',
  'js/app.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

var TIMEOUT_MS = 3000;

// 同じサイト（github.io）にある別のアプリと混ざらないよう、保存場所の名前をページの場所で分ける
var CACHE = 'simple-timer:' + self.registration.scope;

// 保存の目印は、? 以降を除いた URL にする
function keyOf(url) {
  var u = new URL(url, self.registration.scope);
  return u.origin + u.pathname;
}

var OWN = new Set(FILES.map(keyOf));

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(FILES);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  // 時計合わせの HEAD は扱わない（必ずサーバーまで届ける）
  if (request.method !== 'GET') {
    return;
  }
  var key = keyOf(request.url);
  if (!OWN.has(key)) {
    return;
  }
  event.respondWith(networkThenCache(request, key));
});

// 新しいファイルがあればすぐ使い、返事がない・遅いときは保存しておいたものを使う
function networkThenCache(request, key) {
  return new Promise(function (resolve, reject) {
    var settled = false;

    function finish(response) {
      if (!settled) {
        settled = true;
        resolve(response);
      }
    }

    function fromCache() {
      return caches.match(key).then(function (cached) {
        if (cached) {
          finish(cached);
        }
        return cached;
      });
    }

    var timer = setTimeout(fromCache, TIMEOUT_MS);

    fetch(request, { cache: 'no-cache' }).then(function (response) {
      clearTimeout(timer);
      if (response.ok) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) {
          return cache.put(key, copy);
        });
      }
      finish(response);
    }, function (error) {
      clearTimeout(timer);
      fromCache().then(function (cached) {
        if (!cached && !settled) {
          settled = true;
          reject(error);
        }
      });
    });
  });
}
