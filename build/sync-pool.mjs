#!/usr/bin/env node
/* 把 pool.js 的源码同步进 index.html 的 POOL-BEGIN / POOL-END 标记之间。
 *
 * 为什么要同步而不是 <script src>：index.html 的 CSP 是 script-src 'unsafe-inline'，
 * 外部脚本会被拦掉（无头 Chromium 实测：blocked，然后 window.SeatPool 为 undefined）。
 * 为了不改 CSP，也为了保持「单文件就是整个程序」的老习惯，pool.js 是唯一源，
 * build 时内联一份进 index.html；tests/pool.test.js 会校验两份内容一致，防漂移。
 *
 * 跑法：node build/sync-pool.mjs          写入
 *      node build/sync-pool.mjs --check   只检查是否一致（不一致退出码 1）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const POOL = path.join(ROOT, 'pool.js');
const HTML = path.join(ROOT, 'index.html');

const BEGIN = '/* POOL-BEGIN';
const END = '/* POOL-END */';

const pool = fs.readFileSync(POOL, 'utf8').trimEnd();
let html = fs.readFileSync(HTML, 'utf8');

const b = html.indexOf(BEGIN);
const e = html.indexOf(END);
if (b === -1 || e === -1) {
  console.error('index.html 里找不到 POOL-BEGIN / POOL-END 标记');
  process.exit(2);
}

const head = '/* POOL-BEGIN（这一段由 build/sync-pool.mjs 从 pool.js 自动同步，不要手改） */\n';
const block = head + pool + '\n' + END;
const next = html.slice(0, b) + block + html.slice(e + END.length);

const check = process.argv.includes('--check');
if (check) {
  if (next !== html) {
    console.error('index.html 的内联池逻辑与 pool.js 不一致，先跑 node build/sync-pool.mjs');
    process.exit(1);
  }
  console.log('一致 ✓');
  process.exit(0);
}
fs.writeFileSync(HTML, next);
console.log('已同步：pool.js → index.html（' + pool.split('\n').length + ' 行）');
