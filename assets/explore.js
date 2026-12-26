/* 最新策略探索進度：讀取最新的探索進度快照並每 30 秒重繪（純前端，無伺服器）。
   資料來源依序：live 分支的 explore-live.json（GitHub API → raw）→ 本站部署的 data/explore-live.json。
   2026-12-02 02:04 站主：「每分鐘更新 Server Status 區塊運算數字」→ 重讀間隔由 2 分鐘改為 60 秒（整頁同一份快照，一起重讀）。
   2026-12-03 03:0x Eric：「網頁改成每 30 秒更新一次」→ 重讀間隔 30 秒；主控也改成約每 30 秒發布一次快照。
   管理員登入時一律用自己的權杖讀 GitHub API（每小時 5000 次，30 秒一次用不完）；訪客沒有權杖，未登入額度每小時 60 次，見 apiOk 的平均分配。 */
(function () {
  'use strict';
  const REPO = 'WUYANLIN8866/BNASDAQ', BRANCH = 'live', FILE = 'explore-live.json';
  const LOCAL = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname);
  const POLL_MS = 30 * 1000, STALE_MIN = 10;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nf = new Intl.NumberFormat('zh-Hant-TW');
  const pct = (v, d) => v == null ? '—' : (v * 100).toFixed(d == null ? 2 : d) + '%';
  const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const UNITS = [[1e16, '京'], [1e12, '兆'], [1e8, '億'], [1e4, '萬']];
  // 萬／億／兆／京；10^20 以上改用科學記號（之後每輪組合數約 ×10）
  const big = (v, d) => {
    if (v == null) return '—';
    const a = Math.abs(v), dd = d == null ? 1 : d;
    if (a >= 1e20) { const e = Math.floor(Math.log10(a)); return (v / Math.pow(10, e)).toFixed(2) + '×10' + String(e).split('').map(c => SUP[+c]).join(''); }
    for (const [u, s] of UNITS) if (a >= u) return (v / u).toLocaleString('en-US', { minimumFractionDigits: u === 1e4 ? 0 : dd, maximumFractionDigits: u === 1e4 ? 0 : dd }) + ' ' + s;
    return nf.format(v);
  };
  const count = v => big(v, 2);
  const full = v => v == null ? '—' : nf.format(v);   // plain number, no 萬／億／兆 unit (user request 2026-11-07)
  const tpe = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || ''); return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : '—'; };
  const ageMin = iso => (Date.now() - Date.parse(iso)) / 60000;
  let DATA = null, lastKey = '';

  // 2026-11-21 16:07 站主：過關門檻提高為「年化報酬率 > 56% 且日線最大回撤 < 27%」、五關過關數歸零、清除已達標候選，
  // 之後只列符合新門檻的候選。第 1 台 AI Server 改好程式前送來的快照沒有 bar 欄位（裡面還是舊門檻），網頁先自己套新門檻：
  //  - 已測過的組合裡最高的年化就是 d.best；d.best ≤ 56% → 新門檻下第 1 關全部不過 → 五關都是 0（精確值，不是估計）
  //  - d.best > 56% 時，快照裡沒有足夠資料算出新門檻下的過關數 → 顯示「—」，等 AI Server 用新門檻重算
  //  - 候選只留年化 > 56% 的；第 2 關用新的回撤門檻重新判定
  // AI Server 送來帶 bar 欄位的快照（已用新門檻產生）時，這段不做任何事。
  const BAR = { cagr: 0.56, mdd: -0.27 };

  // 2026-11-21 16:33 站主：「現行最佳模型」要跟著首頁最強的模型。用首頁同一套回測引擎（period.js，BT_LIVE）算各策略在首頁比較期間
  // （T.official 起到最新月底）的年化報酬率，取最高者；每月延伸或新增策略都會自動跟著變。候選說明的「少跌 ×× 點」用同一個策略的日線最大回撤。
  // 引擎沒載入或算不出來時，沿用快照裡的 base。
  let HOME = undefined;
  function homeBest() {
    if (HOME !== undefined) return HOME;
    HOME = null;
    const B = window.BN && BN.bt; if (!B || !B.KEYS) return HOME;
    if (!BN.V3) return HOME = { key: 'sat3', name: 'BNASDAQ-26113', cagr: null, mdd: null, hidden: true };   // 旗艦模型的數字只給開通的會員看（assets/flag.js；2026-12-26）：沒開通時不畫「現行最佳模型」那條線、不寫差幾個百分點
    for (const k of B.KEYS) {
      if (k === 'qqq' || k === 'qld' || k === 'shv') continue;
      try {
        const L = B.lump(k, B.T.official), D = B.drawdown(k, B.T.official);
        if (L && isFinite(L.cagr) && (!HOME || L.cagr > HOME.cagr)) HOME = { key: k, name: B.NAME[k], cagr: L.cagr, mdd: D.mdd, start: L.start };
      } catch (e) { }
    }
    return HOME;
  }
  // 2026-11-25 站主：「累計應該只會越來越多」「報酬只會越來越高」「為何會有8台機器」
  // 快照的合計曾在 AI Server 做完一輪、改報下一輪時掉下去（已完成那一份沒被算進去）。已做過的回測不會消失、找到過的最佳值也不會變差，
  // 所以畫面一律取「到目前為止的最大值」：兩條走勢線逐點取累計最大，兩個數字格不低於走勢線的最後一點。
  // AI Server 台數以 tokens 裡實際有幾台（m1、m2…）為上限，避免同一台在兩輪各有一份任務時被算成兩台。
  function applyMono(d) {
    if (!d) return d;
    if (Array.isArray(d.history) && d.history.length) {
      let mt = -Infinity, mb = -Infinity;
      d.history = d.history.map(h => {
        if (!Array.isArray(h)) return h;
        const t = typeof h[1] === 'number' && isFinite(h[1]) ? (mt = Math.max(mt, h[1])) : (isFinite(mt) ? mt : h[1]);
        const b = typeof h[2] === 'number' && isFinite(h[2]) ? (mb = Math.max(mb, h[2])) : (isFinite(mb) ? mb : h[2]);
        return [h[0], t, b];
      });
      if (isFinite(mt) && !(d.tested >= mt)) d.tested = mt;
      if (isFinite(mb) && !(d.best >= mb)) d.best = mb;
    }
    const n = Object.keys(d.tokens || {}).filter(k => /^m\d+$/.test(k)).length;
    if (n > 1 && d.machines_total > n) { d.machines_total = n; d.machines = Math.min(d.machines || 0, n); }
    return d;
  }
  function applyBase(d) {
    const h = d && homeBest();
    if (h) { d.base = h.cagr; d.base_mdd = h.mdd; d.base_name = h.name; }
    return d;
  }
  function applyBar(d) {
    if (!d || d.bar) return d;
    d.target = BAR.cagr; d.mdd_target = BAR.mdd;
    d.gap_pp = d.best == null ? null : (BAR.cagr - d.best) * 100;
    const clean = d.best != null && d.best <= BAR.cagr;
    d.gates = clean ? [0, 0, 0, 0, 0] : null; d.gates_unknown = !clean; d.passed = clean ? 0 : null;
    const mddOf = c => { const m = /回撤\s*([−–-]?\d+(?:\.\d+)?)%/.exec(String((c.nums || [])[1] || '')); return m ? parseFloat(m[1].replace(/[−–]/g, '-')) / 100 : null; };
    d.cands = (Array.isArray(d.cands) ? d.cands : []).filter(c => c && c.cagr > BAR.cagr).map(c => {
      const g = Array.isArray(c.g) ? c.g.slice() : c.g, m = mddOf(c), n = Array.isArray(c.nums) ? c.nums.slice() : c.nums;
      if (Array.isArray(g) && g.length === 5 && m != null && !(m > BAR.mdd)) g[1] = 'fail';
      if (Array.isArray(n)) {
        n[0] = String(n[0] || '').replace(/（要 > [\d.]+%）/, `（要 > ${pct(BAR.cagr)}）`);
        n[1] = String(n[1] || '').replace(/（要比 [−–-]?[\d.]+% 淺）/, `（要比 ${pct(BAR.mdd)} 淺）`);
      }
      const k = Array.isArray(g) ? g.indexOf('fail') : -1;
      return Object.assign({}, c, { g, nums: n, verdict: k >= 0 ? `未過關（卡在第 ${k + 1} 關）` : c.verdict });
    });
    d.cands_note = '';
    if (d.status === 'found' && !d.cands.length) d.status = 'running';
    return d;
  }

  // 2026-11-18 00:00 user（截圖圈起兩列：「移除圈起來的」）：階段表不列這兩列——
  //   「第 11 輪前 100 名，參數抽樣跑（延後，排到最後再跑）」、「第 12 輪前 1,000 名，參數全跑」。
  // 階段名單來自探索程式每分鐘覆寫的快照，沒有 id 欄位，所以用名稱開頭認列（後面的文字會變，例如括號裡的備註）。
  // 不論狀態都不列。第一版（00:10）只在「還沒算過任何一組」時不列，結果 00:09～00:18 之間探索程式把
  // 「第 12 輪前 1,000 名」跑完（1,000／1,000、45,056,000 組），那一列又以「完成」出現——使用者要的是這兩列不在表上，所以改成一律不列。
  // 這裡只管網站顯示：探索程式的排程不受影響（要連排程一起取消，得在探索程式那一端移除）。
  // 頁面其他數字（累計已回測組數、過關數、前 10 名、候選）直接取自快照，不是由這張表加總，所以不受影響。
  const HIDE_STAGES = [/^第\s*11\s*輪前\s*100\s*名/, /^第\s*12\s*輪前\s*1,?000\s*名/];
  // 2026-11-27 20:08 使用者：「為何沒有第21～40輪 我之前不是有安排嗎？」「我指的是網頁上」。
  // 第 21～40 輪是 2026-11-26 排的（專案文件 claude/rounds-21-40-plan-20261126.md 第 5 節輪次表：排在第 20 輪後面自動接續），
  // 但這張表的名單來自探索程式的快照，探索程式要等開跑前的準備與預演做完才會把新的輪次寫進快照，所以表上只列到第 20 輪。
  // 快照裡還沒有的輪次由網頁補一列「等待中」；快照一出現「第 N 輪」開頭的列，那一輪就只用快照的（不會重複）。
  // 只列輪次與條件個數（[起, 訖, 每類個數]，四類合計＝4 倍），不列方法、資料與參數。
  const PLAN_ROUNDS = [[21, 24, 10], [25, 28, 12], [29, 32, 14], [33, 36, 16], [37, 40, 20]];
  const shownStages = d => {
    const st = (d.stages || []).filter(s => !HIDE_STAGES.some(re => re.test(String(s.name == null ? '' : s.name).trim())));
    if (!st.length) return st;   // 快照還沒讀到：不單獨列出規劃中的輪次
    // 2026-11-27 20:13 使用者：「隱藏已經跑完的倒數3層以前的，比如在跑第10層 就把第七層前面的全部自動隱藏」。
    // 目前這一輪＝狀態「進行中」的最大輪次（沒有就用已完成的最大輪次＋1）；輪次 < 目前−3 而且狀態是「完成」的列不列。
    const rnd = s => { const m = /第\s*(\d+)\s*輪/.exec(String(s.name == null ? '' : s.name)); return m ? +m[1] : null; };
    const run = st.filter(s => s.status === '進行中').map(rnd).filter(x => x != null), fin = st.filter(s => s.status === '完成').map(rnd).filter(x => x != null);
    const cur = run.length ? Math.max(...run) : fin.length ? Math.max(...fin) + 1 : null;
    if (cur != null) { const keep = st.filter(s => !(s.status === '完成' && rnd(s) != null && rnd(s) < cur - 3)); shownStages.hidden = st.length - keep.length; st.length = 0; keep.forEach(s => st.push(s)); }
    const have = new Set();
    (d.stages || []).forEach(s => { const m = /^第\s*(\d+)\s*輪/.exec(String(s.name == null ? '' : s.name).trim()); if (m) have.add(+m[1]); });
    PLAN_ROUNDS.forEach(([a, b, k]) => { for (let r = a; r <= b; r++) if (!have.has(r)) st.push({ name: `第 ${r} 輪：${4 * k} 個條件（四類各 ${k} 個）`, status: '等待中', pct: 0, tested: 0, best: null }); });
    return withServers(d, st);   // 2026-12-02：補待命的 AI Server 與已算完的其他分段（見上方 withServers）
  };

  // 2026-12-02 01:23 站主（截圖：頂部「7／9 台 AI Server 運算中（2 台暫時沒有回報）」＋第 16 輪各台列表）：「數量對不上」。
  // 當下快照（01:22～01:28）查到兩個對不上的地方：
  //  1. 站主有 10 台 AI Server（專案規則 A.8；快照的 tokens 也有 m1～m10），快照的 machines_total 卻是 9：
  //     第 4 台本輪的分段 11/30 就算完了、正在待命等第 1 台改派，快照只列「本輪有分段的機器」，第 4 台整列消失、總數少 1 台。
  //  2. 「第 16 輪」那一列 84.4% 含第 2～4 台先前算完的 1,620,260,000 種（第 475,800,001～2,096,060,000 種），
  //     但那幾段沒有列出來，底下各台加起來（475,800,000 種、已做 149,480,000 種）不等於上面那一列。
  // 修法（只改顯示；數字全部取自快照，沒有估計）：
  //  - AI Server 總數＝快照裡出現的所有機器（tokens 的 m1、m2…與各台的列取聯集）；本輪沒有分段的機器補一列「待命」。
  //  - 上面那一列比底下各台合計多出來的部分補一列「已算完的其他分段」，讓底下加起來剛好等於上面那一列。
  //  - 頂部「N／M 台 AI Server 運算中（…）」改用同一份各台狀態算（進行中＝運算中、暫停＝暫時沒有回報、等待中＝等待開始、
  //    完成或沒有分段＝待命），頂部和表格一定對得起來。
  //  - 各台的列若帶有 reported_at（該台最後一次回報的時間），狀態下方顯示「最後回報 HH:MM」，看得出數字是幾點的。
  const SUB = /^\s*└/;
  const isSub = s => SUB.test(String(s && s.name == null ? '' : s.name));
  const machOf = s => { const m = /第\s*(\d+)\s*台/.exec(String(s && s.name == null ? '' : s.name)); return m ? +m[1] : null; };
  const rangeOf = s => { const m = /第\s*([\d,]+)\s*～\s*([\d,]+)\s*種/.exec(String(s && s.name == null ? '' : s.name)); return m ? [+m[1].replace(/,/g, ''), +m[2].replace(/,/g, '')] : null; };
  const isNum = v => typeof v === 'number' && isFinite(v);
  function roster(d) {
    const k = new Set();
    Object.keys((d && d.tokens) || {}).forEach(x => { const m = /^m(\d+)$/.exec(x); if (m) k.add(+m[1]); });
    ((d && d.stages) || []).forEach(s => { if (isSub(s)) { const n = machOf(s); if (n != null) k.add(n); } });
    return [...k].sort((a, b) => a - b);
  }
  // 正在跑、而且底下有各台 AI Server 列的那一階段（上層列＋緊接在下面的 └ 列）
  function activeRound(d) {
    const st = (d && d.stages) || [];
    for (let i = 0; i < st.length; i++) {
      if (isSub(st[i]) || st[i].status !== '進行中') continue;
      const kids = [];
      for (let j = i + 1; j < st.length && isSub(st[j]); j++) kids.push(st[j]);
      if (kids.some(c => machOf(c) != null)) return { parent: st[i], kids };
    }
    return null;
  }
  const RANK = { '進行中': 4, '暫停': 3, '等待中': 2, '完成': 1 };
  // 每台一個狀態（同一台有兩列時取最活躍的）；null＝這一階段沒有各台的列，頂部改用快照的 machines／machines_total
  function servers(d) {
    const A = activeRound(d), R = roster(d);
    if (!A || R.length < 2) return null;
    const st = {};
    A.kids.forEach(c => { const n = machOf(c); if (n != null && (!(n in st) || (RANK[c.status] || 0) > (RANK[st[n]] || 0))) st[n] = c.status; });
    const S = { total: R.length, run: 0, noreport: 0, waiting: 0, standby: 0, idle: [], A };
    R.forEach(n => {
      const s = st[n];
      if (s === '進行中') S.run++;
      else if (s === '暫停') S.noreport++;
      else if (s === '等待中') S.waiting++;
      else { S.standby++; if (s == null) S.idle.push(n); }
    });
    return S;
  }
  // 階段表：補「待命」的機器與「已算完的其他分段」（插在原本各台列的位置，不改原本任何一列）
  function withServers(d, st) {
    const S = servers(d); if (!S) return st;
    const { parent, kids } = S.A, at = st.indexOf(parent);
    if (at < 0) return st;
    let end = at + 1; while (end < st.length && isSub(st[end])) end++;
    const rows = st.slice(at + 1, end);
    S.idle.forEach(n => {
      const r = { name: `　└ 第 ${n} 台 AI Server（待命：本輪目前沒有分配到範圍）`, status: '待命', pct: null, tested: null, best: null, synth: 'idle' };
      const k = rows.findIndex(c => machOf(c) != null && machOf(c) > n);
      if (k < 0) rows.push(r); else rows.splice(k, 0, r);
    });
    const sum = f => kids.reduce((a, c) => a + (isNum(c[f]) ? c[f] : 0), 0);
    if (isNum(parent.total) && isNum(parent.done)) {
      const rt = parent.total - sum('total'), rd = parent.done - sum('done');
      if (rt > 0 && rd >= 0 && rd <= rt) {
        // 沒列出的範圍＝第 1～total 種扣掉各台列的範圍；剛好一段、長度也對得上才寫出起訖
        const rs = kids.map(rangeOf).filter(Boolean).sort((a, b) => a[0] - b[0]), gaps = [];
        let cur = 1;
        rs.forEach(([a, b]) => { if (a > cur) gaps.push([cur, a - 1]); cur = Math.max(cur, b + 1); });
        if (cur <= parent.total) gaps.push([cur, parent.total]);
        const glen = gaps.reduce((a, [x, y]) => a + y - x + 1, 0);
        const where = rs.length === kids.length && gaps.length === 1 && glen === rt ? `第 ${nf.format(gaps[0][0])}～${nf.format(gaps[0][1])} 種` : `共 ${nf.format(rt)} 種`;
        const mb = kids.reduce((a, c) => (isNum(c.best) && c.best > a ? c.best : a), -Infinity);
        const tested = isNum(parent.tested) ? parent.tested - sum('tested') : null;
        const best = isNum(parent.best) && parent.best > mb + 1e-12 ? parent.best : null;   // 上面那一列的最佳不在各台列裡，就一定在這幾段
        // 全部算完：一列（寫得出起訖就寫）。還有沒算到的（例如第 1 台剛把某台的尾段切出來、還沒派給別台）：
        // 拆成「已算完」與「尚未算到」兩列，只用種數相減，不猜是哪一段
        if (rd > 0) rows.push({ name: `　└ 已算完的其他分段（${rd >= rt ? where : '共 ' + nf.format(rd) + ' 種'}）`, status: '完成', done: rd, total: rd, pct: 1, tested, best, synth: 'rest' });
        if (rd < rt) rows.push({ name: `　└ 尚未算到的分段（共 ${nf.format(rt - rd)} 種，還沒有列在任何一台）`, status: '等待中', done: 0, total: rt - rd, pct: 0, tested: rd > 0 ? 0 : tested, best: rd > 0 ? null : best, synth: 'todo' });
      }
    }
    return st.slice(0, at + 1).concat(rows, st.slice(end));
  }
  // 回報時間 → 台北時間「HH:MM」（不是今天就加「M/D」）；帶時區（Z、+08:00）的先換算，沒帶時區的視為台北時間
  const hm = t => {
    const s = String(t || ''), z2 = v => String(v).padStart(2, '0');
    let y, mo, da, h, mi;
    if (/(?:Z|[+-]\d{2}:?\d{2})$/.test(s) && isFinite(Date.parse(s))) {
      const z = new Date(Date.parse(s) + 8 * 36e5); y = z.getUTCFullYear(); mo = z.getUTCMonth() + 1; da = z.getUTCDate(); h = z.getUTCHours(); mi = z.getUTCMinutes();
    } else {
      const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s); if (!m) return null;
      y = +m[1]; mo = +m[2]; da = +m[3]; h = +m[4]; mi = +m[5];
    }
    const now = new Date(Date.now() + 8 * 36e5), today = now.getUTCFullYear() === y && now.getUTCMonth() + 1 === mo && now.getUTCDate() === da;
    return (today ? '' : mo + '/' + da + ' ') + z2(h) + ':' + z2(mi);
  };

  // ---- Server Status（2026-12-02 02:03 站主：「在 最新策略探索進度 的 初步達標候選的驗證進度 上面新增區塊 "Server Status"，
  //      該區用圓餅圖顯示目前所有server的運算情況及進度」；02:04「並且每分鐘更新 Server Status 區塊運算數字」；
  //      02:05「顯示資料同 "各階段進度" 數據」）----
  // 資料一律取「各階段進度」表正在畫的那一份列（shownStages 的結果，含補上的「待命」列與「已算完的其他分段／尚未算到的分段」），
  // 不另外算、不估計；數字格式也和表格相同（進度 1 位小數、已回測組數完整數字、最佳年化 2 位小數）。
  //  - 總覽圓餅：台數依狀態分四類，分法同頂部那一行（servers()）：進行中＝運算中、暫停＝暫時沒有回報、等待中＝等待開始、
  //    完成或本輪沒有分段＝待命；同一台有兩列時取最活躍的那一列
  //  - 本輪進度圓餅：本輪那一列（例：第 16 輪）的種數＝已完成＋各台本段還沒算的＋還沒分配到任何一台的；中間的 % 就是表上那一列的「進度」
  //  - 各台一個進度環：該台在表上那一列（同一台有兩列時：種數與組數相加、狀態取最活躍、最佳取最高、回報時間取最新）
  // 本輪沒有各台的列時（例如前 100 名收尾）只畫總覽圓餅，台數用頂部那一行同一套算法（沿用快照的 machines／machines_total）。
  const SV_CAT = [
    { k: 'run', name: '運算中', color: 'var(--s-fund)' },
    { k: 'noreport', name: '暫停（暫時沒有回報）', color: 'var(--warn)' },
    { k: 'waiting', name: '等待開始', color: 'var(--s-shv)' },
    { k: 'standby', name: '待命', color: 'var(--pc-o)' },
  ];
  const SV_RING = { '進行中': 'var(--s-fund)', '暫停': 'var(--warn)', '等待中': 'var(--s-shv)', '完成': 'var(--good)' };   // 其餘（待命）＝灰
  const catOf = s => s === '進行中' ? 'run' : s === '暫停' ? 'noreport' : s === '等待中' ? 'waiting' : 'standby';
  const badgeOf = s => `<span class="badge xp-${s === '完成' ? 'done' : s === '進行中' ? 'run' : s === '暫停' ? 'pause' : 'wait'}">${esc(s)}</span>`;   // 同階段表
  // 表上正在跑的那一輪：上層列（進行中；沒有就找暫停中的）＋緊接在下面的 └ 列，而且底下要有各台的列
  function srvRound(ST) {
    for (const want of ['進行中', '暫停']) {
      for (let i = 0; i < ST.length; i++) {
        if (isSub(ST[i]) || ST[i].status !== want) continue;
        const kids = []; for (let j = i + 1; j < ST.length && isSub(ST[j]); j++) kids.push(ST[j]);
        if (kids.some(c => machOf(c) != null)) return { parent: ST[i], kids };
      }
    }
    return null;
  }
  // 時間字串 → 毫秒：帶時區（Z、+08:00）的直接換算，沒帶時區的視為台北時間（同 hm）
  const repMs = t => {
    const s = String(t || ''); if (/(?:Z|[+-]\d{2}:?\d{2})$/.test(s) && isFinite(Date.parse(s))) return Date.parse(s);
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5], +(m[6] || 0)) : NaN;
  };
  const tpeS = t => {   // 台北時間「YYYY-MM-DD HH:MM(:SS)」；原字串有秒才顯示秒
    const ms = repMs(t); if (!isFinite(ms)) return '—';
    const z = new Date(ms + 8 * 36e5), p = v => String(v).padStart(2, '0');
    return `${z.getUTCFullYear()}-${p(z.getUTCMonth() + 1)}-${p(z.getUTCDate())} ${p(z.getUTCHours())}:${p(z.getUTCMinutes())}` + (/\d{2}:\d{2}:\d{2}/.test(String(t)) ? ':' + p(z.getUTCSeconds()) : '');
  };
  // 每台一筆（依台號排）
  function srvMachines(R) {
    const by = new Map();
    R.kids.forEach(c => { const n = machOf(c); if (n == null) return; if (!by.has(n)) by.set(n, []); by.get(n).push(c); });
    return [...by.keys()].sort((a, b) => a - b).map(n => {
      const rows = by.get(n), top = rows.reduce((a, c) => (RANK[c.status] || 0) > (RANK[a.status] || 0) ? c : a, rows[0]);
      const sum = f => rows.every(c => isNum(c[f])) ? rows.reduce((a, c) => a + c[f], 0) : null;
      const done = sum('done'), total = sum('total');
      const pct = rows.length === 1 ? (isNum(rows[0].pct) ? rows[0].pct : null) : (total > 0 && done != null ? done / total : null);
      const bs = rows.map(c => c.best).filter(isNum);
      const rep = rows.map(c => c.reported_at).filter(t => isFinite(repMs(t))).sort((a, b) => repMs(b) - repMs(a))[0] || null;
      const notes = [];   // 名稱裡的括號說明（例：接手第 6 台的範圍、待命：本輪目前沒有分配到範圍），範圍另外列
      rows.forEach(c => (String(c.name == null ? '' : c.name).match(/（[^（）]*）/g) || []).forEach(x => { const t = x.slice(1, -1); if (!/^第\s*[\d,]+\s*～\s*[\d,]+\s*種$/.test(t) && notes.indexOf(t) < 0) notes.push(t); }));
      return { n, rows, status: top.status, done, total, pct, tested: sum('tested'), best: bs.length ? Math.max(...bs) : null, rep, notes, ranges: rows.map(rangeOf).filter(Boolean) };
    });
  }
  // 台數：有各台的列就照列數（和頂部那一行同一份資料、同一套分法）；沒有就和頂部那一行一樣沿用快照的台數
  function srvCounts(d, M) {
    const c = { total: 0, run: 0, noreport: 0, waiting: 0, standby: 0 };
    if (M.length) { c.total = M.length; M.forEach(m => { c[catOf(m.status)]++; }); return c; }
    const m0 = d.machines_total || 0, mo = d.machines || 0, mt = Math.max(m0, roster(d).length, mo);
    return Object.assign(c, { total: mt, run: mo, noreport: Math.max(0, m0 - mo), standby: mt - Math.max(m0, mo) });
  }
  // 本輪：已完成／各台本段還沒算／還沒分配到任何一台（三塊加起來＝本輪那一列的種數）
  function srvParts(R, M) {
    const p = R.parent; if (!isNum(p.total) || !isNum(p.done) || !(p.total > 0)) return null;
    const left = Math.max(0, p.total - p.done), mine = M.reduce((a, m) => a + (isNum(m.done) ? m.done : 0), 0);
    const asg = Math.min(left, M.reduce((a, m) => a + (isNum(m.total) && isNum(m.done) ? Math.max(0, m.total - m.done) : 0), 0));
    return { total: p.total, done: p.done, pct: isNum(p.pct) ? p.pct : p.done / p.total, mine: Math.min(mine, p.done), other: Math.max(0, p.done - mine), asg, una: left - asg };
  }
  // 甜甜圈的一段：f0～f1＝圓周的比例（0＝12 點鐘方向，順時針）；一整圈用兩個半圓＋內圈挖空
  const arcPt = (r, f) => { const a = -Math.PI / 2 + 2 * Math.PI * f; return (r * Math.cos(a)).toFixed(2) + ' ' + (r * Math.sin(a)).toFixed(2); };
  function ringSeg(r0, r1, f0, f1) {
    if (!(f1 - f0 > 1e-6)) return '';
    if (f1 - f0 >= 0.99999) return `M0 ${-r0}A${r0} ${r0} 0 1 1 0 ${r0}A${r0} ${r0} 0 1 1 0 ${-r0}ZM0 ${-r1}A${r1} ${r1} 0 1 0 0 ${r1}A${r1} ${r1} 0 1 0 0 ${-r1}Z`;
    const big = f1 - f0 > 0.5 ? 1 : 0;
    return `M${arcPt(r0, f0)}A${r0} ${r0} 0 ${big} 1 ${arcPt(r0, f1)}L${arcPt(r1, f1)}A${r1} ${r1} 0 ${big} 0 ${arcPt(r1, f0)}Z`;
  }
  // 多塊的甜甜圈：parts＝[{ name, v, color, op, tip }]；中間的字 center＝[[內容（已跳脫）, 字級, class, y]]
  function svDonut(parts, center, label, k) {
    const tot = parts.reduce((a, p) => a + (p.v > 0 ? p.v : 0), 0);
    let f = 0, s = `<svg class="xp-dn" viewBox="-110 -110 220 220" role="img" aria-label="${esc(label)}" data-k="${k}" data-ext="1">`;
    if (!(tot > 0)) s += `<path class="xp-trk" d="${ringSeg(104, 66, 0, 1)}" fill-rule="evenodd"/>`;
    parts.forEach(p => {
      if (!(p.v > 0)) return;
      const f0 = f, f1 = f + p.v / tot; f = f1;
      s += `<path class="xp-sl" d="${ringSeg(104, 66, f0, f1)}" fill="${p.color}"${p.op ? ` fill-opacity="${p.op}"` : ''} fill-rule="evenodd" data-r0="104" data-r1="66" data-f0="${f0}" data-f1="${f1}" data-tip="${esc(p.tip)}" tabindex="0"><title>${esc(p.tip.replace(/\n/g, '：'))}</title></path>`;
    });
    center.forEach(([t, fs, cls, y]) => { s += `<text class="${cls}" x="0" y="${y}" text-anchor="middle" font-size="${fs}">${t}</text>`; });
    return s + '</svg>';
  }
  // 各台的進度環：淡色整圈＋實色已完成的部分（同一個顏色＝該台在表上的狀態）
  function svRing(m, k) {
    const col = SV_RING[m.status] || 'var(--pc-o)', v = isNum(m.pct) ? Math.max(0, Math.min(1, m.pct)) : null;
    let s = `<svg class="xp-rg" viewBox="-50 -50 100 100" role="img" aria-label="${esc(`第 ${m.n} 台 AI Server：${m.status}${v == null ? '' : '，進度 ' + pct(m.pct, 1)}`)}" data-k="${k}" data-ext="${v == null ? 0 : v}">`
      + `<path class="xp-trk" d="${ringSeg(46, 34, 0, 1)}" fill="${col}" fill-rule="evenodd"/>`;
    if (v > 0) s += `<path class="xp-arc" d="${ringSeg(46, 34, 0, v)}" fill="${col}" fill-rule="evenodd" data-r0="46" data-r1="34" data-f0="0" data-f1="${v}"/>`;
    s += v == null ? '<text class="xp-c1" x="0" y="6" text-anchor="middle" font-size="18">—</text>'
      : `<text class="xp-c1" x="0" y="3" text-anchor="middle" font-size="17" data-v="${m.pct}">${esc(pct(m.pct, 1))}</text><text class="xp-c2" x="0" y="18" text-anchor="middle" font-size="11">進度</text>`;
    return s + '</svg>';
  }
  // 管理員：進行中／暫停的標籤是按鈕（進行中 → 暫停；暫停 → 繼續運算）；其他人看到的是一般標籤
  function svBadge(m) {
    // 2026-12-02 06:30 站主：「完成」「等待中」也要可以點 → 選一台正在運算的 server，把它的尾段分給這一台（主控照派工規則切；被選的那台範圍變小、進度跟著往前）
    // 2026-12-03 Eric「等待中也要能按」：等待中改成和暫停同一套——按下寫 cmds[台號]={want:'run'}（主控：手上有沒算完的就從中斷點重啟，沒有就立刻派一段）；
    //   「完成」仍是選一台分擔尾段
    if (ctlAdmin() && m.status === '等待中') return waitBtn(m.n);
    if (ctlAdmin() && m.status === '完成')
      return `<button type="button" class="badge xp-hp-o xp-done" data-n="${m.n}" aria-expanded="${HP_OPEN === m.n}" title="按一下：選一台正在運算的 server，把它還沒算的尾段分給這一台">${esc(m.status)}</button>`;
    if (!ctlAdmin() || (m.status !== '進行中' && m.status !== '暫停')) return badgeOf(m.status);
    const want = m.status === '進行中' ? 'pause' : 'run';
    return `<button type="button" class="badge xp-ctl xp-${want === 'pause' ? 'run' : 'pause'}" data-n="${m.n}" data-want="${want}" title="${want === 'pause' ? '按一下：暫停這一台' : '按一下：讓這一台繼續運算'}">${esc(m.status)}</button>`;
  }
  const waitBtn = n => `<button type="button" class="badge xp-ctl xp-wait" data-n="${n}" data-want="run" title="按一下：讓這一台繼續運算（沒算完的從中斷點接著算；手上沒有工作就由主控立刻派一段）">等待中</button>`;
  // 最後回報超過 REP_MIN（10 分鐘）：管理員看到「強制回報」按鈕；按過之後改顯示「預計 N 秒後更新」並每秒倒數（該台有新回報就消失）
  // 2026-12-03 Eric：「取消強制回報按鈕，用背景迴圈去監測如果等超過 9 分 30 秒就強制運算中心回報」——按鈕拿掉；
  //   主控每次聽指令的空檔都會檢查，最後回報超過 9 分 30 秒就自動叫那一台回報（快照的 autorep），這裡只顯示主控做了什麼。
  function repBtn(m) {
    if (m.status !== '進行中' && m.status !== '暫停') return '';
    const a = (((DATA && DATA.autorep) || {})[String(m.n)]) || null, ms = repMs(m.rep), at = a ? Date.parse(a.at) : NaN;
    if (!a || !(at > ms) || Date.now() - at > 20 * 60000) return '';   // 主控叫過之後，該台有新回報就不再顯示
    // 2026-12-03 06:50（Eric 看到第 3 台「暫停」）：連續叫醒 2 次以上都沒回＝那一台的對話還在上一個回合，叫醒排在後面；
    //   主控改成每 15 分鐘叫一次，滿 30 分鐘沒回報、有台空出來就把它沒算完的部分改派過去（R9）。直接寫出主控在做什麼。
    const nr = +a.noreply || 0, nx = Date.parse(a.next_at || '');
    if (a.res === 'ok' && nr >= 2)
      return `<p class="xp-rep-n" style="color:#8a5a00">${esc(`主控自動處理中：已叫 ${nr} 次（最近 ${hmS(at)}）都還沒回，這一台的對話還在處理上一個回合；${isFinite(nx) && nx > Date.now() ? hmS(nx) + ' ' : ''}再叫一次，滿 30 分鐘沒回報就把它沒算完的部分改派給最先空出來的台`)}</p>`;
    return `<p class="xp-rep-n">${esc(a.res === 'ok' ? `超過 9 分 30 秒沒回報，主控已自動要求回報（${hmS(at)}）` : `主控自動要求回報被平台擋下（${hmS(at)}），5 分鐘內自動再叫`)}・已等 ${cuSpan(at)} 秒</p>`;
  }
  function repBtnOld(m) {   // 2026-12-02 的手動「強制回報」按鈕（已停用，保留給以後參考）
    if (m.status !== '進行中' && m.status !== '暫停') return '';
    const ms = repMs(m.rep); if (!isFinite(ms) || (Date.now() - ms) / 60000 <= REP_MIN) return '';
    // 2026-12-02 站主同意：網頁上的各台數字是發布端重讀看板後的副本。副本本身落後（看板多久沒重讀＋這份快照產生後又過了多久）時，
    //   「最後回報」的時間不是最新的，各台多半仍在正常回報：這時不出按鈕，改說明資料落後幾分鐘。扣掉落後之後仍超過 5 分鐘才出按鈕。
    // 判斷方式：第 1 台以外、正在算的機器若有七成以上同時超過 5 分鐘沒有新數字，不會是這麼多台同時停回報，而是副本沒更新（2026-12-02 05:35 實測：
    //   發布端自己寫的 board_read_lag_min 是 0.9 分鐘，但各台時間落後看板 10 分鐘以上，所以不靠那個欄位）。落後量＝這些機器裡最新的那一筆距離現在多久。
    if (SV_LAG != null && m.n !== 1) return (Date.now() - ms) / 60000 - SV_LAG <= REP_MIN ? `<p class="xp-rep-n">${esc(`網頁資料落後約 ${Math.round(SV_LAG)} 分鐘，這個時間不是最新的`)}</p>` : repBtn2(m, ms);
    return repBtn2(m, ms);
  }
  let SV_LAG = null;
  function svLag(M) {
    const ages = M.filter(m => m.n !== 1 && (m.status === '進行中' || m.status === '暫停') && isFinite(repMs(m.rep))).map(m => (Date.now() - repMs(m.rep)) / 60000);
    SV_LAG = ages.length >= 3 && ages.filter(a => a > REP_MIN).length / ages.length >= 0.7 ? Math.min(...ages) : null;
  }
  function repBtn2(m, ms) {
    const c = repOf(m.n), at = c ? Date.parse(c.at) : NaN;
    // 2026-12-02 06:08 站主：「預計 06:11 後更新 改成 預計 ?? 秒後更新」「秒數要倒數」→ 剩下的秒數放在 .xp-cd，cdTick 每秒更新；歸零後重畫成「等待該台回報」
    if (c && at > ms) {   // 2026-12-03：「預計 30 秒內開始」→ 逾時顯示已等幾秒；主控處理完顯示幾秒處理完（該台有新回報後這一行消失）
      const done = ackDone('reps', m.n, at);
      return `<p class="xp-rep-n">已送出強制回報・${waitTxt(at, done)}${isFinite(done) ? `・等該台回報（已等 ${cuSpan(at)} 秒）` : ''}</p>`;
    }
    return ctlAdmin() ? `<p class="xp-rep-n"><button type="button" class="xp-ctl xp-rep-b" data-n="${m.n}" data-want="report" title="叫這一台立刻回報一次進度">強制回報</button></p>` : '';
  }
  // 倒數秒數：每秒把畫面上每個 .xp-cd 改成「到 data-eta 還剩幾秒」；有任何一個歸零就重畫一次（那一格改顯示「等待該台回報」）
  function cdTick() {
    let over = false;
    document.querySelectorAll('.xp-cd').forEach(el => { const s = Math.ceil((+el.dataset.eta - Date.now()) / 1000); if (s > 0) el.textContent = String(s); else over = true; });
    document.querySelectorAll('.xp-cu').forEach(el => { el.textContent = String(Math.max(0, Math.round((Date.now() - +el.dataset.from) / 1000))); });   // 已等幾秒：每秒加一
    if (over && DATA) { lastKey = ''; render(); }
  }
  // 2026-12-02 07:10 站主「由先算完的來準備」：第 16 輪搜尋算完後，先算完的機器分頭準備新格式（第 17 輪起）。
  //   發布端只把看板 workers/prep_<台號> 的角色與狀態放進快照的 prep（不放方法、參數，也不放機器自己寫的說明）；
  //   卡片多一行「第 N 輪新格式準備：角色・狀態」，頂部那一行加「・X 台準備第 N 輪」。超過 6 小時沒更新的不顯示。
  const PREP_MAX = 6 * 3600 * 1000;
  function prepOf(n) {
    const p = ((DATA && DATA.prep) || {})[String(n)];
    if (!p || !p.role) return null;
    const t = repMs(p.at); return isFinite(t) && Date.now() - t > PREP_MAX ? null : p;
  }
  const prepLine = n => { const p = prepOf(n); return p ? `<p class="xp-sv-prep">${esc(`第 ${DATA.prep_round || ''} 輪新格式準備：${p.role}・${p.st || '進行中'}`)}</p>` : ''; };
  function svCard(m, k) {
    const row = (dt, dd) => `<dt>${dt}</dt><dd>${dd}</dd>`;
    // 版面：台號＋狀態 → 進度環 → 數字 → 範圍與說明（放最後，各張卡片的進度環才會對齊）
    return `<li class="xp-sv" style="--sv:${SV_RING[m.status] || 'var(--pc-o)'}" data-n="${m.n}"><div class="xp-sv-h"><b>第 ${m.n} 台</b><span class="xp-sv-st">${svBadge(m)}${ctlNote(m.n, m.status, m.pct, m.rep)}${hpNote(m)}</span></div>`
      + alertLine(m.n)
      + (HP_OPEN === m.n && ctlAdmin() ? hpPick(m) : '')
      + svRing(m, k)
      + '<dl>' + row('已算', m.done == null ? '—' : full(m.done) + ' 種') + row('分到', m.total == null ? '—' : full(m.total) + ' 種')
      + row('已回測', m.tested == null ? '—' : full(m.tested) + ' 組') + row('本段最佳', m.best == null ? '—' : pct(m.best))
      + (m.rep && hm(m.rep) ? row('最後回報', esc(hm(m.rep)) + '（' + agoTxt(m.rep) + '）') : '') + '</dl>' + repBtn(m)
      + (m.ranges.length || m.notes.length ? '<p class="xp-sv-r">' + m.ranges.map(([a, b]) => `第 ${nf.format(a)}～${nf.format(b)} 種`).concat(m.notes.map(esc)).join('<br>') + '</p>' : '')
      + prepLine(m.n)   // 放最後：各張卡片的進度環仍然對齊
      + '</li>';
  }
  const svLeg = items => '<ul class="xp-srv-leg">' + items.map(x => x.sub ? `<li class="xp-srv-sub">${x.sub}</li>`
    : `<li${x.zero ? ' class="zero"' : ''}><span class="sw" style="background:${x.color}${x.op ? ';opacity:' + x.op : ''}"></span><span>${esc(x.name)}</span><b>${x.val}</b></li>`).join('') + '</ul>';
  // 動態走勢的一格：T＝0～1；各個圓餅依序畫出（每個圓餅占 3／(個數＋2) 的時間，前後重疊），中間的 % 同步跑上去
  function svPaint(root, T) {
    const svgs = [...root.querySelectorAll('svg[data-k]')], K = svgs.length;
    svgs.forEach(svg => {
      const k = +svg.getAttribute('data-k'), loc = Math.max(0, Math.min(1, (T * (K + 2) - k) / 3)), cut = loc * (svg.classList.contains('xp-rg') ? +svg.getAttribute('data-ext') || 0 : 1);
      svg.querySelectorAll('path[data-f1]').forEach(p => p.setAttribute('d', ringSeg(+p.getAttribute('data-r0'), +p.getAttribute('data-r1'), +p.getAttribute('data-f0'), Math.min(+p.getAttribute('data-f1'), cut))));
      svg.querySelectorAll('text[data-v]').forEach(t => { t.textContent = pct(+t.getAttribute('data-v') * loc, 1); });
    });
  }
  let SV_PEND = null, LAST_READ = 0, SV_M = [], HP_OPEN = null;
  // 指派：點「完成／等待中」後列出正在運算的 server（剩多少、約幾分鐘、能不能被切）；選一台 → 寫進指令檔 helps，主控照派工規則切
  const wan = v => (v / 1e4).toLocaleString('en-US', { maximumFractionDigits: 0 });
  function hpPick(m) {
    const cand = SV_M.filter(o => o.n !== m.n && o.status === '進行中').map(o => {
      const r = o.rows.find(x => x.status === '進行中') || o.rows[0];
      return { n: o.n, left: isNum(r.total) && isNum(r.done) ? r.total - r.done : null, eta: isNum(r.eta_min) ? r.eta_min : null, ok: r.cut_ok !== false };
    }).sort((a, b) => (b.left || 0) - (a.left || 0));
    const btns = cand.map(c => `<button type="button" class="xp-ctl xp-hp-b" data-n="${m.n}" data-want="help" data-target="${c.n}"${c.ok ? '' : ' disabled'}>第 ${c.n} 台${c.left != null ? `・剩 ${wan(c.left)} 萬種` : ''}${c.eta != null ? `・約 ${Math.max(1, Math.round(c.eta))} 分` : ''}${c.ok ? '' : '（還不能被切）'}</button>`).join('');
    return `<div class="xp-hp-pick"><p>選一台要分擔的 server（第 ${m.n} 台接手它的尾段）：</p>${btns || '<p>目前沒有正在運算的 server</p>'}<button type="button" class="xp-hp-x" data-n="${m.n}">取消</button></div>`;
  }
  // 指派後的說明（2026-12-02 06:45 站主「為何這麼久」：原本倒數的是開始運算的時間，看起來像主控很慢）——分兩段倒數：
  //   1) 送出後：主控處理中・約 N 秒（主控每分鐘讀一次指令檔，90 秒內會回覆）
  //   2) 主控同意後：預計 N 秒後開始（那一台下一次回報時領到工作；各台約每 5 分鐘回報一次，從它上次回報算 5.5 分鐘）
  //   主控不同意：顯示原因。結果顯示 15 分鐘。
  const HP_MGR = 90 * 1000, HP_REP = 330 * 1000, HP_SHOW = 15 * 60000;
  const cdSpan = eta => `<span class="xp-cd" data-eta="${eta}">${Math.max(1, Math.ceil((eta - Date.now()) / 1000))}</span>`;
  function hpNote(m) {
    const n = m.n, q = (CTL.helps || {})[String(n)] || null, res = ((DATA && DATA.helps) || {})[String(n)] || null;
    const qa = q ? Date.parse(q.at) : NaN, ra = res ? Date.parse(res.at) : NaN, rd = res ? Date.parse(res.done_at || res.at) : NaN;
    let t = '';
    if (q && !(ra >= qa)) {
      if (Date.now() - qa > HP_SHOW) return '';
      t = `已送出：接手第 ${esc(q.target)} 台的尾段・` + waitTxt(qa, NaN);   // 2026-12-03：預計 30 秒內開始；逾時顯示已等幾秒（主控的結果到了就換成下面的說明）
    } else if (res && Date.now() - rd < HP_SHOW) {
      if (!res.ok) t = esc(`無法接手第 ${res.target} 台：${res.reason || '主控判斷不划算'}`);
      else if (m.status === '進行中') t = esc(`已接手第 ${res.target} 台的尾段（第 ${nf.format(res.start + 1)}～${nf.format(res.end)} 種）`);
      else {
        const rep = repMs(m.rep), eta = Math.max(isFinite(rep) ? rep + HP_REP : rd + HP_REP, rd + 60000);
        t = esc(`已指派：接手第 ${res.target} 台的尾段（第 ${nf.format(res.start + 1)}～${nf.format(res.end)} 種）`) + '・' + (Date.now() < eta ? `預計 ${cdSpan(eta)} 秒後開始` : '等待該台回報後開始');
      }
    }
    return t ? `<span class="xp-ctl-n">${t}</span>` : '';
  }
  function renderSrv(d, ST) {
    const host = $('xp-srv'); if (!host) return;
    const old = host.querySelector('.fig');
    if (old && window.BN && BN.play && BN.play.busy(old)) { SV_PEND = [d, ST]; return; }   // 正在播動態走勢：播完再換上新數字
    SV_PEND = null;
    const R = srvRound(ST), M = R ? srvMachines(R) : [], C = srvCounts(d, M), P = R ? srvParts(R, M) : null;
    let k = 0;
    const sum = svDonut(SV_CAT.map(c => ({ v: C[c.k], color: c.color, tip: `${c.name}\n${C[c.k]} 台（共 ${C.total} 台）` })),
      [[`${C.run}<tspan font-size="24">／${C.total}</tspan>`, 40, 'xp-c1', 2], ['台運算中', 20, 'xp-c2', 32]], `AI Server 共 ${C.total} 台：` + SV_CAT.map(c => `${c.name} ${C[c.k]} 台`).join('、'), k++);
    const sumLeg = svLeg(SV_CAT.map(c => ({ name: c.name, color: c.color, val: C[c.k] + ' 台', zero: !C[c.k] })));
    let roundPan = '';
    if (P) {
      const sh = v => pct(v / P.total, 1);
      const RP = [
        { name: '已完成', v: P.done, color: 'var(--good)' },
        { name: '各台本段還沒算', v: P.asg, color: 'var(--s-fund)', op: 0.45 },
        { name: '還沒分配到任何一台', v: P.una, color: 'var(--pc-o)' },
      ];
      RP.forEach(x => { x.tip = `${x.name}\n${full(x.v)} 種（本輪的 ${sh(x.v)}）`; });
      const dn = svDonut(RP, [[esc(pct(P.pct, 1)), 34, 'xp-c1', 4], ['本輪已完成', 19, 'xp-c2', 32]], `本輪共 ${full(P.total)} 種：` + RP.map(x => `${x.name} ${full(x.v)} 種`).join('、'), k++);
      const leg = [];
      RP.forEach((x, i) => { leg.push({ name: x.name, color: x.color, op: x.op, val: `${full(x.v)} 種・${sh(x.v)}`, zero: !x.v });
        if (i === 0 && P.done > 0) leg.push({ sub: `其中各台本段 ${esc(full(P.mine))} 種、先前已算完的其他分段 ${esc(full(P.other))} 種` }); });
      roundPan = `<div class="xp-srv-pan">${dn}${svLeg(leg)}</div>`;
    }
    svLag(M); SV_M = M;
    const cards = M.map(m => svCard(m, k++)).join('');
    host.innerHTML = `<div class="fig xp-srv-fig"><p class="ftitle">${esc(R ? R.parent.name : (d.stage || '本階段'))}</p><p class="fsub"></p>`
      + `<div class="xp-srv-top"><div class="xp-srv-pan">${sum}${sumLeg}</div>${roundPan}</div>`
      + (M.length ? `<ol class="xp-srv-grid">${cards}</ol>` : '<p class="fnote">本階段沒有分配到各台的分段，所以沒有各台的進度環；台數和頂部那一行同一套算法。</p>')
      + '<p class="fnote">圓餅與進度環的數字和下方「各階段進度」表中本輪的各列是同一份資料；顏色同表上的狀態標籤（藍＝進行中、黃＝暫停、灰藍＝等待中、綠＝完成、淺灰＝待命）。</p></div>';
    const np = M.filter(m => { const p = prepOf(m.n); return p && p.st !== '已完成'; }).length;
    if ($('xp-srv-count')) $('xp-srv-count').textContent = `（${C.run}／${C.total} 台運算中${np ? `・${np} 台準備第 ${DATA.prep_round || ''} 輪` : ''}${P ? '・本輪 ' + pct(P.pct, 1) : ''}）`;
    const fig = host.querySelector('.fig'); ctlWire(host);
    if (window.BN && BN.tip) fig.querySelectorAll('[data-tip]').forEach(el => {
      const show = ev => BN.tip.show(esc(el.getAttribute('data-tip')).replace(/\n/g, '<br>'), ev.clientX, ev.clientY);
      el.addEventListener('mousemove', show); el.addEventListener('mouseleave', BN.tip.hide); el.addEventListener('blur', BN.tip.hide);
      el.addEventListener('focus', () => { const b = el.getBoundingClientRect(); BN.tip.show(esc(el.getAttribute('data-tip')).replace(/\n/g, '<br>'), b.right, b.top); });
    });
    // 動態走勢（全站慣例）：按一下依序畫出總覽、本輪與各台的圓餅，播完回到最新數字
    if (window.BN && BN.play && k >= 1) {
      const names = ['總覽（各狀態台數）'].concat(P ? ['本輪進度'] : [], M.map(m => `第 ${m.n} 台`)), F = Math.max(40, Math.min(90, k * 6));
      BN.play.attach(fig, {
        n: F, ms: 45, frame: () => null,
        onStart: () => svPaint(fig, 0),
        onFrame: i => svPaint(fig, (i + 1) / F),
        onEnd: () => { svPaint(fig, 1); srvMeta(); if (SV_PEND) renderSrv(SV_PEND[0], SV_PEND[1]); },
        label: i => '依序畫出' + names[Math.min(k - 1, Math.floor((i + 1) / F * (k + 2)))],
      });
    }
    srvMeta();
  }
  // 副標：資料時間＋網頁上次重讀的時間（每次重讀都更新，資料沒變也一樣，看得出網頁每 30 秒都有在讀）
  function srvMeta() {
    const fig = document.querySelector('#xp-srv .fig'), sub = fig && fig.querySelector('.fsub'); if (!sub || !DATA) return;
    if (window.BN && BN.play && BN.play.busy(fig)) return;
    const r = new Date(LAST_READ + 8 * 36e5), p = v => String(v).padStart(2, '0');
    sub.textContent = `資料時間 ${tpeS(DATA.generated_at || DATA.updated_at)}（台北時間）・網頁每 30 秒重讀一次` + (LAST_READ ? `（上次 ${p(r.getUTCHours())}:${p(r.getUTCMinutes())}:${p(r.getUTCSeconds())}）` : '');
  }

  // 時間刻度（台北時間；台灣沒有夏令時間，固定 UTC+8）：每天 00:00 一個「月/日」；起點離第一個 00:00 超過半天時，起點也標日期；
  // 不到兩個刻度（資料不滿一天）改成每 6 小時；最多約 8 個標籤。charts.js 另有防重疊。
  const HOUR = 36e5, DAY = 24 * HOUR, TZ = 8 * HOUR, GAP_MS = 2 * HOUR;
  const p2 = v => String(v).padStart(2, '0');
  function timeTicks(t0, t1) {
    if (!(t1 > t0)) return [];
    const lab = (t, hm) => { const z = new Date(t + TZ), md = p2(z.getUTCMonth() + 1) + '/' + p2(z.getUTCDate()); return hm ? md + ' ' + p2(z.getUTCHours()) + ':00' : md; };
    let out = [];
    for (let t = Math.ceil((t0 + TZ) / DAY) * DAY - TZ; t <= t1; t += DAY) out.push([t, lab(t)]);
    if (out.length && out[0][0] - t0 >= DAY / 2) out.unshift([t0, lab(t0)]);
    if (out.length < 2) { out = []; for (let t = Math.ceil((t0 + TZ) / (6 * HOUR)) * 6 * HOUR - TZ; t <= t1; t += 6 * HOUR) out.push([t, lab(t, true)]); }
    const every = Math.max(1, Math.ceil(out.length / 8));
    return out.filter((_, k) => k % every === 0);
  }

  // GitHub API first (fresh within ~1 minute), then raw.githubusercontent.com (CDN copy, up to 5 minutes old; 2026-12-02
  // tested: a query string does not bypass that cache), then the copy deployed with the site.
  // 2026-12-02 每 60 秒重讀：GitHub API 未登入每小時 60 次，而且同一個網路位址的所有分頁共用（GitHub 文件：沒有登入時回 304 也算一次）。
  // 2026-12-03 改每 30 秒重讀（Eric）：
  //  - 管理員登入：用管理後台的權杖讀 API（每小時 5000 次），每 30 秒都是最新的。
  //  - 訪客：未登入額度每小時 60 次，30 秒一次會在半小時內用完。所以看每次回應的 X-RateLimit-Remaining／X-RateLimit-Reset（RL），
  //    把剩下的次數（保留 3 次給重新整理與其他分頁）平均分到額度重置之前：間隔＝距離重置的秒數 ÷（剩下次數 − 3）。
  //    一個分頁開整個小時約每 64 秒讀一次 API；重置前只剩幾分鐘、額度還多時就每 30 秒都讀。沒輪到 API 的那幾次讀 raw。
  //  - raw（raw.githubusercontent.com）有約 5 分鐘的快取，而且網址加 ?t= 也不會略過快取（2026-12-03 實測：加不加參數都是同一份 HIT）；
  //    raw 讀到的比畫面上的舊時不換（tick 裡的檢查），所以數字不會倒退；Server Status 的副標寫出「資料時間」，資料是幾點的一看就知道。
  const RL = { rem: null, reset: 0, last: 0, KEEP: 3 };
  function apiOk(now) {
    now = now == null ? Date.now() : now;
    if (RL.rem == null || now >= RL.reset * 1000) return true;
    if (RL.rem <= RL.KEEP) return false;
    const gap = (RL.reset * 1000 - now) / (RL.rem - RL.KEEP);   // 剩下的次數平均分到重置之前
    return now - RL.last >= gap - 2000;                         // 2 秒的寬限：計時器不會剛好準時
  }
  const API_URL = `https://api.github.com/repos/${REPO}/contents/${FILE}?ref=${BRANCH}`;
  function sources() {
    const local = { url: 'data/' + FILE + '?t=' + Date.now(), cache: 'no-store' };
    if (LOCAL) return [local];
    return [
      // 2026-12-03：管理員一律用自己的權杖讀（每小時 5000 次，不吃未登入的 60 次額度）：每 30 秒、以及按下按鈕後每 5 秒，讀到的都是最新的
      CTL_PAT ? { url: API_URL, headers: { Accept: 'application/vnd.github.raw+json', Authorization: 'Bearer ' + CTL_PAT } } : null,
      apiOk() ? { url: API_URL, headers: { Accept: 'application/vnd.github.raw+json' }, api: true } : null,
      { url: `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${FILE}` },
      local,
    ].filter(Boolean);
  }

  async function load() {
    let best = null;
    for (const s of sources()) {
      try {
        const r = await fetch(s.url, { cache: s.cache || 'no-cache', headers: s.headers || {} });
        if (s.api) {
          RL.last = Date.now();
          const rem = r.headers.get('x-ratelimit-remaining'), rst = r.headers.get('x-ratelimit-reset');
          if (rem != null && rem !== '' && isFinite(+rem)) { RL.rem = +rem; RL.reset = isFinite(+rst) && +rst > 0 ? +rst : Date.now() / 1000 + 3600; }
          if (r.status === 403 || r.status === 429) { RL.rem = 0; if (!(RL.reset * 1000 > Date.now())) RL.reset = Date.now() / 1000 + 600; }
        }
        if (!r.ok) continue;
        const d = await r.json();
        if (d && d.v === 1 && d.updated_at && (!best || Date.parse(d.generated_at || d.updated_at) > Date.parse(best.generated_at || best.updated_at))) best = d;
        if (best && ageMin(best.updated_at) < 3) break;          // fresh enough: skip the slower sources
      } catch (e) { /* try the next source */ }
    }
    return best;
  }

  function statusInfo(d) {
    const age = ageMin(d.updated_at);
    if (d.status === 'found') return { cls: 'found', text: '找到通過全部門檻的候選，正在做最終驗證' };
    if (d.status === 'done') return { cls: 'done', text: '本輪搜尋已完成' };
    if (d.status === 'paused') return { cls: 'paused', text: '運算暫停中，恢復後本頁自動更新' };
    if (age > STALE_MIN) return { cls: 'stale', text: '資料同步延遲（不代表機器停了）' };
    // 2026-11-13 daily usage budget: 'quiet' = today's quota used up -> AI Servers keep computing but stop reporting
    const b = d.budget;
    if (b && b.mode === 'quiet') {
      const u = String(b.until || '').replace(/^\d{4}-(\d\d)-(\d\d) /, (m, mo, da) => `${+mo}/${+da} `);
      return { cls: 'paused', text: `等待明天額度：今日額度已用完，AI Server 繼續運算但暫停回報，${u} 恢復` };
    }
    // 2026-11-20 user: 「明明四台都已經在運算中為何最上方沒有顯示全數 AI Server 運算中」 -> the headline itself says how many
    // AI Servers are computing (machines / machines_total come from each server's own latest report, not from one server)
    // 2026-12-02「數量對不上」：台數與各台狀態改用階段表同一份資料算（servers），頂部和表格一定一致；總數含待命的機器
    const S = servers(d);
    let mt, mo, extra;
    if (S) {
      mt = S.total; mo = S.run;
      extra = [S.noreport && `${S.noreport} 台暫時沒有回報`, S.waiting && `${S.waiting} 台等待開始`, S.standby && `${S.standby} 台待命`];
    } else {   // 這一階段沒有各台的列：沿用快照的台數；快照沒數到的機器（本輪沒有分段）算待命
      const m0 = d.machines_total || 0, R = roster(d).length;
      mo = d.machines || 0; mt = Math.max(m0, R, mo);
      extra = [m0 > mo && `${m0 - mo} 台暫時沒有回報`, mt > Math.max(m0, mo) && `${mt - Math.max(m0, mo)} 台待命`];
    }
    if (mt > 1 && mo >= mt) return { cls: 'live', text: `全數 ${mt} 台 AI Server ${b ? '正常運算中' : '運算進行中'}` };
    if (mt > 1) return { cls: 'live', text: `${mo}／${mt} 台 AI Server 運算中（${extra.filter(Boolean).join('、')}）` };
    return { cls: 'live', text: b ? '正常運算中' : '運算進行中' };
  }


  // 2026-12-02 站主：「我要可以直接用滑鼠點擊 暫停 後就自動繼續運算」「點擊 運算中 後就自動暫停運算」「按下後要顯示幾點幾分後更新」
  //   「當百分比到 95% 後在 進行中 下方新增顯示 已準備其他運算」。
  // 網頁不能直接對 AI Server 講話：管理員按狀態標籤 → 用管理後台的 PAT 把指令寫進 srvctl 分支的 cmd.json →
  //   主控監聽 srvctl 分支（每 10 秒看一次）立刻處理（繼續＝寫 w<k>_ctl＋叫醒那一台；暫停＝寫 w<k>_ctl 讓那一台停手；強制回報＝叫醒那一台；分配任務＝照派工規則切）。
  // 2026-12-03 Eric「主控即時按鈕」：按下後顯示「預計 30 秒內開始」，超過 30 秒改顯示實際已等幾秒；主控處理完（快照的 ctl_ack）顯示幾秒處理完；
  //   動作被平台擋下（快照的 alerts）那一台顯示「主控自動處理中」（12-03 Eric：不要讓我到這一台處理；主控每 5 分鐘自動再叫）。按下後 3 分鐘內每 5 秒用管理員權杖重讀快照，處理結果不用等一般的 1 分鐘更新。
  const CTL_BRANCH = 'srvctl', CTL_FILE = 'cmd.json', CTL_ETA = 30 * 1000, NEXT_PCT = 0.95;
  let CTL = { cmds: {}, reps: {} }, CTL_BUSY = false, CTL_PAT = null, FAST_UNTIL = 0;
  const REP_MIN = 10;   // 站主 2026-12-02 06:11：「改成10分鐘」（原本 5 分鐘；各台正常每 4～5.5 分鐘回報一次，網頁再晚 1～2 分鐘顯示，5 分鐘每一圈都會跳出來）。最後回報超過 10 分鐘才顯示「強制回報」按鈕
  const repOf = n => (CTL.reps || {})[String(n)] || null;
  const ctlOf = n => (CTL.cmds || {})[String(n)] || null;
  const ackOf = (sec, n) => ((((DATA && DATA.ctl_ack) || {})[sec]) || {})[String(n)] || null;
  // 主控處理完這一筆指令的時間（處理的是這一筆或更新的才算）；還沒處理＝NaN
  const ackDone = (sec, n, at) => { const a = ackOf(sec, n); if (!a || !(Date.parse(a.at) >= at)) return NaN; const d = Date.parse(a.done_at || ''); return isFinite(d) ? d : NaN; };
  const alertOf = n => (((DATA && DATA.alerts) || {})[String(n)]) || null;
  const cuSpan = from => `<span class="xp-cu" data-from="${from}">${Math.max(0, Math.round((Date.now() - from) / 1000))}</span>`;
  // 按下後那一行：主控還沒處理 → 30 秒內「預計 30 秒內開始」（隱藏的倒數到 0 時重畫）、之後「已等 N 秒」每秒加一；處理完 → 「主控 X 秒處理完」
  const waitTxt = (at, done) => isFinite(done) ? `主控 ${Math.max(1, Math.round((done - at) / 1000))} 秒處理完`
    : (Date.now() - at <= CTL_ETA ? `預計 30 秒內開始<span class="xp-cd" data-eta="${at + CTL_ETA}" hidden></span>` : `已等 ${cuSpan(at)} 秒`);
  // 2026-12-03 Eric「不要讓我到這一台處理」「請直接先解決」：叫醒被平台擋下時不再請 Eric 處理；主控自己每 5 分鐘再叫一次，直到那一台回報（快照 alerts 的 tries、next_at）
  //   叫了 30 分鐘還是沒回報：主控把它沒算的部分改派給閒置／快做完的台（R9 失聯接手，快照 alerts 的 state＝reassigned、to＝接手的台），運算照常進行
  const alertLine = n => { const a = alertOf(n); if (!a) return ''; const nx = Date.parse(a.next_at || ''), t = Math.max(1, +a.tries || 1);
    if (a.state === 'reassigned') return `<p class="xp-rep-n" style="color:#1a6b3c" title="${esc(a.reason || '')}">${esc(`主控已把這一台沒算的部分改派給${(a.to || []).map(x => `第 ${x} 台`).join('、') || '其他台'}（${hmS(Date.parse(a.at))}），運算照常進行`)}</p>`;
    return `<p class="xp-rep-n" style="color:#8a5a00" title="${esc(a.reason || '')}">${esc(`主控自動處理中：叫醒被平台擋下，${isFinite(nx) && nx > Date.now() ? hmS(nx) + ' ' : ''}自動再叫（已叫 ${t} 次）`)}</p>`; };
  const ctlAdmin = () => { try { const x = JSON.parse(sessionStorage.getItem('bn-session') || 'null'); return x && x.role === 'admin' ? x : null; } catch (e) { return null; } };
  const hmS = ms => { const z = new Date(ms + 8 * 36e5), p = v => String(v).padStart(2, '0'); return p(z.getUTCHours()) + ':' + p(z.getUTCMinutes()); };
  const ctlMerge = j => {   // 遠端＋這台瀏覽器剛按下的（遠端副本可能慢幾分鐘）：每台取比較新的那一筆
    const out = {}, put = (k, c) => { if (c && (c.want === 'run' || c.want === 'pause') && isFinite(Date.parse(c.at)) && (!out[k] || Date.parse(c.at) > Date.parse(out[k].at))) out[k] = c; };
    Object.keys((j && j.cmds) || {}).forEach(k => put(k, j.cmds[k]));
    try { const l = JSON.parse(localStorage.getItem('bn-srvctl') || '{}'); Object.keys(l).forEach(k => put(k, l[k])); } catch (e) {}
    const reps = {}, putR = (k, c) => { if (c && isFinite(Date.parse(c.at)) && (!reps[k] || Date.parse(c.at) > Date.parse(reps[k].at))) reps[k] = c; };
    Object.keys((j && j.reps) || {}).forEach(k => putR(k, j.reps[k]));
    try { const l = JSON.parse(localStorage.getItem('bn-srvrep') || '{}'); Object.keys(l).forEach(k => putR(k, l[k])); } catch (e) {}
    const helps = {}, putH = (k, c) => { if (c && c.target != null && isFinite(Date.parse(c.at)) && (!helps[k] || Date.parse(c.at) > Date.parse(helps[k].at))) helps[k] = c; };
    Object.keys((j && j.helps) || {}).forEach(k => putH(k, j.helps[k]));
    try { const l = JSON.parse(localStorage.getItem('bn-srvhelp') || '{}'); Object.keys(l).forEach(k => putH(k, l[k])); } catch (e) {}
    return { cmds: out, reps, helps };
  };
  async function ctlLoad() {
    if (LOCAL) { CTL = ctlMerge(null); return; }
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${CTL_BRANCH}/${CTL_FILE}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-cache' });
      CTL = ctlMerge(r.ok ? await r.json() : null);
    } catch (e) { CTL = ctlMerge(null); }
  }
  // 2026-12-03 Eric「網頁改成每 30 秒更新一次」：管理員一開頁就載入權杖，之後每次重讀都用它（見 sources）；載入失敗 5 分鐘後再試，訪客不做
  let PAT_TRY = 0;
  async function ctlPat() {
    if (CTL_PAT || LOCAL || Date.now() - PAT_TRY < 5 * 60000) return CTL_PAT;
    const sess = ctlAdmin(); if (!sess) return null;
    PAT_TRY = Date.now();
    try {
      if (!window.BN || !BN.auth) await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'assets/auth.js?v=1d55b9b951'; sc.onload = ok; sc.onerror = no; document.body.appendChild(sc); });
      if (BN.auth && BN.auth.loadPAT) CTL_PAT = (await BN.auth.loadPAT(sess)) || null;
    } catch (e) { /* 讀不到權杖：照訪客的方式讀 */ }
    return CTL_PAT;
  }
  async function ctlSend(n, want, target) {
    const sess = ctlAdmin(); if (!sess) throw new Error('只有管理員登入後可以操作');
    if (!window.BN || !BN.auth) await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'assets/auth.js?v=1d55b9b951'; sc.onload = ok; sc.onerror = () => no(new Error('登入模組載入失敗，請重新整理再試')); document.body.appendChild(sc); });   // 這一頁平常不載入登入模組，按下時才載
    if (!BN.auth || !BN.auth.loadPAT) throw new Error('登入模組載入失敗，請重新整理再試');
    const pat = await BN.auth.loadPAT(sess); if (!pat) throw new Error('管理後台還沒設定寫入權杖（PAT）');
    const url = `https://api.github.com/repos/${REPO}/contents/${CTL_FILE}`, H = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat, 'Content-Type': 'application/json' };
    const cmd = { want, at: new Date().toISOString(), by: sess.user || 'admin' };
    if (want === 'help') { cmd.target = +target; if (!(cmd.target >= 1) || String(cmd.target) === String(n)) throw new Error('請選另一台正在運算的 server'); }
    for (let i = 0; i < 3; i++) {
      const g = await fetch(url + '?ref=' + CTL_BRANCH + '&t=' + Date.now(), { headers: H, cache: 'no-store' });
      if (!g.ok) throw new Error('讀不到指令檔（' + g.status + '）');
      const cur = await g.json(); let j = {};
      try { j = JSON.parse(decodeURIComponent(escape(atob(String(cur.content || '').replace(/\s/g, ''))))); } catch (e) {}
      j.v = 1; j.cmds = j.cmds || {}; j.reps = j.reps || {};
      if (want === 'report') j.reps[String(n)] = { at: cmd.at, by: cmd.by };
      else if (want === 'help') { j.helps = j.helps || {}; j.helps[String(n)] = { target: cmd.target, at: cmd.at, by: cmd.by }; }
      else j.cmds[String(n)] = cmd;
      j.updated = cmd.at;
      const what = want === 'run' ? '繼續運算' : want === 'report' ? '強制回報' : want === 'help' ? `接手第 ${cmd.target} 台的尾段` : '暫停';
      const r = await fetch(url, { method: 'PUT', headers: H, body: JSON.stringify({ message: `srvctl: 第 ${n} 台 → ${what}`, branch: CTL_BRANCH, sha: cur.sha, content: btoa(unescape(encodeURIComponent(JSON.stringify(j, null, 1)))) }) });
      if (r.ok) { try { const key = want === 'report' ? 'bn-srvrep' : want === 'help' ? 'bn-srvhelp' : 'bn-srvctl', l = JSON.parse(localStorage.getItem(key) || '{}'); l[String(n)] = want === 'help' ? { target: cmd.target, at: cmd.at, by: cmd.by } : cmd; localStorage.setItem(key, JSON.stringify(l)); } catch (e) {} CTL = ctlMerge(j); CTL_PAT = pat; FAST_UNTIL = Date.now() + 180 * 1000; return cmd; }
      if (r.status !== 409 && r.status !== 422) throw new Error('指令寫入失敗（' + r.status + '）');
    }
    throw new Error('指令寫入失敗（同時有人在寫，請再按一次）');
  }
  // 2026-12-02 站主：「已準備其他運算 要改成 即將輔助第??台運算」。那一台正在算的那一段進度 ≥95% 時：
  //   已經排好下一段（等待中的列寫著「接手第 N 台…」）→ 第 N 台；還沒排 → 依派工規則推估＝其他台之中剩下最多沒算的那一台；都沒有 → 0（顯示「已準備其他運算」）
  function helpOf(n) {
    const st = ((DATA && DATA.stages) || []).filter(s => s && s.machine != null), mine = st.filter(s => String(s.machine) === String(n));
    const run = mine.find(s => s.status === '進行中'); if (!run) return null;
    const re = /接手第\s*(\d+)\s*台/, w = mine.find(s => s !== run && s.status === '等待中' && re.test(String(s.name || '')));
    if (w) {   // 先用範圍判斷（等待中那一段緊接在誰正在算的那一段後面，就是輔助誰；說明文字寫的台號可能是舊的），判斷不出來才用說明文字
      let cur = w;
      for (let i = 0; i < 12 && cur; i++) {
        const g = rangeOf(cur), prev = g && st.find(x => x !== cur && String(x.machine) !== String(n) && (rangeOf(x) || [])[1] + 1 === g[0]);
        if (prev && prev.status === '進行中') return +prev.machine;
        cur = prev || (g && st.find(x => x !== cur && String(x.machine) === String(n) && x.status === '等待中' && (rangeOf(x) || [])[1] + 1 === g[0])) || null;
        if (!prev && !cur) break;
      }
      return +re.exec(String(w.name))[1];
    }
    let best = 0, left = 0;
    st.forEach(s => { if (String(s.machine) === String(n) || s.status !== '進行中' || !isNum(s.total) || !isNum(s.done) || s.pct >= NEXT_PCT) return; if (s.total - s.done > left) { left = s.total - s.done; best = +s.machine; } });
    return best;
  }
  // 狀態標籤下面那一行：已送出的指令（幾點幾分後更新）、已手動暫停、進度 ≥95% 的「已準備其他運算」
  function ctlNote(n, status, pctV, upd) {
    const c = ctlOf(n), out = [];
    if (c) {
      const at = Date.parse(c.at), seen = isFinite(repMs(upd)) && repMs(upd) > at + 60000, done = ackDone('cmds', n, at);
      // 2026-12-02 06:45：「繼續」的說明只在送出後 15 分鐘內顯示（之後那台早已處理過；做完的台不該一直掛著「等待該台回報」）
      if (c.want === 'run' && status !== '進行中' && status !== '完成' && Date.now() - at < 15 * 60000)
        out.push('已送出繼續・' + waitTxt(at, done) + (isFinite(done) ? `・等該台回報（已等 ${cuSpan(at)} 秒）` : ''));
      // 暫停：主控處理完後，該台還在回報或送出不到 5 分鐘＝還沒停（各台讀自己的 w<k>_ctl 才停）；之後沒再回報＝已停
      if (c.want === 'pause') out.push(!isFinite(done) ? '已送出暫停・' + waitTxt(at, done)
        : (seen || Date.now() - at < 5 * 60000) ? `已送出暫停・${waitTxt(at, done)}・等該台停止（已等 ${cuSpan(at)} 秒）` : esc(`已手動暫停（${hmS(at)}）`));
    }
    if (status === '進行中' && isNum(pctV) && pctV > NEXT_PCT) { const h = helpOf(n);   // 站主：只有畫面上的進度大於 95% 才顯示
       if (h != null) out.push(esc(h ? `即將輔助第 ${h} 台運算` : '已準備其他運算')); }
    return out.map(t => `<span class="xp-ctl-n">${t}</span>`).join('');   // 每一段在上面組字時已處理過（只有固定字、數字與 esc 過的字）
  }
  function ctlWire(host) {
    if (host.dataset.ctl) return; host.dataset.ctl = '1';
    host.addEventListener('click', async ev => {
      const o = ev.target.closest && ev.target.closest('button.xp-hp-o, button.xp-hp-x');
      if (o) { const n = +o.dataset.n; HP_OPEN = o.classList.contains('xp-hp-o') && HP_OPEN !== n ? n : null; if (DATA) { lastKey = ''; render(); } return; }
      const b = ev.target.closest && ev.target.closest('button.xp-ctl'); if (!b || CTL_BUSY || b.disabled) return;
      const n = b.dataset.n, want = b.dataset.want, target = b.dataset.target; CTL_BUSY = true; b.disabled = true; b.textContent = '送出中…';
      try { await ctlSend(n, want, target); if (want === 'help') HP_OPEN = null; } catch (e) { alert('第 ' + n + ' 台：' + (e && e.message || e)); }
      CTL_BUSY = false; if (DATA) { liveFix(DATA); lastKey = ''; render(); }
    });
  }

  // 2026-12-02：各台列的「最後回報」在瀏覽器端判斷——現在時間減該台 updated_at 超過 10 分鐘 → 暫停（發布停了也會變黃）
  const agoTxt = t => { const m = Math.max(0, Math.round((Date.now() - repMs(t)) / 60000)); return m < 1 ? '不到 1 分鐘前' : m + ' 分鐘前'; };
  function liveFix(d) {
    let ch = false;
    ((d && d.stages) || []).forEach(s => {
      if (!s || !s.updated_at || s.machine == null) return;
      if (!s.reported_at) s.reported_at = s.updated_at;
      if (s._st0 === undefined) s._st0 = s.status;
      const ns = (s._st0 === '進行中' && s.paused === true) ? '暫停' : s._st0;   // 2026-12-02：暫停只看發布端寫的 paused（發布當下重讀看板、超過 15 分鐘沒回報才為 true），前端不再用瀏覽器時間猜
      const c = ctlOf(s.machine), ns2 = (c && c.want === 'pause' && (ns === '進行中' || ns === '暫停')) ? '暫停' : ns;
      if (ns2 !== s.status) { s.status = ns2; ch = true; }
    });
    return ch;
  }
  function renderStatus() {
    const d = DATA; if (!d) return;
    if (liveFix(d)) { render(); return; }
    const st = statusInfo(d), age = Math.max(0, Math.round(ageMin(d.updated_at)));
    $('xp-status').className = 'xp-status ' + st.cls;
    const gen = d.generated_at ? Math.round((Date.now() - Date.parse(d.generated_at)) / 60000) : 0;
    const lag = Math.max(gen, d.board_read_lag_min || 0);
    const gap = lag > 3 ? `<span class="xp-meta" style="background:#eee;color:#555;padding:2px 8px;border-radius:3px">資料同步延遲 ${Math.round(lag)} 分鐘（各台仍在算，只是這頁數字還沒更新）</span>` : '';
    $('xp-status').innerHTML = `<span class="xp-dot" aria-hidden="true"></span><b>${esc(st.text)}</b>` + gap +
      `<span class="xp-meta">${!d.machines_total && d.machines > 1 ? d.machines + ' 台 AI Server 同時運算・' : ''}最後更新 ${tpe(d.updated_at)}（台北時間）・${age < 1 ? '不到 1 分鐘前' : age + ' 分鐘前'}・本頁每 30 秒自動更新</span>`;
  }

  // a long plain number stays on one line and shrinks only when its tile is too narrow (cqi = 1% of the tile's inner
  // width; 0.567 em per digit, 0.332 em per comma, measured on the page's serif figures) -- 2026-11-07
  const fitStyle = v => { const t = String(v), em = 0.567 * (t.match(/\d/g) || []).length + 0.332 * (t.match(/[,.]/g) || []).length + 0.05;
    return ` style="font-size:min(26px, calc(98cqi / ${em.toFixed(3)}))"`; };
  function tile(k, v, s, cls) { return `<div class="tile"><div class="k">${k}</div><div class="v${cls ? ' ' + cls : ''}"${cls === 'fit' ? fitStyle(v) : ''}>${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`; }

  // 2026-11-18 15:50 user: 「列表沒有 50% 以上的」——頂部的最佳值來自新一輪搜尋（top），那一輪的候選還沒進入 5 關驗證，所以不在 cands。
  // 把「比 cands 裡最新一輪還新、且年化高於目標」的 top 列成「待驗證」列，數字只用已公開的年化與來源階段。
  const roundOf = t => { const m = /第\s*(\d+)\s*輪/.exec(String(t || '')); return m ? +m[1] : null; };
  // 2026-12-04 Eric：第 18 輪起改成「1990～2019 訓練、2020 起測試」。快照 bar.basis：'full'（09:43 過關線 v2：1990 年起全期高於現行最佳模型、
  // 2020 年起測試集不輸 2 倍長抱）或 'test'（v1：測試集高於現行最佳模型）。搜尋中的數字（第 17 輪以前的 2000～2026 全期、第 18 輪起的訓練集）
  // 不能拿來和這個目標比 → 這時不列「待驗證」、不算差距。
  const testBar = d => !!(d && d.bar && (d.bar.basis === 'test' || d.bar.basis === 'full'));
  function pendingTop(d) {
    if (testBar(d)) return [];
    const C = Array.isArray(d.cands) ? d.cands : [], T = Array.isArray(d.top) ? d.top : [];
    const maxR = C.reduce((a, c) => { const m = /^R(\d+)/.exec(String(c.id || '')); return m ? Math.max(a, +m[1]) : a; }, 0);
    return T.filter(t => t && t.best != null && d.target != null && t.best > d.target && roundOf(t.stage) != null && roundOf(t.stage) > maxR)
      .map((t, i) => ({ round: roundOf(t.stage), rank: i + 1, best: t.best, stage: t.stage }));
  }

  function render() {
    const d = DATA; if (!d) return;
    renderStatus();
    const key = (d.generated_at || d.updated_at) + '|' + d.status + '|' + d.tested;   // 2026-12-02：含秒的產生時間（各台數字可能在同一分鐘內更新）
    if (key === lastKey) return;          // same snapshot: only the relative time above needs refreshing
    lastKey = key;
    // 2026-11-21：差距一律由目標與最佳值現算（門檻改過時不依賴快照裡舊的 gap_pp）
    const gap = testBar(d) ? null : d.best != null && d.target != null ? (d.target - d.best) * 100 : (d.gap_pp == null ? null : d.gap_pp);
    const tb = testBar(d) ? d.bar : null;
    $('xp-kv').innerHTML = [
      tile('本階段進度', pct(d.stage_pct, 1), d.stage ? esc(d.stage) : '—'),
      tile('累計已回測組數', full(d.tested), `涵蓋 ${full(d.types_tested)} 種方法組合`, 'fit'),
      // 2026-11-18 15:50 user: 「還差 -4.50」看不懂 → 超過目標時改寫「已高出」；最佳值來自還沒驗證的新一輪搜尋時一併註明
      tb ? tile('第 18 輪起的目標', (tb.basis === 'full' ? '全期 > ' : '測試集 > ') + pct(tb.cagr),
        (tb.basis === 'full' ? `1990 年起全期年化需高於現行最佳模型同區間，2020 年起的測試集不輸 2 倍長抱（${pct(tb.test_floor)}），且參數 ±10% 穩定` : '2020 年起的年化需高於現行最佳模型同區間，且穩定') +
        '・' + (tb.tested_n ? `已驗收 ${nf.format(tb.tested_n)} 個，最高 ${pct(tb.tested_best)}` : '尚無候選完成驗收') +
        (d.best != null ? `・第 17 輪以前最佳 ${pct(d.best)}（2000～2026，不能直接比）` : ''))
      : tile('目前最佳候選年化報酬', pct(d.best), `目標 ${pct(d.target)}${d.mdd_target != null ? `（最大回撤需小於 ${pct(-d.mdd_target)}）` : ''}${gap == null ? '' : gap > 0 ? `，還差 ${gap.toFixed(2)} 個百分點` : `，已高出 ${(-gap).toFixed(2)} 個百分點`}${pendingTop(d).length && pendingTop(d)[0].best >= d.best - 1e-12 ? `（第 ${pendingTop(d)[0].round} 輪搜尋中的數字，尚待驗證）` : ''}`),
      // 2026-11-13: pass count as a 5-tuple, one figure per gate in the order of the list at the foot of the page
      // (cumulative: the k-th figure = candidates that passed gates 1..k, so the last one = passed everything)
      // 2026-11-21：數字變長會撐破格子 → 字不縮小，只在五個數字之間換行（不會從數字中間斷開）
      d.gates_unknown ? tile('過關數（第 1 → 5 關）', '—', '門檻剛提高，等待 AI Server 用新門檻重新計算')
      : Array.isArray(d.gates) && d.gates.length === 5
        ? tile('過關數（第 1 → 5 關）', '(' + d.gates.map(g => nf.format(g || 0)).join(',<wbr>') + ')', '依序為報酬、回撤、各時間窗、不使用未來資訊、參數穩健；每一格是連續通過到該關的候選數，最後一格才是全部通過', 'gates')
        : tile('通過全部門檻', nf.format(d.passed || 0) + ' 組', '需同時通過報酬、回撤、穩健性與時間窗檢驗'),
      // tokens used by the AI session that runs the search on machine 1 (user request 2026-11-07), plain numbers
      d.tokens && d.tokens.total != null ? `<div class="tile xp-tok"><div class="k">AI 已使用 token 數量（所有 AI Server 合計）</div>` +
        `<div class="v">${full(d.tokens.total)}</div></div>` : '',          // total only (user 12:30: no per-machine figures)
    ].join('');
    // 2026-12-02 站主「最新策略探索進度的所有區塊都改成可以收合」：收合時摘要列照樣看得到重點
    if ($('xp-kv-count')) $('xp-kv-count').textContent = tb ? `（本階段 ${pct(d.stage_pct, 1)}・第 18 輪起目標：${tb.basis === 'full' ? '全期' : '測試集'} > ${pct(tb.cagr)}）` : `（本階段 ${pct(d.stage_pct, 1)}・最佳候選年化 ${pct(d.best)}）`;
    // progress bar of the active stage
    const p = d.stage_pct || 0;
    $('xp-stage').textContent = d.stage || '—';
    $('xp-pct').textContent = pct(d.stage_pct, 1);
    $('xp-fill').style.width = Math.min(100, Math.max(0, p * 100)).toFixed(2) + '%';
    $('xp-track').setAttribute('aria-valuenow', (p * 100).toFixed(1));
    const eta = d.eta_min != null && d.status === 'running' ? `；以目前速度，本階段約還需 ${(d.eta_min / 60).toFixed(1)} 小時運算` : '';
    $('xp-sub').textContent = d.stage_types_done != null ? `已完成 ${full(d.stage_types_done)}／${full(d.stage_types_total)} 種方法組合${eta}` : '';
    // charts
    const H = d.history || [];
    const x = H.map(h => h[0]);
    // X 軸依實際時間（2026-11-11：運算暫停 57 小時後恢復，一點一格的軸把 11/09、11/11 擠在一起）
    const xPos = H.map(h => Date.parse(h[0]));
    const xTicksAt = timeTicks(xPos[0], xPos[xPos.length - 1]);
    const bands = [];          // 超過 2 小時沒有進度回報的區段（暫停或關機）標成灰色
    for (let i = 1; i < H.length; i++) if (xPos[i] - xPos[i - 1] > GAP_MS) bands.push({ from: i - 1, to: i, color: 'rgba(128,128,128,.14)' });
    const gapNote = bands.length ? '灰色區塊＝超過 2 小時沒有進度回報（運算暫停或機器關閉）' : '';
    const xLabel = s => tpe(s);
    $('c-best').innerHTML = ''; $('c-tested').innerHTML = '';
    if (H.length > 1 && window.BN && BN.charts) {
      BN.charts.line($('c-best'), {
        title: '目前最佳候選的年化報酬率', sub: (tb ? '第 17 輪以前的 2000～2026 數字；第 18 輪起改用 1990 年起的資料驗收，目標不畫在這張圖上' : '每次發現更好的組合就上升；虛線為新策略必須超過的門檻') + (gapNote ? '；' + gapNote : ''), x, xPos, xTicksAt, bands, xLabel, height: 300,
        yfmt: v => v.toFixed(1) + '%', tipfmt: v => v.toFixed(2) + '%',
        series: [
          { name: '目前最佳候選', short: '最佳候選', values: H.map(h => h[2] == null ? null : h[2] * 100), color: 'var(--s-fund)', width: 2.5 },
          tb ? (tb.old_cagr != null ? { name: '第 17 輪以前的門檻（全期年化）', short: '舊門檻', values: H.map(() => tb.old_cagr * 100), color: 'var(--bad)', dash: '6 4' } : null)
            : { name: '過關門檻（年化報酬率）', short: '門檻', values: H.map(() => d.target * 100), color: 'var(--bad)', dash: '6 4' },
          { name: '現行最佳模型' + (d.base_name ? '（' + d.base_name + '）' : ''), short: '現行', values: H.map(() => d.base * 100), color: 'var(--s-shv)', dash: '2 4', skip: d.base == null },
        ].filter(x => x && !x.skip),
      });
      BN.charts.line($('c-tested'), {   // plain numbers on the axis and in the tooltip (user request 2026-11-07)
        title: '累計已回測的參數組數', sub: gapNote || null, x, xPos, xTicksAt, bands, xLabel, height: 240, zero: true, padL: 124,
        yfmt: v => nf.format(Math.round(v)), tipfmt: v => nf.format(Math.round(v)),
        series: [{ name: '累計已回測', values: H.map(h => h[1]), color: 'var(--s-qld)', fill: true }],
      });
    }
    // stage table (without the rows listed in HIDE_STAGES; the count on the summary line below uses the same list)
    const ST = shownStages(d);
    renderSrv(d, ST); fold('xp-srv-box');   // 2026-12-02 Server Status：和下面這張表用同一份列
    if ($('xp-stages')) ctlWire($('xp-stages'));   // 2026-12-03：階段表的「等待中」也是按鈕
    const badge = s => `<span class="badge xp-${s === '完成' ? 'done' : s === '進行中' ? 'run' : s === '暫停' ? 'pause' : 'wait'}">${esc(s)}</span>`;
    $('xp-stages').innerHTML = '<thead><tr><th class="l">階段</th><th class="l">狀態</th><th>進度</th><th>已回測組數</th><th>階段最佳年化</th></tr></thead><tbody>' +
      ST.map(s => `<tr><td class="l">${esc(s.name)}</td><td class="l">${s.machine != null && s.status === '等待中' && ctlAdmin() ? waitBtn(s.machine) : badge(s.status)}${s.machine != null ? ctlNote(s.machine, s.status, s.pct, s.updated_at) : ''}${s.reported_at && hm(s.reported_at) ? `<span class="xp-rep">最後回報 ${esc(hm(s.reported_at))}（${agoTxt(s.reported_at)}）</span>` : ''}</td><td>${pct(s.pct, 1)}<div class="xp-mini"><i style="width:${Math.min(100, (s.pct || 0) * 100).toFixed(1)}%"></i></div></td><td>${full(s.tested)}</td><td>${s.best == null ? '—' : pct(s.best)}</td></tr>`).join('') + '</tbody>';
    // candidates that passed gate 1 (return above the bar): result of each of the 5 gates and why a gate failed.
    // Only gate results and their figures are published; methods, parameters and rules stay private. -- 2026-11-13
    const C = Array.isArray(d.cands) ? d.cands : [];
    const GW = { pass: ['done', '通過'], fail: ['bad', '未通過'], pending: ['run', '驗證中'], skip: ['wait', '未驗'] };
    const gb = g => { const w = GW[g] || ['wait', '—']; return `<span class="badge xp-${w[0]}">${w[1]}</span>`; };
    // 2026-11-15 20:57 user: the stage table can be collapsed too (same way as the candidate section below); the summary line keeps
    // a count per status so the gist stays visible while collapsed
    if ($('xp-stages-count')) {
      const n = {}; ST.forEach(s => { n[s.status] = (n[s.status] || 0) + 1; });
      const order = ['完成', '進行中', '暫停', '等待中'], keys = order.filter(k => n[k]).concat(Object.keys(n).filter(k => !order.includes(k)));
      $('xp-stages-count').textContent = keys.map(k => k + ' ' + n[k]).join('・') + (shownStages.hidden ? `（較早完成的 ${shownStages.hidden} 列已隱藏）` : '');
    }
    fold('xp-stages-box');
    // 2026-11-14 01:43 user: the whole section and every candidate's note can be collapsed; remember the choice
    if (fold('xp-cands-box')) {
      const all = v => { NOTE_OPEN.clear(); if (v) document.querySelectorAll('#xp-cands button.xp-note-btn').forEach(b => NOTE_OPEN.add(b.dataset.id)); syncNotes(); };
      $('xp-cand-all-open').addEventListener('click', () => all(true));
      $('xp-cand-all-close').addEventListener('click', () => all(false));
    }
    if ($('xp-cands')) {
      // 2026-11-18 15:51 user: 各候選的詳細說明移到表格最右欄——按「看說明」就在該列正下方展開（原因＋各關數字），不再另列在表格下方
      const P = pendingTop(d), st = d.status === 'paused' ? '目前暫停中' : d.status === 'running' ? '運算中' : '';
      const rows = P.map(p => ({ id: 'R' + p.round + ' 搜尋第 ' + p.rank + ' 高', cagr: p.best, g: ['pass', 'skip', 'skip', 'skip', 'skip'], verdict: '待驗證（第 ' + p.round + ' 輪）', pending: true,
        reason: '這是第 ' + p.round + ' 輪搜尋目前找到的第 ' + p.rank + ' 高年化報酬，來源：' + p.stage + '。還沒進入第 2～5 關驗證；第 ' + p.round + ' 輪搜尋進度 ' + pct(d.stage_pct, 1) + (st ? '，' + st : '') + '。',
        nums: ['搜尋階段年化 ' + pct(p.best) + '（要 > ' + pct(d.target) + '）'] })).concat(C);
      $('xp-cands-none').hidden = rows.length > 0;
      // 2026-11-20: 搜尋階段通過 5 關的組數很多時，表格只列其中最好的幾組；這行說明還有幾組沒列出（數字由搜尋機器算好送來）
      if ($('xp-cands-more')) { $('xp-cands-more').hidden = !d.cands_note; $('xp-cands-more').textContent = d.cands_note || ''; }
      $('xp-cands').innerHTML = !rows.length ? '' : '<thead><tr><th class="l">編號</th><th>年化報酬率</th><th>1 報酬</th><th>2 回撤</th><th>3 時間窗</th><th>4 未來資訊</th><th>5 穩健</th><th class="l">結論</th><th class="l">說明</th></tr></thead><tbody>' +
        rows.map(c => `<tr${c.pending ? ' class="xp-pend"' : ''}><td class="l">${esc(c.id)}</td><td>${pct(c.cagr)}</td>${[0, 1, 2, 3, 4].map(k => `<td>${gb((c.g || [])[k])}</td>`).join('')}<td class="l">${esc(c.verdict)}</td>` +
          `<td class="l"><button type="button" class="xp-note-btn" data-id="${esc(c.id)}" aria-expanded="false">看說明</button></td></tr>` +
          `<tr class="xp-note-row" data-id="${esc(c.id)}" hidden><td colspan="9"><div class="ans"><p><b>原因：</b>${esc(c.reason).replace(/\n/g, '<br>')}</p><ol>${(c.nums || []).map(n => `<li>${esc(n)}</li>`).join('')}</ol></div></td></tr>`).join('') + '</tbody>';
      $('xp-cands').querySelectorAll('button.xp-note-btn').forEach(b => b.addEventListener('click', () => { const id = b.dataset.id; NOTE_OPEN.has(id) ? NOTE_OPEN.delete(id) : NOTE_OPEN.add(id); syncNotes(); }));
      syncNotes();
    }
    // 2026-11-18 08:43 user: this section used to list the 10 best returns (screenshot of 「目前前 10 名候選」);
    // now it lists the strategies that passed all 5 gates, each with a one-sentence plain explanation.
    // Only published gate figures are used (the same text already shown in the candidate notes above); methods, parameters
    // and rules stay private. Figures are read from each candidate's gate notes; a figure that cannot be read is left out.
    const num = (t, re) => { const m = re.exec(String(t || '')); return m ? parseFloat(m[1].replace(/[−–]/g, '-')) : null; };
    const P = C.filter(c => Array.isArray(c.g) && c.g.length === 5 && c.g.every(x => x === 'pass')).sort((a, b) => (b.cagr || 0) - (a.cagr || 0));
    const p2 = v => v == null ? '—' : v.toFixed(2) + '%';
    const say = c => {   // one short sentence; figures already in the columns are not repeated
      const n = c.nums || [], out = [];
      const mdd = num(n[1], /回撤\s*([−–-]?\d+(?:\.\d+)?)%/);
      if (c.cagr != null && d.base != null) out.push(`比現行最佳模型每年多賺 ${((c.cagr - d.base) * 100).toFixed(2)} 點` +
        (mdd != null && d.base_mdd != null ? `、最慘時少跌 ${(mdd - d.base_mdd * 100).toFixed(2)} 點` : ''));
      const W = [...String(n[2] || '').matchAll(/(全期|近\d+年)\s*([\d.]+)%（QQQ\s*([\d.]+)%）/g)].map(m => +m[2] - +m[3]);
      if (W.length) out.push(`${W.length} 個時間窗都贏 QQQ（最少多 ${Math.min(...W).toFixed(2)} 點）`);
      const lo = num(n[4], /最差\s*5%\s*([\d.]+)%/);
      if (lo != null) out.push(`參數微調後最差也有 ${lo.toFixed(2)}%`);
      return out.length ? out.join('；') + '。' : '';
    };
    const when = t => { const m = /^\d{4}-(\d{2})-(\d{2})\s+(\d{2}:\d{2})/.exec(String(t || '')); return m ? `${+m[1]}/${+m[2]} ${m[3]}` : (t || '—'); };
    $('xp-top-none').hidden = P.length > 0;
    if ($('xp-top-count')) $('xp-top-count').textContent = `（目前 ${nf.format(P.length)} 組）`;
    $('xp-top').innerHTML = !P.length ? '' : '<thead><tr><th class="l">編號</th><th>年化報酬率</th><th>日線最大回撤</th><th>微調後中位數</th><th class="l">發現</th><th class="l">簡單說明</th></tr></thead><tbody>' +
      P.map(c => { const n = c.nums || [], mdd = num(n[1], /回撤\s*([−–-]?\d+(?:\.\d+)?)%/), med = num(n[4], /中位數\s*([\d.]+)%/);
        return `<tr><td class="l"><b>${esc(c.id)}</b></td><td>${pct(c.cagr)}</td><td>${p2(mdd)}</td><td>${p2(med)}</td><td class="l">${esc(when(c.found_at))}</td><td class="l xp-say">${esc(say(c))}</td></tr>`; }).join('') + '</tbody>';
  }

  // Collapsible section that remembers the reader's choice (localStorage key = element id). Returns true the first time it wires a box.
  const NOTE_OPEN = new Set();   // 展開中的候選說明（每分鐘重畫時保留）
  function syncNotes() {
    document.querySelectorAll('#xp-cands tr.xp-note-row').forEach(r => { r.hidden = !NOTE_OPEN.has(r.dataset.id); });
    document.querySelectorAll('#xp-cands button.xp-note-btn').forEach(b => { const o = NOTE_OPEN.has(b.dataset.id); b.setAttribute('aria-expanded', o); b.textContent = o ? '收合說明' : '看說明'; });
  }
  function fold(id) {
    const box = $(id); if (!box || box.dataset.wired) return false;
    box.dataset.wired = '1';
    try { if (localStorage.getItem(id) === 'closed') box.open = false; } catch (e) {}
    box.addEventListener('toggle', () => { try { localStorage.setItem(id, box.open ? 'open' : 'closed'); } catch (e) {} });
    return true;
  }

  let LOADING = false;
  async function tick() {
    if (LOADING) return;   // 上一次還沒讀完（網路慢）就不重疊
    LOADING = true;
    try {
      await ctlPat(); const d = await load(); await ctlLoad();
      LAST_READ = Date.now();
      const ts = x => Date.parse(x.generated_at || x.updated_at);
      if (d && DATA && ts(d) < ts(DATA)) { $('xp-err').hidden = true; }   // 這次只讀到比畫面上還舊的副本（例如 raw 的快取）：維持畫面上的數字，不倒退
      else if (d) { DATA = applyBase(applyBar(applyMono(d))); liveFix(DATA); render(); $('xp-err').hidden = true; }
      else if (!DATA) { $('xp-err').hidden = false; }
      if (DATA && liveFix(DATA)) { lastKey = ''; render(); }
      srvMeta();
    } finally { LOADING = false; }
  }
  window.BN = window.BN || {}; BN.explore = { rl: RL, apiOk };   // 測試用（讀取額度的調節）

  function start() {
    // 2026-12-02 站主：「幫我把 最新策略探索進度 的所有區塊都改成可以收合」。每個區塊一個 <details class="xp-box">，收合狀態記在這台瀏覽器。
    // 初步達標候選那一塊（xp-cands-box）在 render() 第一次畫的時候才接（同時接「全部展開說明」按鈕），這裡不先接。
    ['xp-kv-box', 'xp-srv-box', 'xp-trend-box', 'xp-stages-box', 'xp-top-box', 'xp-bar-box'].forEach(fold);
    const all = v => document.querySelectorAll('details.xp-box').forEach(b => { b.open = v; });
    if ($('xp-all-close')) $('xp-all-close').addEventListener('click', () => all(false));
    if ($('xp-all-open')) $('xp-all-open').addEventListener('click', () => all(true));
    // 走勢圖在收合時畫的話，文字寬度量不到（用估計值）：展開時重畫一次
    if ($('xp-trend-box')) $('xp-trend-box').addEventListener('toggle', () => { if ($('xp-trend-box').open && DATA) { lastKey = ''; render(); } });
    tick();
    setInterval(() => { if (!document.hidden) tick(); }, POLL_MS);
    setInterval(renderStatus, 15 * 1000);
    setInterval(cdTick, 1000);
    setInterval(() => { if (!document.hidden && CTL_PAT && Date.now() < FAST_UNTIL) tick(); }, 5000);   // 按下按鈕後的快速重讀（見 CTL_ETA 上方說明）
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
