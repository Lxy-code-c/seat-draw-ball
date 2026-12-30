/* 端到端冒烟：用无头 Chromium + CDP 打开真实的 index.html，模拟一次点击抽取、再撤回。
 * 跑法：node tests/e2e-draw.mjs   （需要 /usr/local/bin/chromium）
 * 断言：初始剩余=人数；点一下小球后剩余减 1 且球上出现数字；撤回后剩余恢复。
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const PAGE = 'file://' + path.join(ROOT, 'index.html');
const PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn('/usr/local/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + PORT, '--user-data-dir=/tmp/seatdraw-e2e', 'about:blank',
], { stdio: 'ignore' });

let ws;
const pending = new Map();
let seq = 0;

function send(method, params, sessionId) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
}

async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/json/version');
      const j = await r.json();
      return j.webSocketDebuggerUrl;
    } catch { await sleep(250); }
  }
  throw new Error('连不上 Chromium 调试端口');
}

const fails = [];
function check(name, cond, detail) {
  if (cond) console.log('  ✓ ' + name);
  else { fails.push(name); console.log('  ✗ ' + name + (detail ? '\n    ' + detail : '')); }
}

try {
  const url = await connect();
  ws = new WebSocket(url);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  };

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);

  await S('Page.enable', {});
  await S('Runtime.enable', {});
  // 页面脚本执行前注入 appBall 桩：把动作回调接出来，方便模拟菜单里的点击
  await S('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__acts = []; window.appBall = {
      onAction(cb){ window.__act = cb; }, pushData(d){ window.__lastData = d; },
      log(m){ (window.__logs = window.__logs || []).push(m); },
      dragStart(){}, dragEnd(){}, setPin(){}, close(){}
    };`,
  });
  await S('Page.navigate', { url: PAGE });
  await sleep(1200);

  const evalJs = async (expr) => {
    const r = await S('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  const remain = () => evalJs(`document.getElementById('remainText').textContent`);
  const shown = () => evalJs(`document.getElementById('num').textContent`);

  check('页面初始：剩余 = 80', (await remain()) === '80', '实际 ' + (await remain()));

  // 人数改成 3，便于确定地抽空
  await evalJs(`window.__act('set-total', 3)`);
  await sleep(150);
  check('改成 3 人后剩余 3', (await remain()) === '3', '实际 ' + (await remain()));

  // 模拟单击小球：pointerdown + pointerup（间隔 < 600ms 且没移动 → 视为点击抽取）
  const clickBall = `(() => {
    const b = document.getElementById('ball');
    const mk = (t) => new PointerEvent(t, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, screenX: 100, screenY: 100 });
    b.dispatchEvent(mk('pointerdown')); b.dispatchEvent(mk('pointerup'));
    return true;
  })()`;
  await evalJs(clickBall);
  await sleep(900);   // 等滚动动画跑完（9 × 62ms）
  const afterDraw = await remain();
  const numAfter = await shown();
  check('点一下抽走一个号（剩余 3 → 2）', afterDraw === '2', '实际 ' + afterDraw);
  check('球上显示抽到的号码', /^[1-3]$/.test(numAfter), '实际 ' + numAfter);
  check('主进程收到的数据带 drawn', await evalJs(`(window.__lastData && window.__lastData.drawn || []).length === 1`));

  // 撤回上一抽
  await evalJs(`window.__act('undo')`);
  await sleep(200);
  const afterUndo = await remain();
  check('撤回后号码回池（剩余 2 → 3）', afterUndo === '3', '实际 ' + afterUndo);
  check('撤回留下了日志', await evalJs(`(window.__logs || []).some(x => String(x).indexOf('撤回') === 0)`));
  check('撤回后 drawn 清空', await evalJs(`(window.__lastData && window.__lastData.drawn || []).length === 0`));

  // 抽空 + 再抽：球上应显示「完」，不报错
  await evalJs(clickBall); await sleep(900);
  await evalJs(clickBall); await sleep(900);
  await evalJs(clickBall); await sleep(900);
  check('抽完 3 个号后剩余 0', (await remain()) === '0', '实际 ' + (await remain()));
  await evalJs(clickBall); await sleep(300);
  check('池子空了显示「完」', (await shown()) === '完', '实际 ' + (await shown()));

  // 连点两次（快速点击）不应把已抽记录弄重复
  const drawnLen = await evalJs(`(window.__lastData.drawn||[]).length`);
  check('抽空后记录条数 = 3', drawnLen === 3, '实际 ' + drawnLen);
} catch (e) {
  fails.push('运行');
  console.log('  ✗ 运行异常：' + e.message);
} finally {
  try { ws && ws.close(); } catch {}
  chrome.kill('SIGKILL');
}

console.log('');
if (fails.length) { console.log('失败 ' + fails.length + ' 项'); process.exit(1); }
console.log('端到端冒烟全部通过 ✓');
