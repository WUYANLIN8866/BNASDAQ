/* BNASDAQ｜會員專區「會員持有資產」：會員輸入目前持有 → 客製化分析（市值與損益、資產配置、資產全貌、透視到公司與產業、與策略本月目標的差額）
   加密存取、價格（每檔取日期最新的來源，含前一交易日收盤）與計算都在 assets/mh-core.js——每日市場分析的「你的資產變化」用同一套。
   每一列有「不列入計算」開關：打開的列仍加密保存，但下方所有計算（含每日市場分析）都略過它。
   輸入表可收起（<details>），收合狀態記在這個瀏覽器。計算交給 assets/lt-engine.js（股數模式），每一步都可手算。
   跨裝置同步（2026-11-16）：站方啟用後，每次修改先加密存在這台裝置，再用個人金鑰加密上傳；在任何裝置登入同一個帳號都看到同一份。
   同步規則、金鑰與檔案格式都在 mh-core.js；這裡只負責畫面：同步狀態一行字、兩邊都改過時的提示與還原。
   分析區塊沒有內容時（2026-11-30 站主：空的區塊不該只顯示一句「沒有」）：
     透視——逐類說明為什麼拆不出公司（還沒有成分股資料的 ETF、債券／票券型 ETF、現金、反向 ETF）；有圓餅時另外列出沒拆進去的 ETF
     產業分布——沒有股票曝險就整塊不顯示，那一排留給策略比較
     策略比較——持有裡沒有策略商品（QLD／00670L／SHV）時，改列各模型本月目標，並用一筆金額（預設＝總市值，可以改）試算應該持有多少 */
(function () {
  'use strict';
  const root = document.getElementById('mh'); if (!root || !window.BN || !BN.auth || !BN.lt || !BN.mh) return;
  const LT = BN.lt, MH = BN.mh, $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (x, d) => (+x).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const twd = x => (x < 0 ? '−' : '') + nf(Math.abs(Math.round(x))) + ' 元';
  const wan = x => Math.abs(x) >= 1e8 ? nf(x / 1e8, 2) + ' 億' : Math.abs(x) >= 1e4 ? nf(x / 1e4, Math.abs(x) >= 1e6 ? 0 : 1) + ' 萬' : nf(x);
  const pc = (x, d) => (x * 100).toFixed(d == null ? 1 : d) + '%';
  const sg = (x, d) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(d == null ? 2 : d) + '%';
  const qty = v => Number.isInteger(+v) ? nf(v) : nf(v, 4).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');   // 100000 → 100,000；1.2500 → 1.25
  const MK = { TW: '上市', TWO: '上櫃', US: '美股' };
  const LONG = { QLD: 'QLD', '00670L': '00670L' }, HEDGE = { SHV: 'SHV' };   // 策略部位：多方＝2 倍那斯達克 100（QLD；台股 00670L 視同）、避險＝SHV
  const sess = BN.auth.session(); if (!sess) return;
  const STORE = MH.store(sess.user), UIKEY = 'bn-mh-ui:' + sess.user;
  let U = null, FX = null, st = { rows: [], saved: '' }, targets = window.BN && BN.memberTargets || null, timer = 0;
  const blank = () => ({ code: '', v: '', cost: '' });
  const filled = r => !!String(r.code || '').trim();
  // 2026-11-30 站主：會員可以拖曳調整資產順序（圓餅跟著排；沒排過＝預設依市值）、自訂每個資產在圓餅上的顏色與顯示文字。
  //   每一列多三個選填欄位：color（#rrggbb）、label（顯示文字）、m（1＝排過順序；只要有一列有 m，就照輸入表的順序）——都跟著加密保存與跨裝置同步（mh-core.js 的 canon）。
  const manual = () => st.rows.some(r => r.m);
  const okColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  // 2026-12-18 站主：輸入表可以 (1) 隱藏單一列 (2) 把多筆設成可自訂名稱的群組（可整組不列入計算、解除群組） (3) 在焦點列下方新增／複製。
  //   每一列多兩個選填欄位：g（群組名稱，同名＝同一組，同組的列一定排在一起）、h（1＝在輸入表隱藏；只是不顯示，照樣計算）——跟著加密保存與同步。
  //   焦點列（cur）＝最後一次點到或輸入的那一列；勾選（sel）只用來設群組；群組收合與否記在這個瀏覽器。
  let cur = null, showHid = false, ghs = []; const sel = new Set();
  const gname = r => String(r.g == null ? '' : r.g).trim().slice(0, 20);
  const ui = () => { try { return JSON.parse(localStorage.getItem(UIKEY) || '{}') || {}; } catch (e) { return {}; } };
  const uiSet = o => { try { localStorage.setItem(UIKEY, JSON.stringify(Object.assign(ui(), o))); } catch (e) { /* 略過 */ } };
  const closed = () => new Set(ui().gc || []);
  // 同組的列排在一起（位置＝這一組第一筆所在的位置）
  function normalize() {
    const out = [], done = new Set();
    st.rows.forEach(r => { const g = gname(r); if (!g) { delete r.g; out.push(r); return; } if (done.has(g)) return; done.add(g); st.rows.forEach(x => { if (gname(x) === g) { x.g = g; out.push(x); } }); });
    st.rows = out;
  }

  // ---------- 加密存取與同步（mh-core.js）----------
  let lastCanon = '[]', localOk = true, syncSt = { state: 'init' }, drawn = false;
  const kept = () => st.rows.filter(r => filled(r) || +r.v);
  const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); };
  // 內容真的有變才存檔、才更新「儲存時間」——兩台裝置比新舊靠的就是這個時間，只是打開頁面不能算修改
  async function save() {
    const rows = kept(), c = MH.canon(rows);
    if (c !== lastCanon) {
      lastCanon = c; st.saved = new Date().toISOString();
      try { await MH.saveLocal(sess, { rows, saved: st.saved }); localOk = true; } catch (e) { localOk = false; }
      MH.syncTouch();
      if (syncSt.state === 'synced') syncSt = { state: 'pending' };   // 剛改完、還沒傳出去：先顯示「同步中…」
    }
    status(); sumText();
  }
  async function restore() {
    try { const o = await MH.load(sess); if (o) { st.rows = o.rows || []; st.saved = o.saved || ''; } } catch (e) { /* 這台存的那份解不開：當作沒有，啟用同步時會改用雲端那份 */ }
    lastCanon = MH.canon(st.rows);
    if (!st.rows.length) st.rows = [blank(), blank(), blank()];
    normalize();
  }
  // 改用另一份資料（雲端傳來的、或還原備份）：換掉畫面上的列，重算
  async function adopt(doc) {
    st.rows = doc.rows && doc.rows.length ? doc.rows.map(r => Object.assign({}, r)) : [blank(), blank(), blank()];
    st.saved = doc.saved || ''; lastCanon = MH.canon(st.rows); normalize(); cur = null; sel.clear();
    if (!drawn) return;
    drawRows(); await redraw();
  }
  // 一行狀態：這台存了沒、同步到哪了
  function status() {
    const el = $('mh-saved'); if (!el) return;
    const s = syncSt || {}, t = st.saved ? when(st.saved) : '';
    const local = localOk ? (t ? '已加密儲存在這台裝置（' + t + '）' : '') : '這台裝置無法儲存（可能是無痕模式）';
    const dot = '<span class="ok-dot"></span>', pre = local ? esc(local) + '。' : '';
    let h;
    if (s.state === 'synced') h = dot + '已同步（' + esc(when(s.at)) + '）：在任何裝置登入這個帳號，都會看到同一份資料。' + (localOk ? '' : '這台裝置本身無法儲存（可能是無痕模式），離線時看不到。');
    else if (s.state === 'off') h = pre + '跨裝置同步尚未啟用，資料目前只存在這台裝置' + (sess.role === 'admin' ? '；到<a href="admin.html#msync">管理後台</a>啟用' : '') + '。';
    else if (s.state === 'relogin') h = pre + '請<button type="button" class="btn line" id="mh-relogin" style="padding:2px 10px;font-size:13px;margin:0 6px">重新登入</button>一次，資料才會同步到你的其他裝置（這台的資料不會不見）。';
    else if (s.state === 'offline') h = pre + '目前連不上同步服務，連上後會自動同步。';
    else if (s.state === 'auth') h = pre + '同步金鑰失效，暫時無法同步到其他裝置，請通知管理員。';
    else if (s.state === 'busy') h = pre + '同步服務忙碌中，稍後會自動重試。';
    else if (s.state === 'error') h = pre + '同步失敗' + (s.why ? '（' + esc(s.why) + '）' : '') + '。<button type="button" class="btn line" id="mh-retry" style="padding:2px 10px;font-size:13px;margin-left:6px">重試</button>';
    else h = pre + '同步中…';
    el.innerHTML = h;
  }
  // 兩台裝置都改過時：採用較新的一份，另一份留在這台，這裡讓會員選要不要換回來
  async function note() {
    const box = $('mh-note'); if (!box) return;
    const b = await MH.syncBackup(sess);
    if (!b) { box.innerHTML = ''; return; }
    const t = when(b.doc.saved) || '時間不明', n = (b.doc.rows || []).length;
    const remoteWon = b.why === 'remote-won';
    box.innerHTML = '<div class="msg info">' + (remoteWon
      ? '你在另一台裝置的資料比較新，這台已改用那一份。這台原本的版本（' + esc(t) + ' 儲存，' + n + ' 筆）還留著。'
      : '這台的資料比較新，已同步到你所有的裝置。另一台原本的版本（' + esc(t) + ' 儲存，' + n + ' 筆）還留著。') +
      '<span class="actions" style="display:inline-flex;gap:8px;margin-left:8px"><button type="button" class="btn line" id="mh-bak-use" style="padding:2px 10px;font-size:13px">' + (remoteWon ? '還原這台原本的版本' : '改用另一台的版本') + '</button><button type="button" class="btn line" id="mh-bak-drop" style="padding:2px 10px;font-size:13px">不需要了</button></span></div>';
  }

  // 輸入表收合：狀態記在這個瀏覽器；摘要顯示幾筆、幾筆不列入計算
  function fold() {
    const f = $('mh-fold'); if (!f) return;
    if (ui().fold) f.open = false;
    f.addEventListener('toggle', () => uiSet({ fold: !f.open }));
  }
  function sumText() {
    const s = $('mh-sum'); if (!s) return;
    const n = st.rows.filter(filled).length, k = st.rows.filter(r => filled(r) && r.off).length, hn = st.rows.filter(r => r.h).length;
    s.textContent = n ? '｜' + n + ' 筆' + (k ? '，' + k + ' 筆不列入計算' : '') + (hn ? '，' + hn + ' 筆已隱藏' : '') : '';
  }
  function suggest(q) {
    const s = LT.norm(q), low = String(q || '').trim().toLowerCase(), out = [];
    if (!U || !low) return out;
    if (U.get(s)) out.push([s, U.get(s)]);
    if (/現|金|台幣|美元|美金/.test(low)) Object.entries(LT.CASH).forEach(([c, u]) => out.push([c, u]));
    for (const [c, u] of U) { if (out.length >= 12) break; if (c !== s && c.startsWith(s)) out.push([c, u]); }
    for (const [c, u] of U) { if (out.length >= 30) break; if (!c.startsWith(s) && u.n && u.n.toLowerCase().includes(low)) out.push([c, u]); }
    return out;
  }

  // ---------- 輸入表 ----------
  function drawRows() {
    const gc = closed(); let prev = ''; ghs = [];
    $('mh-rows').innerHTML = st.rows.map((r, i) => { const g = r.g || ''; let head = '';
      if (g && g !== prev) { const mem = st.rows.filter(x => x.g === g), fm = mem.filter(filled), allOff = fm.length > 0 && fm.every(x => x.off), k = ghs.push(g) - 1, shut = gc.has(g);
        head = '<tr class="gh' + (allOff ? ' off' : '') + '" data-g="' + esc(g) + '"><td colspan="8"><div class="ghw"><button type="button" class="gtg" aria-expanded="' + !shut + '" title="' + (shut ? '展開這一組' : '收起這一組') + '" aria-label="' + (shut ? '展開' : '收起') + '群組 ' + esc(g) + '">' + (shut ? '▸' : '▾') + '</button>' +
          '<label class="sr-only" for="mg' + k + '">群組名稱</label><input id="mg' + k + '" class="gn" type="text" maxlength="20" autocomplete="off" spellcheck="false" title="點這裡改群組名稱" value="' + esc(g) + '"><span class="small gs" id="mgs' + k + '">' + mem.length + ' 筆</span>' +
          '<span class="gact"><button type="button" class="gmv gup" title="整組往上移" aria-label="群組 ' + esc(g) + ' 整組往上移">▲</button><button type="button" class="gmv gdn" title="整組往下移" aria-label="群組 ' + esc(g) + ' 整組往下移">▼</button>' +
          '<label class="tog gtog" title="打開後，這一組的每一筆在下方所有計算都不算（仍會保存）"><input type="checkbox" class="goff"' + (allOff ? ' checked' : '') + '><span class="tr" aria-hidden="true"></span><span class="gl">本群不列入計算</span></label>' +
          '<button type="button" class="sm gun" title="這一組的列都留著，只是不再是一組">解除群組</button></span></div></td></tr>'; }
      prev = g;
      if ((r.h && !showHid) || (g && gc.has(g))) return head;
      return head + '<tr data-i="' + i + '" class="' + [r.off ? 'off' : '', r.h ? 'hid' : '', g ? 'ing' : '', r === cur ? 'cur' : ''].filter(Boolean).join(' ') + '"><td class="c hd"><input type="checkbox" class="pick" title="勾選後可設成群組" aria-label="勾選第 ' + (i + 1) + ' 列"' + (sel.has(r) ? ' checked' : '') + '><button type="button" class="grip" title="拖曳調整順序（鍵盤：↑ ↓）" aria-label="第 ' + (i + 1) + ' 列：拖曳或按上下鍵調整順序">⠿</button></td><td class="l"><label class="sr-only" for="mc' + i + '">第 ' + (i + 1) + ' 列代號</label><input id="mc' + i + '" class="code" list="mh-list" autocomplete="off" spellcheck="false" placeholder="例：QLD、0050、2330、現金" value="' + esc(r.code) + '"></td>' +
      '<td><label class="sr-only" for="mv' + i + '">股數或金額</label><input id="mv' + i + '" class="v" type="number" inputmode="decimal" min="0" step="any" placeholder="股數（現金填金額）" value="' + esc(r.v) + '"></td>' +
      '<td><label class="sr-only" for="mk' + i + '">平均成本</label><input id="mk' + i + '" class="cost" type="number" inputmode="decimal" min="0" step="any" placeholder="平均成本（選填）" value="' + esc(r.cost || '') + '"></td>' +
      '<td class="l info" id="mi' + i + '"></td>' +
      '<td class="l pc"><div class="pcw"><label class="sr-only" for="ms' + i + '">第 ' + (i + 1) + ' 列畫在資產配置的主圖或副圖</label><select id="ms' + i + '" class="pchart" title="這一筆在「資產配置」圓餅畫在主圖還是副圖"><option value="">主圖</option><option value="1"' + (r.sub ? ' selected' : '') + '>副圖</option></select><label class="sr-only" for="mp' + i + '">第 ' + (i + 1) + ' 列圓餅顏色</label><input id="mp' + i + '" type="color" class="pcol' + (okColor(r.color) ? '' : ' auto') + '" title="' + (okColor(r.color) ? '圓餅顏色（自訂）' : '圓餅顏色：目前自動配色，點一下自訂') + '" value="' + (okColor(r.color) ? esc(r.color) : '#888888') + '">' +
      '<label class="sr-only" for="ml' + i + '">第 ' + (i + 1) + ' 列圓餅顯示文字</label><input id="ml' + i + '" class="plabel" type="text" maxlength="30" autocomplete="off" placeholder="圓餅顯示文字（選填）" value="' + esc(r.label || '') + '">' +
      '<button type="button" class="pauto" title="顏色改回自動配色"' + (okColor(r.color) ? '' : ' hidden') + '>自動</button></div></td>' +
      '<td class="c"><label class="tog" title="打開後，這一列在下方所有計算都不算（仍會保存）"><input type="checkbox" class="off"' + (r.off ? ' checked' : '') + '><span class="tr" aria-hidden="true"></span><span class="sr-only">第 ' + (i + 1) + ' 列不列入計算</span></label></td>' +
      '<td class="c"><button type="button" class="sm danger del" aria-label="刪除第 ' + (i + 1) + ' 列">刪除</button></td></tr>'; }).join('');
    st.rows.forEach((r, i) => info(i));
    $('mh-rows').querySelectorAll('.goff').forEach(c => { const m = st.rows.filter(x => x.g === c.closest('tr').dataset.g && filled(x)); c.indeterminate = !c.checked && m.some(x => x.off); });
    sumText(); drawn = true; const ob = $('mh-ord'); if (ob) ob.hidden = !manual();
    tools(); gsub();
  }
  // 工具列：焦點列是誰、哪些按鈕能按
  function tools() {
    if (!$('mh-ins')) return;
    if (cur && !st.rows.includes(cur)) cur = null;
    [...sel].forEach(r => { if (!st.rows.includes(r)) sel.delete(r); });
    const i = cur ? st.rows.indexOf(cur) : -1, hn = st.rows.filter(r => r.h).length;
    $('mh-cur').textContent = cur ? '焦點列：第 ' + (i + 1) + ' 列' + (String(cur.code || '').trim() ? '（' + String(cur.code).trim() + '）' : '') : '焦點列：尚未選取（點任何一列）';
    $('mh-ins').textContent = cur ? '＋ 在焦點列下方新增' : '＋ 新增一列（最下方）';
    $('mh-dup').disabled = !cur; $('mh-hide').disabled = !cur;
    $('mh-hide').textContent = cur && cur.h ? '取消隱藏焦點列' : '隱藏焦點列';
    $('mh-grp').disabled = sel.size < 2; $('mh-grp').textContent = '將勾選的' + (sel.size ? ' ' + sel.size + ' 筆' : '列') + '設成群組';
    const sh = $('mh-showhid'); sh.hidden = !hn; sh.textContent = (showHid ? '收起已隱藏的 ' : '顯示已隱藏的 ') + hn + ' 筆'; sh.setAttribute('aria-pressed', String(showHid));
  }
  // 群組標題列的小計：幾筆、市值小計、占總資產（不列入計算的不算）
  function gsub() {
    ghs.forEach((g, k) => { const el = $('mgs' + k); if (!el) return; const n = st.rows.filter(x => x.g === g).length, hn = st.rows.filter(x => x.g === g && x.h).length;
      let t = n + ' 筆' + (hn ? '（' + hn + ' 筆已隱藏）' : '');
      if (lastR && lastR.assets && lastR.total > 0) { const rows = lastR._rows || st.rows, A = lastR.assets.filter(a => rows[a.row] && rows[a.row].g === g), v = A.reduce((x, a) => x + a.value, 0); t += '｜小計 ' + twd(v) + '（占 ' + pc(v / lastR.total) + '）'; }
      el.textContent = t; });
  }
  function info(i) {
    const r = st.rows[i], cell = $('mi' + i); if (!cell) return;
    if (!U) { cell.textContent = '載入中…'; return; }
    if (!filled(r)) { cell.textContent = ''; return; }
    const u = LT.resolve(r.code, U), off = (r.off ? ' <small class="muted">｜不列入計算</small>' : '') + (r.h ? ' <small class="muted">｜已隱藏</small>' : '');
    if (!u) { cell.innerHTML = '<span class="neg">找不到這個代號</span>' + off; return; }
    if (u.k === 'C') { cell.innerHTML = '<b>' + esc(u.n) + '</b> <small>填金額' + (u.cur === 'USD' ? '（美元，依匯率 ' + (FX ? nf(FX, 3) : '—') + ' 換算）' : '（元）') + '</small>' + off; return; }
    cell.innerHTML = '<b>' + esc(u.n) + '</b> <small>' + esc((MK[u.m] || u.m) + (u.k === 'E' ? ' ETF' : '') + '｜' + (u.p ? nf(u.p, u.p < 10 ? 3 : 2) + (u.m === 'US' ? ' 美元' : ' 元') + '（' + MH.when(u) + '）' : '沒有價格')) + '</small>' + off;
  }

  // ---------- 分析 ----------
  function schedule() { clearTimeout(timer); timer = setTimeout(run, 300); }
  let seq = 0;   // 只畫最後一次要求的結果（使用者修改與即時報價更新可能同時在算）
  async function redraw() { if (!U) return; const k = ++seq, snap = st.rows.slice(), R = await MH.compute(snap); R._rows = snap; if (k === seq) render(R); }
  async function run() {
    if (manual()) st.rows.forEach(r => { r.m = 1; });
    await save();
    await redraw();
  }
  // 公司名稱縮短：去掉 Inc.、Corporation、Class A 等尾綴，太長加「…」
  const SUF = /[,\s]+(Inc\.?|Incorporated|Corporation|Corp\.?|Co\.?|Company|Ltd\.?|Limited|plc|PLC|N\.?V\.?|S\.?A\.?|AG|SE|Holdings?|Group|Class [A-C]|Cl [A-C]|CL [A-C]|ADR|The)$/i;
  const short = (s, n) => { s = String(s || '').trim(); let t; do { t = s; s = s.replace(SUF, '').trim(); } while (s !== t && s.length > 3); n = n || 22; return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  // 每一區都用 3D 圓餅（BN.charts.pie3d；圓餅旁的數字表是完整數字，顏色不是唯一辨識方式）
  function pies(R, lines) {
    const P = window.BN && BN.charts && BN.charts.pie3d; if (!P) return;
    const cos = R.cos.filter(c => c.w > 0), secs = R.sectors.filter(s => s[1] > 0);
    const exp = cos.reduce((t, c) => t + c.w, 0), neg = R.cos.reduce((t, c) => t + Math.min(c.w, 0), 0);
    const negNote = neg < -0.0005 ? '反向 ETF 的放空曝險（' + pc(neg) + '）不能畫成圓餅，未列入。' : null;
    const coItems = cos.map(c => ({ key: c.key, name: c.key + ' ' + short(c.name, 20), w: c.w, d: { t: c.w } }));
    // 資產配置：每一筆可以選畫在主圖（預設）或副圖（2026-12-18 站主）。沒有任何一筆選副圖時，和原本一樣只有一張圖。
    const item = x => { const r = st.rows[x.a.row] || {}, lb = String(r.label || '').trim();
      return { key: x.a.code, name: lb || (x.a.kind === 'C' ? x.a.name : x.a.code + ' ' + short(x.a.name, 18)), w: x.a.w, d: { v: x.a.value, t: x.a.w }, color: okColor(r.color) ? r.color : null }; };
    const isSub = x => !!(st.rows[x.a.row] || {}).sub, split = lines.some(isSub), ord = manual() ? '順序＝你在輸入表排的順序' : '順序依市值由大到小';
    const alloc = (host, list, which) => { if (!host) return;
      if (!list.length) { host.innerHTML = '<p class="small">目前沒有任何一筆資產放在' + which + '。</p>'; return; }
      const sw = list.reduce((t, x) => t + x.a.w, 0);
      P.cat(host, { items: list.map(item), keepOrder: manual(), names: true,   // 圖上直接標出每一塊的文字（自訂的顯示文字或預設名稱）
        head: '資產', share: split ? '占' + which : '占總資產', cols: (split ? [{ head: '占總資產', cell: s => pc(s.d.t) }] : []).concat([{ head: '市值（台幣）', cell: s => twd(s.d.v) }]), otherName: '其他資產', otherTag: k => '含 ' + k + ' 項',
        sub: (split ? which + '＝你在輸入表選「' + which + '」的資產，合計占總資產 ' + pc(sw) + '；' : '依你輸入的持有計算；') + ord + '；超過 8 項時，其餘併入「其他資產」' }); };
    alloc($('mh-p-alloc'), split ? lines.filter(x => !isSub(x)) : lines, '主圖');
    if (split) alloc($('mh-p-alloc2'), lines.filter(isSub), '副圖');
    // 資產全貌：現金＋透視後的每一家公司（以投入的資金計，合計 100%）；前 8 家和「透視」圓餅同一家同一色
    if ($('mh-p-mix')) {
      const M = LT.mix(R, { top: 0, min: 1 }), K = M.cls, col = P.colorsFor(coItems, 8), cw = new Map(R.cos.map(c => [c.key, c.cw || 0]));
      const slices = [...col.keys()].map(k => { const c = cos.find(x => x.key === k); return { key: k, name: k + ' ' + short(c && c.name, 20), w: cw.get(k) || 0, color: col.get(k) }; });
      const restN = R.cos.filter(c => (c.cw || 0) > 1e-15 && !col.has(c.key)).length, restW = K.stock - slices.reduce((t, s) => t + s.w, 0);
      if (restW > 1e-9) slices.push({ key: '_stock', name: '其他公司', w: restW, color: 'var(--pc-o)', tag: '含 ' + nf(restN) + ' 家' + (R.unlisted > 1e-9 ? '與未逐一列出的小額持股' : '') });
      if (K.cash > 1e-9) slices.push({ key: '_cash', name: '現金', w: K.cash, color: 'var(--pc-cash)' });
      const ne = M.slices.filter(x => ['bond', 'commodity', 'inverse', 'etfcash', 'undec', 'other'].includes(x.cls)), neW = ne.reduce((t, x) => t + x.w, 0);
      if (neW > 1e-9) {
        const only = [...new Set(ne.map(x => x.cls))];
        const nm = only.length === 1 && only[0] === 'etfcash' ? 'ETF 內現金等非股票' : only.length === 1 && only[0] === 'bond' ? '債券' : '債券與其他非股票';
        // 這一片裡有哪些：逐檔列出代號與占比（未拆解、反向另外註明），再加上股票型 ETF 裡不屬於任何公司的部分
        // （2026-11-30 修正：債券 ETF 併成一片時，這裡曾顯示內部代碼「_bond」而不是 ETF 代號）
        const by = new Map(); R.assets.forEach(a => { const k = a.status === 'none' ? '（未拆解）' : a.status === 'lt' && a.lev < 0 ? '（反向）' : a.status === 'nonEq' ? '' : null; if (k == null) return; const o = by.get(a.code) || { k, w: 0 }; o.w += a.w; by.set(a.code, o); });
        const tags = [...by].map(([c, o]) => c + o.k + ' ' + pc(o.w)); if (K.etfcash > 1e-9) tags.push((tags.length ? 'ETF 內現金等 ' : '股票型 ETF 中不屬於任何公司的部分 ') + pc(K.etfcash));
        slices.push({ key: '_ne', name: nm, w: neW, color: 'var(--pc-bond)', tag: only.length === 1 && only[0] === 'etfcash' ? '股票型 ETF 中不屬於任何公司的部分' : tags.join('、') });
      }
      P($('mh-p-mix'), { slices, head: '資產', share: '占總資產', cols: R.total ? [{ head: '金額（台幣）', cell: s => twd(s.w * R.total) }] : [],
        sub: '以投入的資金計，合計 100%：現金加上 ETF 拆開後的各公司；前 8 家和「透視」圓餅同一家同一色',
        note: R.levExtra > 0.0005 ? '槓桿 ETF 以投入的資金計、不放大；槓桿多出的股票曝險 ' + pc(R.levExtra) + ' 不在這張圓餅裡，見「透視：實際持有的公司」。' : null });
    }
    if ($('mh-p-top')) P.cat($('mh-p-top'), {
      items: coItems, head: '公司', share: '占股票曝險', cols: [{ head: '占總資產', cell: s => pc(s.d.t) }], otherName: '其他公司', otherTag: k => '含 ' + k + ' 家',
      sub: '圓餅＝股票曝險 ' + pc(exp) + ' 拆到各公司；前 8 大個別列出。槓桿 ETF 依倍數放大，所以「占總資產」合計可以超過 100%', note: negNote });
    if ($('mh-p-sec')) P.cat($('mh-p-sec'), {
      items: secs.map(s => ({ key: s[0], name: s[0], w: s[1], d: { t: s[1] }, other: s[0] === '未分類' })),
      head: '產業', share: '占股票曝險', cols: [{ head: '占總資產', cell: s => pc(s.d.t) }], otherName: '其他產業', otherTag: k => '含 ' + k + ' 個產業（或未分類）',
      sub: '圓餅＝股票曝險 ' + pc(exp) + ' 依產業拆分', note: negNote });
    const S = stratParts(R);
    if ($('mh-p-strat') && S.sl) P($('mh-p-strat'), {
      slices: [{ key: 'L', name: '多方（' + (S.L.map(a => a.code).join('、') || '—') + '）', w: S.lv, color: 'var(--s-qld)', d: { v: S.lv } }, { key: 'H', name: '避險（' + (S.H.map(a => a.code).join('、') || 'SHV') + '）', w: S.hv, color: 'var(--s-shv)', d: { v: S.hv } }],
      head: '策略部位（目前）', share: '占策略部位', cols: [{ head: '市值（台幣）', cell: s => twd(s.d.v) }],
      sub: '多方 ' + pc(S.lv / S.sl) + '、避險 ' + pc(S.hv / S.sl) + '；下表是和本月目標的差額' });
  }
  function stratParts(R) {
    const L = R.assets.filter(a => LONG[a.code]), H = R.assets.filter(a => HEDGE[a.code]);
    const lv = L.reduce((t, a) => t + a.value, 0), hv = H.reduce((t, a) => t + a.value, 0);
    return { L, H, lv, hv, sl: lv + hv };
  }
  function render(R) {
    const out = $('mh-out');
    const errs = R.errors.map(e => '<p class="msg err">第 ' + (e.row + 1) + ' 列：' + esc(e.msg) + '</p>').join('');
    const offN = st.rows.filter(r => filled(r) && r.off).length, offTxt = offN ? '<p class="small muted">已有 ' + offN + ' 筆設為「不列入計算」，下方所有數字都不含它們。</p>' : '';
    if (!R.assets.length) { out.innerHTML = errs + offTxt + '<p class="small">輸入代號與股數後，這裡會出現你的資產分析。</p>'; return; }
    const tot = R.total;
    // 損益（有填平均成本的列）
    let cost = 0, val = 0;
    const lines = R.assets.map(a => {
      const r = st.rows[a.row], c = +r.cost, usd = a.cur === 'USD';
      const pl = a.kind !== 'C' && c > 0 ? (a.px - c) * a.v * (usd ? FX : 1) : null;
      if (pl != null) { cost += c * a.v * (usd ? FX : 1); val += a.value; }
      return { a, c, pl, plp: pl != null ? a.px / c - 1 : null };
    }).sort(manual() ? (p, q) => p.a.row - q.a.row : (p, q) => q.a.value - p.a.value);   // 排過順序：照輸入表；否則依市值
    const usdW = R.assets.filter(a => a.cur === 'USD').reduce((t, a) => t + a.w, 0);
    let h = errs + offTxt + '<div class="kv mh-kv">' +
      '<div class="tile"><div class="k">總市值（台幣）</div><div class="v">' + wan(tot) + '</div><div class="s">' + twd(tot) + '</div></div>' +
      '<div class="tile"><div class="k">未實現損益</div><div class="v ' + (val - cost < 0 ? 'neg' : '') + '">' + (cost ? (val - cost >= 0 ? '+' : '−') + wan(Math.abs(val - cost)) : '—') + '</div><div class="s">' + (cost ? sg(val / cost - 1) + '（有填成本的 ' + lines.filter(x => x.pl != null).length + ' 檔）' : '填平均成本就會計算') + '</div></div>' +
      '<div class="tile"><div class="k">美元資產占比</div><div class="v">' + pc(usdW) + '</div><div class="s">匯率 ' + (FX ? nf(FX, 3) : '—') + ' 元／美元</div></div>' +
      '<div class="tile"><div class="k">現金占比</div><div class="v">' + pc(R.cash) + '</div><div class="s">股票曝險 ' + pc(R.stockExp) + (R.levExtra > 0.0005 ? '（含槓桿額外 ' + pc(R.levExtra) + '）' : '') + '</div></div></div>';
    // 明細
    h += '<h3>持有明細</h3><div class="tblwrap"><table class="tbl"><thead><tr><th class="l">代號</th><th class="l">名稱</th><th>股數／金額</th><th>價格（日期）</th><th>市值（台幣）</th><th>占比</th><th>平均成本</th><th>未實現損益</th></tr></thead><tbody>' +
      lines.map(x => { const a = x.a, u = U.get(a.code) || {}; return '<tr><td class="l"><b>' + esc(a.code) + '</b></td><td class="l">' + esc(a.name) + '</td><td>' + qty(a.v) + '</td><td>' + (a.kind === 'C' ? '—' : nf(a.px, a.px < 10 ? 3 : 2) + (a.cur === 'USD' ? ' 美元' : ' 元') + '<br><small>' + esc(MH.when(u)) + '</small>') + '</td><td>' + twd(a.value) + '</td><td>' + pc(a.w) + '</td><td>' + (x.c > 0 ? nf(x.c, 2) : '—') + '</td><td class="' + (x.pl > 0 ? 'pos' : x.pl < 0 ? 'neg' : '') + '">' + (x.pl == null ? '—' : (x.pl >= 0 ? '+' : '−') + nf(Math.abs(Math.round(x.pl))) + '<br><small>' + sg(x.plp) + '</small>') + '</td></tr>'; }).join('') +
      '</tbody></table></div>';
    // 左：配置＋透視；右：資產全貌；下一排：產業、策略對照。每一區都是 3D 圓餅（out.innerHTML 之後由 pies() 畫）
    const hasSub = lines.some(x => (st.rows[x.a.row] || {}).sub), hasCo = R.cos.some(c => c.w > 0), hasSec = R.sectors.some(s => s[1] > 0);
    // 2026-12-18 站主：左右排滿、不留空白——兩欄一列一列排：主圖｜副圖（沒有副圖時 主圖｜資產全貌）、資產全貌｜透視；剩單獨一塊時佔滿整列
    const cAlloc = '<div><h3>資產配置' + (hasSub ? '（主圖）' : '') + '</h3><div id="mh-p-alloc"></div></div>', cSub = hasSub ? '<div><h3>資產配置（副圖）</h3><div id="mh-p-alloc2"></div></div>' : '';
    const cMix = '<div><h3>資產全貌：現金＋透視後的公司</h3><div id="mh-p-mix"></div></div>', cTop = '<div><h3>透視：實際持有的公司</h3>' + (hasCo ? '<div id="mh-p-top"></div>' + undecNote(R) : noLook(R)) + '</div>';
    h += '<div class="mh-two mh-fill">' + cAlloc + cSub + cMix + cTop + '</div>';
    // 沒有股票曝險時不留一個只有標題的「產業分布」（原因已寫在上面的「透視」）：這一排整個給策略比較
    h += '<div class="mh-two' + (hasSec ? '' : ' mh-solo') + '">' + (hasSec ? '<div><h3>產業分布（股票曝險）</h3><div id="mh-p-sec"></div></div>' : '');
    h += '<div><h3>' + (targets && targets.list && targets.list.length ? '和 ' + targets.list.map(t => esc(t.id)).join('、') + ' 本月目標比較' : '和策略本月目標比較') + '</h3>' + strategy(R) + '</div></div>';
    const lv = R.assets.filter(a => { const u = U.get(a.code) || {}; return u.live && u.live.ph !== 'close'; }).length;
    h += '<p class="small">說明：價格用最新的即時成交（台股盤中、美股盤中與盤前盤後，每 30～60 秒自動更新' + (lv ? '；目前 ' + lv + ' 檔是即時價' : '') + '），沒有即時成交時用各來源中日期最新的收盤（證交所／櫃買中心、Yahoo Finance、熱力圖、投資組合透視價格檔），日期與時間列在價格下方；美元兌台幣 ' + (FX ? nf(FX, 3) : '—') + '（' + esc(MH.fxWhen()) + '）；ETF 依發行商公布的持股拆解，槓桿 ETF 依倍數放大。以上為依你輸入的數字所做的計算，不構成投資建議。</p>';
    const ae = document.activeElement, typing = ae && ae.id === 'mh-wi-amt' ? { v: ae.value, a: ae.selectionStart, b: ae.selectionEnd } : null;
    lastR = R; out.innerHTML = h;
    if (typing) { const el = $('mh-wi-amt'); if (el) { el.value = typing.v; el.focus(); try { el.setSelectionRange(typing.a, typing.b); } catch (e) { /* 略過 */ } } }
    pies(R, lines); gsub();
  }
  // ---------- 分析區塊沒有內容時的說明與試算 ----------
  const uniqA = list => { const seen = new Set(); return list.filter(a => !seen.has(a.code) && seen.add(a.code)); };
  const aName = a => a.kind === 'C' ? a.name : a.market === 'US' ? a.code : a.code + ' ' + a.name;
  const aList = list => uniqA(list).map(a => '<b>' + esc(aName(a)) + '</b>').join('、');
  // 透視沒有圓餅：逐類寫出原因（每一類只在有的時候才出現）
  function noLook(R) {
    const A = R.assets, un = A.filter(a => a.status === 'none'), ne = A.filter(a => a.status === 'nonEq'), ca = A.filter(a => a.status === 'cash'), inv = A.filter(a => a.status === 'lt' && a.lev < 0);
    const li = [];
    if (un.length) li.push(aList(un) + '：' + (uniqA(un).length > 1 ? '這幾檔' : '這檔') + ' ETF 還沒有成分股資料，暫時拆不出裡面的公司（市值照算，在「資產全貌」列為未拆解 ETF）。');
    if (ne.length) li.push(aList(ne) + '：債券、短期票券或商品型 ETF，裡面沒有股票。');
    if (ca.length) li.push(aList(ca) + '：現金不拆解。');
    if (inv.length) li.push(aList(inv) + '：反向 ETF 是放空曝險，不能畫成圓餅。');
    if (!li.length) return '<p class="small">目前列入計算的持有拆不出任何一家公司。</p>';
    return '<div class="mh-why"><p><b>目前列入計算的持有，都拆不出公司</b>，所以這裡沒有圓餅，也沒有產業分布：</p><ul>' + li.map(x => '<li>' + x + '</li>').join('') + '</ul><p>加入股票或股票型 ETF（例：QLD、00670L、0050、2330）後，這裡會拆到每一家公司。</p></div>';
  }
  // 透視有圓餅，但有 ETF 沒拆進去：在圓餅下面講清楚是哪幾檔
  function undecNote(R) {
    const un = R.assets.filter(a => a.status === 'none'); if (!un.length) return '';
    return '<p class="small mh-undec">另有 ' + uniqA(un).length + ' 檔 ETF 還沒有成分股資料，沒有拆進上面的圓餅：' + aList(un) + '（合計占總資產 ' + pc(un.reduce((t, a) => t + a.w, 0)) + '）。</p>';
  }
  // 策略比較沒有策略商品：各模型本月目標＋用一筆金額試算（wiAmt＝會員輸入的金額；沒輸入就跟著總市值。只留在這一頁，不儲存）
  let wiAmt = null, lastR = null;
  const wiNum = v => { const x = parseFloat(String(v == null ? '' : v).replace(/[,，\s]/g, '')); return x > 0 && isFinite(x) ? x : null; };
  const wiBase = R => wiAmt > 0 ? wiAmt : Math.round(R.total || 0);
  const wiSay = R => '＝' + wan(wiBase(R)) + ' 元（' + (wiAmt > 0 ? '你輸入的金額；清空就改回總市值' : '預設＝你的總市值；可以改成要放進策略的金額') + '）';
  function wiBody(R) {
    const B = wiBase(R), q = U.get('QLD'), t = U.get('00670L'), qpx = q && q.p > 0 && FX > 0 ? q.p * FX : null, tpx = t && t.p > 0 ? t.p : null;
    return targets.list.map(x => { const lv = x.w * B, hv = B - lv;
      const sh = lv >= 1 ? [qpx ? '約 ' + nf(lv / qpx) + ' 股 QLD' : '', tpx ? '約 ' + nf(lv / tpx) + ' 股 00670L' : ''].filter(Boolean).map((t, i) => '<br><small>' + (i ? '或' : '') + t + '</small>').join('') : '';   // 一行一種商品，手機上欄位才不會太寬
      return '<tr><td class="l"><b>' + esc(x.id) + '</b></td><td class="l">' + esc(x.text) + '</td><td>' + twd(lv) + sh + '</td><td>' + twd(hv) + '</td></tr>'; }).join('');
  }
  function noStrat(R) {
    const why = '你目前列入計算的持有裡，沒有策略使用的商品（多方：QLD 或台股 00670L；避險：SHV），所以沒有「差額」可以算。';
    if (!targets) return '<div class="mh-why"><p>' + why + '會員規則載入後，這裡會列出各模型本月目標。</p></div>';
    if (!targets.list || !targets.list.length) return '<p class="small">這個帳號目前沒有開通任何模型，所以不計算和策略目標的差額。</p>';
    return '<div class="mh-why"><p>' + why + '下面改用一筆金額試算：照各模型 ' + esc(targets.month) + ' 的目標，應該持有多少。</p></div>' +
      '<p class="mh-wi"><label for="mh-wi-amt">試算金額（元）</label><input id="mh-wi-amt" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="' + (wiAmt > 0 ? esc(wiAmt) : '') + '" placeholder="' + Math.round(R.total || 0) + '"><span class="small" id="mh-wi-say">' + wiSay(R) + '</span></p>' +
      '<div class="tblwrap"><table class="tbl"><thead><tr><th class="l">策略</th><th class="l">本月目標</th><th>多方應有</th><th>避險應有</th></tr></thead><tbody id="mh-wi-body">' + wiBody(R) + '</tbody></table></div>' +
      '<p class="small">試算＝本月目標的多方比例 × 試算金額；多方用 QLD（美股）或 00670L（台股），避險用 SHV。只是依策略規則的數學換算，不是投資建議。把策略部位用 QLD、00670L 或 SHV 輸入到上方的表，這裡就會改成和你實際持有的差額。</p>';
  }
  function strategy(R) {
    const { L, H, lv, hv, sl } = stratParts(R);
    if (!sl) return noStrat(R);
    if (!targets) return '<div id="mh-p-strat"></div><p class="small">策略部位（' + [...L, ...H].map(a => a.code).join('、') + '）共 ' + twd(sl) + '，其中多方 ' + pc(lv / sl) + '。會員規則載入後，這裡會算出和本月目標的差額。</p>';
    if (!targets.list || !targets.list.length) return '<p class="small">這個帳號目前沒有開通任何模型，所以不計算和策略目標的差額。</p>';
    const ref = L.find(a => a.code === 'QLD') || L[0] || null, refPx = ref ? ref.px * (ref.cur === 'USD' ? FX : 1) : (U.get('QLD') && U.get('QLD').p ? U.get('QLD').p * FX : null), refCode = ref ? ref.code : 'QLD';
    let h = '<div id="mh-p-strat"></div><p class="small">策略部位＝' + [...L, ...H].map(a => a.code).join('＋') + '，共 ' + twd(sl) + '；目前多方 ' + pc(lv / sl) + '、避險 ' + pc(hv / sl) + '（' + esc(targets.month) + ' 持有）。</p><div class="tblwrap"><table class="tbl"><thead><tr><th class="l">策略</th><th class="l">本月目標</th><th>多方應有</th><th>多方目前</th><th>差額</th></tr></thead><tbody>';
    targets.list.forEach(t => { const want = t.w * sl, d = want - lv, sh = refPx ? d / refPx : null;
      h += '<tr><td class="l"><b>' + esc(t.id) + '</b></td><td class="l">' + esc(t.text) + '</td><td>' + twd(want) + '</td><td>' + twd(lv) + '</td><td class="' + (Math.abs(d) < 1 ? '' : d > 0 ? 'pos' : 'neg') + '">' + (Math.abs(d) < 1 ? '已一致' : (d > 0 ? '多方增加 ' : '多方減少 ') + twd(Math.abs(d)) + (sh ? '<br><small>約 ' + nf(Math.abs(sh), 1) + ' 股 ' + esc(refCode) + '</small>' : '')) + '</td></tr>'; });
    return h + '</tbody></table></div><p class="small">差額＝本月目標多方比例 × 策略部位總額 − 目前多方市值；只是依策略規則的數學換算，不是投資建議。</p>';
  }

  // ---------- 拖曳排序（滑鼠、觸控都用 pointer 事件；鍵盤用 ↑ ↓）----------
  function move(from, to, focus) {
    if (from === to || to < 0 || to >= st.rows.length) return;
    const [r] = st.rows.splice(from, 1); st.rows.splice(to, 0, r); st.rows.forEach(x => { x.m = 1; });
    // 群組跟著落點走：落在同一組的兩列之間＝加入那一組；仍貼著自己那一組＝留在組內；其餘＝離開群組
    const pg = (st.rows[to - 1] || {}).g || '', ng = (st.rows[to + 1] || {}).g || '';
    if (pg && pg === ng) r.g = pg; else if (!(r.g && (pg === r.g || ng === r.g))) delete r.g;
    drawRows(); if (focus) { const g = $('mh-rows').querySelector('tr[data-i="' + to + '"] .grip'); if (g) g.focus(); }
    schedule();
  }
  // 整組往上／往下：和相鄰的一列或另一組交換位置
  function gmove(g, d) {
    const u = []; st.rows.forEach(r => { const l = u[u.length - 1]; if (r.g && l && l.g === r.g) l.rows.push(r); else u.push({ g: r.g || '', rows: [r] }); });
    const k = u.findIndex(x => x.g === g), j = k + d; if (k < 0 || j < 0 || j >= u.length) return;
    [u[k], u[j]] = [u[j], u[k]]; st.rows = u.flatMap(x => x.rows); st.rows.forEach(x => { x.m = 1; });
    drawRows(); const b = [...$('mh-rows').querySelectorAll('tr.gh')].find(t => t.dataset.g === g); if (b) b.querySelector(d < 0 ? '.gup' : '.gdn').focus();
    schedule();
  }
  function dragInit() {
    const tb = $('mh-rows'); let d = null;
    const data = () => [...tb.querySelectorAll('tr[data-i]')];
    const clear = () => tb.querySelectorAll('.drag,.drop-a,.drop-b').forEach(x => x.classList.remove('drag', 'drop-a', 'drop-b'));
    tb.addEventListener('pointerdown', e => { const g = e.target.closest('.grip'); if (!g || e.button > 0) return; const tr = g.closest('tr'); d = { from: +tr.dataset.i, to: null, id: e.pointerId }; tr.classList.add('drag'); try { g.setPointerCapture(e.pointerId); } catch (err) { /* 略過 */ } e.preventDefault(); });
    tb.addEventListener('pointermove', e => { if (!d || e.pointerId !== d.id) return; const trs = data(); let k = trs.length;
      for (let i = 0; i < trs.length; i++) { const r = trs[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { k = i; break; } }
      d.to = k < trs.length ? +trs[k].dataset.i : +trs[trs.length - 1].dataset.i + 1;   // 只畫得出來的列當落點（隱藏的列、收起的群組不算）
      trs.forEach(x => x.classList.remove('drop-a', 'drop-b')); if (k < trs.length) trs[k].classList.add('drop-b'); else trs[trs.length - 1].classList.add('drop-a');
      if (e.clientY < 70) window.scrollBy(0, -14); else if (e.clientY > window.innerHeight - 70) window.scrollBy(0, 14); });
    const end = e => { if (!d || e.pointerId !== d.id) return; const from = d.from, to = d.to; d = null; clear(); if (e.type === 'pointerup' && to != null) move(from, to > from ? to - 1 : to); };
    tb.addEventListener('pointerup', end); tb.addEventListener('pointercancel', end);
    tb.addEventListener('keydown', e => { const g = e.target.closest && e.target.closest('.grip'); if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault();
      const i = +g.closest('tr').dataset.i, vis = data().map(t => +t.dataset.i), to = vis[vis.indexOf(i) + (e.key === 'ArrowUp' ? -1 : 1)]; if (to != null) move(i, to, true); });
  }
  // ---------- 焦點列下方新增／複製、隱藏、群組 ----------
  function insertBelow(copy) {
    if (copy && !cur) return;
    const at = cur ? st.rows.indexOf(cur) + 1 : st.rows.length, nr = copy ? Object.assign({}, cur) : blank();
    delete nr.h; if (!copy && cur && cur.g) nr.g = cur.g; if (manual()) nr.m = 1;
    st.rows.splice(at, 0, nr); cur = nr; drawRows();
    const c = $('mc' + at); if (c) { c.focus(); if (copy) c.select(); }
    if (copy) schedule();
  }
  function toggleHide() { if (!cur) return; if (cur.h) delete cur.h; else { cur.h = 1; sel.delete(cur); if (!showHid) cur = null; } drawRows(); schedule(); }
  function makeGroup() {
    const rows = st.rows.filter(r => sel.has(r)); if (rows.length < 2) return;
    const had = [...new Set(rows.map(r => r.g).filter(Boolean))]; let g = had.length === 1 ? had[0] : '';   // 勾選的列裡只有一個既有群組：其餘的加入那一組
    const fresh = !g; if (fresh) { const used = new Set(st.rows.map(r => r.g).filter(Boolean)); let n = 1; while (used.has('群組 ' + n)) n++; g = '群組 ' + n; }
    rows.forEach(r => { r.g = g; }); sel.clear(); normalize(); uiSet({ gc: [...closed()].filter(x => x !== g) }); drawRows();
    const k = ghs.indexOf(g), el = $('mg' + k); if (el) { el.focus(); if (fresh) el.select(); }
    schedule();
  }
  function groupEvents() {
    const tb = $('mh-rows'), of = e => { const tr = e.target.closest('tr.gh'); return tr ? tr.dataset.g : null; };
    tb.addEventListener('focusin', e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const r = st.rows[+tr.dataset.i]; if (!r || r === cur) return; cur = r; tb.querySelectorAll('tr.cur').forEach(x => x.classList.remove('cur')); tr.classList.add('cur'); tools(); });
    tb.addEventListener('change', e => { const t = e.target;
      if (t.classList.contains('pick')) { const r = st.rows[+t.closest('tr').dataset.i]; if (t.checked) sel.add(r); else sel.delete(r); tools(); return; }
      const g = of(e); if (g == null) return;
      if (t.classList.contains('goff')) { st.rows.forEach(r => { if (r.g !== g) return; if (t.checked) r.off = true; else delete r.off; }); drawRows(); schedule(); }
      else if (t.classList.contains('gn')) { const n = t.value.trim().slice(0, 20); if (!n || n === g) { t.value = g; return; }
        st.rows.forEach(r => { if (r.g === g) r.g = n; }); normalize(); const gc = closed(); if (gc.delete(g)) gc.add(n); uiSet({ gc: [...gc] }); drawRows(); schedule(); } });
    tb.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('gn')) e.target.blur(); });
    tb.addEventListener('click', e => { const g = of(e); if (g == null) return; const b = e.target.closest('button'); if (!b) return;
      if (b.classList.contains('gtg')) { const gc = closed(); if (!gc.delete(g)) gc.add(g); uiSet({ gc: [...gc] }); if (cur && cur.g === g) cur = null; drawRows(); const h = [...tb.querySelectorAll('tr.gh')].find(t => t.dataset.g === g); if (h) h.querySelector('.gtg').focus(); }
      else if (b.classList.contains('gun')) { st.rows.forEach(r => { if (r.g === g) delete r.g; }); uiSet({ gc: [...closed()].filter(x => x !== g) }); drawRows(); schedule(); }
      else if (b.classList.contains('gup')) gmove(g, -1); else if (b.classList.contains('gdn')) gmove(g, 1); });
    $('mh-ins').addEventListener('click', () => insertBelow(false));
    $('mh-dup').addEventListener('click', () => insertBelow(true));
    $('mh-hide').addEventListener('click', toggleHide);
    $('mh-grp').addEventListener('click', makeGroup);
    $('mh-showhid').addEventListener('click', () => { showHid = !showHid; if (!showHid && cur && cur.h) cur = null; drawRows(); });
  }

  // ---------- 事件 ----------
  function bind() {
    $('mh-rows').addEventListener('input', e => { const tr = e.target.closest('tr[data-i]'); if (!tr || e.target.classList.contains('pick')) return; const i = +tr.dataset.i, r = st.rows[i];
      if (e.target.classList.contains('code')) { r.code = e.target.value; const dl = $('mh-list'); dl.innerHTML = suggest(e.target.value).map(([c, u]) => '<option value="' + esc(c) + '">' + esc(u.n + '｜' + (u.k === 'C' ? '現金' : (MK[u.m] || u.m) + (u.k === 'E' ? ' ETF' : ''))) + '</option>').join(''); info(i); }
      else if (e.target.classList.contains('v')) r.v = e.target.value; else if (e.target.classList.contains('cost')) r.cost = e.target.value;
      else if (e.target.classList.contains('pcol')) { r.color = e.target.value; e.target.classList.remove('auto'); const b = tr.querySelector('.pauto'); if (b) b.hidden = false; }
      else if (e.target.classList.contains('plabel')) r.label = e.target.value;
      else if (e.target.classList.contains('pchart')) { if (e.target.value) r.sub = 1; else delete r.sub; }
      else if (e.target.classList.contains('off')) { r.off = e.target.checked; if (!r.off) delete r.off; if (r.g) drawRows(); else { tr.classList.toggle('off', !!r.off); info(i); sumText(); } }
      schedule(); });
    $('mh-rows').addEventListener('click', e => { const pa = e.target.closest('.pauto'); if (pa) { const r = st.rows[+pa.closest('tr').dataset.i]; delete r.color; drawRows(); schedule(); return; }
      const b = e.target.closest('.del'); if (!b) return; st.rows.splice(+b.closest('tr').dataset.i, 1); if (!st.rows.length) st.rows.push(blank()); drawRows(); schedule(); });
    dragInit(); groupEvents();
    $('mh-ord').addEventListener('click', () => { st.rows.forEach(r => { delete r.m; }); drawRows(); schedule(); });
    $('mh-add').addEventListener('click', () => { st.rows.push(blank()); drawRows(); const c = $('mc' + (st.rows.length - 1)); if (c) c.focus(); });
    $('mh-clear').addEventListener('click', () => { if (!confirm(syncSt.state === 'synced' ? '清空你的持有資產？你所有裝置上的資料都會一起清空（建議先匯出備份）' : '清空這台裝置裡儲存的持有資產？（建議先匯出備份）')) return; st.rows = [blank()]; drawRows(); run(); });
    $('mh-export').addEventListener('click', async () => { const env = await MH.seal(sess, { rows: st.rows.filter(filled), saved: new Date().toISOString() });
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(env)], { type: 'application/json' })); a.download = 'BNASDAQ-holdings-' + sess.user.replace(/[^A-Za-z0-9_.-]/g, '_') + '-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); });
    $('mh-import').addEventListener('change', async e => { const f = e.target.files && e.target.files[0]; if (!f) return;
      try { const o = await MH.open(sess, JSON.parse(await f.text())); st.rows = o.rows && o.rows.length ? o.rows : st.rows; normalize(); drawRows(); await run(); }
      catch (err) { alert('匯入失敗：' + (err.message || err)); } e.target.value = ''; });
    document.addEventListener('bn:targets', e => { targets = e.detail; run(); });
    // 策略比較的「試算金額」：只改那張表與旁邊的說明，不整塊重畫（打字時不會跳掉）
    $('mh-out').addEventListener('input', e => { if (e.target.id !== 'mh-wi-amt' || !lastR) return; wiAmt = wiNum(e.target.value);
      const b = $('mh-wi-body'), sy = $('mh-wi-say'); if (b) b.innerHTML = wiBody(lastR); if (sy) sy.textContent = wiSay(lastR); });
    $('mh-saved').addEventListener('click', e => {
      if (e.target.id === 'mh-retry') MH.syncNow();
      // 改版前登入的 session 沒有個人金鑰：登入頁看到已登入會直接轉回來，所以要先登出再去登入頁
      if (e.target.id === 'mh-relogin') { try { sessionStorage.removeItem('bn-session'); } catch (err) { /* 略過 */ } location.href = 'login.html?next=member.html'; }
    });
    $('mh-note').addEventListener('click', async e => {
      if (e.target.id === 'mh-bak-drop') { MH.syncBackupDrop(sess); note(); }
      if (e.target.id === 'mh-bak-use') { const b = await MH.syncBackup(sess); if (!b) return note(); MH.syncBackupDrop(sess); st.rows = b.doc.rows && b.doc.rows.length ? b.doc.rows : [blank()]; normalize(); drawRows(); await run(); note(); }
    });
    // 同一台裝置的另一個分頁改了資料 → 這個分頁跟著換（自己正在改就不動）
    window.addEventListener('storage', async e => { if (e.key !== STORE) return; try { const o = await MH.load(sess), rows = (o && o.rows) || []; if (MH.canon(rows) !== lastCanon && MH.canon(kept()) === lastCanon) await adopt({ rows, saved: o && o.saved }); status(); } catch (err) { /* 略過 */ } });
  }
  (async function init() {
    fold(); await restore(); status();
    const first = MH.syncStart(sess, {
      getDoc: () => ({ rows: kept(), saved: st.saved }),
      onRemote: async doc => { await adopt(doc); },
      onStatus: s => { syncSt = s; status(); if (s.notice) note(); }
    });
    let firstDone = false; first.then(() => { firstDone = true; root.inert = false; });
    await Promise.race([first, new Promise(r => setTimeout(r, 4000))]);
    drawRows(); bind(); note();
    if (!firstDone) root.inert = true;   // 連線很慢：先顯示這台存的資料，但等第一次同步有結果才開放編輯（最久約 12 秒），免得剛打的字和雲端那份互相覆蓋
    try { const D = await MH.data(); U = D.U; FX = D.FX.rate; st.rows.forEach((r, i) => info(i)); await run();
      // 即時報價（assets/liveq.js）：每 30～60 秒有新成交就重算市值、損益與差額（不重新存檔）
      MH.onLive(() => { FX = D.FX.rate; st.rows.forEach((r, i) => info(i)); redraw(); }); }
    catch (e) { $('mh-out').innerHTML = '<p class="msg err">資料載入失敗：' + esc(e.message || e) + '</p>'; }
  })();
})();
