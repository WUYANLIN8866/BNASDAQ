// 當日資金輪動圖（daily.html）：還沒開盤時顯示上一個交易日（2026-12-22 站主：「還沒開盤就顯示昨天的」）
//   ＋格距改成 5 分鐘（同日站主：「為何當日資金輪動圖只有 26 格，我要更多」）：美股 78 格、台股 54 格，縱軸仍看最近 15 分鐘（台股 10 分鐘）；【1】～【9】用舊格距的假快照（舊資料照舊），【10】用新格距
//   node scripts/tests/rotation/t_prevday.js            # 假快照（由 data/heatmap/latest.json 的成分股產生），不連網路
//   BN_REAL=<資料夾> node scripts/tests/rotation/t_prevday.js   # 另外用 heatmap-live 分支實際的 us.json／us_post.json／tw.json 畫一次並截圖
// 不需要測試站與金鑰：整個 repo 由這支程式直接餵給瀏覽器（http://bn.test/），heatmap-live 分支的檔案用記憶體裡的假快照代替，瀏覽器時鐘用假時鐘。
const { chromium } = require(process.env.BN_PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');   // 本機沒有這個路徑時：BN_PLAYWRIGHT=playwright
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../../..'), BASE = 'http://bn.test/', RAW = 'https://raw.githubusercontent.com/WUYANLIN8866/BNASDAQ/heatmap-live/';
const SHOTS = (process.env.BN_SHOTS || path.join(__dirname, 'shots')).replace(/\/?$/, '/');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
let pass = 0, fail = 0;
const check = (name, ok, info) => { if (ok) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌', name, info === undefined ? '' : JSON.stringify(info)); } };

// ---- 假快照 ----
const HM = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/heatmap/latest.json'), 'utf8'));
const nextWeekday = d => { const t = new Date(d + 'T00:00:00Z'); do t.setUTCDate(t.getUTCDate() + 1); while ([0, 6].includes(t.getUTCDay())); return t.toISOString().slice(0, 10); };
const SES = { US: HM.sets.ndx.session || HM.session, TW: HM.sets.tw50.session || HM.session };   // 正式收盤資料的交易日＝上一個交易日
const TODAY = { US: nextWeekday(SES.US), TW: nextWeekday(SES.TW) };
const symsOf = keys => { const s = new Set(); keys.forEach(k => HM.sets[k].tiles.forEach((t, i) => { if (!/^tw(se)?$|^tpex$/.test(k) || i < 150) s.add(t[0]); })); return [...s]; };
const US = symsOf(['ndx', 'spx', 'sox']), TW = symsOf(['tw50']);
const rnd = seed => { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; };
const etOpen = day => Date.parse(day + 'T14:30:00Z') / 1000, twOpen = day => Date.parse(day + 'T01:00:00Z') / 1000;   // 冬令美東 09:30＝14:30 UTC；台北 09:00＝01:00 UTC
function trace(syms, n, seed, vol) {   // pp：累計漲跌（0.01%）；pv：當日累計成交金額（百萬）
  const r = rnd(seed), pp = {}, pv = {};
  syms.forEach(s => { let c = 0, t = 0; pp[s] = []; pv[s] = []; for (let k = 0; k < n; k++) { c += Math.round((r() - 0.5) * 60); t += 5 + r() * 200; pp[s].push(c); pv[s].push(+t.toFixed(1)); } });
  return vol ? { pp, pv } : { pp };
}
const base = (mk, session, state, at, ps) => { ps = ps || (mk === 'TW' ? 600 : 900); return { schema: 'bnasdaq-heatmap-live/1', market: mk, session, state, at, slot: Math.floor(at / (mk === 'TW' ? 30 : 60)), every: mk === 'TW' ? 30 : 60, step: mk === 'TW' ? 30 : 60,
  open: mk === 'TW' ? twOpen(session) : etOpen(session), close: (mk === 'TW' ? twOpen(session) + 4.5 * 3600 : etOpen(session) + 6.5 * 3600), src: mk === 'TW' ? 'Yahoo奇摩股市' : 'Yahoo Finance', ps, pn: Math.ceil((mk === 'TW' ? 4.5 : 6.5) * 3600 / ps) }; };   // ps＝格距秒數：沒給＝2026-12-22 以前的格距（美股 15 分鐘 26 格、台股 10 分鐘 27 格）
const quotes = (syms, seed) => { const r = rnd(seed), q = {}; syms.forEach(s => { q[s] = [+(50 + r() * 300).toFixed(2), +((r() - 0.5) * 4).toFixed(2), 5]; }); return q; };
// 美股盤前（隔天那個交易日；pp 是空的）
const usPre = at => Object.assign(base('US', TODAY.US, 'pre', at), { n: US.length, have: 0, q: {}, pp: {}, ext: 'pre', xstate: 'open', xopen: etOpen(TODAY.US) - 13.5 * 3600, xclose: etOpen(TODAY.US), xsrc: 'Yahoo Finance', xn: US.length, x: quotes(US, 7), xps: 900, xpn: 54, xpp: {} });
// 美股盤後最後一份（us_post.json；pp＝當天正規時段走勢）
const usPost = (session, vol, seed) => { const b = base('US', session, 'closed', etOpen(session) + 10.5 * 3600 + 360); return Object.assign(b, { n: US.length, have: US.length, q: quotes(US, 3) }, trace(US, 26, seed || 11, vol), { ext: 'post', xstate: 'closed', xopen: b.close, xclose: b.close + 4 * 3600, xsrc: 'Yahoo Finance', xn: US.length, x: quotes(US, 5), xps: 900, xpn: 16, xpp: {} }); };
// <市場>_day.json（scripts/heatmap_live.py 的 Session.day_text：收盤那一份的走勢，不含報價）
const dayFile = (mk, session, vol, seed, ps) => { const b = base(mk, session, 'closed', (mk === 'TW' ? twOpen(session) + 4.5 * 3600 : etOpen(session) + 6.5 * 3600) + 600, ps); delete b.slot; delete b.every; return Object.assign(b, trace(mk === 'TW' ? TW : US, b.pn, seed || 23, vol)); };
// 開盤後的快照（k 個時間格）
const usOpen = (k, at, ps) => Object.assign(base('US', TODAY.US, 'open', at, ps), { n: US.length, have: US.length, q: quotes(US, 9) }, trace(US, k, 31, true));
const twSnap = (session, state, k, at, ps) => Object.assign(base('TW', session, state, at, ps), { n: TW.length, have: TW.length, q: quotes(TW, 13) }, trace(TW, k, 41, true));

(async () => {
  const br = await chromium.launch({ executablePath: process.env.BN_CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];
  // files＝heatmap-live 分支上有哪些檔（名稱 → 物件）；沒有的回 404
  async function open(files, time, opt) {
    opt = opt || {};
    const ctx = await br.newContext({ viewport: opt.viewport || { width: 1280, height: 900 } }), page = await ctx.newPage();
    page.on('pageerror', e => errs.push(String(e)));
    await page.clock.install({ time: new Date(time * 1000) });
    const st = { files, hits: {} };
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.href.startsWith(RAW)) { const f = u.pathname.split('/').pop(), j = st.files[f]; st.hits[f] = (st.hits[f] || 0) + 1;
        return j ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: typeof j === 'string' ? j : JSON.stringify(j) }) : route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '404' }); }
      if (u.origin + '/' !== BASE) return route.abort();
      let p = decodeURIComponent(u.pathname); if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: '404' });
      return route.fulfill({ status: 200, headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }, body: fs.readFileSync(f) });   // 不帶 Date 標頭：網頁才不會拿伺服器時間校正假時鐘
    });
    if (opt.init) await page.addInitScript(opt.init);
    await page.goto(BASE + 'daily.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#hm-box .tl', { timeout: 60000 });
    return { ctx, page, st };
  }
  const rb = page => page.evaluate(() => { const $ = id => document.getElementById(id), tg = $('rb-day'), bx = $('rb-box');
    return { n: bx.querySelectorAll('g.b').length, empty: (bx.querySelector('.rb-empty') || {}).textContent || '', tag: tg.hidden ? '' : tg.textContent, meta: $('rb-meta').textContent, t: $('rb-t').textContent, src: $('rb-src').textContent,
      max: +$('rb-rng').max, val: +$('rb-rng').value, rngOff: $('rb-rng').disabled, playOff: $('rb-play').disabled, play: $('rb-play').textContent, volOff: document.querySelector('#rb-alg [data-a=vol]').disabled, volOn: document.querySelector('#rb-alg [data-a=vol]').getAttribute('aria-pressed'),
      ax: [...bx.querySelectorAll('text.ax')].map(t => t.textContent).join('｜'), fast: bx.classList.contains('fast'), rbt: bx.style.getPropertyValue('--rb-t') }; });
  const tipOf = (page, id) => page.evaluate(id => { const g = [...document.querySelectorAll('#rb-box g.b')].find(g => g.dataset.id === id); return g ? g.querySelector('title').textContent : null; }, id);
  const pct = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
  const settle = async (page, fn, ms) => { try { await page.waitForFunction(fn, null, { timeout: ms || 15000 }); return true; } catch (e) { return false; } };
  const drawn = page => settle(page, () => document.querySelectorAll('#rb-box g.b').length > 0);
  const kick = async (page, sec) => { await page.clock.fastForward(sec * 1000); await page.evaluate(() => window.BN.liveKick()); };   // 往後 sec 秒並立刻再讀一次快照
  const preAt = etOpen(TODAY.US) - 4.5 * 3600;   // 美東 05:00（台北 18:00）：盤前
  const hhmmTPE = t => new Date(t * 1000 + 8 * 36e5).toISOString().slice(11, 16);

  console.log('【1】美股盤前，只有 us_post.json（2026-12-22 上線當天的情況）：畫上一個交易日');
  let { ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_pre.json': usPre(preAt), 'us_post.json': usPost(SES.US, false) }, preAt + 20);
  check('圖畫出來了（不是空的訊息）', await drawn(page), await rb(page));
  let r = await rb(page);
  check('產業板塊泡泡 5 個以上', r.n >= 5, r.n);
  check('圖上方標「上一個交易日 ' + SES.US + '」', r.tag.startsWith('上一個交易日 ' + SES.US), r.tag);
  check('標明還沒開盤與開盤時間（台北 ' + hhmmTPE(etOpen(TODAY.US)) + '）', r.tag.includes('美股 ' + TODAY.US + ' 還沒開盤') && r.tag.includes('台北 ' + hhmmTPE(etOpen(TODAY.US)) + ' 開盤後自動換成當日'), r.tag);
  check('標題列寫 ' + SES.US + ' 收盤（上一個交易日）', r.meta.includes('美股 ' + SES.US + ' 收盤（上一個交易日）'), r.meta);
  check('整天 26 格、停在最後一格、可以回放', r.max === 25 && r.val === 25 && !r.rngOff && !r.playOff && r.t.includes('第 26／26 格') && !r.t.includes('即時'), r);
  check('那一天沒有成交量：自動改用市值變動、成交金額流向按鈕停用', r.meta.includes('金額＝市值變動（這個交易日沒有成交量資料）') && r.volOff, r.meta);
  check('圖下說明寫明是上一個交易日的回放', r.src.includes('現在畫的是上一個交易日（' + SES.US + '）整天的回放'), r.src.slice(0, 80));
  check('有去讀 us_day.json 與 us_post.json', st.hits['us_day.json'] >= 1 && st.hits['us_post.json'] >= 1, st.hits);
  await page.click('#rb-play'); await page.waitForTimeout(300);
  const f0 = (await rb(page)).val; await page.clock.runFor(2500); const f1 = (await rb(page)).val;   // runFor：這段時間內到期的計時器全部照順序跑（fastForward 每個計時器只跑一次）
  check('按回放：從第 1 格往後播', f0 <= 1 && f1 > f0, [f0, f1]);
  await page.clock.runFor(40000); r = await rb(page);
  check('播到最後一格自動停', r.val === 25 && r.play.includes('回放'), r);
  await page.click('#rb-mode [data-m=co]'); await page.waitForTimeout(200); r = await rb(page);
  check('切到「公司」：泡泡 50 個以上，標記還在', r.n >= 50 && r.tag.startsWith('上一個交易日'), [r.n, r.tag]);
  await page.click('.hm-tabs [data-set=usall]'); await page.waitForTimeout(300); r = await rb(page);
  check('換到「美股全指數公司」分頁：一樣畫上一個交易日', r.n >= 50 && r.tag.startsWith('上一個交易日 ' + SES.US), [r.n, r.tag]);
  if (process.env.BN_SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.locator('#rotation').screenshot({ path: SHOTS + 'prev_fake.png' }); }

  console.log('【2】開盤：第一格有資料就換成當日（只有一格時不能回放），第二格起可以回放');
  await page.click('.hm-tabs [data-set=ndx]'); await page.click('#rb-mode [data-m=sec]');
  const o1 = etOpen(TODAY.US) + 70;
  st.files['us.json'] = usOpen(1, o1); await kick(page, o1 - (preAt + 20 + 43));
  check('換成當日', await settle(page, () => document.getElementById('rb-day').hidden && document.querySelectorAll('#rb-box g.b').length > 0), await rb(page));
  r = await rb(page);
  check('標題列寫 ' + TODAY.US + ' 盤中、標記收起來', r.meta.includes('美股 ' + TODAY.US + ' 盤中') && !r.meta.includes('上一個交易日') && r.tag === '', r.meta);
  check('第 1／1 格、即時、不能回放', r.t.includes('第 1／1 格') && r.t.includes('即時') && r.playOff && r.rngOff, r);
  check('當日有成交量：成交金額流向', r.meta.includes('金額＝成交金額流向') && !r.volOff, r.meta);
  st.files['us.json'] = usOpen(2, o1 + 900); await kick(page, 900);
  check('第二格出現', await settle(page, () => document.getElementById('rb-t').textContent.includes('第 2／2 格')), await rb(page));
  r = await rb(page);
  check('兩格之後可以回放', !r.playOff && !r.rngOff && r.max === 1, r);
  await ctx.close();

  console.log('【3】us_day.json（有成交量）與 us_post.json（沒有）同一個交易日：用有成交量的那一份');
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_post.json': usPost(SES.US, false), 'us_day.json': dayFile('US', SES.US, true) }, preAt + 20));
  check('圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('成交金額流向可用', r.meta.includes('金額＝成交金額流向') && !r.volOff && r.tag.startsWith('上一個交易日 ' + SES.US), r.meta);
  check('盤中程式記的那一天：說明寫每分鐘累計、資料來自盤中快照', r.src.includes('每分鐘新增成交股數') && r.src.includes('盤中快照') && !r.meta.includes('重算'), r.src.slice(-120));
  await ctx.close();
  // 那一天盤中沒有記成交量，事後用 K 棒重算的檔（scripts/heatmap_live.py 的 day 指令；rebuilt＝1）：說明要寫明是重算
  const rb5 = Object.assign(dayFile('US', SES.US, true, 23, 300), { rebuilt: 1, src: 'Yahoo Finance（5 分鐘 K 棒重算）' });
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_post.json': usPost(SES.US, false), 'us_day.json': rb5 }, preAt + 20));
  check('重算的檔：圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('重算的檔：78 格、成交金額流向可用、標題列標「K 棒重算」', r.max === 77 && !r.volOff && r.meta.includes('金額＝成交金額流向（K 棒重算）'), r.meta);
  check('重算的檔：說明寫 K 棒算法與來源，不寫「每分鐘新增成交股數」「盤中快照」', r.src.includes('每根 5 分鐘 K 棒「(最高＋最低＋收盤)÷3 × 成交量」的累計') && r.src.includes('資料：Yahoo Finance（5 分鐘 K 棒重算，正規交易時段）。') && !r.src.includes('每分鐘新增成交股數') && !r.src.includes('盤中快照'), r.src.slice(-200));
  await ctx.close();

  console.log('【4】us_post.json 是更早的交易日（那天盤後沒跑）、us_day.json 是上一個交易日：用 us_day.json');
  const older = (() => { const t = new Date(SES.US + 'T00:00:00Z'); do t.setUTCDate(t.getUTCDate() - 1); while ([0, 6].includes(t.getUTCDay())); return t.toISOString().slice(0, 10); })();
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_post.json': usPost(older, true), 'us_day.json': dayFile('US', SES.US, true) }, preAt + 20));
  check('圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('畫的是 ' + SES.US + '（不是更早的 ' + older + '）', r.tag.startsWith('上一個交易日 ' + SES.US) && !r.meta.includes(older), [r.tag, r.meta]);
  await ctx.close();

  console.log('【5】兩個檔都沒有：顯示原因，不出錯');
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt) }, preAt + 20));
  await settle(page, () => /沒有留存/.test(document.getElementById('rb-box').textContent)); r = await rb(page);
  check('訊息寫還沒開盤、幾點開盤、上一個交易日沒有留存', r.n === 0 && r.empty.includes('美股 ' + TODAY.US + ' 還沒開盤（台北 ' + hhmmTPE(etOpen(TODAY.US)) + ' 開盤）') && r.empty.includes('上一個交易日的盤中走勢沒有留存'), r.empty);
  check('標記不顯示、回放停用', r.tag === '' && r.playOff && r.rngOff, r);
  await ctx.close();

  console.log('【6】休市日（快照停在盤前、已經過了開盤時間很久）：照樣畫上一個交易日，說明改寫休市');
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_post.json': usPost(SES.US, true) }, etOpen(TODAY.US) + 3 * 3600));
  check('圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('說明寫沒有盤中走勢（休市，或盤中更新還沒開始）', r.tag.includes('美股 ' + TODAY.US + ' 沒有盤中走勢（休市，或盤中更新還沒開始）'), r.tag);
  await ctx.close();

  console.log('【7】最新快照就是上一個交易日收盤（週末、或台股開盤前）：照舊，不加標記');
  const wk = usPost(SES.US, true);
  ({ ctx, page, st } = await open({ 'us.json': wk, 'us_post.json': wk }, wk.at + 8 * 3600));
  check('圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('標題列 ' + SES.US + ' 收盤、沒有「上一個交易日」', r.meta.includes('美股 ' + SES.US + ' 收盤｜') && r.tag === '' && !r.src.includes('上一個交易日'), [r.meta, r.tag]);
  check('這種情況不必另外讀 us_day.json', !st.hits['us_day.json'], st.hits);
  await ctx.close();

  console.log('【8】台股：開盤前照舊畫上一個交易日收盤；開盤第一格就換成當日');
  const twClosed = twSnap(SES.TW, 'closed', 27, twOpen(SES.TW) + 4.6 * 3600), twT0 = twOpen(TODAY.TW) - 600;
  ({ ctx, page, st } = await open({ 'us.json': wk, 'tw.json': twClosed }, twT0, { init: () => { try { localStorage.setItem('bn-rb-mode', 'co'); } catch (e) { } } }));
  await page.click('.hm-tabs [data-set=tw50]');
  check('台灣 50：圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('台股 ' + SES.TW + ' 收盤、27 格、沒有標記', r.meta.includes('台股 ' + SES.TW + ' 收盤｜') && r.max === 26 && r.tag === '', [r.meta, r.max, r.tag]);
  st.files['tw.json'] = twSnap(TODAY.TW, 'open', 1, twOpen(TODAY.TW) + 40); await kick(page, 640);
  check('開盤第一格：換成當日', await settle(page, () => document.getElementById('rb-meta').textContent.includes('盤中') && document.getElementById('rb-t').textContent.includes('第 1／1 格')), await rb(page));
  r = await rb(page);
  check('台股 ' + TODAY.TW + ' 盤中、泡泡在、不能回放', r.meta.includes('台股 ' + TODAY.TW + ' 盤中') && r.n >= 20 && r.playOff, [r.meta, r.n, r.playOff]);
  await ctx.close();

  console.log('【9】手機寬 390、全螢幕');
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_post.json': usPost(SES.US, true) }, preAt + 20, { viewport: { width: 390, height: 800 } }));
  check('手機：圖畫出來了', await drawn(page), await rb(page));
  let g = await page.evaluate(() => { const s = document.getElementById('rotation'), t = document.getElementById('rb-day'), b = document.getElementById('rb-box').getBoundingClientRect(), tr = t.getBoundingClientRect(); return { tagW: tr.width, tagR: tr.right, boxR: b.right, vw: innerWidth, over: s.scrollWidth - s.clientWidth, tagBelow: tr.bottom <= b.top + 1 }; });
  check('手機：標記在圖上方、沒有超出畫面寬度', g.tagBelow && g.tagR <= g.vw + 1 && g.boxR <= g.vw + 1 && g.over <= 1, g);
  await ctx.close();
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_post.json': usPost(SES.US, true) }, preAt + 20));
  await drawn(page);
  const fsb = await page.$('#rotation .fsbtn');
  if (fsb) { await fsb.click(); await page.clock.fastForward(1000); await page.waitForTimeout(400);
    g = await page.evaluate(() => { const b = document.getElementById('rb-box').getBoundingClientRect(), p = document.getElementById('rb-src').getBoundingClientRect(), t = document.getElementById('rb-day').getBoundingClientRect(); return { on: document.documentElement.classList.contains('fs-on'), top: Math.round(b.top), bottom: Math.round(b.bottom), srcBottom: Math.round(p.bottom), ih: innerHeight, tagTop: Math.round(t.top), tagBottom: Math.round(t.bottom) }; });
    check('全螢幕：標記看得到、圖和說明都在畫面內（不被標記擠出去）', g.on && g.tagTop >= 0 && g.tagBottom <= g.top && g.srcBottom <= g.ih + 2 && g.bottom - g.top >= 300, g);
    if (process.env.BN_SHOTS) await page.screenshot({ path: SHOTS + 'prev_fake_fullscreen.png' });
  } else check('全螢幕按鈕存在', false);
  await ctx.close();

  console.log('【10】格距 5 分鐘（2026-12-22 起）：美股 78 格、台股 54 格；縱軸仍看最近 15 分鐘（台股 10 分鐘）；舊格距的資料照舊');
  const d5 = dayFile('US', SES.US, true, 23, 300);
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_day.json': d5 }, preAt + 20, { init: () => { try { localStorage.setItem('bn-rb-mode', 'co'); localStorage.setItem('bn-rb-alg', 'cap'); } catch (e) { } } }));
  check('上一個交易日（5 分鐘一格）：圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('78 格、標題列寫每 5 分鐘一格', r.max === 77 && r.t.includes('第 78／78 格') && r.meta.includes('每 5 分鐘一格'), [r.max, r.t.slice(0, 30), r.meta]);
  check('縱軸與說明寫最近 15 分鐘（不是 5 分鐘）', r.ax.includes('最近 15 分鐘變化') && r.src.includes('縱軸＝最近 15 分鐘的變化'), [r.ax, r.src.slice(0, 60)]);
  const sym = HM.sets.ndx.tiles[0][0], a5 = d5.pp[sym];   // 市值變動算法：橫軸＝當日累計漲跌、縱軸＝它最近 3 格（15 分鐘）的變化
  let tip = await tipOf(page, sym);
  check(sym + ' 最後一格：當日累計 ' + pct(a5[77] / 100) + '、最近 15 分鐘 ' + pct((a5[77] - a5[74]) / 100) + '（往回 3 格）', !!tip && tip.includes('當日累計 ' + pct(a5[77] / 100)) && tip.includes('最近 15 分鐘 ' + pct((a5[77] - a5[74]) / 100)), tip);
  await page.evaluate(() => { const g = document.getElementById('rb-rng'); g.value = 1; g.dispatchEvent(new Event('input')); }); tip = await tipOf(page, sym);
  check(sym + ' 第 2 格（開盤不到 15 分鐘）：和開盤前比，' + pct(a5[1] / 100), !!tip && tip.includes('最近 15 分鐘 ' + pct(a5[1] / 100)), tip);
  await page.evaluate(() => { const g = document.getElementById('rb-rng'); g.value = 40; g.dispatchEvent(new Event('input')); }); r = await rb(page);
  check('拖到第 41 格：時間＝美東 12:55', r.t.includes('美東 12:55（第 41／78 格'), r.t.slice(0, 30));
  await page.click('#rb-play'); await page.waitForTimeout(150); r = await rb(page);
  check('回放 78 格：每格 0.28 秒、泡泡移動時間跟著縮短並改等速', r.fast && r.rbt === '282ms', [r.fast, r.rbt]);
  const v0 = r.val; await page.clock.runFor(1500); const v1 = (await rb(page)).val;
  check('1.5 秒走 5 格左右', v1 - v0 >= 4 && v1 - v0 <= 6, [v0, v1]);
  await page.clock.runFor(30000); r = await rb(page);
  check('播到第 78 格自動停、移動時間還原', r.val === 77 && r.play.includes('回放') && !r.fast && r.rbt === '', [r.val, r.play, r.fast, r.rbt]);
  // 開盤後：當日快照 5 分鐘一格、已經 4 格（成交金額流向）
  await page.click('#rb-alg [data-a=vol]'); await page.click('#rb-mode [data-m=sec]');
  const o5 = etOpen(TODAY.US) + 3 * 300 + 70; st.files['us.json'] = usOpen(4, o5, 300); await kick(page, o5 - (preAt + 20 + 32));
  check('開盤後換成當日', await settle(page, () => document.getElementById('rb-day').hidden && document.getElementById('rb-t').textContent.includes('第 4／4 格')), await rb(page)); r = await rb(page);
  check('當日：每 5 分鐘一格、成交金額流向、縱軸最近 15 分鐘、時間＝美東 09:50', r.meta.includes('美股 ' + TODAY.US + ' 盤中') && r.meta.includes('每 5 分鐘一格') && r.meta.includes('金額＝成交金額流向') && r.src.includes('這個比例最近 15 分鐘的變化') && r.t.includes('美東 09:50（第 4／4 格'), [r.meta, r.t.slice(0, 40)]);
  await ctx.close();
  // 台股 5 分鐘一格
  const tw5 = twSnap(SES.TW, 'closed', 54, twOpen(SES.TW) + 4.6 * 3600, 300);
  ({ ctx, page, st } = await open({ 'us.json': wk, 'tw.json': tw5 }, twOpen(TODAY.TW) - 600));
  await page.click('.hm-tabs [data-set=tw50]');
  check('台灣 50（5 分鐘一格）：圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
  check('54 格、每 5 分鐘一格、縱軸最近 10 分鐘', r.max === 53 && r.meta.includes('每 5 分鐘一格') && r.ax.includes('最近 10 分鐘變化') && r.t.includes('台北 13:30（第 54／54 格'), [r.max, r.meta, r.ax, r.t.slice(0, 30)]);
  await ctx.close();
  // 舊格距（15 分鐘一格）的資料：縱軸＝最近一格＝15 分鐘，和改之前一樣
  const d15 = dayFile('US', SES.US, true, 23);
  ({ ctx, page, st } = await open({ 'us.json': usPre(preAt), 'us_day.json': d15 }, preAt + 20, { init: () => { try { localStorage.setItem('bn-rb-mode', 'co'); localStorage.setItem('bn-rb-alg', 'cap'); } catch (e) { } } }));
  await drawn(page); r = await rb(page); tip = await tipOf(page, sym); const a15 = d15.pp[sym];
  check('舊格距：26 格、每 15 分鐘一格、最近 15 分鐘＝往回 1 格（' + pct((a15[25] - a15[24]) / 100) + '）', r.max === 25 && r.meta.includes('每 15 分鐘一格') && !!tip && tip.includes('最近 15 分鐘 ' + pct((a15[25] - a15[24]) / 100)), [r.max, r.meta, tip]);
  await ctx.close();

  if (process.env.BN_REAL) {   // 用 heatmap-live 分支實際的檔案畫一次（看畫面用）
    console.log('【實際資料】' + process.env.BN_REAL);
    const rd = f => { try { return fs.readFileSync(path.join(process.env.BN_REAL, f), 'utf8'); } catch (e) { return null; } };
    const files = {}; ['us.json', 'us_pre.json', 'us_post.json', 'us_day.json', 'tw.json', 'tw_day.json'].forEach(f => { const t = rd(f); if (t) files[f] = t; });
    const at = JSON.parse(files['us.json']).at;
    for (const [name, vp] of [['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 800 }]]) {
      ({ ctx, page, st } = await open(files, at + 30, { viewport: vp }));
      check('實際資料（' + name + '）：圖畫出來了', await drawn(page), await rb(page)); r = await rb(page);
      console.log('    標記：', r.tag); console.log('    標題列：', r.meta); console.log('    時間列：', r.t); console.log('    泡泡：', r.n, '｜讀檔次數', JSON.stringify(st.hits));
      fs.mkdirSync(SHOTS, { recursive: true }); await page.locator('#rotation').screenshot({ path: SHOTS + 'prev_real_' + name + '.png' });
      if (name === 'desktop') { await page.click('#rb-mode [data-m=co]'); await page.click('.hm-tabs [data-set=usall]'); await page.waitForTimeout(700); r = await rb(page); console.log('    美股全指數公司／公司：泡泡', r.n, '｜', r.tag);
        await page.locator('#rotation').screenshot({ path: SHOTS + 'prev_real_usall_co.png' }); }
      await ctx.close();
    }
  }
  check('整個流程 0 程式錯誤', errs.length === 0, errs);
  await br.close();
  console.log('\n' + (fail ? fail + ' 項不通過 ❌（通過 ' + pass + '）' : '全部通過 ✅（' + pass + ' 項）'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
