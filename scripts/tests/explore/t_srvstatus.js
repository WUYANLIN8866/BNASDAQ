// 最新策略探索進度（explore.html）：Server Status 區塊（2026-12-02 站主：用圓餅圖顯示所有 server 的運算情況及進度、每分鐘更新、資料同「各階段進度」）。
// 用法：node scripts/tests/explore/t_srvstatus.js（需要 Playwright，路徑同其他測試；BN_PLAYWRIGHT 可改路徑）
// 快照：snap_20261202_0128.json（各種狀態都有）、snap_20261202_0135.json（有還沒分配的尾段）、snap_20261202_0221.json（10 台都在算）＝live 分支原樣（history 只留最後 40 點）。
// A. 本機網址（explore.js 只讀 data/explore-live.json）：每台的圓餅數字逐一對「各階段進度」表；台數對頂部那一行；收合；動態走勢。
// B. 假網域 http://bnasdaq.test（explore.js 會去讀 GitHub API／raw，由測試攔截回應）＋假時鐘：每 30 秒重讀（2026-12-03 Eric）、數字換新、API 額度平均分配、不倒退、播放中延後換數字。
const { chromium } = require(process.env.BN_PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const REPO = path.resolve(__dirname, '../../..'), PORT = +(process.env.BN_PORT || 8792);
const SNAP = f => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8'));
let fails = 0, n = 0;
const check = (name, ok, info) => { n++; if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  → ' + JSON.stringify(info))); };
const clone = o => JSON.parse(JSON.stringify(o));
const iso8 = ms => new Date(ms + 8 * 36e5).toISOString().slice(0, 19) + '+08:00';
const nowTpe = () => iso8(Date.now());
const nf = v => v.toLocaleString('en-US');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'xsrv-'));
for (const f of fs.readdirSync(REPO)) if (f !== 'data' && f !== '.git') fs.symlinkSync(path.join(REPO, f), path.join(SITE, f));
fs.mkdirSync(path.join(SITE, 'data'));
for (const f of fs.readdirSync(path.join(REPO, 'data'))) if (f !== 'explore-live.json') fs.symlinkSync(path.join(REPO, 'data', f), path.join(SITE, 'data', f));
const put = d => fs.writeFileSync(path.join(SITE, 'data', 'explore-live.json'), JSON.stringify(d));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const fileOf = p => { if (p.endsWith('/')) p += 'index.html'; const f = path.join(SITE, decodeURIComponent(p)); return f.startsWith(SITE) ? f : null; };
const srv = http.createServer((q, s) => {
  const f = fileOf(new URL(q.url, 'http://x').pathname); if (!f) { s.writeHead(403); return s.end(); }
  fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); return s.end('404'); } s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); s.end(b); });
});

// 讀畫面：頂部那一行、階段表、Server Status
const READ = () => {
  const T = s => (s || '').replace(/\s+/g, ' ').trim();
  const f = document.querySelector('#xp-srv .fig'), pans = f ? [...f.querySelectorAll('.xp-srv-pan')] : [];
  const leg = p => [...p.querySelectorAll('.xp-srv-leg li')].map(li => T(li.innerText));
  return {
    head: T(document.querySelector('#xp-status b').innerText),
    rows: [...document.querySelectorAll('#xp-stages tbody tr')].map(tr => [...tr.children].map(td => T(td.innerText))),
    srv: !f ? null : {
      title: T(f.querySelector('.ftitle').innerText), sub: T(f.querySelector('.fsub').textContent),
      center: pans[0] ? T(pans[0].querySelector('svg .xp-c1').textContent) : null, sumLeg: pans[0] ? leg(pans[0]) : [],
      roundCenter: pans[1] ? T(pans[1].querySelector('svg .xp-c1').textContent) : null, roundLeg: pans[1] ? leg(pans[1]) : [],
      cards: [...f.querySelectorAll('.xp-sv')].map(li => ({ n: +li.dataset.n, badge: T(li.querySelector('.badge').innerText), ring: T(li.querySelector('svg .xp-c1').textContent),
        dl: Object.fromEntries([...li.querySelectorAll('dt')].map(dt => [T(dt.innerText), T(dt.nextElementSibling.innerText)])), r: T((li.querySelector('.xp-sv-r') || {}).innerText) })),
      count: T((document.querySelector('#xp-srv-count') || {}).innerText), notes: [...f.querySelectorAll('.fnote')].map(p => T(p.innerText)),
      slices: pans[0] ? pans[0].querySelectorAll('path.xp-sl').length : 0,
    },
  };
};
// 表上本輪那一塊：上層列＋緊接在下面的 └ 列
const block = rows => { const i = rows.findIndex(r => /^第 16 輪：/.test(r[0])); const kids = []; for (let j = i + 1; j < rows.length && /^└/.test(rows[j][0]); j++) kids.push(rows[j]); return { parent: rows[i], kids }; };
const kids16 = d => { const st = d.stages, i = st.findIndex(s => /^第 16 輪：/.test(s.name)), out = []; for (let j = i + 1; j < st.length && /^\s*└/.test(st[j].name); j++) out.push(st[j]); return { parent: st[i], kids: out }; };
const legMap = L => Object.fromEntries(L.map(t => { const m = /^(.+?) (\d+) 台$/.exec(t); return m ? [m[1], +m[2]] : [t, null]; }));
// 頂部那一行 → 各狀態台數
const headCounts = h => {
  let m = /^全數 (\d+) 台/.exec(h); if (m) return { total: +m[1], run: +m[1], noreport: 0, waiting: 0, standby: 0 };
  m = /^(\d+)／(\d+) 台 AI Server 運算中（(.*)）$/.exec(h); if (!m) return null;
  const g = re => { const x = re.exec(m[3]); return x ? +x[1] : 0; };
  return { total: +m[2], run: +m[1], noreport: g(/(\d+) 台暫時沒有回報/), waiting: g(/(\d+) 台等待開始/), standby: g(/(\d+) 台待命/) };
};
// 每張卡片逐項對表上那一台的列（同一台只有一列時）
function cardsMatchTable(r, d, label) {
  const B = block(r.rows), K = kids16(d), bad = [];
  r.srv.cards.forEach(c => {
    const row = B.kids.find(k => new RegExp('^└ 第 ' + c.n + ' 台').test(k[0])); if (!row) { bad.push([c.n, 'no row']); return; }
    const st = row[1].split(' ')[0], rep = (/最後回報 (.+)$/.exec(row[1]) || [])[1];
    const raw = K.kids.filter(k => new RegExp('^\\s*└\\s*第\\s*' + c.n + '\\s*台').test(k.name));   // 只認開頭的台號（「接手第 6 台的範圍」不算第 6 台）
    const want = { badge: st, ring: row[2], tested: row[3] === '—' ? '—' : row[3] + ' 組', best: row[4],
      done: raw.length === 1 && raw[0].done != null ? nf(raw[0].done) + ' 種' : '—', total: raw.length === 1 && raw[0].total != null ? nf(raw[0].total) + ' 種' : '—' };
    const got = { badge: c.badge, ring: c.ring, tested: c.dl['已回測'], best: c.dl['本段最佳'], done: c.dl['已算'], total: c.dl['分到'] };
    if (JSON.stringify(want) !== JSON.stringify(got)) bad.push([c.n, want, got]);
    if (rep && c.dl['最後回報'] !== rep) bad.push([c.n, 'rep', rep, c.dl['最後回報']]);
  });
  check(label + '：每台的狀態、進度、已算／分到、已回測組數、本段最佳、最後回報都和「各階段進度」表那一列相同', bad.length === 0 && r.srv.cards.length > 0, bad.slice(0, 3));
}

(async () => {
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch(), errors = [];
  const watch = page => { page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const ctxA = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctxA.route(/fonts\.googleapis|fonts\.gstatic/, r => r.abort());
  const page = await ctxA.newPage(); watch(page);
  const open = async d => {
    d.updated_at = nowTpe().slice(0, 16) + '+08:00'; d.generated_at = nowTpe(); put(d);
    await page.goto(`http://127.0.0.1:${PORT}/explore.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelectorAll('#xp-stages tbody tr').length > 0 && document.querySelector('#xp-srv .fig'), null, { timeout: 20000 });
    return page.evaluate(READ);
  };

  // ---- A1. 01:28：進行中 2、暫停 5、等待中 2、待命 1（第 4 台補的） ----
  let d = clone(SNAP('snap_20261202_0128.json')), r = await open(d), B = block(r.rows), K = kids16(d);
  const H = headCounts(r.head), L = legMap(r.srv.sumLeg);
  check('A1 總覽圓餅：中間「2／10」', r.srv.center === '2／10', r.srv.center);
  check('A1 總覽圓餅的四類台數＝頂部那一行（進行中 2、暫停 5、等待中 2、待命 1）',
    H && L['運算中'] === H.run && L['暫停（暫時沒有回報）'] === H.noreport && L['等待開始'] === H.waiting && L['待命'] === H.standby && H.run + H.noreport + H.waiting + H.standby === 10, { H, L });
  check('A1 總覽圓餅畫了 4 塊（每一類都有台數）', r.srv.slices === 4, r.srv.slices);
  check('A1 各台卡片：第 1～10 台各一張（含補上的第 4 台）', JSON.stringify(r.srv.cards.map(c => c.n)) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), r.srv.cards.map(c => c.n));
  cardsMatchTable(r, d, 'A1');
  const c4 = r.srv.cards.find(c => c.n === 4);
  check('A1 第 4 台（表上補的待命列）：待命、進度環「—」、數字都是「—」、寫明沒有分配到範圍（不編造）',
    c4.badge === '待命' && c4.ring === '—' && c4.dl['已算'] === '—' && c4.dl['已回測'] === '—' && /待命：本輪目前沒有分配到範圍/.test(c4.r), c4);
  // 本輪圓餅：中間＝表上第 16 輪那一列的進度；三塊加起來＝本輪種數；「其他分段」＝表上補的那一列
  const num = s => +String(s).replace(/[^\d]/g, '');
  const leg2 = r.srv.roundLeg, done = /^已完成 ([\d,]+) 種・([\d.]+)%$/.exec(leg2[0] || ''), sub = /^其中各台本段 ([\d,]+) 種、先前已算完的其他分段 ([\d,]+) 種$/.exec(leg2[1] || '');
  const asg = /^各台本段還沒算 ([\d,]+) 種・([\d.]+)%$/.exec(leg2[2] || ''), una = /^還沒分配到任何一台 ([\d,]+) 種・([\d.]+)%$/.exec(leg2[3] || '');
  check('A1 本輪圓餅：中間的 % ＝表上「第 16 輪」那一列的進度', r.srv.roundCenter === B.parent[2], [r.srv.roundCenter, B.parent[2]]);
  check('A1 本輪圓餅：已完成＝第 16 輪那一列的已完成種數', done && num(done[1]) === K.parent.done, leg2[0]);
  check('A1 逆向驗算：已完成＋各台本段還沒算＋還沒分配＝本輪種數 2,096,060,000', done && asg && una && num(done[1]) + num(asg[1]) + num(una[1]) === K.parent.total, leg2);
  const rest = B.kids.find(k => /^└ 已算完的其他分段/.test(k[0]));
  const sumF = f => K.kids.reduce((a, c) => a + (c[f] || 0), 0);
  check('A1 「先前已算完的其他分段」＝表上補的那一列（1,620,260,000 種）＝上層 − 各台合計', sub && num(sub[2]) === 1620260000 && num(sub[2]) === K.parent.done - sumF('done') && /第 475,800,001～2,096,060,000 種/.test(rest[0]), [leg2[1], rest && rest[0]]);
  check('A1 「各台本段還沒算」＝各台（分到 − 已算）加總', asg && num(asg[1]) === K.kids.reduce((a, c) => a + Math.max(0, c.total - c.done), 0), leg2[2]);
  check('A1 收合列摘要：「（2／10 台運算中・本輪 84.4%）」同頂部與表', r.srv.count === '（2／10 台運算中・本輪 ' + B.parent[2] + '）', r.srv.count);
  check('A1 標題＝表上本輪那一列的名稱', r.srv.title === B.parent[0], [r.srv.title, B.parent[0]]);
  check('A1 副標寫資料時間（含秒）與每 30 秒重讀', /^資料時間 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}（台北時間）・網頁每 30 秒重讀一次（上次 \d{2}:\d{2}:\d{2}）$/.test(r.srv.sub), r.srv.sub);

  // ---- A2. 各台帶 reported_at → 卡片也顯示最後回報（同表） ----
  d = clone(SNAP('snap_20261202_0128.json')); K = kids16(d);
  const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
  K.kids[0].reported_at = today + ' 01:22:33'; K.kids[1].reported_at = today + 'T00:50:43+08:00'; K.kids[3].reported_at = '2026-11-30 19:17:06';
  r = await open(d);
  cardsMatchTable(r, d, 'A2（含最後回報）');
  check('A2 最後回報：今天的只寫時分、不是今天的加月日（同表）', r.srv.cards[0].dl['最後回報'] === '01:22' && r.srv.cards[1].dl['最後回報'] === '00:50' && r.srv.cards.find(c => c.n === 5).dl['最後回報'] === '11/30 19:17', r.srv.cards.slice(0, 5).map(c => c.dl['最後回報']));

  // ---- A3. 01:35：有一段還沒分配給任何一台 ----
  d = clone(SNAP('snap_20261202_0135.json')); r = await open(d); B = block(r.rows); K = kids16(d);
  const todo = B.kids.find(k => /^└ 尚未算到的分段/.test(k[0])), una3 = /^還沒分配到任何一台 ([\d,]+) 種/.exec(r.srv.roundLeg[3] || '');
  check('A3 01:35「還沒分配到任何一台」＝表上「尚未算到的分段」那一列（24,220,000 種）', una3 && num(una3[1]) === 24220000 && todo && /共 24,220,000 種/.test(todo[0]), [r.srv.roundLeg[3], todo && todo[0]]);
  check('A3 01:35 總覽＝頂部（9／10 台運算中、1 台待命）', r.srv.center === '9／10' && legMap(r.srv.sumLeg)['待命'] === 1 && r.head === '9／10 台 AI Server 運算中（1 台待命）', [r.srv.center, r.head]);
  cardsMatchTable(r, d, 'A3');

  // ---- A4. 02:21：10 台都在算 ----
  d = clone(SNAP('snap_20261202_0221.json')); r = await open(d); B = block(r.rows);
  check('A4 02:21：總覽「10／10」、頂部「全數 10 台 AI Server 正常運算中」、圓餅只有一塊（整圈藍）', r.srv.center === '10／10' && r.head === '全數 10 台 AI Server 正常運算中' && r.srv.slices === 1, [r.srv.center, r.head, r.srv.slices]);
  cardsMatchTable(r, d, 'A4');
  check('A4 02:21：本輪 87.7%（同表）', r.srv.roundCenter === '87.7%' && B.parent[2] === '87.7%', [r.srv.roundCenter, B.parent[2]]);

  // ---- A5. 同一台有兩列：種數與組數相加、狀態取最活躍、最佳取最高 ----
  d = clone(SNAP('snap_20261202_0221.json')); K = kids16(d);
  const at = d.stages.indexOf(K.kids[1]) + 1;
  d.stages.splice(at, 0, { name: '　└ 第 2 台 AI Server（第 2,000,000,001～2,000,100,000 種）', status: '完成', done: 100000, total: 100000, pct: 1, tested: 109600000, tested_total: 109600000, best: 0.5 });
  r = await open(d); const c2 = r.srv.cards.find(c => c.n === 2), k2 = K.kids[1];
  check('A5 同一台兩列：卡片仍只有 10 張、第 2 台狀態取「進行中」', r.srv.cards.length === 10 && c2.badge === '進行中', [r.srv.cards.length, c2.badge]);
  check('A5 同一台兩列：已算／分到／已回測相加、本段最佳取 50.00%、進度＝相加後的已算÷分到',
    c2.dl['已算'] === nf(k2.done + 100000) + ' 種' && c2.dl['分到'] === nf(k2.total + 100000) + ' 種' && c2.dl['已回測'] === nf(k2.tested + 109600000) + ' 組' && c2.dl['本段最佳'] === '50.00%'
    && c2.ring === ((k2.done + 100000) / (k2.total + 100000) * 100).toFixed(1) + '%', c2);
  check('A5 兩個範圍都列出來', /第 233,740,001～246,480,000 種/.test(c2.r) && /第 2,000,000,001～2,000,100,000 種/.test(c2.r), c2.r);

  // ---- A6. 正在跑的階段底下沒有各台列 → 只有總覽圓餅，台數同頂部那一行 ----
  d = clone(SNAP('snap_20261202_0128.json')); K = kids16(d); K.parent.status = '完成'; K.parent.done = K.parent.total; K.kids.forEach(k => { k.status = '完成'; });
  d.stages.find(s => /^第 16 輪前 100 名/.test(s.name)).status = '進行中';
  r = await open(d); const H6 = headCounts(r.head), L6 = legMap(r.srv.sumLeg);
  check('A6 沒有各台列：總覽＝頂部（2 台運算中、7 台暫停、1 台待命），沒有卡片、有說明',
    r.head === '2／10 台 AI Server 運算中（7 台暫時沒有回報、1 台待命）' && L6['運算中'] === H6.run && L6['暫停（暫時沒有回報）'] === H6.noreport && L6['待命'] === H6.standby && r.srv.cards.length === 0 && r.srv.notes.some(t => /沒有分配到各台的分段/.test(t)) && r.srv.roundCenter === null, { head: r.head, L6, cards: r.srv.cards.length });

  // ---- A7. 暫停中的快照：區塊照樣畫（各台列取自表） ----
  d = clone(SNAP('snap_20261202_0128.json')); d.status = 'paused'; r = await open(d);
  check('A7 整體暫停：頂部照舊、Server Status 照樣列出 10 台', r.head === '運算暫停中，恢復後本頁自動更新' && r.srv.cards.length === 10, [r.head, r.srv.cards.length]);

  // ---- A8. 可以收合，重新整理後記得 ----
  d = clone(SNAP('snap_20261202_0221.json')); await open(d);
  await page.click('#xp-srv-box > summary');
  await page.waitForFunction(() => localStorage.getItem('xp-srv-box') === 'closed', null, { timeout: 3000 }).catch(() => {});   // toggle 事件在下一個工作才觸發
  let st = await page.evaluate(() => [document.querySelector('#xp-srv-box').open, localStorage.getItem('xp-srv-box')]);
  await page.reload({ waitUntil: 'load' }); await page.waitForSelector('#xp-srv .fig', { state: 'attached' });
  const st2 = await page.evaluate(() => document.querySelector('#xp-srv-box').open);
  await page.click('#xp-srv-box > summary');
  await page.waitForFunction(() => localStorage.getItem('xp-srv-box') === 'open', null, { timeout: 3000 }).catch(() => {});
  const st3 = await page.evaluate(() => [document.querySelector('#xp-srv-box').open, localStorage.getItem('xp-srv-box')]);
  check('A8 收合後記住（重新整理仍收合），再按一次展開', st[0] === false && st[1] === 'closed' && st2 === false && st3[0] === true && st3[1] === 'open', { st, st2, st3 });

  // ---- A9. 動態走勢：依序畫出，播完回到最新數字 ----
  const finals = await page.evaluate(() => [...document.querySelectorAll('#xp-srv .xp-sv svg .xp-c1')].map(t => t.textContent));
  await page.click('#xp-srv .fig-play');
  await sleep(1300);
  const mid = await page.evaluate(() => ({ t: [...document.querySelectorAll('#xp-srv .xp-sv svg .xp-c1')].map(t => t.textContent), btn: document.querySelector('#xp-srv .fig-play').textContent, sub: document.querySelector('#xp-srv .fsub').textContent }));
  await page.waitForFunction(() => document.querySelector('#xp-srv .fig-play').textContent === '動態走勢', null, { timeout: 15000 });
  const after = await page.evaluate(() => ({ t: [...document.querySelectorAll('#xp-srv .xp-sv svg .xp-c1')].map(t => t.textContent), sub: document.querySelector('#xp-srv .fsub').textContent, d: [...document.querySelectorAll('#xp-srv path.xp-arc')].every(p => p.getAttribute('d')) }));
  check('A9 播放中：按鈕變「暫停」、副標顯示播放進度、進度環的 % 還在往上跑', mid.btn === '暫停' && /^動態走勢：依序畫出/.test(mid.sub) && mid.t.some((x, i) => x !== finals[i]), mid);
  check('A9 播完：每台的 % 回到表上的數字、弧線完整、副標回到資料時間', JSON.stringify(after.t) === JSON.stringify(finals) && after.d && /^資料時間/.test(after.sub), after);
  await ctxA.close();

  // ---- B. 假網域＋假時鐘：每 30 秒重讀；未登入的 API 額度平均分到重置前（剩 58 次、50 分鐘 → 約每 54 秒一次 API，其餘讀 raw） ----
  const T0 = Date.parse('2026-12-02T02:30:00+08:00');
  const snapAt = (ms, bump) => { const x = clone(SNAP('snap_20261202_0221.json')); x.updated_at = iso8(ms).slice(0, 16) + '+08:00'; x.generated_at = iso8(ms);
    const k1 = kids16(x).kids[0]; k1.done += bump; k1.tested += bump * 1096; k1.pct = k1.done / k1.total; return x; };
  const M = { api: snapAt(T0, 0), raw: snapAt(T0 - 4 * 60e3, -500000), apiCalls: 0, rawCalls: 0, cmdCalls: 0, rem: 58, reset: Math.floor(T0 / 1000) + 3000, status: 200 };
  const ctxB = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctxB.route('**/*', async route => {
    const u = route.request().url();
    if (/fonts\.googleapis|fonts\.gstatic/.test(u)) return route.abort();
    const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset', 'content-type': 'application/json' };
    if (u.startsWith('https://api.github.com/')) { M.apiCalls++; M.apiUrl = u; M.accept = route.request().headers()['accept'];
      return route.fulfill({ status: M.status, headers: Object.assign({ 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': String(M.rem), 'x-ratelimit-reset': String(M.reset) }, cors), body: M.status === 200 ? JSON.stringify(M.api) : '{"message":"API rate limit exceeded"}' }); }
    if (u.startsWith('https://raw.githubusercontent.com/') && /\/srvctl\/cmd\.json/.test(u)) { M.cmdCalls++; return route.fulfill({ status: 200, headers: cors, body: '{"v":1,"cmds":{},"reps":{},"helps":{}}' }); }   // 指令檔另計，不算 raw 的快照讀取
    if (u.startsWith('https://raw.githubusercontent.com/')) { M.rawCalls++; return route.fulfill({ status: 200, headers: cors, body: JSON.stringify(M.raw) }); }
    if (u.startsWith('http://bnasdaq.test/')) { const f = fileOf(new URL(u).pathname); if (!f || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '404' });
      return route.fulfill({ status: 200, headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }, body: fs.readFileSync(f) }); }
    return route.abort();
  });
  put(snapAt(T0 - 30 * 60e3, -3000000));   // 網站上部署的那一份（最舊）
  const pg = await ctxB.newPage(); watch(pg);
  await pg.clock.install({ time: T0 + 1000 });
  await pg.goto('http://bnasdaq.test/explore.html', { waitUntil: 'load' });
  const until = async (fn, arg, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { if (await pg.evaluate(fn, arg)) return true; await sleep(100); } return false; };
  const card1 = () => pg.evaluate(() => { const li = document.querySelector('#xp-srv .xp-sv[data-n="1"]'); return li && [...li.querySelectorAll('dd')].map(x => x.textContent.trim()).join('|'); });
  const subB = () => pg.evaluate(() => (document.querySelector('#xp-srv .fsub') || {}).textContent || '');
  await until(() => !!document.querySelector('#xp-srv .xp-sv'));
  await pg.clock.pauseAt(T0 + 5000);
  const k1 = kids16(M.api).kids[0];
  let c1 = await card1(), s1 = await subB();
  check('B1 開頁：讀 GitHub API 1 次，第 1 台＝API 那一份的數字', M.apiCalls === 1 && c1 && c1.startsWith(nf(k1.done) + ' 種|'), { api: M.apiCalls, c1 });
  check('B1 副標：資料時間 02:30:00、上次 02:30:01', /資料時間 2026-12-02 02:30:00/.test(s1) && /上次 02:30:01/.test(s1), s1);
  // 30 秒後：照樣重讀（副標「上次 02:30:31」），但未登入的 API 額度要平均分到重置前（剩 58 次、50 分鐘 → 約 54 秒一次），這一次讀 raw
  const rawB2 = M.rawCalls;
  await pg.clock.runFor(30000);
  const okB2a = await until(() => /上次 02:30:31/.test((document.querySelector('#xp-srv .fsub') || {}).textContent));
  check('B2a 30 秒後自動重讀（上次 02:30:31）；API 額度平均分配，這一次不讀 API、改讀 raw', okB2a && M.apiCalls === 1 && M.rawCalls === rawB2 + 1, { okB2a, api: M.apiCalls, raw: [rawB2, M.rawCalls], s: await subB() });
  // 再 30 秒（開頁後 60 秒）：輪到 API，API 那一份換新（第 1 台多算了 120 萬種）
  M.api = snapAt(T0 + 60e3, 1200000); M.rem = 57;
  await pg.clock.runFor(30000);
  const k1b = kids16(M.api).kids[0];
  const okB2 = await until(w => { const li = document.querySelector('#xp-srv .xp-sv[data-n="1"]'); return li && li.querySelector('dd').textContent.trim() === w; }, nf(k1b.done) + ' 種');
  c1 = await card1(); s1 = await subB();
  check('B2 開頁後 60 秒輪到 API：API 第 2 次、第 1 台的已算／已回測／進度換成新數字（同表）', okB2 && M.apiCalls === 2 && c1.includes(nf(k1b.tested) + ' 組'), { api: M.apiCalls, c1 });
  const ring1 = await pg.evaluate(() => document.querySelector('#xp-srv .xp-sv[data-n="1"] svg .xp-c1').textContent);
  const tbl1 = await pg.evaluate(() => { const tr = [...document.querySelectorAll('#xp-stages tbody tr')].find(t => /第 1 台/.test(t.children[0].innerText)); return tr && tr.children[2].innerText.trim(); });
  check('B2 第 1 台的進度環＝表上那一列的新進度', ring1 === tbl1 && ring1 === (k1b.pct * 100).toFixed(1) + '%', [ring1, tbl1]);
  check('B2 副標：資料時間 02:31:00、上次 02:31:01（30 秒的計時從開頁 02:30:01 起算）', /資料時間 2026-12-02 02:31:00/.test(s1) && /上次 02:31:01/.test(s1), s1);
  // 資料沒變時也重讀，副標的「上次」照樣往前走
  await pg.clock.runFor(60000);
  await until(() => /上次 02:32:01/.test((document.querySelector('#xp-srv .fsub') || {}).textContent));
  s1 = await subB();
  check('B3 資料沒變：照樣每 30 秒重讀、每分鐘輪到一次 API（第 3 次），副標「上次 02:32:01」、資料時間維持 02:31:00', M.apiCalls === 3 && /上次 02:32:01/.test(s1) && /資料時間 2026-12-02 02:31:00/.test(s1), { api: M.apiCalls, s1 });
  // 額度只剩 3 次：下一分鐘改讀 raw；raw 那一份比畫面上舊 → 數字不倒退
  M.rem = 3; M.reset = Math.floor((T0 + 6 * 60e3) / 1000);   // 02:36:00 重置
  await pg.clock.runFor(60000); await until(() => /上次 02:33:01/.test((document.querySelector('#xp-srv .fsub') || {}).textContent));
  const apiBefore = M.apiCalls, rawBefore = M.rawCalls;
  await pg.clock.runFor(60000); await until(() => /上次 02:34:01/.test((document.querySelector('#xp-srv .fsub') || {}).textContent));
  c1 = await card1(); s1 = await subB();
  check('B4 API 額度剩 3 次：這一分鐘（重讀 2 次）都不讀 API、改讀 raw', M.apiCalls === apiBefore && M.rawCalls === rawBefore + 2, { api: [apiBefore, M.apiCalls], raw: [rawBefore, M.rawCalls] });
  check('B4 raw 那一份（02:26）比畫面上（02:31）舊：數字不倒退', c1.startsWith(nf(k1b.done) + ' 種|') && /資料時間 2026-12-02 02:31:00/.test(s1), { c1, s1 });
  // raw 有比畫面上新的那一份 → 換上
  M.raw = snapAt(T0 + 4 * 60e3, 2400000);
  await pg.clock.runFor(60000);
  const k1c = kids16(M.raw).kids[0];
  const okB5 = await until(w => { const li = document.querySelector('#xp-srv .xp-sv[data-n="1"]'); return li && li.querySelector('dd').textContent.trim() === w; }, nf(k1c.done) + ' 種');
  check('B5 API 暫停期間 raw 讀到較新的一份（02:34）就換上', okB5 && M.apiCalls === apiBefore && /資料時間 2026-12-02 02:34:00/.test(await subB()), { okB5, api: M.apiCalls, s: await subB() });
  // 過了重置時間（02:36:00）→ 02:36:01 那一次恢復讀 API
  M.reset = Math.floor((T0 + 66 * 60e3) / 1000); M.rem = 59; M.api = snapAt(T0 + 6 * 60e3, 3600000);
  await pg.clock.runFor(60000);
  const k1e = kids16(M.api).kids[0];
  const okB6 = await until(w => { const li = document.querySelector('#xp-srv .xp-sv[data-n="1"]'); return li && li.querySelector('dd').textContent.trim() === w; }, nf(k1e.done) + ' 種');
  check('B6 額度重置後恢復讀 API（02:36:01 讀到 02:36 那一份）', okB6 && M.apiCalls === apiBefore + 1 && /資料時間 2026-12-02 02:36:00/.test(await subB()), { api: M.apiCalls, apiBefore, s: await subB() });
  // 被拒（403）→ 等到重置前都不讀 API
  M.status = 403; M.rem = 0; M.reset = Math.floor((T0 + 60 * 60e3) / 1000);
  const aPre = M.apiCalls;
  for (let i = 0; i < 6 && M.apiCalls === aPre; i++) { await pg.clock.runFor(30000); await sleep(300); }   // 額度平均分配：等輪到 API 的那一次（被拒 403）
  const a403 = M.apiCalls; await pg.clock.runFor(60000); await sleep(300); await pg.clock.runFor(60000); await sleep(300);
  check('B7 API 回 403（額度用完）：之後不再讀 API，改讀 raw', M.apiCalls === a403 && await pg.evaluate(() => BN.explore.apiOk() === false), { api: [a403, M.apiCalls] });
  M.status = 200;
  // 播放動態走勢的時候剛好重讀到新數字 → 播完才換上
  M.rem = 50; M.reset = Math.floor((T0 + 90 * 60e3) / 1000);   // 讓測試自己控制下一次讀到的內容（403 狀態下 RL 已記成 0，到重置前都只讀 raw）
  M.raw = snapAt(T0 + 12 * 60e3, 6000000);
  await pg.click('#xp-srv .fig-play');
  await pg.clock.runFor(600);
  const playing = await pg.evaluate(() => document.querySelector('#xp-srv .fig-play').textContent === '暫停');
  await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // 回到分頁時立刻重讀（不用等 60 秒）
  await sleep(600);
  const k1d = kids16(M.raw).kids[0];
  const midDone = await pg.evaluate(() => document.querySelector('#xp-srv .xp-sv[data-n="1"] dd').textContent.trim());
  await pg.clock.runFor(8000);
  const okB8 = await until(w => { const li = document.querySelector('#xp-srv .xp-sv[data-n="1"]'); return li && li.querySelector('dd').textContent.trim() === w && document.querySelector('#xp-srv .fig-play').textContent === '動態走勢'; }, nf(k1d.done) + ' 種');
  check('B8 播放中重讀到新數字：播放不中斷，播完才換上新數字', playing && midDone !== nf(k1d.done) + ' 種' && okB8, { playing, midDone, okB8 });
  check('B9 API 請求：只讀 live 分支的 explore-live.json、Accept 是 raw 格式（不另外送登入資訊）',
    M.apiUrl === 'https://api.github.com/repos/WUYANLIN8866/BNASDAQ/contents/explore-live.json?ref=live' && M.accept === 'application/vnd.github.raw+json', { url: M.apiUrl, accept: M.accept });
  await ctxB.close();

  check('整個測試過程沒有 JavaScript 錯誤', errors.length === 0, errors.slice(0, 5));
  await browser.close(); srv.close(); fs.rmSync(SITE, { recursive: true, force: true });
  console.log(`\n${n - fails}／${n} 通過`); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
