// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 keiimai

// 画面。状態は TimerCore、時刻は Clock、音は Sound に任せ、ここではつなぐだけにする
(function (root) {
  'use strict';

  var T = root.TimerCore;
  var Clock = root.Clock;
  var Sound = root.Sound;
  var Wheel = root.Wheel;

  var STATE_KEY = 'simple-timer:state';
  var SETTINGS_KEY = 'simple-timer:settings';
  var STOP_CONFIRM_MS = 3000;
  var EXTEND_MS = 60 * 1000;
  var UNTIL_AHEAD_MS = 5 * 60 * 1000; // ◯時◯分まで を選んだときの時刻は、今から 5 分より先の区切り
  var STALE_MS = 60 * 60 * 1000;      // 終わって 1 時間より前のタイマーの QR コードは、読んでも出さない
  var NOTICE_MS = 8000;
  var QR_BORDER = 4;                  // QR コードの周りに要る白い余白（マス）
  // 動いている間の面の色。始めたときは白で、終わりに近づくほど少しずつ青く濃くなる
  var RUN_FROM = [0xff, 0xff, 0xff];
  var RUN_TO = [0x86, 0xb4, 0xe4];

  function $(id) {
    return document.getElementById(id);
  }

  var el = {
    app: $('app'),
    now: $('now'),
    clockNote: $('clock-note'),
    notice: $('notice'),
    stage: $('stage'),
    label: $('stage-label'),
    big: $('big'),
    message: $('message'),
    bar: $('bar'),
    barFill: $('bar-fill'),
    barMark: $('bar-mark'),
    audioHint: $('audio-hint'),
    setup: $('setup'),
    kindDuration: $('kind-duration'),
    kindUntil: $('kind-until'),
    panelDuration: $('panel-duration'),
    panelUntil: $('panel-until'),
    durH: $('dur-h'),
    durM: $('dur-m'),
    durS: $('dur-s'),
    untilH: $('until-h'),
    untilM: $('until-m'),
    durType: $('dur-type'),
    durWheel: $('dur-wheel'),
    wheelDh: $('wheel-dh'),
    wheelDm: $('wheel-dm'),
    wheelDs: $('wheel-ds'),
    untilType: $('until-type'),
    untilWheel: $('until-wheel'),
    wheelH: $('wheel-h'),
    wheelM: $('wheel-m'),
    live: $('live'),
    liveQr: $('live-qr'),
    reset: $('button-reset'),
    ask: $('ask'),
    askText: $('ask-text'),
    yes: $('button-yes'),
    no: $('button-no'),
    prebell: $('prebell'),
    prebellNote: $('prebell-note'),
    share: $('share'),
    shareButton: $('button-share'),
    shareQr: $('share-qr'),
    shareUrl: $('share-url'),
    sound: $('sound'),
    test: $('button-test'),
    main: $('button-main'),
    extend: $('button-extend'),
    stop: $('button-stop')
  };

  // ---- 保存 ----

  function load(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch (e) {
      return null;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      // 残せなくても、今は使える（プライベートブラウズなど）
    }
  }

  // 設定を読む。何も残っていなければ、はじめの設定
  function readSettings(s) {
    s = s || {};
    return {
      sound: s.sound !== false,
      // 予鈴（残り何秒で鳴らすか）。はじめは鳴らさない
      prebellSec: isFinite(s.prebellSec) && s.prebellSec > 0 ? s.prebellSec : 0,
      // 長さ（秒）。前の版で残した「分」も読む
      seconds: T.clampSeconds(isFinite(s.seconds) ? s.seconds : (s.minutes || 5) * 60) || 300,
      untilTime: typeof s.untilTime === 'string' ? s.untilTime : '',
      kind: s.kind === 'until' ? 'until' : 'duration'
    };
  }

  var settings = readSettings(load(SETTINGS_KEY));

  var state = T.revive(load(STATE_KEY));
  if (state.status === 'idle') {
    state.kind = settings.kind;
  }

  // 終わる時刻が、もう過ぎていたり空だったりしたら、今から 5 分より先の区切りにする
  // （前に入れた時刻が残っていて、知らないうちに翌日まで数えることがないように）
  function freshenUntil(now) {
    var target = untilTarget(now);
    if (!target || target.past) {
      settings.untilTime = T.nextRound(now, 5, UNTIL_AHEAD_MS);
    }
  }

  // ---- 変えるとき ----

  function commit(next) {
    state = next;
    save(STATE_KEY, state);
    replanSound();
    updateWakeLock();
    render();
  }

  function saveSettings() {
    save(SETTINGS_KEY, settings);
  }

  function replanSound() {
    if (state.status !== 'running' || !settings.sound) {
      Sound.cancel();
      return;
    }
    var now = Clock.now();
    var events = [];
    if (T.hasPrebell(state)) {
      events.push({ key: 'warn:' + state.endAt, kind: 'warn', at: state.endAt - state.prebellMs });
    }
    events.push({ key: 'end:' + state.endAt, kind: 'end', at: state.endAt });
    Sound.plan(events, now);
  }

  function untilTarget(now) {
    return T.targetFromTime(now, settings.untilTime);
  }

  freshenUntil(Clock.now());

  function start() {
    var now = Clock.now();
    var prebellMs = settings.prebellSec * 1000;
    Sound.unlock();
    if (settings.kind === 'until') {
      var target = untilTarget(now);
      if (target && !target.past) {
        commit(T.startUntil(state, now, target, prebellMs));
      }
    } else {
      if (settings.seconds > 0) {
        commit(T.startDuration(state, now, settings.seconds * 1000, prebellMs));
      }
    }
  }

  var stopArmedUntil = 0;

  function stop(confirmFirst) {
    var now = Date.now();
    if (confirmFirst && now > stopArmedUntil) {
      // 押し間違いで止まらないよう、もう一度押してもらう
      stopArmedUntil = now + STOP_CONFIRM_MS;
      render();
      setTimeout(render, STOP_CONFIRM_MS + 50);
      return;
    }
    stopArmedUntil = 0;
    commit(T.stop(state));
  }

  function onMain() {
    var now = Clock.now();
    if (state.status === 'idle') {
      start();
    } else if (state.status === 'paused') {
      commit(T.resume(state, now));
    } else if (T.remaining(state, now) <= 0) {
      stop(false);
    } else if (state.kind === 'duration') {
      commit(T.pause(state, now));
    }
  }

  // ---- 画面に出す ----

  // 2 つの色の間の色。rate が 0 なら from、1 なら to
  function mixColor(from, to, rate) {
    return 'rgb(' + from.map(function (c, i) {
      return Math.round(c + (to[i] - c) * rate);
    }).join(', ') + ')';
  }

  function setText(node, text) {
    if (node.textContent !== text) {
      node.textContent = text;
    }
  }

  function setValue(input, value) {
    if (input.value !== value) {
      input.value = value;
    }
  }

  function render() {
    var now = Clock.now();
    setText(el.now, T.formatClock(now, true));
    setText(el.clockNote, Clock.status());

    var idle = state.status === 'idle';
    var kind = idle ? settings.kind : state.kind;
    var tone = T.tone(state, now);
    var label = '';
    var big = '';
    var message = '';
    var canStart = true;

    if (idle) {
      if (kind === 'duration') {
        var ms = settings.seconds * 1000;
        if (ms > 0) {
          label = T.durationLabel(ms);
          big = T.formatRemaining(ms);
          message = T.formatClock(now + ms, true) + ' まで';
        } else {
          label = '時間の長さ';
          big = '00:00';
          message = '長さを入れてください';
          canStart = false;
        }
      } else {
        var target = untilTarget(now);
        if (target && target.past) {
          // もう過ぎた時刻は数えない
          label = T.formatClock(target.at) + ' まで';
          big = '--:--';
          canStart = false;
        } else if (target) {
          label = (target.nextDay ? '翌日 ' : '') + T.formatClock(target.at) + ' まで';
          big = T.formatRemaining(target.at - now);
        } else {
          label = '◯時◯分まで';
          big = '--:--';
          message = '終わる時刻を入れてください';
          canStart = false;
        }
      }
    } else {
      var left = T.remaining(state, now);
      big = T.formatRemaining(left);
      if (kind === 'until') {
        label = (state.nextDay ? '翌日 ' : '') + T.formatClock(state.endAt) + ' まで';
      } else {
        label = T.durationLabel(state.totalMs);
      }
      if (state.status === 'paused') {
        message = '一時停止中';
      } else if (left <= 0) {
        message = '時間です';
      } else if (kind === 'duration') {
        message = T.formatClock(state.endAt, true) + ' まで';
      }
    }

    setText(el.label, label);
    setText(el.big, big);
    setText(el.message, message);
    el.big.classList.toggle('long', big.length > 5);

    // 残り時間の棒。経過した分だけ左から伸び、予鈴の位置に印を付ける
    el.bar.hidden = idle;
    if (!idle) {
      el.barFill.style.width = (T.progress(state, now) * 100).toFixed(2) + '%';
      var marked = T.hasPrebell(state);
      el.barMark.hidden = !marked;
      if (marked) {
        el.barMark.style.left = ((1 - state.prebellMs / state.totalMs) * 100).toFixed(2) + '%';
      }
    }
    el.stage.className = 'stage tone-' + tone;
    var tinted = tone === 'run' || tone === 'warn';
    el.stage.style.backgroundColor = tinted ? mixColor(RUN_FROM, RUN_TO, T.progress(state, now)) : '';

    // 設定
    el.app.classList.toggle('running', !idle);
    el.setup.hidden = !idle;
    el.kindDuration.setAttribute('aria-pressed', String(settings.kind === 'duration'));
    el.kindUntil.setAttribute('aria-pressed', String(settings.kind === 'until'));
    el.panelDuration.hidden = settings.kind !== 'duration';
    el.panelUntil.hidden = settings.kind !== 'until';
    // 3 つの欄のどれかに打っている間は、どの欄も書き換えない（「90」分を打つ途中で時間の欄が変わらないように）
    var typing = [el.durH, el.durM, el.durS].indexOf(document.activeElement) >= 0;
    if (!typing) {
      var parts = T.splitSeconds(settings.seconds);
      [[el.durH, parts.h], [el.durM, parts.m], [el.durS, parts.s]].forEach(function (pair) {
        if (pair[0].value !== String(pair[1])) {
          pair[0].value = String(pair[1]);
        }
      });
    }
    var untilTyping = [el.untilH, el.untilM].indexOf(document.activeElement) >= 0;
    var untilParts = T.parseTime(settings.untilTime);
    if (!untilTyping && untilParts) {
      setValue(el.untilH, String(untilParts.hour));
      setValue(el.untilM, (untilParts.minute < 10 ? '0' : '') + untilParts.minute);
    }
    // 回して選ぶ欄は、見えているときだけ合わせる（隠れている欄はスクロールできない）
    if (touch && !el.panelDuration.hidden) {
      var durParts = T.splitSeconds(settings.seconds);
      Wheel.show(el.wheelDh, durParts.h);
      Wheel.show(el.wheelDm, durParts.m);
      Wheel.show(el.wheelDs, durParts.s);
    }
    if (touch && untilParts && !el.panelUntil.hidden) {
      Wheel.show(el.wheelH, untilParts.hour);
      Wheel.show(el.wheelM, untilParts.minute);
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-min]'), function (b) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.min) * 60 === settings.seconds));
    });
    setValue(el.prebell, String(settings.prebellSec));
    var plannedMs = kind === 'duration' ? settings.seconds * 1000 : (target && !target.past ? target.at - now : 0);
    el.prebellNote.hidden = !(settings.prebellSec > 0 && plannedMs > 0 && settings.prebellSec * 1000 >= plannedMs);

    // 動いている間は、参加者が読み込める QR コードをいつも出す。一時停止・＋1分をしたら描き直す
    el.live.hidden = idle;
    if (!idle) {
      var url = shareUrl();
      if (url !== liveUrl) {
        liveUrl = url;
        drawQr(el.liveQr, url);
      }
    }


    // 音
    setValue(el.sound, settings.sound ? 'on' : 'off');
    el.audioHint.hidden = !(state.status === 'running' && settings.sound && !Sound.ready() && tone !== 'over');

    // 下のボタン
    var over = state.status === 'running' && T.remaining(state, now) <= 0;
    var mainText = '開始';
    var mainClass = 'main start';
    var mainHidden = false;
    if (state.status === 'paused') {
      mainText = '再開';
    } else if (over) {
      mainText = '終了';
    } else if (state.status === 'running') {
      if (kind === 'duration') {
        mainText = '一時停止';
        mainClass = 'main press';
      } else {
        mainHidden = true;
      }
    }
    setText(el.main, mainText);
    el.main.className = mainClass;
    el.main.hidden = mainHidden;
    el.main.disabled = idle && !canStart;

    el.extend.hidden = idle;
    el.stop.hidden = idle || over;
    var armed = Date.now() <= stopArmedUntil;
    setText(el.stop, armed ? 'もう一度押すと停止' : '停止');
    el.stop.classList.toggle('armed', armed);
    el.stop.classList.toggle('wide', mainHidden);
  }

  // ---- 操作 ----

  el.main.addEventListener('click', onMain);
  el.stop.addEventListener('click', function () {
    stop(true);
  });
  el.extend.addEventListener('click', function () {
    commit(T.extend(state, Clock.now(), EXTEND_MS));
  });

  el.kindDuration.addEventListener('click', function () {
    settings.kind = 'duration';
    state = T.stop({ kind: 'duration' });
    saveSettings();
    render();
  });
  el.kindUntil.addEventListener('click', function () {
    settings.kind = 'until';
    freshenUntil(Clock.now());
    state = T.stop({ kind: 'until' });
    saveSettings();
    render();
  });

  function setSeconds(n) {
    settings.seconds = T.clampSeconds(n);
    saveSettings();
    render();
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-min]'), function (b) {
    b.addEventListener('click', function () {
      setSeconds(Number(b.dataset.min) * 60);
    });
  });

  // 打っている間は 3 つの欄をそのまま足し、欄を離れたら「90 分」を「1 時間 30 分」のように直す
  function readFields() {
    return T.joinSeconds(el.durH.value, el.durM.value, el.durS.value);
  }
  function selectOnFocus(input) {
    // 押したときに中身を選び、すぐ打ち直せるようにする
    input.addEventListener('focus', function () {
      try {
        input.select();
      } catch (e) {
        // 選べないブラウザでは、そのまま打てばよい
      }
    });
  }

  [el.durH, el.durM, el.durS].forEach(function (input) {
    input.addEventListener('input', function () {
      settings.seconds = readFields();
      saveSettings();
      render();
    });
    input.addEventListener('change', function () {
      input.blur();
      setSeconds(readFields());
    });
    input.addEventListener('blur', function () {
      render();
    });
    selectOnFocus(input);
  });

  // 終わる時刻。「時」だけ入れれば、分は 0 とみなす
  function setUntil(text) {
    settings.untilTime = text;
    saveSettings();
    render();
  }
  function readUntil() {
    var h = el.untilH.value.trim();
    var m = el.untilM.value.trim();
    return h === '' ? '' : h + ':' + (m === '' ? '0' : m);
  }
  [el.untilH, el.untilM].forEach(function (input) {
    input.addEventListener('input', function () {
      setUntil(readUntil());
    });
    input.addEventListener('change', function () {
      input.blur();
      setUntil(readUntil());
    });
    input.addEventListener('blur', function () {
      render();
    });
    selectOnFocus(input);
  });
  // スマートフォン・タブレット（指で操作する端末）では、長さと終わる時刻を回して選ぶ。PC では打ち込む
  var touch = !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches);

  if (touch) {
    Wheel.create(el.wheelDh, 100, function () {
      pickDuration();
    });
    Wheel.create(el.wheelDm, 60, function () {
      pickDuration();
    });
    Wheel.create(el.wheelDs, 60, function () {
      pickDuration();
    });
    Wheel.create(el.wheelH, 24, function () {
      pickUntil();
    });
    Wheel.create(el.wheelM, 60, function () {
      pickUntil();
    });
    el.durType.hidden = true;
    el.durWheel.hidden = false;
    el.untilType.hidden = true;
    el.untilWheel.hidden = false;
  }

  function pickDuration() {
    var seconds = T.joinSeconds(Wheel.value(el.wheelDh), Wheel.value(el.wheelDm), Wheel.value(el.wheelDs));
    if (seconds !== settings.seconds) {
      setSeconds(seconds);
    }
  }

  function pickUntil() {
    var m = Wheel.value(el.wheelM);
    var text = Wheel.value(el.wheelH) + ':' + (m < 10 ? '0' : '') + m;
    if (text !== settings.untilTime) {
      setUntil(text);
    }
  }

  el.prebell.addEventListener('change', function () {
    settings.prebellSec = Number(el.prebell.value) || 0;
    saveSettings();
    render();
  });

  // リセット：タイマーを止め、設定をすべてはじめに戻す。BLS計測器と同じく、確かめてから
  function openAsk() {
    setText(el.askText, state.status === 'idle' ? '設定をすべて元に戻しますか？' : 'タイマーを止めて、設定をすべて元に戻しますか？');
    el.ask.hidden = false;
    el.no.focus();
  }

  function closeAsk() {
    el.ask.hidden = true;
    el.reset.focus();
  }

  el.reset.addEventListener('click', openAsk);
  el.no.addEventListener('click', closeAsk);
  el.yes.addEventListener('click', function () {
    closeAsk();
    stopArmedUntil = 0;
    settings = readSettings(null);
    freshenUntil(Clock.now());
    saveSettings();
    Sound.setEnabled(settings.sound);
    commit(T.create());
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !el.ask.hidden) {
      closeAsk();
    }
  });

  el.sound.addEventListener('change', function () {
    settings.sound = el.sound.value !== 'off';
    Sound.setEnabled(settings.sound);
    saveSettings();
    replanSound();
    render();
  });

  el.test.addEventListener('click', function () {
    Sound.test();
  });

  // PC では、スペースキーでも大きなボタンを押せる
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (e.key === ' ' && tag !== 'INPUT' && tag !== 'BUTTON' && tag !== 'SELECT' && el.share.hidden && el.ask.hidden && !el.main.hidden && !el.main.disabled) {
      e.preventDefault();
      onMain();
    }
  });

  // ---- QR コード ----
  //
  // 数字の面の QR コード：動いているタイマーの終わる時刻を URL の # のあとに入れて渡す（T.toShare）。
  // サーバーを通さないので、一時停止・＋1分・停止は、読み込み直してもらう。
  // 見出しの［アプリを紹介］：このページの URL だけの QR コードを、画面いっぱいに出す。

  var liveUrl = '';

  function pageUrl() {
    return location.origin + location.pathname;
  }

  function shareUrl() {
    var q = T.toShare(state);
    return pageUrl() + (q ? '#' + q : '');
  }

  // 1 マス = 1 ピクセルで描き、画面では CSS で拡大する
  function drawQr(canvas, url) {
    var qr = root.QrCode.encode(url);
    var count = qr.size + QR_BORDER * 2;
    canvas.width = count;
    canvas.height = count;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, count, count);
    ctx.fillStyle = '#000';
    qr.modules.forEach(function (row, r) {
      row.forEach(function (dark, c) {
        if (dark) {
          ctx.fillRect(c + QR_BORDER, r + QR_BORDER, 1, 1);
        }
      });
    });
  }

  function openShare() {
    var url = pageUrl();
    drawQr(el.shareQr, url);
    setText(el.shareUrl, url);
    el.share.hidden = false;
    el.share.querySelector('.share-close').focus();
  }

  function closeShare() {
    el.share.hidden = true;
    el.shareButton.focus();
  }

  el.shareButton.addEventListener('click', openShare);
  // 画面全体を覆い、どこを押しても閉じる（下のボタンを押してしまわないように）
  el.share.addEventListener('click', closeShare);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !el.share.hidden) {
      closeShare();
    }
  });

  var noticeTimer = null;
  function notify(text) {
    setText(el.notice, text);
    el.notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () {
      el.notice.hidden = true;
    }, NOTICE_MS);
  }

  // QR コードから開いたとき。# のあとを読んで、同じタイマーを出す
  function openShared() {
    if (location.hash.length < 2) {
      return;
    }
    var shared = T.fromShare(location.hash);
    // # を消しておく（読み込み直したときに、もう一度読まないように）
    if (root.history && history.replaceState) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    if (!shared) {
      notify('QR コードのタイマーを読めませんでした');
      return;
    }
    if (shared.status === 'running' && T.remaining(shared, Clock.now()) < -STALE_MS) {
      notify('QR コードのタイマーは、もう終わっています');
      return;
    }
    stopArmedUntil = 0;
    settings.kind = shared.kind;
    saveSettings();
    commit(shared);
    notify('共有されたタイマーを出しています');
  }

  root.addEventListener('hashchange', openShared);

  // ---- 画面を暗くしない（Screen Wake Lock） ----

  var lock = null;
  var asking = false;

  function updateWakeLock() {
    var want = state.status !== 'idle' && document.visibilityState === 'visible';
    if (want && !lock && !asking && navigator.wakeLock) {
      asking = true;
      navigator.wakeLock.request('screen').then(function (l) {
        asking = false;
        lock = l;
        l.addEventListener('release', function () {
          lock = null;
        });
        if (state.status === 'idle') {
          l.release();
        }
      }, function () {
        asking = false;
      });
    } else if (!want && lock) {
      lock.release().catch(function () {});
      lock = null;
    }
  }

  // ---- 時計合わせ・裏から戻ったとき ----

  Clock.onChange(function () {
    replanSound();
    render();
  });
  Sound.onChange(function () {
    replanSound();
    render();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      Clock.sync();
      replanSound();
      render();
    }
    updateWakeLock();
  });
  root.addEventListener('online', function () {
    Clock.sync();
  });

  Sound.setEnabled(settings.sound);
  openShared();
  setInterval(render, 100);
  render();
  updateWakeLock();
  Clock.sync();

  // ---- 電波のない所でも開けるように ----

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    root.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {
        // 登録できなくても、タイマーはそのまま使える
      });
    });
  }
})(this);
