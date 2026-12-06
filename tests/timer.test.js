// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 keiimai

// js/timer.js の試験。使い方：node tests/timer.test.js
'use strict';

var assert = require('assert');
var T = require('../js/timer.js');

// 日本時間の年月日時分秒を、1970 年からのミリ秒に直す
function jst(y, mo, d, h, mi, s) {
  return Date.UTC(y, mo - 1, d, h, mi, s || 0) - 9 * 3600 * 1000;
}

var tests = {
  '日本時間で時刻を出す（端末の時間帯に関係なく）': function () {
    assert.strictEqual(T.formatClock(jst(2026, 12, 6, 9, 5, 7), true), '9:05:07');
    assert.strictEqual(T.formatClock(jst(2026, 12, 6, 23, 59, 59)), '23:59');
  },
  '◯時◯分まで：今日のその時刻': function () {
    var now = jst(2026, 12, 6, 14, 10, 30);
    var t = T.targetFromTime(now, '14:45');
    assert.strictEqual(t.at, jst(2026, 12, 6, 14, 45));
    assert.strictEqual(t.nextDay, false);
  },
  '◯時◯分まで：過ぎていれば、翌日にせず「過ぎている」': function () {
    var now = jst(2026, 12, 6, 14, 10, 30);
    assert.strictEqual(T.targetFromTime(now, '14:10').past, true);
    // 「9:00」と打ったが 21 時のつもり、のような打ち間違い
    assert.strictEqual(T.targetFromTime(now, '9:00').past, true);
  },
  '◯時◯分まで：日本時間の 0 時前後（UTC では前日）': function () {
    var now = jst(2026, 12, 6, 23, 50);
    var t = T.targetFromTime(now, '0:15');
    assert.strictEqual(t.at, jst(2026, 12, 7, 0, 15));
    assert.strictEqual(t.nextDay, true);
    assert.strictEqual(T.targetFromTime(now, '6:00').past, true); // 翌日でも 6 時間より先は受け付けない
    var early = jst(2026, 12, 7, 2, 0); // UTC では 12 月 6 日 17 時
    assert.strictEqual(T.targetFromTime(early, '8:30').at, jst(2026, 12, 7, 8, 30));
  },
  '◯時◯分まで：おかしな入力': function () {
    assert.strictEqual(T.targetFromTime(0, ''), null);
    assert.strictEqual(T.targetFromTime(0, '25:00'), null);
    assert.strictEqual(T.targetFromTime(0, '12:60'), null);
  },
  '◯時◯分まで：区切りのよい時刻': function () {
    var now = jst(2026, 12, 6, 14, 8, 30);
    assert.strictEqual(T.nextRound(now, 5, 5 * 60000), '14:15');
    assert.strictEqual(T.nextRound(now, 10), '14:10');
    assert.strictEqual(T.nextRound(now, 60), '15:00');
    assert.strictEqual(T.nextRound(jst(2026, 12, 6, 23, 58), 5, 5 * 60000), '0:05');
  },
  '残りの表示': function () {
    assert.strictEqual(T.formatRemaining(300000), '05:00');
    assert.strictEqual(T.formatRemaining(299001), '05:00');
    assert.strictEqual(T.formatRemaining(299000), '04:59');
    assert.strictEqual(T.formatRemaining(1), '00:01');
    assert.strictEqual(T.formatRemaining(0), '00:00');
    assert.strictEqual(T.formatRemaining(-999), '00:00');
    assert.strictEqual(T.formatRemaining(-1000), '+00:01');
    assert.strictEqual(T.formatRemaining(3900000), '1:05:00');
  },
  '長さ：時間・分・秒': function () {
    assert.deepStrictEqual(T.splitSeconds(5415), { h: 1, m: 30, s: 15 });
    assert.strictEqual(T.joinSeconds(0, 90, 0), 5400);
    assert.deepStrictEqual(T.splitSeconds(T.joinSeconds(0, 90, 75)), { h: 1, m: 31, s: 15 });
    assert.strictEqual(T.joinSeconds('', '5', ''), 300);
    assert.strictEqual(T.joinSeconds(120, 0, 0), T.MAX_SECONDS);
    assert.strictEqual(T.joinSeconds(-1, 0, 0), 0);
    assert.strictEqual(T.durationLabel(5400000), '1時間30分');
    assert.strictEqual(T.durationLabel(300000), '5分');
    assert.strictEqual(T.durationLabel(45000), '45秒');
    assert.strictEqual(T.durationLabel(3615000), '1時間15秒');
    assert.strictEqual(T.formatRemaining(T.MAX_SECONDS * 1000), '99:59:59');
  },
  '予鈴の時刻': function () {
    assert.strictEqual(T.warnMs(60000), 10000);
    assert.strictEqual(T.warnMs(180000), 30000);
    assert.strictEqual(T.warnMs(300000), 60000);
    // 予鈴は、決めなければ鳴らない
    var s = T.startDuration(T.create(), 0, 600000);
    assert.strictEqual(T.hasPrebell(s), false);
    assert.strictEqual(T.tone(s, 539000), 'run');
    assert.strictEqual(T.tone(s, 540000), 'warn');
    // 残り 3 分で鳴らすと決めたら、予鈴のあとになるのも残り 3 分から
    s = T.startDuration(T.create(), 0, 600000, 180000);
    assert.strictEqual(T.hasPrebell(s), true);
    assert.strictEqual(T.tone(s, 419000), 'run');
    assert.strictEqual(T.tone(s, 420000), 'warn');
    // 全体より長い予鈴は鳴らさない
    assert.strictEqual(T.hasPrebell(T.startDuration(T.create(), 0, 120000, 180000)), false);
  },
  '◯分：始める・止める・再開する': function () {
    var s = T.startDuration(T.create(), 1000, 300000);
    assert.strictEqual(T.remaining(s, 1000), 300000);
    s = T.pause(s, 61000);
    assert.strictEqual(s.status, 'paused');
    assert.strictEqual(T.remaining(s, 999999), 240000);
    s = T.resume(s, 500000);
    assert.strictEqual(s.endAt, 740000);
    assert.strictEqual(T.tone(s, 500000), 'run');
    assert.strictEqual(T.tone(s, 690000), 'warn');
    assert.strictEqual(T.tone(s, 740000), 'over');
  },
  '進み具合（残り時間の棒）': function () {
    var s = T.startDuration(T.create(), 0, 200000);
    assert.strictEqual(T.progress(s, 0), 0);
    assert.strictEqual(T.progress(s, 50000), 0.25);
    assert.strictEqual(T.progress(s, 250000), 1);
    assert.strictEqual(T.progress(T.pause(s, 100000), 999999), 0.5);
    assert.strictEqual(T.progress(T.create(), 0), 0);
  },
  '◯時◯分まで：一時停止できない': function () {
    var now = jst(2026, 12, 6, 14, 0);
    var s = T.startUntil(T.create(), now, T.targetFromTime(now, '14:30'));
    assert.strictEqual(T.pause(s, now + 1000), s);
  },
  '時間を足す': function () {
    var s = T.startDuration(T.create(), 0, 60000);
    s = T.extend(s, 30000, 60000);
    assert.strictEqual(s.endAt, 120000);
    // 時間が過ぎてから足すと、今から数え直す
    s = T.extend(s, 150000, 60000);
    assert.strictEqual(s.endAt, 210000);
    assert.strictEqual(s.totalMs, 60000);
  },
  '保存した状態を読む': function () {
    var s = T.revive({ status: 'running', kind: 'until', endAt: 5000, totalMs: 4000, nextDay: true });
    assert.strictEqual(s.status, 'running');
    assert.strictEqual(s.kind, 'until');
    assert.strictEqual(T.revive({ status: 'running' }).status, 'idle');
    assert.strictEqual(T.revive(null).status, 'idle');
    assert.strictEqual(T.revive({ status: 'paused', kind: 'until', remainingMs: 1, totalMs: 2 }).status, 'idle');
  },
  'ほかの端末に渡す': function () {
    var s = T.startDuration(T.create(), 1796542500000, 300000, 60000);
    var text = T.toShare(s);
    assert.strictEqual(text, 'k=d&e=1796542800000&t=300&w=60');
    assert.deepStrictEqual(T.fromShare('#' + text), s);
    var now = jst(2026, 12, 6, 23, 50);
    var u = T.startUntil(T.create(), now, T.targetFromTime(now, '0:15'));
    var back = T.fromShare(T.toShare(u));
    assert.strictEqual(back.kind, 'until');
    assert.strictEqual(back.endAt, u.endAt);
    assert.strictEqual(back.nextDay, true);
    var p = T.fromShare(T.toShare(T.pause(s, 1796542600000)));
    assert.strictEqual(p.status, 'paused');
    assert.strictEqual(p.remainingMs, 200000);
    assert.strictEqual(T.toShare(T.create()), '');
    assert.strictEqual(T.fromShare(''), null);
    assert.strictEqual(T.fromShare('k=x&e=1&t=1'), null);
    assert.strictEqual(T.fromShare('k=d&e=abc&t=300'), null);
    assert.strictEqual(T.fromShare('k=d&e=1000&t=0'), null);
  }
};

var failed = 0;
Object.keys(tests).forEach(function (name) {
  try {
    tests[name]();
    console.log('ok   ' + name);
  } catch (e) {
    failed += 1;
    console.log('NG   ' + name + '\n     ' + e.message);
  }
});
console.log(failed ? failed + ' 件 失敗' : 'すべて通りました');
process.exitCode = failed ? 1 : 0;
