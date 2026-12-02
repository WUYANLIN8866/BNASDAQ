/* BNASDAQ｜管理後台「資料新鮮度」（2026-12-02 站主：「確認所有在今天應該有最新資料的地方都要有並確保每日更新…啟動至少兩種的備援解決方案」）
   公開檔，不含任何策略內容。資料＝status 分支的 freshness.json（scripts/freshness.py 的 watch 每次檢查後覆寫；說明見該檔檔頭）。
   畫面：一句話結論＋落後的項目（實際／應該／顯示在哪一頁／誰負責／落後多久／補抓幾次）＋全部項目（收合）＋最近的自動補抓紀錄。每 2 分鐘重讀。
   備援（管理員的瀏覽器也是一道）：狀態檔超過 40 分鐘沒更新＝GitHub 上三個啟動看門的來源都沒在跑 → 用管理後台的 PAT 直接啟動 watchdog.yml（30 分鐘最多一次）。
   用法：BN.freshui.mount(容器, { pat: () => 目前的 PAT 或 null }) */
(function () {
  'use strict';
  const BN = window.BN = window.BN || {};
  const RAW = 'https://raw.githubusercontent.com/WUYANLIN8866/BNASDAQ/status/freshness.json', API = 'https://api.github.com/repos/WUYANLIN8866/BNASDAQ/contents/freshness.json?ref=status';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ST = { ok: ['✅', '最新'], fixing: ['🔧', '補抓中'], stale: ['❌', '落後'], warn: ['⚠️', '提醒'] };
  const WF = { 'site.yml': '市場資料更新與部署', 'tw-latest.yml': '各市場最新收盤', 'news.yml': '即時新聞', 'agents.yml': '公司巡檢', 'lookthrough.yml': 'ETF 成分股', 'fund.yml': '個股基本面', 'company.yml': '公司分析資料', 'heatmap-live.yml:US': '美股即時報價', 'heatmap-live.yml:TW': '台股即時報價', 'claude:daily': 'Claude 排程（每日市場分析）' };
  const ago = (ms, now) => { const m = Math.max(0, Math.round((now - ms) / 60000)); return m < 60 ? m + ' 分鐘前' : m < 2880 ? (m / 60).toFixed(1) + ' 小時前' : Math.round(m / 1440) + ' 天前'; };
  const tpe = ms => { const z = new Date(ms + 8 * 36e5); return (z.getUTCMonth() + 1) + '/' + z.getUTCDate() + ' ' + String(z.getUTCHours()).padStart(2, '0') + ':' + String(z.getUTCMinutes()).padStart(2, '0'); };
  // 讀狀態檔：GitHub API（最新）→ raw（最多約 5 分鐘舊）；兩個都讀不到回 null
  async function load(pat) {
    const tries = [];
    if (pat) tries.push(() => fetch(API, { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw+json', Authorization: 'Bearer ' + pat } }));
    tries.push(() => fetch(RAW + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' }));
    for (const t of tries) { try { const r = await t(); if (r.ok) return await r.json(); } catch (e) { /* 換下一個 */ } }
    return null;
  }
  function rowHtml(c, now) {
    const s = ST[c.state] || ST.stale, since = c.since ? Date.parse(c.since) : 0;
    return '<tr class="fr-' + esc(c.state) + '"><td>' + s[0] + ' ' + s[1] + '</td><td><b>' + esc(c.name) + '</b>' + (c.note && c.state !== 'ok' ? '<br><span class="small">' + esc(c.note) + '</span>' : '') + '</td><td class="num">' + esc(c.have || '—') + '</td><td class="num">' + esc(c.need || '—') + '</td><td>' + esc(c.where) + '</td><td>' + esc(WF[c.fix] || c.fix || '—') + '</td><td>' + (c.state === 'ok' ? '—' : (since ? ago(since, now) + '起' : '') + (c.tries ? '；已補抓 ' + c.tries + ' 次' : '')) + '</td></tr>';
  }
  const head = '<thead><tr><th>狀態</th><th>項目</th><th>實際</th><th>應該</th><th>顯示在</th><th>負責更新</th><th>落後多久</th></tr></thead>';
  function html(j, now, extra) {
    if (!j || !Array.isArray(j.checks)) return '<p class="msg err">讀不到狀態檔（status 分支的 freshness.json）。第一次部署後約 10 分鐘內會出現；一直讀不到請按下面的按鈕。</p>' + (extra || '');
    const at = (j.at || 0) * 1000, n = j.summary || {}, bad = j.checks.filter(c => c.state === 'stale'), fix = j.checks.filter(c => c.state === 'fixing'), warn = j.checks.filter(c => c.state === 'warn'), old = now - at > 40 * 60000;
    let h = '<p class="fr-sum">' + (bad.length ? '<span class="msg err">❌ ' + bad.length + ' 項落後、自動補抓補不回來（要人看）</span>' : fix.length ? '🔧 ' + fix.length + ' 項落後，已自動啟動補抓' : '<span class="msg ok">✅ 全部 ' + (n.ok || 0) + ' 項資料都是最新</span>')
      + (warn.length ? '；⚠️ ' + warn.length + ' 項提醒' : '') + '。上次檢查 <b>台北 ' + esc(tpe(at)) + '</b>（' + esc(ago(at, now)) + '）' + (old ? ' <span class="msg err">看門超過 40 分鐘沒有回報</span>' : '') + '</p>';
    const show = bad.concat(fix, warn);
    if (show.length) h += '<div class="tblwrap"><table class="tbl fr-tbl">' + head + '<tbody>' + show.map(c => rowHtml(c, now)).join('') + '</tbody></table></div>';
    h += '<details class="fr-all"><summary>全部 ' + j.checks.length + ' 項檢查</summary><div class="tblwrap"><table class="tbl fr-tbl">' + head + '<tbody>' + j.checks.map(c => rowHtml(c, now)).join('') + '</tbody></table></div></details>';
    const acts = (j.actions || []).slice(-8).reverse();
    if (acts.length) h += '<details class="fr-all"><summary>最近的自動補抓（' + acts.length + ' 筆）</summary><ul class="small">' + acts.map(a => '<li>台北 ' + esc(tpe(Date.parse(a.at))) + '：' + esc(WF[a.workflow] || a.workflow) + '（' + esc((a.why || []).join('、')) + '）→ ' + (a.ok ? '已啟動' : esc(a.note || '沒有啟動')) + '</li>').join('') + '</ul></details>';
    return h + (extra || '');
  }
  BN.freshui = { html, load,
    mount(host, opt) {
      opt = opt || {}; let last = null, note = '';
      const pat = () => (opt.pat ? opt.pat() : null);
      const draw = () => { host.innerHTML = html(last, Date.now(), note ? '<p class="small">' + esc(note) + '</p>' : ''); };
      const kick = async (force, why) => { const p = pat(); if (!p) { note = '需要管理後台的 PAT（Actions: Read and write）才能從這裡啟動看門。'; draw(); return false; }
        try { await BN.auth.ghDispatch(p, 'watchdog.yml', force ? { force: 'yes' } : undefined); note = why + '：已啟動看門（台北 ' + tpe(Date.now()) + '），約 1～2 分鐘後這裡自動更新。'; try { localStorage.setItem('bn-fresh-kick', String(Date.now())); } catch (e) { /* 略過 */ } draw(); return true; }
        catch (e) { note = '啟動看門失敗：' + (e.message || e); draw(); return false; } };
      const tick = async () => { if (document.hidden) return; const j = await load(pat()); if (j) last = j; draw();
        // 備援：看門超過 40 分鐘沒有回報（或從來沒有）→ 這個瀏覽器直接啟動一次（30 分鐘最多一次）
        let k = 0; try { k = +localStorage.getItem('bn-fresh-kick') || 0; } catch (e) { /* 略過 */ }
        if (pat() && (!last || Date.now() - (last.at || 0) * 1000 > 40 * 60000) && Date.now() - k > 30 * 60000) kick(false, '看門超過 40 分鐘沒有回報'); };
      host.innerHTML = '<p class="small">載入中…</p>'; tick(); setInterval(tick, 120000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
      return { now: () => kick(true, '手動檢查').then(ok => { if (ok) { setTimeout(tick, 75000); setTimeout(tick, 150000); } }), refresh: tick };
    } };
})();
