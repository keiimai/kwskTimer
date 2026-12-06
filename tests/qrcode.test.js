// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2023-2026 keiimai

// js/qrcode.js の試験。使い方：node tests/qrcode.test.js
'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var QrCode = require('../js/qrcode.js');

// 答え（Python の qrcode で作った QR コード）は、ブラウザ向けのファイルなので、そのまま読み込む
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'qrcode.fixtures.js'), 'utf8'));

var failed = 0;
QR_FIXTURES.forEach(function (c) {
  var name = 'Python の qrcode と同じになる（型番 ' + c.version + '）';
  try {
    var qr = QrCode.encode(c.text);
    assert.strictEqual(qr.version, c.version);
    assert.strictEqual(qr.size, c.rows.length);
    var rows = qr.modules.map(function (row) {
      return row.map(function (dark) { return dark ? '1' : '0'; }).join('');
    });
    assert.strictEqual(rows.join('\n'), c.rows.join('\n'));
    console.log('ok   ' + name);
  } catch (e) {
    failed += 1;
    console.log('NG   ' + name + '\n     ' + e.message);
  }
});
console.log(failed ? failed + ' 件 失敗' : 'すべて通りました');
process.exitCode = failed ? 1 : 0;
