/* 最新策略探索進度：讀取最新的探索進度快照並每 2 分鐘重繪（純前端，無伺服器）。
   資料來源依序：live 分支的 explore-live.json（raw → GitHub API）→ 本站部署的 data/explore-live.json。 */
(function () {
  'use strict';
  const REPO = 'WUYANLIN8866/BNASDAQ', BRANCH = 'live', FILE = 'explore-live.json';
  const LOCAL = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname);
  const POLL_MS = 120 * 1000, STALE_MIN = 10;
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

  // GitHub API first (fresh within ~1 minute; the browser revalidates with ETag, and unchanged 304 replies do not
  // use up the 60-per-hour anonymous quota), then raw.githubusercontent.com (CDN copy, up to 5 minutes old),
  // then the copy deployed with the site.
  function sources() {
    const local = { url: 'data/' + FILE + '?t=' + Date.now(), cache: 'no-store' };
    if (LOCAL) return [local];
    return [
      { url: `https://api.github.com/repos/${REPO}/contents/${FILE}?ref=${BRANCH}`, headers: { Accept: 'application/vnd.github.raw+json' } },
      { url: `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${FILE}` },
      local,
    ];
  }

  async function load() {
    let best = null;
    for (const s of sources()) {
      try {
        const r = await fetch(s.url, { cache: s.cache || 'no-cache', headers: s.headers || {} });
        if (!r.ok) continue;
        const d = await r.json();
        if (d && d.v === 1 && d.updated_at && (!best || Date.parse(d.updated_at) > Date.parse(best.updated_at))) best = d;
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
    if (age > STALE_MIN) return { cls: 'stale', text: '暫時未收到新進度' };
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

  function renderStatus() {
    const d = DATA; if (!d) return;
    const st = statusInfo(d), age = Math.max(0, Math.round(ageMin(d.updated_at)));
    $('xp-status').className = 'xp-status ' + st.cls;
    $('xp-status').innerHTML = `<span class="xp-dot" aria-hidden="true"></span><b>${esc(st.text)}</b>` +
      `<span class="xp-meta">${!d.machines_total && d.machines > 1 ? d.machines + ' 台 AI Server 同時運算・' : ''}最後更新 ${tpe(d.updated_at)}（台北時間）・${age < 1 ? '不到 1 分鐘前' : age + ' 分鐘前'}・本頁每 2 分鐘自動更新</span>`;
  }

  // a long plain number stays on one line and shrinks only when its tile is too narrow (cqi = 1% of the tile's inner
  // width; 0.567 em per digit, 0.332 em per comma, measured on the page's serif figures) -- 2026-11-07
  const fitStyle = v => { const t = String(v), em = 0.567 * (t.match(/\d/g) || []).length + 0.332 * (t.match(/[,.]/g) || []).length + 0.05;
    return ` style="font-size:min(26px, calc(98cqi / ${em.toFixed(3)}))"`; };
  function tile(k, v, s, cls) { return `<div class="tile"><div class="k">${k}</div><div class="v${cls ? ' ' + cls : ''}"${cls === 'fit' ? fitStyle(v) : ''}>${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`; }

  // 2026-11-18 15:50 user: 「列表沒有 50% 以上的」——頂部的最佳值來自新一輪搜尋（top），那一輪的候選還沒進入 5 關驗證，所以不在 cands。
  // 把「比 cands 裡最新一輪還新、且年化高於目標」的 top 列成「待驗證」列，數字只用已公開的年化與來源階段。
  const roundOf = t => { const m = /第\s*(\d+)\s*輪/.exec(String(t || '')); return m ? +m[1] : null; };
  function pendingTop(d) {
    const C = Array.isArray(d.cands) ? d.cands : [], T = Array.isArray(d.top) ? d.top : [];
    const maxR = C.reduce((a, c) => { const m = /^R(\d+)/.exec(String(c.id || '')); return m ? Math.max(a, +m[1]) : a; }, 0);
    return T.filter(t => t && t.best != null && d.target != null && t.best > d.target && roundOf(t.stage) != null && roundOf(t.stage) > maxR)
      .map((t, i) => ({ round: roundOf(t.stage), rank: i + 1, best: t.best, stage: t.stage }));
  }

  function render() {
    const d = DATA; if (!d) return;
    renderStatus();
    const key = d.updated_at + '|' + d.status + '|' + d.tested;
    if (key === lastKey) return;          // same snapshot: only the relative time above needs refreshing
    lastKey = key;
    // 2026-11-21：差距一律由目標與最佳值現算（門檻改過時不依賴快照裡舊的 gap_pp）
    const gap = d.best != null && d.target != null ? (d.target - d.best) * 100 : (d.gap_pp == null ? null : d.gap_pp);
    $('xp-kv').innerHTML = [
      tile('本階段進度', pct(d.stage_pct, 1), d.stage ? esc(d.stage) : '—'),
      tile('累計已回測組數', full(d.tested), `涵蓋 ${full(d.types_tested)} 種方法組合`, 'fit'),
      // 2026-11-18 15:50 user: 「還差 -4.50」看不懂 → 超過目標時改寫「已高出」；最佳值來自還沒驗證的新一輪搜尋時一併註明
      tile('目前最佳候選年化報酬', pct(d.best), `目標 ${pct(d.target)}${d.mdd_target != null ? `（最大回撤需小於 ${pct(-d.mdd_target)}）` : ''}${gap == null ? '' : gap > 0 ? `，還差 ${gap.toFixed(2)} 個百分點` : `，已高出 ${(-gap).toFixed(2)} 個百分點`}${pendingTop(d).length && pendingTop(d)[0].best >= d.best - 1e-12 ? `（第 ${pendingTop(d)[0].round} 輪搜尋中的數字，尚待驗證）` : ''}`),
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
        title: '目前最佳候選的年化報酬率', sub: '每次發現更好的組合就上升；虛線為新策略必須超過的門檻' + (gapNote ? '；' + gapNote : ''), x, xPos, xTicksAt, bands, xLabel, height: 300,
        yfmt: v => v.toFixed(1) + '%', tipfmt: v => v.toFixed(2) + '%',
        series: [
          { name: '目前最佳候選', short: '最佳候選', values: H.map(h => h[2] == null ? null : h[2] * 100), color: 'var(--s-fund)', width: 2.5 },
          { name: '過關門檻（年化報酬率）', short: '門檻', values: H.map(() => d.target * 100), color: 'var(--bad)', dash: '6 4' },
          { name: '現行最佳模型' + (d.base_name ? '（' + d.base_name + '）' : ''), short: '現行', values: H.map(() => d.base * 100), color: 'var(--s-shv)', dash: '2 4' },
        ],
      });
      BN.charts.line($('c-tested'), {   // plain numbers on the axis and in the tooltip (user request 2026-11-07)
        title: '累計已回測的參數組數', sub: gapNote || null, x, xPos, xTicksAt, bands, xLabel, height: 240, zero: true, padL: 124,
        yfmt: v => nf.format(Math.round(v)), tipfmt: v => nf.format(Math.round(v)),
        series: [{ name: '累計已回測', values: H.map(h => h[1]), color: 'var(--s-qld)', fill: true }],
      });
    }
    // stage table (without the rows listed in HIDE_STAGES; the count on the summary line below uses the same list)
    const ST = shownStages(d);
    const badge = s => `<span class="badge xp-${s === '完成' ? 'done' : s === '進行中' ? 'run' : s === '暫停' ? 'pause' : 'wait'}">${esc(s)}</span>`;
    $('xp-stages').innerHTML = '<thead><tr><th class="l">階段</th><th class="l">狀態</th><th>進度</th><th>已回測組數</th><th>階段最佳年化</th></tr></thead><tbody>' +
      ST.map(s => `<tr><td class="l">${esc(s.name)}</td><td class="l">${badge(s.status)}${s.reported_at && hm(s.reported_at) ? `<span class="xp-rep">最後回報 ${esc(hm(s.reported_at))}</span>` : ''}</td><td>${pct(s.pct, 1)}<div class="xp-mini"><i style="width:${Math.min(100, (s.pct || 0) * 100).toFixed(1)}%"></i></div></td><td>${full(s.tested)}</td><td>${s.best == null ? '—' : pct(s.best)}</td></tr>`).join('') + '</tbody>';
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
    $('xp-top').innerHTML = !P.length ? '' : '<thead><tr><th class="l">編號</th><th>年化報酬率</th><th>日線最大回撤</th><th>微調後中位數</th><th class="l">發現</th><th class="l">簡單說明</th></tr></thead><tbody>' +
      P.map(c => { const n = c.nums || [], mdd = num(n[1], /回撤\s*([−–-]?\d+(?:\.\d+)?)%/), med = num(n[4], /中位數\s*([\d.]+)%/);
        return `<tr><td class="l"><b>${esc(c.id)}</b></td><td>${pct(c.cagr)}</td><td>${p2(mdd)}</td><td>${p2(med)}</td><td class="l">${esc(when(c.found_at))}</td><td class="l xp-say">${esc(say(c))}</td></tr>`; }).join('') + '</tbody>';
  }

  // Collapsible section that remembers the reader's choice (localStorage key = element id). Returns true the first time it wires a box.
  const NOTE_OPEN = new Set();   // 展開中的候選說明（每 2 分鐘重畫時保留）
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

  async function tick() {
    const d = await load();
    if (d) { DATA = applyBase(applyBar(applyMono(d))); render(); $('xp-err').hidden = true; }
    else if (!DATA) { $('xp-err').hidden = false; }
  }

  function start() {
    tick();
    setInterval(() => { if (!document.hidden) tick(); }, POLL_MS);
    setInterval(renderStatus, 15 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
