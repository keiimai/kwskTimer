// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 keiimai

// 今の時刻。端末の時計がずれているときは、つながっている間にサーバーの時刻で合わせる
//
// サーバーの返事の Date 欄（秒まで）を読み、行き帰りの時間の半分を足して、端末とのずれを出す。
// ずれが 2 秒より小さいときは、端末の時計をそのまま使う（端末の方が細かく合っていることが多いため）。
// 出したずれは端末に残し、電波のない所でも 7 日の間は使う。
(function (root) {
  'use strict';

  var KEY = 'simple-timer:clock';
  var KEEP_MS = 7 * 24 * 60 * 60 * 1000;
  var MIN_OFFSET_MS = 2000;
  var MAX_ROUND_TRIP_MS = 1500;

  var offset = 0;
  var checkedAt = null;
  var listeners = [];

  try {
    var saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && isFinite(saved.offset) && Date.now() - saved.at < KEEP_MS) {
      offset = saved.offset;
      checkedAt = saved.at;
    }
  } catch (e) {
    // 読めなければ、端末の時計を使う
  }

  function now() {
    return Date.now() + offset;
  }

  function sync() {
    if (!root.fetch || navigator.onLine === false || location.protocol === 'file:') {
      return Promise.resolve(false);
    }
    var sent = Date.now();
    // HEAD はサービスワーカーが扱わないので、必ずサーバーまで届く
    return fetch('manifest.webmanifest?clock=' + sent, { method: 'HEAD', cache: 'no-store' }).then(function (response) {
      var back = Date.now();
      var header = response.headers.get('Date');
      if (!header || back - sent > MAX_ROUND_TRIP_MS) {
        return false;
      }
      // Date 欄は秒の切り捨てなので、その秒の真ん中とみなす
      var server = Date.parse(header) + 500;
      var diff = server - (sent + back) / 2;
      var next = Math.abs(diff) < MIN_OFFSET_MS ? 0 : Math.round(diff);
      var changed = next !== offset;
      offset = next;
      checkedAt = back;
      try {
        localStorage.setItem(KEY, JSON.stringify({ offset: offset, at: checkedAt }));
      } catch (e) {
        // 残せなくても、今は使える
      }
      if (changed) {
        listeners.forEach(function (fn) { fn(); });
      }
      return true;
    }).catch(function () {
      return false;
    });
  }

  root.Clock = {
    now: now,
    sync: sync,
    // 画面に出す説明
    status: function () {
      if (offset === 0) {
        return '';
      }
      var s = Math.round(offset / 1000);
      return '端末の時計を ' + (s > 0 ? '+' : '−') + Math.abs(s) + '秒 補正中';
    },
    onChange: function (fn) {
      listeners.push(fn);
    }
  };
})(this);
