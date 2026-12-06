// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 keiimai

// 指で回して数を選ぶ欄（スマートフォン・タブレット用）。
// 縦に並べた数をスクロールで回し、真ん中の行に止まった数を選んだことにする（CSS の scroll-snap で行に吸い付く）
(function (root) {
  'use strict';

  var ITEM_PX = 44;   // 1 行の高さ（css/style.css の .wheel-item と同じ）
  var IDLE_MS = 150;  // スクロールが止まってから、回し終わったとみなすまでの間

  function clamp(node, n) {
    return Math.max(0, Math.min(node.children.length - 1, n));
  }

  // 今、真ん中の行にある数
  function value(node) {
    return clamp(node, Math.round(node.scrollTop / ITEM_PX));
  }

  // 0 から count - 1 までの数を並べ、回し終わるたびに onPick を呼ぶ
  function create(node, count, onPick) {
    for (var i = 0; i < count; i++) {
      var item = document.createElement('div');
      item.className = 'wheel-item';
      item.textContent = (i < 10 ? '0' : '') + i;
      node.appendChild(item);
    }
    node.wheelBusyUntil = 0;
    var timer = null;
    node.addEventListener('scroll', function () {
      node.wheelBusyUntil = Date.now() + IDLE_MS + 100;
      clearTimeout(timer);
      timer = setTimeout(onPick, IDLE_MS);
    }, { passive: true });
    // 押した行に回す
    node.addEventListener('click', function (e) {
      var index = Array.prototype.indexOf.call(node.children, e.target);
      if (index >= 0) {
        node.scrollTo({ top: index * ITEM_PX, behavior: 'smooth' });
      }
    });
    // キーボードの上下でも 1 つずつ動かせる
    node.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        node.scrollTop = clamp(node, value(node) + (e.key === 'ArrowUp' ? -1 : 1)) * ITEM_PX;
      }
    });
  }

  // 数を合わせて出す。回している最中は動かさない（指の動きと取り合わないように）
  function show(node, n) {
    if (Date.now() < node.wheelBusyUntil) {
      return;
    }
    var top = clamp(node, n) * ITEM_PX;
    if (Math.abs(node.scrollTop - top) > 1) {
      node.scrollTop = top;
    }
  }

  root.Wheel = { create: create, show: show, value: value };
})(this);
