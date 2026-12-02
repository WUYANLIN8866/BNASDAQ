// 歷史機率走勢「一定到最新日期」的測試（2026-12-02 站主：「沒有更新到最新日期…徹底根除並啟動至少兩種備援」）
// 不需要真實的會員規則：用假的規則（固定的交易日曆＋隨便的機率）只測「哪幾天會被畫出來」。用法：node scripts/tests/probhist/t_fresh.js
//   第一部分（Node）：行情檔與波動檔各種對不上的情況，rows() 都要畫到行情檔最新一天，而且對得上的日子逐值不變。
//   第二部分（瀏覽器，假時鐘）：台北白天多一格「今天」、盤前有報價後合成一格、週末不多一格、資料落後出紅字、網站那一份舊就改讀 GitHub main 那一份。
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const ROOT = path.resolve(__dirname, '..', '..', '..');
let pass = 0, fail = 0; const ok = (c, name, extra) => { if (c) pass++; else { fail++; } console.log((c ? '✅ ' : '❌ ') + name + (extra != null && !c ? '　→ ' + JSON.stringify(extra) : '')); };

// ---------- 假資料：70 個交易日的隨機漫步，照 scripts/fetch_fhs.py 的算法做波動檔 ----------
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const HOL = new Set(['2026-11-26', '2026-12-25', '2026-09-07']);
const isTD = d => { const wd = new Date(d + 'T00:00:00Z').getUTCDay(); return wd !== 0 && wd !== 6 && !HOL.has(d); };
const addDay = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
function tdays(from, to) { const a = []; for (let d = from; d <= to; d = addDay(d, 1)) if (isTD(d)) a.push(d); return a; }
function build(lastDay, opt) {
  opt = opt || {};
  const R = rng(7), days = tdays('2025-01-02', lastDay), px = []; let u = 500;
  days.forEach(() => { const z = (R() + R() + R() - 1.5) * 0.022; const pu = u; u = u * Math.exp(z); px.push({ pu, u, hi: Math.max(u, pu) * (1 + R() * 0.004), lo: Math.min(u, pu) * (1 - R() * 0.004) }); });
  const fhsOf = (n, lastU) => { const LAM = 0.94, SC = 10000, L = [], H = [], O = [];
    for (let i = 1; i < n; i++) { const u1 = i === n - 1 && lastU ? lastU : px[i].u, l = Math.log(u1 / px[i - 1].u); L.push(l); H.push(Math.max(Math.log(px[i].hi / px[i - 1].u), l)); O.push(Math.min(Math.log(px[i].lo / px[i - 1].u), l)); }
    let v = 0; for (let i = 0; i < 30; i++) v += L[i] * L[i] / 30; const z = [], zh = [], zo = []; let sA = 0;
    for (let t = 30; t < L.length; t++) { const s = Math.sqrt(v); sA = s; z.push(Math.round(L[t] / s * SC)); zh.push(Math.round(H[t] / s * SC)); zo.push(Math.round(O[t] / s * SC)); v = LAM * v + (1 - LAM) * L[t] * L[t]; }
    const o = { schema: 'bnasdaq-fhs/1', asof: days[n - 1], updated: days[n - 1] + 'T22:00:00Z', lambda: LAM, scale: SC, from: days[31], n: z.length, sig_next: Math.sqrt(v), z, zh, zo }; if (!opt.oldFhs) o.sig_asof = sA; return o; };
  const nM = opt.marketDays || days.length, nF = opt.fhsDays || days.length, lastU = opt.marketLastU ? px[nM - 1].u * opt.marketLastU : px[nM - 1].u;
  const U = i => (i === nM - 1 ? lastU : px[i].u), base = '2026-09', months = [], ext = [];
  const byM = {}; for (let i = 0; i < nM; i++) { const m = days[i].slice(0, 7); (byM[m] = byM[m] || []).push(i); }
  const ms = Object.keys(byM).sort(), curM = ms[ms.length - 1];
  ms.forEach(m => { const ix = byM[m], rec = { m, U: U(ix[ix.length - 1]), H: Math.max(...ix.map(i => px[i].hi)), L: Math.min(...ix.map(i => px[i].lo)), c: U(ix[ix.length - 1]), o: px[ix[0]].pu, days: ix.length };
    if (m <= base) months.push(rec); else if (m < curM) ext.push(rec); });
  const ci = byM[curM], cur = { m: curM, U: U(ci[ci.length - 1]), c: U(ci[ci.length - 1]), H: Math.max(...ci.map(i => Math.max(px[i].hi, U(i)))), L: Math.min(...ci.map(i => Math.min(px[i].lo, U(i)))), days: ci.length, asof: days[nM - 1], final: opt.final !== false, daily: ci.map(i => ({ d: days[i], c: U(i), U: U(i) })) };
  const market = { schema: 'bnasdaq-market/1', base_last: base, k: 1, months, ext, current: cur, asof: days[nM - 1], updated: days[nM - 1] + (opt.final === false ? 'T18:00:00Z' : 'T22:00:00Z'), source: 'test' };
  const dailyRows = []; for (let i = 0; i < Math.min(nM, opt.dailyDays || nM); i++) if (days[i].slice(0, 7) > base) dailyRows.push({ d: days[i], U: U(i), c: U(i), o: px[i].pu });
  return { market, daily: { schema: 'bnasdaq-market-daily/1', base_last: base, k: 1, asof: dailyRows[dailyRows.length - 1].d, rows: dailyRows }, fhs: fhsOf(nF, opt.fhsLastU ? px[nF - 1].u * opt.fhsLastU : 0), days };
}
function core() { delete require.cache[require.resolve(ROOT + '/assets/probhist.js')]; global.window = {}; global.document = undefined; require(ROOT + '/assets/probhist.js'); const c = window.BN.probhist.core; delete global.window; return c; }

// ---------- 第一部分：rows() ----------
(function () {
  const C = core(), A = build('2026-12-01'), want = A.daily.rows.length, ref = C.rows(A.market, A.daily, A.fhs);
  ok(ref.length === want && ref[ref.length - 1].d === '2026-12-01' && ref.every(r => !r.soft && r.zi >= 0), '兩個檔一致：' + want + ' 天全部精確還原', ref.length);
  const same = (R, upto) => R.slice(0, upto).every((r, i) => r.d === ref[i].d && Math.abs(r.v / ref[i].v - 1) < 1e-9 && Math.abs(r.hi / ref[i].hi - 1) < 1e-9 && r.zi === ref[i].zi);
  let B = build('2026-12-01', { marketLastU: 1.0009, final: false }), R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length === want && R[R.length - 1].d === '2026-12-01' && R.filter(r => r.soft).length === 1 && same(R, want - 1), '盤中：行情檔最新價和波動檔差 0.09% → 全部畫出，只有最新一天標記，更早的日子逐值不變', [R.length, R.filter(r => r.soft).length]);
  B = build('2026-12-01', { marketLastU: 0.97, final: false }); R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length === want && same(R, want - 1), '盤中差 3%（大跌中）→ 一樣全部畫出');
  B = build('2026-12-01', { marketLastU: 1.0009, final: false, oldFhs: true }); R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length === want && R[R.length - 1].d === '2026-12-01', '舊格式波動檔（沒有 sig_asof）＋盤中對不上 → 仍然全部畫出（舊程式＝0 天）', R.length);
  B = build('2026-12-01', { marketDays: A.days.length - 1 }); R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length === want - 1 && R[R.length - 1].d === '2026-11-30' && same(R, want - 1), '波動檔比行情檔新一天（行情檔沒抓成功）→ 畫到行情檔最新一天，逐值不變（舊程式＝0 天）', R.length);
  B = build('2026-12-01', { marketDays: A.days.length - 3 }); R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length === want - 3 && R[R.length - 1].d === B.market.asof, '波動檔比行情檔新三天 → 畫到行情檔最新一天', [R.length, B.market.asof]);
  B = build('2026-12-01', { fhsDays: A.days.length - 1 }); R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length === want && R[R.length - 1].noHL && same(R, want - 1), '波動檔比行情檔舊一天（波動檔沒抓成功）→ 全部畫出，最新一天往前推');
  B = build('2026-12-01'); B.fhs.asof = '2026-12-15'; R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length === want && R.every(r => r.soft), '兩個檔完全接不上 → 仍然全部畫出並標記為近似');
  B = build('2026-12-01', { dailyDays: A.days.length - 6 }); R = C.rows(B.market, B.daily, B.fhs);
  ok(R.length >= want - 5 && R[R.length - 1].d === '2026-12-01', '逐日檔落後（缺 11 月最後幾天）：本月的日子由行情檔補上，最後一天仍是最新', R.length);
  // 交易日
  const rules = { tradingDaysLeft: (d, m) => tdays(addDay(d, 1), addDay(m.slice(0, 7) + '-28', 4).slice(0, 8) + '01' > d ? lastOf(m) : d).length };
  function lastOf(m) { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); }
  const at = s => Date.parse(s);
  ok(C.session(rules, at('2026-12-02T10:02:00+08:00')) === '2026-12-02', '台北 12/2 10:02（美東 12/1 21:02）→ 現在的交易日＝12/02');
  ok(C.session(rules, at('2026-12-03T03:00:00+08:00')) === '2026-12-02', '台北 12/3 03:00（美股 12/2 盤中）→ 12/02');
  ok(C.session(rules, at('2026-12-03T05:00:01+08:00')) === '2026-12-03', '台北 12/3 05:00 收盤後 → 12/03');
  ok(C.session(rules, at('2026-12-05T10:00:00+08:00')) === '2026-12-07', '台北週六 → 下週一 12/07');
  ok(C.session(rules, at('2026-11-26T10:00:00+08:00')) === '2026-11-27', '感恩節（休市）→ 11/27');
  ok(C.lastClosed(rules, at('2026-12-02T10:02:00+08:00'), 25) === '2026-12-01' && C.lastClosed(rules, at('2026-12-02T05:10:00+08:00'), 25) === '2026-11-30' && C.lastClosed(rules, at('2026-12-02T05:26:00+08:00'), 25) === '2026-12-01', '最近一個已收盤的交易日：收盤後 25 分鐘才算（給網站抓資料的時間）');
})();

// ---------- 第二部分：瀏覽器 ----------
(async () => {
  let chromium; try { ({ chromium } = require(process.env.BN_PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { console.log('（沒有 Playwright：略過瀏覽器部分）'); return done(); } }
  const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'bn-ph-')); fs.mkdirSync(SITE + '/assets'); fs.mkdirSync(SITE + '/data'); fs.mkdirSync(SITE + '/raw/data', { recursive: true });
  ['site.js', 'probhist.js', 'mroll.js', 'site.css'].forEach(f => fs.copyFileSync(ROOT + '/assets/' + f, SITE + '/assets/' + f));
  fs.writeFileSync(SITE + '/h.html', `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="assets/site.css"><body><p id="ph-head"></p><div id="ph" style="width:900px"></div>
<script>window.BN_RAW_TEST=location.origin+'/raw/';</script><script src="assets/site.js"></script><script src="assets/mroll.js"></script><script src="assets/probhist.js"></script><script>
const HOL=new Set(['2026-11-26','2026-12-25']);const addDay=(d,n)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)};
const isTD=d=>{const w=new Date(d+'T00:00:00Z').getUTCDay();return w!==0&&w!==6&&!HOL.has(d)};
const rules={built:'t',spec:{b_ver:'t'},STRATEGIES:[{id:'BNASDAQ-T1',levels:[1,0]},{id:'BNASDAQ-T2',levels:[1,0.5,0]}],holdingText:w=>w>=1?'100% QLD':w<=0?'100% SHV':'50% QLD＋50% SHV',
 tradingDaysLeft:(d,m)=>{const [y,mo]=m.split('-').map(Number),end=new Date(Date.UTC(y,mo,0)).toISOString().slice(0,10);let n=0;for(let x=addDay(d,1);x<=end;x=addDay(x,1))if(x.slice(0,7)===m&&isTD(x))n++;return n},
 series:mk=>({M:mk.months.concat(mk.ext||[]).map(x=>x.m),mk}),prepCurrent:()=>({'BNASDAQ-T1':{}, 'BNASDAQ-T2':{}}),
 evaluate:()=>({w:{'BNASDAQ-T1':1,'BNASDAQ-T2':0.5},detail:{}}),provisional:()=>({detail:{}}),
 forecast:(mk,fhs,o)=>{const q=(mk.current.c%7)/7;return{n:o.n,probs:{'BNASDAQ-T1':[{w:1,p:q},{w:0,p:1-q}],'BNASDAQ-T2':[{w:1,p:q/2},{w:0.5,p:q/2},{w:0,p:1-q}]}}}};
window.go=async(liveDay,livePx)=>{const market=await BN.freshJSON('data/market.json');window.MK=market;
 await BN.probhist.mount({host:document.getElementById('ph'),head:document.getElementById('ph-head'),rules,market,VIS:rules.STRATEGIES,sess:{user:'T',role:'member',ck:''}});
 window.card=(day,px)=>{const mk=JSON.parse(JSON.stringify(market));let lv=null;if(day){mk.asof=day;mk.current.asof=day;mk.current.c=px;mk.current.U=px;mk.current.days++;lv={ph:'pre'};}
  BN.probhist.live(rules.forecast(mk,null,{n:10000}),mk,lv,false,null);};window.card(liveDay,livePx);};
</script>`);
  const srv = http.createServer((q, r) => { const p = path.join(SITE, decodeURIComponent(q.url.split('?')[0])); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end('nf'); } else { r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8', 'access-control-allow-origin': '*' }); r.end(b); } }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port + '/';
  const put = (dir, B) => { ['market', 'market_daily', 'qqq_fhs'].forEach((f, i) => fs.writeFileSync(SITE + dir + '/data/' + f + '.json', JSON.stringify([B.market, B.daily, B.fhs][i]))); };
  const clr = dir => ['market', 'market_daily', 'qqq_fhs'].forEach(f => { try { fs.unlinkSync(SITE + dir + '/data/' + f + '.json'); } catch (e) { } });
  const br = await chromium.launch();
  async function scene(name, nowISO, site, raw, live, fn) {
    clr(''); clr('/raw'); put('', site); if (raw) put('/raw', raw);
    const ctx = await br.newContext({ viewport: { width: 1000, height: 900 }, timezoneId: 'Asia/Taipei' }), pg = await ctx.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(String(e)));
    await pg.clock.install({ time: new Date(nowISO) }); await pg.goto(BASE + 'h.html'); await pg.evaluate(([d, p]) => window.go(d, p), live || [null, null]);
    for (let i = 0; i < 400; i++) { await pg.clock.runFor(500); if (!(await pg.locator('.ph-prog').count())) break; }
    const info = await pg.evaluate(() => { const hits = [...document.querySelectorAll('.ph-all .ph-hit')].length, head = document.getElementById('ph-head').textContent; return { hits, head, now: document.querySelectorAll('.ph-all .ph-ptnow').length, stale: !!document.querySelector('.ph-stale'), okNote: !!document.querySelector('.ph-ok') }; });
    await fn(info, pg, errs); ok(errs.length === 0, name + '：0 個程式錯誤', errs); await ctx.close();
  }
  const A = build('2026-12-01'), n = A.daily.rows.length;
  await scene('站主回報的情況', '2026-12-02T10:02:00+08:00', A, null, null, async (i, pg) => {
    ok(i.hits === n + 1, '台北 12/2 10:02、資料到 12/01 收盤：格數＝' + n + ' 個交易日＋今天＝' + (n + 1), i.hits);
    ok(/～2026-12-02，共/.test(i.head) && /今天/.test(i.head) && /12\/2 這個交易日還沒開盤/.test(i.head), '說明列：範圍到 2026-12-02、最後一個點是今天（還沒開盤）', i.head.slice(0, 260));
    ok(i.okNote && !i.stale && /收盤資料已到最新（美股 12\/1）/.test(i.head), '說明列寫明收盤資料已到最新（美股 12/1），沒有落後紅字');
    await pg.evaluate(() => window.card('2026-12-02', 688.5)); const j = await pg.evaluate(() => ({ hits: document.querySelectorAll('.ph-all .ph-hit').length, head: document.getElementById('ph-head').textContent }));
    ok(j.hits === n + 1 && /即時/.test(j.head), '盤前有 12/02 的報價後：還是 ' + (n + 1) + ' 格（合成一格，不重複），最後一格變成即時', j);
  });
  await scene('收盤後 20 分鐘', '2026-12-02T05:20:00+08:00', build('2026-11-30'), null, null, async i => {
    ok(!i.stale, '台北 05:20（美股 12/01 剛收盤 20 分鐘，資料還在抓）：不算落後、不出紅字'); });
  await scene('台北午夜換日', '2026-12-02T23:59:30+08:00', build('2026-12-01'), null, ['2026-12-02', 690], async (i, pg) => {
    const a = i.hits; await pg.clock.runFor(31000); await pg.clock.runFor(61000);
    const b = await pg.evaluate(() => document.querySelectorAll('.ph-all .ph-hit').length); ok(a === n + 1 && b === a, '台北 12/3 00:00（美股 12/02 盤中）：不會多出 12/03 那一格', [a, b]); });
  await scene('開著的頁面', '2026-12-02T04:58:00+08:00', build('2026-12-01', { final: false }), null, ['2026-12-01', 671], async (i, pg) => {
    const a = i.hits; await pg.clock.runFor(4 * 60000); const b = await pg.evaluate(() => ({ hits: document.querySelectorAll('.ph-all .ph-hit').length, head: document.getElementById('ph-head').textContent }));
    ok(a === n && b.hits === n + 1 && /2026-12-02/.test(b.head), '頁面開著跨過美股收盤（台北 05:00）：一分鐘內自動多出「今天 12/02」那一格', [a, b.hits]); });
  await scene('盤中兩個檔對不上', '2026-12-02T03:58:00+08:00', build('2026-12-01', { marketLastU: 1.0009, final: false, oldFhs: true }), null, null, async i => {
    ok(i.hits === n, '盤中行情檔與波動檔對不上（12/2 03:58 實際發生過）：' + n + ' 格全部畫出（舊程式只剩 1 格）', i.hits); });
  await scene('週末', '2026-12-05T10:00:00+08:00', build('2026-12-04'), null, null, async i => {
    ok(i.hits === build('2026-12-04').daily.rows.length && /下一個交易日是 12\/7/.test(i.head) && !i.stale, '週六：不多一格，說明下一個交易日是 12/7', i.head.slice(-120)); });
  await scene('資料落後', '2026-12-03T10:00:00+08:00', build('2026-11-30'), null, null, async i => {
    ok(i.stale && /美股 12\/2 已收盤，逐日資料只到 11\/30/.test(i.head), '資料停在 11/30、已經 12/3：說明列出現紅字「資料落後」並寫明日期', i.head.slice(-200)); });
  await scene('部署落後', '2026-12-02T10:02:00+08:00', build('2026-11-30'), A, null, async (i, pg) => {
    ok(i.hits === n + 1 && !i.stale && /已自動改讀 GitHub 上的最新資料/.test(i.head), '備援：網站那一份停在 11/30、GitHub main 是 12/01 → 自動用 main 的，圖照樣到最新', [i.hits, i.head.slice(-160)]);
    ok(await pg.evaluate(() => window.MK.__src === 'main' && window.MK.asof === '2026-12-01'), '備援：行情檔也換成 main 那一份'); });
  await scene('main 讀不到', '2026-12-02T10:02:00+08:00', A, null, null, async (i, pg) => {
    ok(i.hits === n + 1 && await pg.evaluate(() => window.MK.__src === 'site'), '備援來源讀不到（404）不影響：用網站那一份'); });
  await br.close(); srv.close(); fs.rmSync(SITE, { recursive: true, force: true }); done();
})().catch(e => { console.error(e); process.exit(1); });
function done() { console.log('\n' + pass + ' 項通過、' + fail + ' 項失敗'); process.exit(fail ? 1 : 0); }
