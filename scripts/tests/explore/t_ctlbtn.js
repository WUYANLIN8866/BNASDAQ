// 最新策略探索進度（explore.html）：主控即時按鈕（2026-12-03 Eric「主控即時按鈕」「等待中也要能按」「取消強制回報按鈕」）。
// 用法：node scripts/tests/explore/t_ctlbtn.js（需要 Playwright；BN_PLAYWRIGHT 可改路徑、BN_PORT 可改埠）
// 快照：live 分支目前的 explore-live.json 原樣（BN_SNAP 可指定檔案），測試時把第 10 台改成「等待中」、第 5 台改成 12 分鐘沒回報。
// GitHub API（讀寫 srvctl 分支的 cmd.json）由測試攔截：第一次寫入回 409（撞版），檢查會重讀版本再寫。
const { chromium } = require(process.env.BN_PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const REPO = path.resolve(__dirname, '../../..'), PORT = +(process.env.BN_PORT || 8794);
let fails = 0, n = 0;
const check = (name, ok, info) => { n++; if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  → ' + JSON.stringify(info))); };
const clone = o => JSON.parse(JSON.stringify(o));
const iso8 = ms => new Date(ms + 8 * 36e5).toISOString().slice(0, 19) + '+08:00';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SNAP_F = process.env.BN_SNAP || '/home/claude/bnasdaq-live/explore-live.json';
const BASE = JSON.parse(fs.readFileSync(SNAP_F, 'utf8'));
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'xctl-'));
for (const f of fs.readdirSync(REPO)) if (f !== 'data' && f !== '.git') fs.symlinkSync(path.join(REPO, f), path.join(SITE, f));
fs.mkdirSync(path.join(SITE, 'data'));
for (const f of fs.readdirSync(path.join(REPO, 'data'))) if (f !== 'explore-live.json') fs.symlinkSync(path.join(REPO, 'data', f), path.join(SITE, 'data', f));
const put = d => fs.writeFileSync(path.join(SITE, 'data', 'explore-live.json'), JSON.stringify(d));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = http.createServer((q, s) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(SITE, p); if (!f.startsWith(SITE)) { s.writeHead(403); return s.end(); }
  fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); return s.end('404'); } s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); s.end(b); });
});

// 快照：第 10 台「等待中」、第 5 台 12 分鐘沒回報（舊版會出「強制回報」按鈕）
function snap(extra) {
  const d = clone(BASE), now = Date.now();
  d.updated_at = iso8(now).slice(0, 16) + '+08:00'; d.generated_at = iso8(now);
  d.stages.forEach(s => {
    if (s.machine === 10) { s.status = '等待中'; s.paused = false; }
    if (s.machine != null && s.machine !== 10 && s.status === '進行中') s.updated_at = iso8(now - 60000);
    if (s.machine === 5 && s.status === '進行中') s.updated_at = iso8(now - 12 * 60000);
  });
  delete d.ctl_ack; delete d.alerts; delete d.autorep;
  return Object.assign(d, extra || {});
}
const CMD0 = { v: 1, cmds: { 3: { want: 'run', at: '2026-12-01T21:51:54.155Z', by: 'BNASDAQ' } }, reps: {}, helps: {} };
const b64 = o => Buffer.from(JSON.stringify(o, null, 1), 'utf8').toString('base64');

async function admin(browser, init) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(({ ls }) => {
    sessionStorage.setItem('bn-session', JSON.stringify({ role: 'admin', user: 'test' }));
    window.BN = { auth: { loadPAT: async () => 'TESTPAT' } };
    if (ls) Object.keys(ls).forEach(k => localStorage.setItem(k, ls[k]));
  }, { ls: init || null });
  return ctx;
}
const api = { gets: 0, puts: [] };
async function route(ctx) {
  await ctx.route('https://api.github.com/**', async r => {
    const q = r.request();
    if (q.method() === 'GET' && /contents\/cmd\.json/.test(q.url())) { api.gets++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sha: 'sha' + api.gets, content: b64(CMD0) }) }); }
    if (q.method() === 'PUT') { const b = JSON.parse(q.postData() || '{}'); api.puts.push(b); return api.puts.length === 1 ? r.fulfill({ status: 409, body: '{}' }) : r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); }
    return r.fulfill({ status: 404, body: '{}' });
  });
}
const URL0 = `http://127.0.0.1:${PORT}/explore.html`;
const card = (page, k) => page.locator(`#xp-srv .xp-sv[data-n="${k}"]`);
const rowOf = (page, k) => page.locator('#xp-stages tbody tr', { hasText: `第 ${k} 台 AI Server` }).first();

(async () => {
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch(), errors = [];
  const watch = page => { page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };

  // 1. 管理員：等待中是按鈕（卡片＋階段表），按下寫 want:run（帶版本、撞版重試）
  put(snap());
  let ctx = await admin(browser); await route(ctx); let page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="10"]');
  const cb = card(page, 10).locator('button.xp-ctl[data-want="run"]');
  check('等待中可點：管理員看到第 10 台卡片的「等待中」是按鈕（data-want=run）', await cb.count() === 1 && (await cb.innerText()).trim() === '等待中');
  const tb = rowOf(page, 10).locator('button.xp-ctl[data-want="run"]');
  check('等待中可點：階段表第 10 台那一列的「等待中」也是按鈕', await tb.count() === 1);
  check('強制回報按鈕已取消：第 5 台 12 分鐘沒回報也沒有「強制回報」按鈕', await page.locator('button.xp-rep-b').count() === 0);
  await cb.click();
  await page.waitForFunction(() => /已送出繼續/.test(document.querySelector('#xp-srv .xp-sv[data-n="10"]').innerText), null, { timeout: 10000 }).catch(() => {});
  const put2 = api.puts[1] || {}, body = put2.content ? JSON.parse(Buffer.from(put2.content, 'base64').toString('utf8')) : {};
  check('寫入 want:run：撞版（409）後重讀版本再寫，第二次帶新版本 sha2', api.puts.length === 2 && api.puts[0].sha === 'sha1' && put2.sha === 'sha2' && put2.branch === 'srvctl', api.puts.map(p => p.sha));
  const c10 = (body.cmds || {})['10'] || {};
  check('寫入 want:run：cmd.json 的 cmds["10"]＝{want:"run", at, by}，v:1，原有的指令保留', body.v === 1 && c10.want === 'run' && isFinite(Date.parse(c10.at)) && c10.by === 'test' && (body.cmds || {})['3'] && body.cmds['3'].want === 'run', body.cmds);
  check('寫入 want:run：commit 訊息「srvctl: 第 10 台 → 繼續運算」', /第 10 台 → 繼續運算/.test(put2.message || ''), put2.message);
  check('按下後標籤下方顯示「已送出繼續・預計 30 秒內開始」', /已送出繼續・預計 30 秒內開始/.test(await card(page, 10).innerText()));
  await ctx.close();

  // 2. 訪客：一般標籤
  const ctxV = await browser.newContext({ viewport: { width: 1400, height: 900 } }); page = await ctxV.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="10"]');
  check('訪客：第 10 台是一般「等待中」標籤，不是按鈕', await card(page, 10).locator('button.xp-ctl').count() === 0 && /等待中/.test(await card(page, 10).locator('.badge').first().innerText()));
  await ctxV.close();

  // 3. 逾時：送出 40 秒還沒處理 → 「已等 N 秒」，每秒加一
  const at40 = new Date(Date.now() - 40000).toISOString();
  ctx = await admin(browser, { 'bn-srvctl': JSON.stringify({ 10: { want: 'run', at: at40, by: 'test' } }) }); await route(ctx); page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="10"]');
  const t1 = (/已等 (\d+) 秒/.exec(await card(page, 10).innerText()) || [])[1]; await sleep(2200);
  const t2 = (/已等 (\d+) 秒/.exec(await card(page, 10).innerText()) || [])[1];
  check('逾時顯示實際已等秒數：送出 40 秒還沒處理 → 「已等 40 秒」左右，而且每秒增加', +t1 >= 39 && +t1 <= 45 && +t2 >= +t1 + 1, [t1, t2]);
  await ctx.close();

  // 4. 主控處理完（快照的 ctl_ack）→ 「主控 12 秒處理完」；被平台擋下（快照的 alerts）→ 「主控自動處理中…自動再叫（已叫 N 次）」，不再出現「需要 Eric」
  const at20 = new Date(Date.now() - 20000).toISOString();
  put(snap({ ctl_ack: { cmds: { 10: { at: at20, done_at: new Date(Date.parse(at20) + 12000).toISOString() } } }, alerts: { 10: { at: iso8(Date.now()), reason: '叫醒這一台被平台擋下', cmd: '繼續', tries: 2, next_at: iso8(Date.now() + 240000) } } }));
  ctx = await admin(browser, { 'bn-srvctl': JSON.stringify({ 10: { want: 'run', at: at20, by: 'test' } }) }); await route(ctx); page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="10"]');
  const txt = await card(page, 10).innerText();
  check('主控處理完：顯示「主控 12 秒處理完」', /主控 12 秒處理完/.test(txt), txt.slice(0, 200));
  check('動作被平台擋下：那一台顯示「主控自動處理中…自動再叫（已叫 2 次）」，不出現「需要 Eric」', /主控自動處理中：叫醒被平台擋下，\d\d:\d\d 自動再叫（已叫 2 次）/.test(txt) && !/需要 Eric/.test(txt), txt.slice(0, 300));
  await ctx.close();

  // 4b. 叫了 30 分鐘還是沒回報 → 主控把沒算的部分改派（R9；快照 alerts 的 state＝reassigned）→ 「主控已把這一台沒算的部分改派給第 1、4 台」
  put(snap({ alerts: { 10: { at: iso8(Date.now() - 60000), reason: 'R9 失聯接手', cmd: '自動改派', tries: 1, state: 'reassigned', to: [1, 4] } } }));
  ctx = await admin(browser); await route(ctx); page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="10"]');
  const txr = await card(page, 10).innerText();
  check('失聯接手：那一台顯示「主控已把這一台沒算的部分改派給第 1 台、第 4 台（HH:MM），運算照常進行」，不出現「需要 Eric」', /主控已把這一台沒算的部分改派給第 1 台、第 4 台（\d\d:\d\d），運算照常進行/.test(txr) && !/需要 Eric/.test(txr), txr.slice(0, 300));
  await ctx.close();

  // 5. 主控自動要求回報（快照的 autorep）→ 卡片說明；該台有新回報後不再顯示
  put(snap({ autorep: { 5: { at: iso8(Date.now() - 30000), res: 'ok' } } }));
  ctx = await admin(browser); await route(ctx); page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="5"]');
  check('背景監測：第 5 台超過 9 分 30 秒沒回報 → 卡片顯示「主控已自動要求回報」', /主控已自動要求回報/.test(await card(page, 5).innerText()));
  await ctx.close();
  const s6 = snap({ autorep: { 5: { at: iso8(Date.now() - 30000), res: 'ok' } } }); s6.stages.forEach(s => { if (s.machine === 5 && s.status === '進行中') s.updated_at = iso8(Date.now() - 5000); });
  put(s6); ctx = await admin(browser); await route(ctx); page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="5"]');
  check('背景監測：該台叫過之後有新回報 → 不再顯示', !/主控已自動要求回報/.test(await card(page, 5).innerText()));
  await ctx.close();
  // 5b. 連續叫醒 2 次以上都沒回（noreply）→ 直接寫出主控在做什麼（下次幾點再叫、滿 30 分鐘改派），不出現「需要 Eric」
  put(snap({ autorep: { 5: { at: iso8(Date.now() - 60000), res: 'ok', noreply: 3, next_at: iso8(Date.now() + 14 * 60000) } } }));
  ctx = await admin(browser); await route(ctx); page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-srv .xp-sv[data-n="5"]');
  const t5b = await card(page, 5).innerText();
  check('背景監測：叫了 3 次都沒回 → 「主控自動處理中：已叫 3 次…HH:MM 再叫一次，滿 30 分鐘沒回報就把它沒算完的部分改派…」', /主控自動處理中：已叫 3 次（最近 \d\d:\d\d）都還沒回.*\d\d:\d\d 再叫一次，滿 30 分鐘沒回報就把它沒算完的部分改派給最先空出來的台/.test(t5b) && !/需要 Eric/.test(t5b), t5b.slice(0, 300));
  await ctx.close();

  // 6. 階段表的等待中按鈕也能送出
  put(snap()); api.puts = []; api.gets = 0;
  ctx = await admin(browser); await route(ctx); page = await ctx.newPage(); watch(page);
  await page.goto(URL0); await page.waitForSelector('#xp-stages tbody tr');
  await rowOf(page, 10).locator('button.xp-ctl[data-want="run"]').click(); await sleep(1500);
  const b6 = api.puts[1] && api.puts[1].content ? JSON.parse(Buffer.from(api.puts[1].content, 'base64').toString('utf8')) : {};
  check('階段表的「等待中」按下也寫 cmds["10"].want＝run', ((b6.cmds || {})['10'] || {}).want === 'run', api.puts.length);
  await ctx.close();

  check('頁面沒有錯誤訊息', errors.length === 0, errors.slice(0, 3));
  await browser.close(); srv.close();
  console.log(`\n${n - fails}／${n} 通過`); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
