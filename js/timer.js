// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 keiimai

// タイマーの状態と計算。画面や音には触れない（Node でも試せるように）
//
// 時刻はすべて「1970 年からのミリ秒」で持つ。日本時間（JST）は、そこに 9 時間を足して読む。
// 日本には夏時間がないので、端末の時間帯の設定にかかわらず、いつも 9 時間でよい。
(function (root) {
  'use strict';

  var JST_MS = 9 * 60 * 60 * 1000;
  var DAY_MS = 24 * 60 * 60 * 1000;

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  // 日本時間の年・月・日・時・分・秒
  function jstParts(ms) {
    var d = new Date(ms + JST_MS);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds()
    };
  }

  // 日本時間の「14:05」または「14:05:09」
  function formatClock(ms, withSeconds) {
    var p = jstParts(ms);
    var text = p.hour + ':' + pad(p.minute);
    return withSeconds ? text + ':' + pad(p.second) : text;
  }

  // 0 時をまたぐときだけ、翌日の時刻として受け付ける（23:50 に「0:15」など）。
  // それより先の翌日は、打ち間違い（「9:00」と打ったが 21 時のつもり、など）とみなして受け付けない
  var NEXT_DAY_LIMIT_MS = 6 * 60 * 60 * 1000;

  // 「14:05」を { hour, minute } に。おかしければ null
  function parseTime(text) {
    var m = /^(\d{1,2}):(\d{1,2})$/.exec(String(text || '').trim());
    if (!m) {
      return null;
    }
    var hour = Number(m[1]);
    var minute = Number(m[2]);
    if (hour > 23 || minute > 59) {
      return null;
    }
    return { hour: hour, minute: minute };
  }

  function timeText(hour, minute) {
    return hour + ':' + pad(minute);
  }

  // 「14:05」（日本時間）を、終わる時刻に直す。
  // 今日のその時刻がこれからなら、その時刻。過ぎていて、翌日のその時刻が 6 時間以内なら、翌日。
  // それ以外は past: true（もう過ぎている）
  function targetFromTime(nowMs, text) {
    var t = parseTime(text);
    if (!t) {
      return null;
    }
    var p = jstParts(nowMs);
    var at = Date.UTC(p.year, p.month, p.day, t.hour, t.minute) - JST_MS;
    if (at > nowMs) {
      return { at: at, nextDay: false, past: false };
    }
    if (at + DAY_MS - nowMs <= NEXT_DAY_LIMIT_MS) {
      return { at: at + DAY_MS, nextDay: true, past: false };
    }
    return { at: at, nextDay: false, past: true };
  }

  // 今から minAheadMs より先で、いちばん近い step 分の区切り（日本時間の「14:20」）
  function nextRound(nowMs, step, minAheadMs) {
    var p = jstParts(nowMs + (minAheadMs || 0));
    var total = p.hour * 60 + p.minute;
    var next = (Math.floor(total / step) + 1) * step % (24 * 60);
    return timeText(Math.floor(next / 60), next % 60);
  }

  // 残り時間の表示。「05:00」、1 時間以上は「1:05:00」。
  // 残りは切り上げ（始めた瞬間が 05:00、終わる瞬間に 00:00）、時間が過ぎたあとは切り捨てで数え上げる
  function formatRemaining(ms) {
    var seconds = ms > 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    var text = h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
    return (ms <= 0 && seconds > 0 ? '+' : '') + text;
  }

  // 長さは秒で持つ。いちばん長くて 99 時間 59 分 59 秒
  var MAX_SECONDS = 99 * 3600 + 59 * 60 + 59;

  function clampSeconds(n) {
    n = Math.round(Number(n));
    if (!isFinite(n) || n < 0) {
      return 0;
    }
    return Math.min(n, MAX_SECONDS);
  }

  // 秒を時間・分・秒に分ける（「90 分」と入れられても「1 時間 30 分」に直せるように）
  function splitSeconds(total) {
    total = clampSeconds(total);
    return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
  }

  function joinSeconds(h, m, s) {
    return clampSeconds((Number(h) || 0) * 3600 + (Number(m) || 0) * 60 + (Number(s) || 0));
  }

  // 「1時間30分」「5分」「45秒」。0 の所は書かない
  function durationLabel(ms) {
    var p = splitSeconds(Math.round(ms / 1000));
    var text = (p.h ? p.h + '時間' : '') + (p.m ? p.m + '分' : '') + (p.s ? p.s + '秒' : '');
    return text || '0秒';
  }

  // 予鈴を決めていないときに、「予鈴のあと」（tone が 'warn'）とみなす残り時間。短いタイマーほど早めにしない
  function warnMs(totalMs) {
    if (totalMs <= 60 * 1000) {
      return 10 * 1000;
    }
    if (totalMs <= 3 * 60 * 1000) {
      return 30 * 1000;
    }
    return 60 * 1000;
  }

  // 予鈴を鳴らすか（決めてあって、全体より短いとき）
  function hasPrebell(state) {
    return state.prebellMs > 0 && state.prebellMs < state.totalMs;
  }

  // 「予鈴のあと」になる残り時間。予鈴があれば予鈴の時刻、なければ warnMs
  function warnAt(state) {
    return hasPrebell(state) ? state.prebellMs : warnMs(state.totalMs);
  }

  // 状態。kind は 'duration'（◯分）か 'until'（◯時◯分まで）。
  // status は 'idle'（設定中）、'running'（動いている。時間が過ぎても止めるまでは running）、'paused'
  function create() {
    return { status: 'idle', kind: 'duration', endAt: null, totalMs: null, remainingMs: null, nextDay: false, prebellMs: 0 };
  }

  // prebellMs は予鈴の残り時間（0 なら鳴らさない）
  function startDuration(state, nowMs, durationMs, prebellMs) {
    return {
      status: 'running',
      kind: 'duration',
      endAt: nowMs + durationMs,
      totalMs: durationMs,
      remainingMs: null,
      nextDay: false,
      prebellMs: prebellMs || 0
    };
  }

  function startUntil(state, nowMs, target, prebellMs) {
    return {
      status: 'running',
      kind: 'until',
      endAt: target.at,
      totalMs: target.at - nowMs,
      remainingMs: null,
      nextDay: !!target.nextDay,
      prebellMs: prebellMs || 0
    };
  }

  // 一時停止は ◯分 のときだけ（◯時◯分まで は、時刻が決まっているので止めても意味がない）
  function pause(state, nowMs) {
    if (state.status !== 'running' || state.kind !== 'duration' || nowMs >= state.endAt) {
      return state;
    }
    return assign(state, { status: 'paused', remainingMs: state.endAt - nowMs, endAt: null });
  }

  function resume(state, nowMs) {
    if (state.status !== 'paused') {
      return state;
    }
    return assign(state, { status: 'running', endAt: nowMs + state.remainingMs, remainingMs: null });
  }

  // 時間を足す。もう時間が過ぎていれば、今から数え直す
  function extend(state, nowMs, addMs) {
    if (state.status === 'paused') {
      return assign(state, { remainingMs: state.remainingMs + addMs, totalMs: state.totalMs + addMs });
    }
    if (state.status !== 'running') {
      return state;
    }
    var base = Math.max(state.endAt, nowMs);
    var endAt = base + addMs;
    var left = state.endAt - nowMs;
    return assign(state, {
      endAt: endAt,
      totalMs: left > 0 ? state.totalMs + addMs : addMs
    });
  }

  function stop(state) {
    return assign(create(), { kind: state.kind });
  }

  // 残りのミリ秒。設定中は null。時間が過ぎると負になる
  function remaining(state, nowMs) {
    if (state.status === 'running') {
      return state.endAt - nowMs;
    }
    if (state.status === 'paused') {
      return state.remainingMs;
    }
    return null;
  }

  // 色。'run'（動いている）、'warn'（予鈴のあと）、'over'（時間が過ぎた）、'paused'、'idle'
  function tone(state, nowMs) {
    if (state.status === 'idle') {
      return 'idle';
    }
    if (state.status === 'paused') {
      return 'paused';
    }
    var left = remaining(state, nowMs);
    if (left <= 0) {
      return 'over';
    }
    if (left <= warnAt(state)) {
      return 'warn';
    }
    return 'run';
  }

  // どこまで進んだか（0〜1）。残り時間の棒と、画面の青の濃さに使う。時間が過ぎたら 1
  function progress(state, nowMs) {
    var left = remaining(state, nowMs);
    if (left === null || !(state.totalMs > 0)) {
      return 0;
    }
    return Math.max(0, Math.min(1, 1 - left / state.totalMs));
  }

  // 保存しておいた状態を読む。形がおかしければ設定中に戻す
  function revive(saved) {
    var s = create();
    if (!saved || typeof saved !== 'object') {
      return s;
    }
    if (saved.kind === 'until' || saved.kind === 'duration') {
      s.kind = saved.kind;
    }
    var prebellMs = isFinite(saved.prebellMs) && saved.prebellMs > 0 ? saved.prebellMs : 0;
    if (saved.status === 'running' && isFinite(saved.endAt) && isFinite(saved.totalMs)) {
      return assign(s, { status: 'running', endAt: saved.endAt, totalMs: saved.totalMs, nextDay: !!saved.nextDay, prebellMs: prebellMs });
    }
    if (saved.status === 'paused' && s.kind === 'duration' && isFinite(saved.remainingMs) && isFinite(saved.totalMs)) {
      return assign(s, { status: 'paused', remainingMs: saved.remainingMs, totalMs: saved.totalMs, prebellMs: prebellMs });
    }
    return s;
  }

  // ---- ほかの端末に渡す（QR コードの URL の # のあと） ----
  //
  // 終わる時刻そのもの（1970 年からのミリ秒）を渡すので、読み込んだ時刻にかかわらず、同じ残りになる。
  // 例：k=d&e=1796542800000&t=300&w=60
  //   k 種類（d 時間の長さ、u ◯時◯分まで）、e 終わる時刻、p 一時停止中の残り（ミリ秒）、
  //   t 全体の長さ（秒）、w 予鈴（秒。0 は鳴らさない）、n 翌日（1）

  function toShare(state) {
    if (state.status !== 'running' && state.status !== 'paused') {
      return '';
    }
    var parts = ['k=' + (state.kind === 'until' ? 'u' : 'd')];
    if (state.status === 'running') {
      parts.push('e=' + Math.round(state.endAt));
    } else {
      parts.push('p=' + Math.round(state.remainingMs));
    }
    parts.push('t=' + Math.round(state.totalMs / 1000));
    parts.push('w=' + Math.round((state.prebellMs || 0) / 1000));
    if (state.nextDay) {
      parts.push('n=1');
    }
    return parts.join('&');
  }

  // toShare の逆。読めなければ null
  function fromShare(text) {
    var q = {};
    String(text || '').replace(/^#/, '').split('&').forEach(function (pair) {
      var i = pair.indexOf('=');
      if (i > 0) {
        q[pair.slice(0, i)] = pair.slice(i + 1);
      }
    });
    var kind = q.k === 'u' ? 'until' : q.k === 'd' ? 'duration' : null;
    var total = Number(q.t);
    var prebell = q.w === undefined ? 0 : Number(q.w);
    if (!kind || !isFinite(total) || total <= 0 || !isFinite(prebell) || prebell < 0) {
      return null;
    }
    var base = { kind: kind, totalMs: total * 1000, prebellMs: prebell * 1000, nextDay: q.n === '1' };
    if (q.e !== undefined && /^\d+$/.test(q.e)) {
      return revive(assign(base, { status: 'running', endAt: Number(q.e) }));
    }
    if (q.p !== undefined && /^\d+$/.test(q.p) && kind === 'duration') {
      return revive(assign(base, { status: 'paused', remainingMs: Number(q.p) }));
    }
    return null;
  }

  function assign(base, changes) {
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    Object.keys(changes).forEach(function (k) { out[k] = changes[k]; });
    return out;
  }

  var api = {
    JST_MS: JST_MS,
    jstParts: jstParts,
    formatClock: formatClock,
    parseTime: parseTime,
    targetFromTime: targetFromTime,
    nextRound: nextRound,
    formatRemaining: formatRemaining,
    MAX_SECONDS: MAX_SECONDS,
    clampSeconds: clampSeconds,
    splitSeconds: splitSeconds,
    joinSeconds: joinSeconds,
    durationLabel: durationLabel,
    warnMs: warnMs,
    hasPrebell: hasPrebell,
    warnAt: warnAt,
    create: create,
    startDuration: startDuration,
    startUntil: startUntil,
    pause: pause,
    resume: resume,
    extend: extend,
    stop: stop,
    remaining: remaining,
    tone: tone,
    progress: progress,
    revive: revive,
    toShare: toShare,
    fromShare: fromShare
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.TimerCore = api;
  }
})(this);
