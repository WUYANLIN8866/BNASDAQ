// 最新策略探索進度（explore.html）：AI Server 台數與各台列表的一致性（2026-12-02 站主回報「數量對不上」）。
// 用法：node scripts/tests/explore/t_servers.js（在 repo 任何位置執行都可以；需要 Playwright，路徑同其他測試）
// 資料：snap_20261202_0128.json＝2026-12-02 01:28 live 分支 explore-live.json 的原樣（只把 history 截到最後 40 點）。
// 每個情境改寫一份快照，放進臨時測試站的 data/explore-live.json（本機網址時 explore.js 只讀這一份），開頁面讀頂部文字與階段表。
const { chromium } = require(process.env.BN_PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const REPO = path.resolve(__dirname, '../../..'), PORT = +(process.env.BN_PORT || 8791);
const SNAP = JSON.parse(fs.readFileSync(path.join(__dirname, 'snap_20261202_0128.json'), 'utf8'));
let fails = 0, n = 0;
const check = (name, ok, info) => { n++; if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  → ' + JSON.stringify(info))); };
const clone = o => JSON.parse(JSON.stringify(o));
const nowTpe = () => { const z = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 16); return z + '+08:00'; };
const num = s => { const t = String(s).replace(/[^\d.\-]/g, ''); return t === '' ? null : +t; };

// 臨時測試站：repo 的檔案用連結，只有 data/explore-live.json 是真的檔案
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'xsite-'));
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

(async () => {
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const open = async d => {
    d.updated_at = nowTpe(); put(d);
    await page.goto(`http://127.0.0.1:${PORT}/explore.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelectorAll('#xp-stages tbody tr').length > 0 && !/讀取最新進度中/.test(document.querySelector('#xp-status').innerText), null, { timeout: 20000 });
    return page.evaluate(() => ({
      head: document.querySelector('#xp-status b').innerText.trim(),
      count: document.querySelector('#xp-stages-count').innerText.trim(),
      rows: [...document.querySelectorAll('#xp-stages tbody tr')].map(tr => [...tr.children].map(td => td.innerText.replace(/\s+/g, ' ').trim())),
    }));
  };
  // 第 16 輪的上層列與緊接在下面的 └ 列
  const block = rows => { const i = rows.findIndex(r => /^第 16 輪：/.test(r[0])); const kids = []; for (let j = i + 1; j < rows.length && /^└/.test(rows[j][0]); j++) kids.push(rows[j]); return { parent: rows[i], kids }; };
  const kids16 = d => { const st = d.stages, i = st.findIndex(s => /^第 16 輪：/.test(s.name)), out = []; for (let j = i + 1; j < st.length && /^\s*└/.test(st[j].name); j++) out.push(st[j]); return { parent: st[i], kids: out }; };

  // ---- 1. 2026-12-02 01:28 的快照原樣 ----
  let d = clone(SNAP), r = await open(d), B = block(r.rows), K = kids16(d);
  check('快照本身：machines_total＝9，tokens 有 m1～m10 共 10 台（問題的來源）', d.machines_total === 9 && Object.keys(d.tokens).filter(k => /^m\d+$/.test(k)).length === 10);
  check('頂部：總數 10 台，各狀態台數與表格一致（進行中 2、暫停 5、等待中 2、待命 1）', r.head === '2／10 台 AI Server 運算中（5 台暫時沒有回報、2 台等待開始、1 台待命）', r.head);
  const order = B.kids.map(k => (/第 (\d+) 台/.exec(k[0]) || [])[1] || (/已算完/.test(k[0]) ? 'rest' : '?'));
  check('第 16 輪底下：第 1～10 台各一列（第 4 台補「待命」）＋最後一列「已算完的其他分段」', JSON.stringify(order) === JSON.stringify(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'rest']), order);
  const r4 = B.kids[3];
  check('第 4 台那一列：待命、沒有進度數字（不編造）', /^└ 第 4 台 AI Server（待命：本輪目前沒有分配到範圍）$/.test(r4[0]) && r4[1] === '待命' && r4[2] === '—' && r4[3] === '—' && r4[4] === '—', r4);
  const rest = B.kids[10];
  check('其他分段：範圍＝第 475,800,001～2,096,060,000 種、100% 完成', rest[0] === '└ 已算完的其他分段（第 475,800,001～2,096,060,000 種）' && rest[1] === '完成' && rest[2] === '100.0%', rest);
  // 逆向驗算：其他分段＝上層 − 各台合計（種數、已做、已回測組數）
  const sum = f => K.kids.reduce((a, c) => a + (c[f] || 0), 0);
  const restTotal = K.parent.total - sum('total'), restDone = K.parent.done - sum('done'), restTested = K.parent.tested - sum('tested');
  check('逆向驗算：其他分段的種數＝2,096,060,000 − 475,800,000＝1,620,260,000，而且全部算完', restTotal === 1620260000 && restDone === restTotal, { restTotal, restDone });
  check('逆向驗算：其他分段的已回測組數＝種數 × 每種 1,096 組', restTested === restTotal * 1096 && num(rest[3]) === restTested, { restTested, shown: rest[3] });
  const shownTested = B.kids.reduce((a, k) => a + (num(k[3]) || 0), 0);
  check('表格上各列（含補的兩列）的已回測組數加起來＝第 16 輪那一列', shownTested === num(B.parent[3]), { shownTested, parent: B.parent[3] });
  check('其他分段的最佳年化＝上層列的 52.01%（各台列最高只有 50.29%，所以上層的最佳一定在這幾段）', rest[4] === '52.01%' && B.parent[4] === '52.01%', { rest: rest[4], parent: B.parent[4] });
  check('原本各台列的數字一個都沒改（第 1 台 86.8%、第 7 台 1.0%）', B.kids[0][2] === '86.8%' && B.kids[6][2] === '1.0%', [B.kids[0], B.kids[6]]);
  check('收合列的計數含「待命」', /待命 1/.test(r.count), r.count);

  // ---- 2. 站主截圖那一刻（01:22）：第 3、5、7、8、9 台還在 30 分鐘內 → 進行中 ----
  d = clone(SNAP); kids16(d).kids.forEach(k => { if (/第 (3|5|7|8|9) 台/.test(k.name)) k.status = '進行中'; }); d.machines = 7;
  r = await open(d);
  check('01:22 的情境：頂部＝「7／10 台 AI Server 運算中（2 台等待開始、1 台待命）」', r.head === '7／10 台 AI Server 運算中（2 台等待開始、1 台待命）', r.head);

  // ---- 3. 10 台都在算（第 4 台接到一段）→ 全數 10 台 ----
  d = clone(SNAP); K = kids16(d); K.kids.forEach(k => { k.status = '進行中'; });
  d.stages.splice(d.stages.indexOf(K.kids[2]) + 1, 0, { name: '　└ 第 4 台 AI Server（測試）', status: '進行中', done: 0, total: 0, pct: 0, tested: 0, tested_total: 0, best: null });
  r = await open(d); B = block(r.rows);
  check('10 台都在算：頂部＝「全數 10 台 AI Server 正常運算中」，不再補待命列', r.head === '全數 10 台 AI Server 正常運算中' && !B.kids.some(k => /待命/.test(k[0])), { head: r.head });

  // ---- 4. 各台列帶 reported_at（第 1 台改好後才會有）→ 顯示最後回報時間 ----
  d = clone(SNAP); K = kids16(d);
  const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
  K.kids[1].reported_at = today + ' 01:22:33'; K.kids[2].reported_at = today + 'T00:50:43+08:00';
  K.kids[3].reported_at = '2026-11-30 19:17:06';   // 快照的第 4 個子列＝第 5 台（表格上第 4 台是補的，所以在第 5 列）
  r = await open(d); B = block(r.rows);
  check('reported_at：今天的只顯示時分、帶時區的換成台北時間、不是今天的加月日', /最後回報 01:22$/.test(B.kids[1][1]) && /最後回報 00:50$/.test(B.kids[2][1]) && /^第 5 台/.test(B.kids[4][0].replace(/^└ /, '')) && /最後回報 11\/30 19:17$/.test(B.kids[4][1]), [B.kids[1][1], B.kids[2][1], B.kids[4]]);
  d = clone(SNAP); K = kids16(d); K.kids[1].reported_at = new Date(Date.UTC(2026, 11, 1, 17, 22, 33)).toISOString();   // UTC 寫法
  r = await open(d); B = block(r.rows);
  const want = (() => { const z = new Date(Date.UTC(2026, 11, 1, 17, 22, 33) + 8 * 36e5); return z.toISOString().slice(0, 10) === today ? '01:22' : '12/2 01:22'; })();
  check('reported_at 用 UTC（…Z）寫時換成台北時間 01:22', B.kids[1][1].endsWith('最後回報 ' + want), B.kids[1][1]);

  // ---- 5. 正在跑的階段底下沒有各台列（例如前 100 名收尾）→ 沿用快照台數，沒數到的算待命 ----
  d = clone(SNAP); K = kids16(d); K.parent.status = '完成'; K.parent.done = K.parent.total; K.kids.forEach(k => { k.status = '完成'; });
  d.stages.find(s => /^第 16 輪前 100 名/.test(s.name)).status = '進行中';
  r = await open(d);
  check('沒有各台列的階段：頂部＝「2／10 台 AI Server 運算中（7 台暫時沒有回報、1 台待命）」', r.head === '2／10 台 AI Server 運算中（7 台暫時沒有回報、1 台待命）', r.head);

  // ---- 6. 暫停、隱藏規則不受影響 ----
  d = clone(SNAP); d.status = 'paused'; r = await open(d);
  check('暫停時頂部照舊', r.head === '運算暫停中，恢復後本頁自動更新', r.head);
  d = clone(SNAP); r = await open(d);
  check('已跑完的較早輪次仍自動隱藏、第 21～40 輪仍列出', /較早完成的 \d+ 列已隱藏/.test(r.count) && r.rows.some(x => /^第 40 輪/.test(x[0])) && !r.rows.some(x => /^第 12 輪：/.test(x[0])), r.count);

  // ---- 7. 01:35 的快照：第 1 台剛把第 10 台的尾段（第 451,580,001～475,800,000 種）切出來，還沒派給第 4 台 ----
  const SNAP2 = JSON.parse(fs.readFileSync(path.join(__dirname, 'snap_20261202_0135.json'), 'utf8'));
  d = clone(SNAP2); r = await open(d); B = block(r.rows); K = kids16(d);
  check('01:35：頂部＝「9／10 台 AI Server 運算中（1 台待命）」', r.head === '9／10 台 AI Server 運算中（1 台待命）', r.head);
  const tail = B.kids.slice(-2);
  const s2 = f => K.kids.reduce((a, c) => a + (c[f] || 0), 0), rt2 = K.parent.total - s2('total'), rd2 = K.parent.done - s2('done');
  check('01:35：沒列在任何一台的部分拆成「已算完 1,620,260,000 種」與「尚未算到 24,220,000 種」（只用種數相減）',
    rd2 === 1620260000 && rt2 - rd2 === 24220000 && tail[0][0] === '└ 已算完的其他分段（共 1,620,260,000 種）' && tail[0][1] === '完成' && tail[0][2] === '100.0%'
    && tail[1][0] === '└ 尚未算到的分段（共 24,220,000 種，還沒有列在任何一台）' && tail[1][1] === '等待中' && tail[1][2] === '0.0%', { rt2, rd2, tail });
  const shown2 = B.kids.reduce((a, k) => a + (num(k[3]) || 0), 0);
  check('01:35：表格上各列的已回測組數加起來＝第 16 輪那一列', shown2 === num(B.parent[3]), { shown2, parent: B.parent[3] });

  check('整個測試過程沒有 JavaScript 錯誤', errors.length === 0, errors.slice(0, 5));
  await browser.close(); srv.close(); fs.rmSync(SITE, { recursive: true, force: true });
  console.log(`\n${n - fails}／${n} 通過`); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
