/* 抽取座号 · 抽签池纯逻辑（无 DOM、无 Electron 依赖）
 *
 * 为什么单独抽出来：原来这套逻辑（建池、抽号去重、记录、重置）全写死在 index.html 的
 * 内联脚本里，只有把整个 Electron 窗口开起来才能验证，Linux/CI 上根本测不了。
 * 抽成这个模块之后：浏览器里 index.html 用 <script src="pool.js"> 直接调，
 * Node 里 tests/pool.test.js require 它就能跑断言——同一份代码，两种用法。
 *
 * 用法（浏览器）：SeatPool.remainOf(80, [3, 7])
 * 用法（Node）：  const SeatPool = require('./pool.js')
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SeatPool = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MIN = 1;
  var MAX = 200;

  function validateTotal(n) {
    var v = Math.round(Number(n));
    if (!isFinite(v) || v < MIN || v > MAX) return null;
    return v;
  }

  /** 剩下没抽的号（升序）。drawn 里超出 1..total 的历史脏数据会被忽略。 */
  function remainOf(total, drawn) {
    var t = validateTotal(total) || 0;
    var used = {};
    (Array.isArray(drawn) ? drawn : []).forEach(function (n) {
      if (Number.isInteger(n) && n >= 1 && n <= t) used[n] = 1;
    });
    var out = [];
    for (var i = 1; i <= t; i++) if (!used[i]) out.push(i);
    return out;
  }

  /**
   * 从池子里挑一个号：池子还有多个时，避免连续两次抽到同一个号
   * （用户看到的观感是「怎么老是这个号」）。
   * rnd(n) 返回 [0, n) 的整数，由调用方注入（浏览器里是 CSPRNG，测试里是定值序列）。
   */
  function pick(remain, lastDraw, rnd) {
    if (!remain || remain.length === 0) return null;
    var final = remain[rnd(remain.length)];
    if (remain.length > 1) {
      var guard = 0;
      while (final === lastDraw && guard++ < 24) final = remain[rnd(remain.length)];
    }
    return final;
  }

  /** 把抽到的号记进 drawn（去重）。返回新的 drawn 与是否真的新增。 */
  function commit(drawn, n) {
    var list = Array.isArray(drawn) ? drawn.slice() : [];
    if (!Number.isInteger(n)) return { drawn: list, added: false };
    if (list.indexOf(n) !== -1) return { drawn: list, added: false };
    list.push(n);
    return { drawn: list, added: true };
  }

  /**
   * 撤回上一抽：把最后记进去的号放回池子。
   * 返回 { drawn, removed }，removed 为被撤回的号（没得撤时为 null）。
   */
  function undo(drawn) {
    var list = Array.isArray(drawn) ? drawn.slice() : [];
    if (list.length === 0) return { drawn: list, removed: null };
    var n = list.pop();
    return { drawn: list, removed: n };
  }

  /** 一句话汇总，菜单里显示「已抽 5 个（按顺序）：3、7、1、9、2」用。 */
  function exportText(drawn) {
    var list = Array.isArray(drawn) ? drawn : [];
    if (list.length === 0) return '还没有抽过';
    return '已抽 ' + list.length + ' 个（按顺序）：' + list.join('、');
  }

  return {
    MIN: MIN,
    MAX: MAX,
    validateTotal: validateTotal,
    remainOf: remainOf,
    pick: pick,
    commit: commit,
    undo: undo,
    exportText: exportText
  };
});
