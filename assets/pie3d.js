/* BNASDAQ｜立體圓餅圖（內嵌 SVG，無外部函式庫）
   BN.charts.pie3d(host, {title, sub, note, slices:[{key, name, w, color, cls, tag, d}], head: 圖例第一欄名稱（預設「項目」）,
     share: 占比欄名稱（預設「占總資產」）, cols: [{head, cell: slice => 文字}] 另加的欄（例：金額、占總資產）,
     names: true＝圖上直接用引線標出每一塊的名稱（不用等滑鼠靠近）,
     value: w => 金額文字（舊寫法，等同加一欄「金額（台幣）」）, label: 圓餅上標百分比的最小占比（預設 0.05）})
   BN.charts.pie3d.cat(host, {…同上, items:[{key, name, w, d, other, color: 自訂顏色（選填）}], keepOrder: 照 items 的順序排（預設依占比由大到小）, max: 個別列出的上限（預設 8）, otherName, otherTag: n => 文字})
     分類圓餅：依 w 由大到小；超過 max 項時第 max+1 名起併成灰色「其他」（d 的數字欄位加總）；other:true 的項目（例：未分類）也併進去。
     配色＝網站 8 色分類色盤（--pc-1～--pc-8，同 dataviz 驗證過的順序）＋「其他」--pc-o；圓餅首尾相接，剛好 7 塊時跳過第 6 色（綠），
     避免第 7 色（紫）接回第 1 色（藍）——色盲模擬下兩色太接近（2026-11-12 以 validate_palette.js 驗證，淺色、深色主題都通過）。
   - slices 的 w 為占比（合計 1；不是 1 時依合計換算）；順時針、自 12 點鐘方向開始；切片之間留 1.5px 底色縫隙
   - 立體側面只畫朝向讀者的半圈（0～180 度），以同色加 22% 黑色覆蓋表示陰影；淺色與深色主題都適用
   - 滑過切片或圖例：切片外移並顯示提示框；圖例同時是完整數字表（顏色不是唯一辨識方式） */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const el = (t, a, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pctTxt = w => (w * 100 >= 10 ? (w * 100).toFixed(1) : (w * 100).toFixed(2)) + '%';
  // 切片顏色的明暗：決定圓餅上百分比文字用白字或黑字
  function lum(c, node) {
    const probe = document.createElement('span'); probe.style.color = c; probe.style.display = 'none'; node.appendChild(probe);
    const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g); node.removeChild(probe);
    if (!m) return 0.5;
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(+m[0]) + 0.7152 * f(+m[1]) + 0.0722 * f(+m[2]);
  }
  function pie3d(host, o) {
    if (typeof host === 'string') host = document.getElementById(host);
    if (!host) return;
    const S = (o.slices || []).filter(s => s.w > 0);
    const tot = S.reduce((t, s) => t + s.w, 0) || 1;
    const fig = document.createElement('div'); fig.className = 'fig pie3d' + (o.names ? ' p3-named' : '');   // 同 charts.js 的圖框：標題、副標、圖、註
    fig.innerHTML = (o.title ? '<p class="ftitle">' + esc(o.title) + '</p>' : '') + (o.sub ? '<p class="fsub">' + esc(o.sub) + '</p>' : '') + '<div class="p3-wrap"><div class="p3-svg"></div><div class="p3-leg tblwrap"></div></div>' + (o.note ? '<p class="fnote">' + esc(o.note) + '</p>' : '');
    host.innerHTML = ''; host.appendChild(fig);
    // o.names（2026-11-30 站主：圖上直接顯示每一塊的文字，不用等滑鼠靠近）：圓餅縮小、左右留白，每一塊用引線拉出名稱（小到沒標百分比的那幾塊，名稱後面補上百分比）
    const NM = !!o.names, W = NM ? 600 : 440, H = NM ? 320 : 290, cx = W / 2, cy = NM ? 132 : 124, rx = NM ? 138 : 196, ry = NM ? 76 : 104, dep = NM ? 24 : 28;
    const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (o.title || '圓餅圖') + '：' + S.slice(0, 8).map(s => s.name + ' ' + pctTxt(s.w / tot)).join('、') }, fig.querySelector('.p3-svg'));
    const P = (a, dy) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a) + (dy || 0)];
    const f2 = v => v.toFixed(2);
    let a = -Math.PI / 2;
    const parts0 = S.map((s, i) => { const a0 = a, a1 = a + 2 * Math.PI * s.w / tot; a = a1; return { s, i, a0, a1, mid: (a0 + a1) / 2 }; });
    // o.sweep（0～1）：動態走勢的一格，只畫到 12 點鐘方向順時針轉過的角度；還沒轉到的切片不畫，轉到一半的切片畫一半、不標百分比
    const cut = o.sweep == null ? null : -Math.PI / 2 + 2 * Math.PI * Math.max(0, Math.min(1, o.sweep));
    const parts = cut == null ? parts0 : parts0.filter(p => p.a0 < cut - 1e-9).map(p => p.a1 <= cut + 1e-9 ? p : Object.assign({}, p, { a1: cut, mid: (p.a0 + cut) / 2, part: true }));
    const gWall = el('g', {}, svg), gTop = el('g', {}, svg), gLbl = el('g', { 'pointer-events': 'none' }, svg), gName = el('g', { 'pointer-events': 'none', class: 'p3-names' }, svg);
    const G = parts.map(p => {
      const g = { wall: el('g', {}, gWall), top: el('g', {}, gTop), lbl: el('g', {}, gLbl) };
      // 側面：朝向讀者的半圈（0～π）與本切片角度的交集
      const s0 = Math.max(p.a0, 0), s1 = Math.min(p.a1, Math.PI);
      if (s1 > s0) {
        const [x0, y0] = P(s0), [x1, y1] = P(s1), [x2, y2] = P(s1, dep), [x3, y3] = P(s0, dep);
        const d = 'M' + f2(x0) + ' ' + f2(y0) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + f2(x1) + ' ' + f2(y1) + 'L' + f2(x2) + ' ' + f2(y2) + 'A' + rx + ' ' + ry + ' 0 0 0 ' + f2(x3) + ' ' + f2(y3) + 'Z';
        el('path', { d, fill: p.s.color }, g.wall);
        el('path', { d, fill: '#000', 'fill-opacity': '0.22', stroke: 'var(--paper)', 'stroke-width': '1.5', 'stroke-linejoin': 'round' }, g.wall);
      }
      // 頂面
      const full = p.a1 - p.a0 >= 2 * Math.PI - 1e-9;
      const [x0, y0] = P(p.a0), [x1, y1] = P(p.a1);
      const d = full ? 'M' + (cx - rx) + ' ' + cy + 'A' + rx + ' ' + ry + ' 0 1 1 ' + (cx + rx) + ' ' + cy + 'A' + rx + ' ' + ry + ' 0 1 1 ' + (cx - rx) + ' ' + cy + 'Z'
        : 'M' + cx + ' ' + cy + 'L' + f2(x0) + ' ' + f2(y0) + 'A' + rx + ' ' + ry + ' 0 ' + (p.a1 - p.a0 > Math.PI ? 1 : 0) + ' 1 ' + f2(x1) + ' ' + f2(y1) + 'Z';
      const top = el('path', { d, fill: p.s.color, stroke: 'var(--paper)', 'stroke-width': '1.5', 'stroke-linejoin': 'round', tabindex: '0', 'aria-label': p.s.name + ' ' + pctTxt(p.s.w / tot) }, g.top);
      top.style.cursor = 'pointer';
      // 百分比標籤：占比夠大才標
      if (!p.part && p.s.w / tot >= (o.label == null ? 0.05 : o.label)) {
        const [lx, ly] = [cx + rx * 0.62 * Math.cos(p.mid), cy + ry * 0.62 * Math.sin(p.mid)];
        const t = el('text', { x: f2(lx), y: f2(ly + 4), 'text-anchor': 'middle', 'font-size': '12.5', 'font-weight': '600', fill: lum(p.s.color, host) > 0.42 ? '#0b0b0b' : '#ffffff' }, g.lbl);
        t.textContent = pctTxt(p.s.w / tot);
      }
      return g;
    });
    if (NM) {
      // 字的大小跟著畫面寬度調（手機上圖被縮小，字要相對放大才看得清楚）；名稱太長就截斷加「…」
      const sw = svg.getBoundingClientRect().width || Math.min(640, (host.clientWidth || 600) - 40), fs = Math.max(12.5, Math.min(22, 12.5 * W / Math.max(sw, 200))), lh = fs * 1.32, lim = cx - rx - 30;
      const wOf = t => { let w = 0; for (const ch of t) w += ch.charCodeAt(0) > 0x2e80 ? fs : fs * 0.58; return w; };
      const fit = (t, max) => { if (wOf(t) <= max) return t; let out = ''; for (const ch of t) { if (wOf(out + ch + '…') > max) break; out += ch; } return out + '…'; };
      const minP = o.label == null ? 0.05 : o.label;
      const L = parts.filter(p => !p.part).map(p => { const c = Math.cos(p.mid), sn = Math.sin(p.mid), low = sn > 0 ? dep : 0, right = c >= 0;
        return { p, right, ax: cx + (rx + 3) * c, ay: cy + (ry + 3) * sn + low * Math.max(0, sn), y: cy + (ry + 22) * sn + low, txt: p.s.name + (p.s.w / tot < minP ? ' ' + pctTxt(p.s.w / tot) : '') }; });
      [true, false].forEach(side => { const a = L.filter(x => x.right === side).sort((p, q) => p.y - q.y);
        for (let i = 1; i < a.length; i++) if (a[i].y < a[i - 1].y + lh) a[i].y = a[i - 1].y + lh;   // 由上往下推開
        const over = a.length ? a[a.length - 1].y - (H - 8) : 0; if (over > 0) { a[a.length - 1].y -= over; for (let i = a.length - 2; i >= 0; i--) if (a[i].y > a[i + 1].y - lh) a[i].y = a[i + 1].y - lh; }   // 超出底部就往上推
        a.forEach(x => { const tx = side ? cx + rx + 26 : cx - rx - 26, ex = side ? tx - 5 : tx + 5, y = Math.max(fs, x.y);
          el('path', { d: 'M' + f2(x.ax) + ' ' + f2(x.ay) + 'L' + f2(side ? Math.max(x.ax + 6, ex - 12) : Math.min(x.ax - 6, ex + 12)) + ' ' + f2(y - fs * 0.32) + 'L' + f2(ex) + ' ' + f2(y - fs * 0.32), class: 'p3-lead' }, gName);
          el('circle', { cx: f2(x.ax), cy: f2(x.ay), r: '2', fill: x.p.s.color, class: 'p3-leaddot' }, gName);
          const t = el('text', { x: f2(tx), y: f2(y), 'text-anchor': side ? 'start' : 'end', 'font-size': fs.toFixed(1), class: 'p3-name' }, gName); t.textContent = fit(x.txt, lim); }); });
    }
    // 圖例＝完整數字表
    const cols = (o.cols || []).slice();
    if (typeof o.value === 'function') cols.push({ head: '金額（台幣）', cell: s => o.value(s.w) });
    const shareHead = o.share || '占總資產';
    const rows = parts.map(p => '<tr data-i="' + p.i + '"><td class="l"><span class="sw" style="background:' + p.s.color + '"></span>' + esc(p.s.name) + (p.s.tag && (p.i === 0 || parts[p.i - 1].s.tag !== p.s.tag) ? ' <small class="muted">' + esc(p.s.tag) + '</small>' : '') + '</td><td>' + pctTxt(p.s.w / tot) + '</td>' + cols.map(c => '<td>' + esc(c.cell(p.s)) + '</td>').join('') + '</tr>').join('');
    fig.querySelector('.p3-leg').innerHTML = '<table class="tbl p3-tbl"><thead><tr><th class="l">' + esc(o.head || '項目') + '</th><th>' + esc(shareHead) + '</th>' + cols.map(c => '<th>' + esc(c.head) + '</th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table>';
    const trs = [...fig.querySelectorAll('.p3-tbl tbody tr')];
    let cur = -1;
    const on = (i, ev) => {
      if (cur !== i) {
        if (cur >= 0) { ['wall', 'top', 'lbl'].forEach(k => G[cur][k].removeAttribute('transform')); trs[cur].classList.remove('on'); }
        cur = i;
        if (i >= 0) { const m = parts[i].mid, dx = 10 * Math.cos(m), dy = 10 * Math.sin(m) * ry / rx; ['wall', 'top', 'lbl'].forEach(k => G[i][k].setAttribute('transform', 'translate(' + f2(dx) + ' ' + f2(dy) + ')')); trs[i].classList.add('on'); }
      }
      if (i >= 0 && ev && BN.tip) { const s = parts[i].s; BN.tip.show('<b>' + esc(s.name) + '</b><br>' + esc(shareHead) + ' ' + pctTxt(s.w / tot) + cols.map(c => '<br>' + esc(c.head) + ' ' + esc(c.cell(s))).join('') + (s.tag ? '<br>' + esc(s.tag) : ''), ev.clientX, ev.clientY); }
    };
    const off = () => { on(-1); if (BN.tip) BN.tip.hide(); };
    G.forEach((g, i) => { [g.top, g.wall].forEach(n => { n.addEventListener('mousemove', ev => on(i, ev)); n.addEventListener('mouseleave', off); }); g.top.firstChild.addEventListener('focus', () => on(i)); g.top.firstChild.addEventListener('blur', off); });
    trs.forEach((tr, i) => { tr.addEventListener('mouseenter', () => on(i)); tr.addEventListener('mouseleave', off); });
    if (!o._frame && parts0.length >= 2 && window.BN && BN.play) { try { playable(fig, o, parts0, tot); } catch (e) { /* 播放功能出錯不影響原圖 */ } }
    return fig;
  }
  // 動態走勢（2026-11-21 站主：所有圖表都要能播放）：從 12 點鐘方向順時針，依占比由大到小一塊一塊轉出來（約 2.5～6 秒），
  // 右邊的數字表同步亮起已畫出的項目；播完回到原圖
  function playable(fig, o, parts, tot) {
    const n = parts.length, ms = 40, F = Math.round(Math.max(2400, Math.min(6000, n * 650)) / ms), sw = f => { const t = (f + 1) / F; return 1 - (1 - t) * (1 - t); };
    const k = f => { const c = -Math.PI / 2 + 2 * Math.PI * sw(f); let j = 0; parts.forEach((p, i) => { if (p.a0 < c - 1e-9) j = i; }); return j; };
    const rows = () => [...fig.querySelectorAll('.p3-tbl tbody tr')];
    const tmpOf = () => { let t = fig._bnTmp; if (!t || !t.isConnected) { t = document.createElement('div'); t.setAttribute('aria-hidden', 'true'); t.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:0;overflow:hidden;visibility:hidden;pointer-events:none'; fig.appendChild(t); fig._bnTmp = t; } return t; };
    BN.play.attach(fig, {
      n: F, ms, target: fig.querySelector('.p3-svg svg'),
      frame: f => { const t = tmpOf(); pie3d(t, Object.assign({}, o, { _frame: true, sweep: sw(f), title: null, sub: null, note: null })); const s = t.querySelector('.p3-svg svg'); if (s) s.remove(); t.innerHTML = ''; return s; },
      label: f => { const j = k(f), p = parts[j]; return '依占比畫出每一塊（第 ' + (j + 1) + '／' + n + ' 塊：' + p.s.name + ' ' + pctTxt(p.s.w / tot) + '）'; },
      onFrame: f => { const j = k(f); rows().forEach((tr, i) => tr.classList.toggle('p3-wait', i > j)); },
      onEnd: () => { rows().forEach(tr => tr.classList.remove('p3-wait')); if (fig._bnTmp) { fig._bnTmp.remove(); fig._bnTmp = null; } }
    });
  }
  // 分類圓餅：前 max 名個別列出、其餘併成「其他」，顏色依上方規則自動配
  const SLOTS = n => n === 7 ? [1, 2, 3, 4, 5, 7, 8] : Array.from({ length: n }, (_, i) => i + 1);
  const pick = (items, max) => { const all = (items || []).filter(x => x.w > 0), main = all.filter(x => !x.other).sort((p, q) => q.w - p.w);
    return { keep: main.slice(0, max), rest: main.slice(max).concat(all.filter(x => x.other)) }; };
  // 同一組 items 在 cat() 裡會拿到的顏色（代號 → 顏色）：別張圖要讓同一家公司同色時用
  pie3d.colorsFor = (items, max) => { const { keep } = pick(items, max || 8), s = SLOTS(keep.length); return new Map(keep.map((x, i) => [x.key, 'var(--pc-' + s[i] + ')'])); };
  function cat(host, o) {
    const max = o.max || 8, { keep, rest } = pick(o.items, max);
    const slots = SLOTS(keep.length);
    // o.keepOrder：切片照 items 給的順序排（會員自訂順序）；顏色仍依占比名次配，項目自帶 color 時用它
    const slices = keep.map((x, i) => ({ key: x.key, name: x.name, w: x.w, d: x.d || {}, tag: x.tag, color: x.color || 'var(--pc-' + slots[i] + ')', _o: (o.items || []).indexOf(x) }));
    if (o.keepOrder) slices.sort((p, q) => p._o - q._o);
    if (rest.length) {
      const d = {};
      rest.forEach(x => Object.entries(x.d || {}).forEach(([k, v]) => { if (typeof v === 'number') d[k] = (d[k] || 0) + v; }));
      slices.push({ key: '_other', name: o.otherName || '其他', w: rest.reduce((t, x) => t + x.w, 0), d, color: 'var(--pc-o)',
        tag: o.otherTag ? o.otherTag(rest.length) : '含 ' + rest.length + ' 項' });
    }
    return pie3d(host, Object.assign({}, o, { slices }));
  }
  pie3d.cat = cat;
  window.BN = window.BN || {}; BN.charts = BN.charts || {}; BN.charts.pie3d = pie3d;
})();
