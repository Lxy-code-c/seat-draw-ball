#!/usr/bin/env node
/* 抽取座号纯逻辑测试（不需要 Electron、不需要 DOM、不需要装依赖）
 *
 * 跑法：node tests/pool.test.js
 * 覆盖：建池、抽号去重、相邻去重、记录去重、撤回、人数边界、导出文案、满池抽空。
 */
'use strict';

const assert = require('assert');
const Pool = require('../pool.js');

let pass = 0;
const failures = [];

function t(name, fn) {
  try {
    fn();
    pass++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failures.push([name, e.message]);
    console.log('  ✗ ' + name + '\n    ' + e.message);
  }
}

/** 定值序列随机源：把 [0, n) 映射成给定数字循环取，便于复现。 */
function seq(values) {
  let i = 0;
  return function (n) {
    const v = values[i++ % values.length];
    return ((v % n) + n) % n;
  };
}

console.log('=== 抽取座号 · pool.js 逻辑测试 ===');

t('建池：80 人，一个人都没抽过 → 1..80', () => {
  const r = Pool.remainOf(80, []);
  assert.strictEqual(r.length, 80);
  assert.strictEqual(r[0], 1);
  assert.strictEqual(r[79], 80);
});

t('建池：抽过 3、7 之后，池子里没有这两个号', () => {
  const r = Pool.remainOf(5, [3, 7]);
  assert.deepStrictEqual(r, [1, 2, 4, 5]);
});

t('脏数据：drawn 里有超范围/非整数，不影响建池', () => {
  const r = Pool.remainOf(4, [0, 5, 99, -1, 2.5, '3']);
  assert.deepStrictEqual(r, [1, 2, 3, 4]);
});

t('抽号：池子只剩一个号时必定抽到它', () => {
  assert.strictEqual(Pool.pick([9], 9, seq([0])), 9);
});

t('抽号：相邻去重——第一次就撞上上次的号，会换一个', () => {
  // seq 前两次都给 0 号位：第一次取 remain[0]=1（等于 lastDraw），重抽仍给 index 1 → 取 2
  const got = Pool.pick([1, 2, 3], 1, seq([0, 1]));
  assert.strictEqual(got, 2);
});

t('抽号：池子空 → null（调用方据此显示“完”）', () => {
  assert.strictEqual(Pool.pick([], 5, seq([0])), null);
});

t('记录：commit 去重，重复抽同一个号不会记两次', () => {
  assert.deepStrictEqual(Pool.commit([3], 3), { drawn: [3], added: false });
  assert.deepStrictEqual(Pool.commit([3], 5), { drawn: [3, 5], added: true });
});

t('撤回：有记录时弹出最后一个号并放回池子', () => {
  const u = Pool.undo([3, 7, 1]);
  assert.strictEqual(u.removed, 1);
  assert.deepStrictEqual(u.drawn, [3, 7]);
  assert.ok(Pool.remainOf(3, u.drawn).indexOf(1) !== -1);
});

t('撤回：没有记录时不动（不报错、不产生负号）', () => {
  const u = Pool.undo([]);
  assert.strictEqual(u.removed, null);
  assert.deepStrictEqual(u.drawn, []);
});

t('撤回：连撤两次回到初始池', () => {
  let drawn = [4, 2];
  drawn = Pool.undo(drawn).drawn;
  drawn = Pool.undo(drawn).drawn;
  assert.deepStrictEqual(Pool.remainOf(4, drawn), [1, 2, 3, 4]);
});

t('人数边界：0 / 201 / 空 / “abc” 全部拒绝，1 与 200 接受', () => {
  assert.strictEqual(Pool.validateTotal(0), null);
  assert.strictEqual(Pool.validateTotal(201), null);
  assert.strictEqual(Pool.validateTotal(''), null);
  assert.strictEqual(Pool.validateTotal('abc'), null);
  assert.strictEqual(Pool.validateTotal(1), 1);
  assert.strictEqual(Pool.validateTotal(200), 200);
});

t('导出文案：空记录与多条记录两种说法', () => {
  assert.strictEqual(Pool.exportText([]), '还没有抽过');
  assert.strictEqual(Pool.exportText([3, 7]), '已抽 2 个（按顺序）：3、7');
});

t('满池抽空：1..20 全抽一遍，不重复、不越界、抽完返回 null', () => {
  const total = 20;
  let drawn = [];
  let lastDraw = 0;
  // 确定性随机源，模拟“刚好一直撞到已抽过的号”的坏运气
  const rnd = seq([0, 0, 0, 0, 1, 2, 3, 0, 0, 0, 4, 0, 0, 0, 0, 5, 0, 0]);
  let guard = 0;
  while (guard++ < 500) {
    const remain = Pool.remainOf(total, drawn);
    const n = Pool.pick(remain, lastDraw, rnd);
    if (n === null) break;
    const c = Pool.commit(drawn, n);
    drawn = c.drawn;
    lastDraw = n;
  }
  assert.strictEqual(drawn.length, total, '应当正好抽 20 个，实际 ' + drawn.length);
  assert.strictEqual(new Set(drawn).size, total, '抽到的号码不能重复');
  assert.deepStrictEqual(Pool.remainOf(total, drawn), [], '抽完后池子必须为空');
  assert.strictEqual(Pool.pick([], lastDraw, rnd), null);
});

console.log('');
if (failures.length) {
  console.log('失败 ' + failures.length + ' 项：');
  failures.forEach(([n, m]) => console.log('  ✗ ' + n + ': ' + m));
  process.exit(1);
}
console.log('全部通过 ✓（' + pass + ' 项）');
