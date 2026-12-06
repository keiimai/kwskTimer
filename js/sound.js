// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 keiimai

// 音。音のファイルは使わず、Web Audio でベルの音を作る（電波がなくても鳴る）
//
// 鳴らす時刻が決まったら、先に音を「予約」しておく。予約した音は、画面の更新が止まりがちな
// 裏のタブでも、時刻どおりに鳴る。止めたり時間を足したりしたら、予約を取り消して入れ直す。
(function (root) {
  'use strict';

  var LATE_LIMIT_MS = 5000; // これより前に過ぎた音は、あとから鳴らさない

  var enabled = true;
  var ctx = null;
  var master = null;
  var planned = [];          // { key, at, nodes, when }
  var played = new Set();    // もう鳴った（鳴り始めた）音の key
  var listeners = [];

  // iPhone・iPad でも消音スイッチに関係なく鳴らす（Safari 16.4 から）
  try {
    if (navigator.audioSession) {
      navigator.audioSession.type = 'playback';
    }
  } catch (e) {
    // 使えなければ、消音スイッチに従う
  }

  // 音は、画面に触れたときなどの操作の中でないと使い始められない
  function unlock() {
    try {
      if (!ctx) {
        var Ctor = root.AudioContext || root.webkitAudioContext;
        if (!Ctor) {
          return;
        }
        ctx = new Ctor();
        master = ctx.createGain();
        master.gain.value = 0.9;
        master.connect(ctx.destination);
        ctx.onstatechange = notify;
      }
      if (ctx.state !== 'running') {
        ctx.resume().then(notify, function () {});
      }
      // iOS では、無音を一度鳴らすと確実に使えるようになる
      var buffer = ctx.createBuffer(1, 1, 22050);
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) {
      // 音が出せない端末でも、タイマーはそのまま使える
    }
  }

  ['pointerdown', 'touchend', 'keydown'].forEach(function (type) {
    root.addEventListener(type, unlock, true);
  });

  function ready() {
    return !!ctx && ctx.state === 'running';
  }

  function notify() {
    listeners.forEach(function (fn) { fn(); });
  }

  // ベルを 1 回打つ音。基音と、少し高い倍音を重ねて、ゆっくり消える
  function strike(when, base, volume, out) {
    var partials = [[1, 1], [2.0, 0.5], [3.01, 0.25], [4.16, 0.12]];
    var nodes = [];
    partials.forEach(function (p) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = base * p[0];
      var peak = volume * p[1];
      var length = 1.6 / Math.sqrt(p[0]);
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(peak, when + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
      osc.connect(gain);
      gain.connect(out);
      osc.start(when);
      osc.stop(when + length + 0.05);
      nodes.push(osc, gain);
    });
    return nodes;
  }

  // 予鈴は 1 回、終わりは 3 回を 2 組
  var PATTERNS = {
    warn: function (when, out) {
      return strike(when, 784, 0.35, out);
    },
    end: function (when, out) {
      var nodes = [];
      [0, 0.45, 0.9, 2.2, 2.65, 3.1].forEach(function (d) {
        nodes = nodes.concat(strike(when + d, 1047, 0.45, out));
      });
      return nodes;
    }
  };

  function schedule(key, kind, atMs, nowMs) {
    var bus = ctx.createGain();
    bus.connect(master);
    var delay = Math.max(0, (atMs - nowMs) / 1000);
    var when = ctx.currentTime + delay + 0.02;
    var nodes = PATTERNS[kind](when, bus);
    planned.push({ key: key, at: atMs, bus: bus, nodes: nodes, when: when });
  }

  function drop(item) {
    try {
      item.bus.disconnect();
      item.nodes.forEach(function (n) {
        if (n.stop) {
          try { n.stop(0); } catch (e) { /* もう止まっている */ }
        }
      });
    } catch (e) {
      // 取り消せなくても、音量の出口は外れている
    }
  }

  // 鳴らす予定を入れ直す。events は [{ key, kind: 'warn'|'end', at }]。
  // もう鳴り始めた音はそのまま。まだ鳴っていない予約は取り消して、今の時刻から入れ直す
  function plan(events, nowMs) {
    if (!ctx) {
      return;
    }
    var t = ctx.currentTime;
    planned = planned.filter(function (item) {
      if (item.when <= t) {
        played.add(item.key);
        return true;
      }
      drop(item);
      return false;
    });
    if (!enabled || !ready()) {
      return;
    }
    events.forEach(function (ev) {
      if (played.has(ev.key)) {
        return;
      }
      if (ev.at < nowMs - LATE_LIMIT_MS) {
        played.add(ev.key); // 端末が眠っていた間に過ぎた音は、遅れて鳴らさない
        return;
      }
      schedule(ev.key, ev.kind, ev.at, nowMs);
    });
  }

  // 予約も鳴っている音も、すべて止める
  function cancel() {
    planned.forEach(drop);
    planned = [];
    played = new Set();
  }

  function test() {
    unlock();
    if (!ready()) {
      return false;
    }
    var bus = ctx.createGain();
    bus.connect(master);
    PATTERNS.end(ctx.currentTime + 0.05, bus);
    setTimeout(function () { bus.disconnect(); }, 5000);
    return true;
  }

  root.Sound = {
    unlock: unlock,
    ready: ready,
    plan: plan,
    cancel: cancel,
    test: test,
    setEnabled: function (on) {
      enabled = !!on;
      if (!enabled) {
        cancel();
      }
    },
    onChange: function (fn) {
      listeners.push(fn);
    }
  };
})(this);
