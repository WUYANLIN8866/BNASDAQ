/* BNASDAQ｜管理員編輯者模式（2026-11-30 站主）：只有管理員登入時由 assets/site.js 載入。
   1. 直接改網頁上的文字（點一下就能打字）　2. 拖曳調整區塊順序　3. 在兩個區塊之間插入新區塊（文字＋圖片）　4. 拖曳調整主選單順序
   存檔＝用管理後台設定的 PAT 寫回 data/edits.json（圖片放 assets/uploads/）；全站約 3 分鐘後生效，這台瀏覽器立刻看得到。
   套用端與資料格式在 assets/site.js 最後一段（BN.edits）；這裡只負責編輯畫面。沒有 PAT 的人就算打開編輯畫面也存不進網站。 */
(function () {
  'use strict';
  const BN = window.BN, ED = BN && BN.edits; if (!ED || BN.editor) return;
  const PAGE = ED.PAGE, $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sess = () => { try { return JSON.parse(sessionStorage.getItem('bn-session') || 'null'); } catch (e) { return null; } };
  const FILE = 'data/edits.json', UP = 'assets/uploads/';
  let on = false, E = null, dirty = false, staticKeys = null, pend = [], gone = [], bar = null, navTouched = false;
  const page = k => { E.pages = E.pages || {}; return E.pages[k] = E.pages[k] || {}; };
  const blank = () => ({ schema: 'bnasdaq-edits/1', updated: '', nav: [], pages: {} });
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), x => x.toString(16).padStart(2, '0')).join('');
  const say = (t, cls) => { const m = $('.ed-msg', bar); if (m) { m.textContent = t || ''; m.className = 'ed-msg' + (cls ? ' ' + cls : ''); } };
  function mark() { dirty = true; const n = count(); $('.ed-n', bar).textContent = '這一頁已改 ' + n.t + ' 段文字、' + n.a + ' 個插入區塊' + (n.o ? '、區塊順序' : '') + (Object.keys(((E.pages || {})[PAGE] || {}).img || {}).length ? '、照片' : '') + (navTouched ? '、主選單順序' : ''); $('.ed-save', bar).disabled = false; }
  function count() { const p = (E.pages || {})[PAGE] || {}, g = (E.pages || {})['*'] || {}; return { t: Object.keys(p.text || {}).length + Object.keys(g.text || {}).length, a: (p.add || []).length, o: (p.order || []).length }; }
  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('載入失敗：' + src)); document.body.appendChild(s); }); }
  async function auth() { if (!BN.auth) await loadScript('assets/auth.js'); return BN.auth; }

  // ---------- 這一頁原本的靜態文字（只有它們可以改）----------
  async function loadStatic() {
    if (staticKeys) return;
    const r = await fetch(location.pathname + '?ed=' + Date.now(), { cache: 'no-store' }), doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    staticKeys = new Map(); ED.keyed(doc).forEach(k => staticKeys.set(k.scope + '|' + k.key, ED.clean(k.el.innerHTML)));
  }
  const infoOf = el => ED.state.orig.get(el);
  const editable = el => { const k = infoOf(el); return !!k && staticKeys.has(k.scope + '|' + k.key); };

  // ---------- 1. 文字 ----------
  function textOn() {
    ED.state.keys.forEach(k => { if (!editable(k.el) || !k.el.isConnected) return; k.el.classList.add('ed-t'); k.el.setAttribute('contenteditable', 'plaintext-only'); if (k.el.contentEditable !== 'plaintext-only') k.el.setAttribute('contenteditable', 'true'); k.el.setAttribute('spellcheck', 'false'); });
  }
  function textOff() { $$('.ed-t').forEach(el => { el.classList.remove('ed-t'); el.removeAttribute('contenteditable'); el.removeAttribute('spellcheck'); }); }
  function htmlOf(el) {   // 存檔用：去掉編輯工具與全螢幕按鈕，「會員專屬」的標記裡一律寫回會員專屬
    const t = document.createElement('template'); t.innerHTML = ED.clean(el.innerHTML);
    t.content.querySelectorAll('[data-mo]').forEach(s => { const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) n.nodeValue = n.nodeValue.split(ED.CODE).join(ED.EN ? ED.ELAB : ED.LABEL); });
    return t.innerHTML;
  }
  function onInput(e) {
    const el = e.target.closest && e.target.closest('.ed-t'); if (!el || !on) return;
    const blk = el.closest('.ed-block'); if (blk) { blockSync(blk); return; }
    const k = infoOf(el); if (!k) return; const pg = page(k.scope); pg.text = pg.text || {};
    const h = htmlOf(el), orig = staticKeys.get(k.scope + '|' + k.key);
    if (h === orig || ED.norm(el.textContent) === '') { delete pg.text[k.key]; if (ED.norm(el.textContent) === '') { /* 清空＝不改（避免整段消失後找不到地方點）*/ } } else pg.text[k.key] = h;
    el.classList.toggle('ed-changed', !!pg.text[k.key]); mark();
  }
  function onKey(e) { if (!on) return; const el = e.target.closest && e.target.closest('.ed-t'); if (el && e.key === 'Enter' && !el.closest('.ed-block p')) { e.preventDefault(); el.blur(); } if (e.key === 'Escape' && el) el.blur(); }
  function onPaste(e) { const el = e.target.closest && e.target.closest('.ed-t'); if (!el || !on) return; e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\s*\n\s*/g, ' '); document.execCommand('insertText', false, t); }
  function noNav(e) { if (!on) return; if (e.target.closest('.ed-ui')) return; const a = e.target.closest('a,summary'); if (a && (a.closest('.ed-t') || a.classList.contains('ed-t') || a.closest('.nav') || a.closest('.ed-block'))) e.preventDefault(); }

  // ---------- 2、3. 區塊：順序、插入 ----------
  const visible = b => b.nodes.some(n => n.nodeType === 1 && !n.hidden && n.getClientRects().length);
  const rectOf = b => { let t = Infinity, bt = -Infinity, l = Infinity, r = -Infinity; b.nodes.forEach(n => { if (n.nodeType !== 1 || n.hidden) return; const q = n.getBoundingClientRect(); if (!q.width && !q.height) return; t = Math.min(t, q.top); bt = Math.max(bt, q.bottom); l = Math.min(l, q.left); r = Math.max(r, q.right); }); return { top: t, bottom: bt, left: l, right: r }; };
  function tools() {
    $$('.ed-bar').forEach(x => x.remove());
    const B = ED.blocks().filter(visible);
    B.forEach(b => {
      const host = b.nodes[0], d = document.createElement('span'); d.className = 'ed-ui ed-bar'; d.setAttribute('contenteditable', 'false'); d.dataset.key = b.key;
      const sib = B.filter(x => x.parent === b.parent), i = sib.indexOf(b);
      d.innerHTML = '<button type="button" class="ed-ui ed-grip" title="拖曳調整這個區塊的順序" aria-label="拖曳調整順序">⠿</button>'
        + '<button type="button" class="ed-ui" data-a="up" title="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button><button type="button" class="ed-ui" data-a="down" title="下移"' + (i === sib.length - 1 ? ' disabled' : '') + '>↓</button>'
        + '<button type="button" class="ed-ui" data-a="addb" title="在這個區塊上方插入新區塊">＋上方插入</button><button type="button" class="ed-ui" data-a="adda" title="在這個區塊下方插入新區塊">＋下方插入</button>'
        + (b.kind === 'x' ? '<button type="button" class="ed-ui" data-a="edit" title="修改這個插入的區塊">修改</button><button type="button" class="ed-ui ed-del" data-a="del" title="刪除這個插入的區塊">刪除</button>' : '');
      host.classList.add('ed-host'); host.insertBefore(d, host.firstChild);
    });
  }
  function saveOrder() { const B = ED.blocks(); page(PAGE).order = B.map(b => b.key); }
  function moveTo(key, toIdx) {   // 把 key 這個區塊移到同一層的第 toIdx 個（以看得到的區塊計）
    const B = ED.blocks(), b = B.find(x => x.key === key); if (!b) return; const all = B.filter(x => x.parent === b.parent), vis = all.filter(visible), from = vis.indexOf(b);
    if (from < 0 || toIdx === from || toIdx < 0 || toIdx >= vis.length) return;
    const v2 = vis.slice(); v2.splice(from, 1); v2.splice(toIdx, 0, b);
    const keys = []; let vi = 0; all.forEach(x => { if (visible(x)) keys.push(v2[vi++].key); else keys.push(x.key); });
    $$('.ed-bar').forEach(x => x.remove());
    ED.reorder(all, keys); saveOrder(); tools(); mark();
    const nb = $('.ed-bar[data-key="' + (window.CSS && CSS.escape ? CSS.escape(key) : key) + '"]'); if (nb) nb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  let drag = null, line = null;
  function dragStart(e) {
    const g = e.target.closest('.ed-grip'); if (!g || !on || e.button > 0) return; const key = g.parentElement.dataset.key, B = ED.blocks(), b = B.find(x => x.key === key); if (!b) return;
    drag = { id: e.pointerId, key, sib: B.filter(x => x.parent === b.parent && visible(x)), to: null }; try { g.setPointerCapture(e.pointerId); } catch (err) { }
    if (!line) { line = document.createElement('div'); line.className = 'ed-ui ed-line'; document.body.appendChild(line); }
    b.nodes.forEach(n => n.nodeType === 1 && n.classList.add('ed-dragging')); e.preventDefault();
  }
  function dragAt(y) {
    const R = drag.sib.map(rectOf); let to = R.length;
    for (let i = 0; i < R.length; i++) if (y < (R[i].top + R[i].bottom) / 2) { to = i; break; }
    drag.to = to; const ly = to < R.length ? R[to].top - 3 : R[R.length - 1].bottom + 3, ref = R[Math.min(to, R.length - 1)];
    line.style.cssText = 'display:block;top:' + Math.min(innerHeight - 6, Math.max(0, ly)) + 'px;left:' + ref.left + 'px;width:' + (ref.right - ref.left) + 'px';
  }
  function dragMove(e) {
    if (!drag || e.pointerId !== drag.id) return; drag.y = e.clientY; dragAt(e.clientY);
    // 拖到畫面上下邊緣：停著不動也會繼續捲（放開或離開邊緣就停）
    if (!drag.timer) drag.timer = setInterval(() => { if (!drag) return; const y = drag.y; if (y < 90) window.scrollBy(0, -22); else if (y > innerHeight - 110) window.scrollBy(0, 22); else return; dragAt(y); }, 30);
  }
  function dragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; clearInterval(d.timer); if (line) line.style.display = 'none'; $$('.ed-dragging').forEach(n => n.classList.remove('ed-dragging'));
    if (e.type !== 'pointerup' || d.to == null) return; const from = d.sib.findIndex(x => x.key === d.key); moveTo(d.key, d.to > from ? d.to - 1 : d.to);
  }
  function barClick(e) {
    const b = e.target.closest('.ed-bar button[data-a]'); if (!b || !on) return; e.preventDefault(); e.stopPropagation();
    const key = b.parentElement.dataset.key, a = b.dataset.a, B = ED.blocks(), blk = B.find(x => x.key === key); if (!blk) return;
    const vis = B.filter(x => x.parent === blk.parent && visible(x)), i = vis.indexOf(blk);
    if (a === 'up') moveTo(key, i - 1); else if (a === 'down') moveTo(key, i + 1);
    else if (a === 'adda' || a === 'addb') dialog(null, key, a === 'addb');
    else if (a === 'edit') dialog(blk.nodes[0].getAttribute('data-ed'));
    else if (a === 'del') { if (!confirm('刪除這個插入的區塊？')) return; const id = blk.nodes[0].getAttribute('data-ed'), pg = page(PAGE); const it = (pg.add || []).find(x => x.id === id);
      if (it) { imgsIn(it.html).forEach(p => { if (!pend.some(x => x.path === p)) gone.push(p); pend = pend.filter(x => x.path !== p); }); } pg.add = (pg.add || []).filter(x => x.id !== id); blk.nodes[0].remove(); saveOrder(); tools(); mark(); }
  }
  const imgsIn = html => { const t = document.createElement('template'); t.innerHTML = html || ''; return Array.from(t.content.querySelectorAll('img')).map(i => i.getAttribute('src')).filter(ED.okImg); };
  // 插入的區塊裡直接改字：整塊重新存
  function blockSync(el) { const id = el.getAttribute('data-ed'), it = (page(PAGE).add || []).find(x => x.id === id); if (!it) return; const box = el.classList.contains('band') ? el.querySelector('.wrap') : el; const t = document.createElement('template'); t.innerHTML = box.innerHTML;
    t.content.querySelectorAll('img[data-src]').forEach(i => { i.setAttribute('src', i.getAttribute('data-src')); }); it.html = ED.clean(t.innerHTML, true); mark(); }
  function blockEditable(el) { $$('h2,h3,p,figcaption,li', el).forEach(x => { x.classList.add('ed-t'); x.setAttribute('contenteditable', 'plaintext-only'); if (x.contentEditable !== 'plaintext-only') x.setAttribute('contenteditable', 'true'); }); }
  // 圖片：寬度超過 1600 縮小；照片轉 JPEG（透明背景的 PNG 維持 PNG）
  async function shrink(file) {
    const ext0 = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[file.type]; if (!ext0) throw new Error('只接受 PNG、JPG、WebP、GIF 圖片');
    if (file.size > 8 * 1024 * 1024) throw new Error('圖片超過 8 MB，請先壓縮');
    if (ext0 === 'gif') { if (file.size > 2 * 1024 * 1024) throw new Error('GIF 超過 2 MB'); return { blob: file, ext: 'gif' }; }
    try { const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / bmp.width); if (k === 1 && file.size <= 600 * 1024) return { blob: file, ext: ext0 };
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const type = ext0 === 'png' ? 'image/png' : 'image/jpeg', blob = await new Promise(r => c.toBlob(r, type, 0.86)); if (!blob) return { blob: file, ext: ext0 };
      return blob.size < file.size || k < 1 ? { blob, ext: ext0 === 'png' ? 'png' : 'jpg' } : { blob: file, ext: ext0 };
    } catch (e) { return { blob: file, ext: ext0 }; }
  }
  const readURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('讀取圖片失敗')); r.readAsDataURL(blob); });
  let dlg = null;
  function dialog(id, nearKey, before) {
    if (!dlg) { dlg = document.createElement('dialog'); dlg.className = 'ed-ui ed-dlg'; document.body.appendChild(dlg); }
    const pg = page(PAGE), it = id ? (pg.add || []).find(x => x.id === id) : null, t = document.createElement('template'); t.innerHTML = it ? it.html : '';
    const h0 = t.content.querySelector('h2'), img0 = t.content.querySelector('img'), cap0 = t.content.querySelector('figcaption');
    const body0 = Array.from(t.content.querySelectorAll('p')).map(p => p.innerHTML.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')).join('\n\n');
    dlg.innerHTML = '<form method="dialog" class="form"><h3>' + (it ? '修改插入的區塊' : '插入新區塊') + '</h3>'
      + '<div class="field"><label for="ed-f-t">標題（可留空）</label><input id="ed-f-t" type="text" maxlength="80" value="' + esc(h0 ? h0.textContent : '') + '"></div>'
      + '<div class="field"><label for="ed-f-b">內文（空一行＝分段）</label><textarea id="ed-f-b" rows="6">' + esc(body0) + '</textarea></div>'
      + '<div class="field"><label for="ed-f-i">圖片（可不放；PNG、JPG、WebP、GIF）</label><input id="ed-f-i" type="file" accept="image/png,image/jpeg,image/webp,image/gif">' + (img0 ? '<p class="help">目前已有一張圖片；選新檔會換掉。<label style="margin-left:8px"><input type="checkbox" id="ed-f-rm"> 移除圖片</label></p>' : '') + '</div>'
      + '<div class="field"><label for="ed-f-c">圖片說明（可留空）</label><input id="ed-f-c" type="text" maxlength="120" value="' + esc(cap0 ? cap0.textContent : (img0 ? img0.getAttribute('alt') || '' : '')) + '"></div>'
      + '<p class="ed-dmsg" role="status" aria-live="polite"></p><div class="actions"><button class="btn navy" type="submit" id="ed-f-ok">' + (it ? '套用' : '插入') + '</button><button class="btn line" type="button" id="ed-f-x">取消</button></div></form>';
    $('#ed-f-x', dlg).onclick = () => dlg.close();
    $('form', dlg).onsubmit = async ev => {
      ev.preventDefault(); const msg = $('.ed-dmsg', dlg), title = $('#ed-f-t', dlg).value.trim(), body = $('#ed-f-b', dlg).value.replace(/\r/g, '').trim(), f = $('#ed-f-i', dlg).files[0], cap = $('#ed-f-c', dlg).value.trim(), rm = $('#ed-f-rm', dlg) && $('#ed-f-rm', dlg).checked;
      let src = img0 && !rm ? img0.getAttribute('src') : null;
      try {
        if (f) { msg.textContent = '處理圖片中…'; const { blob, ext } = await shrink(f), url = await readURL(blob), path = UP + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + rid() + '.' + ext;
          if (src) { if (pend.some(x => x.path === src)) pend = pend.filter(x => x.path !== src); else gone.push(src); }
          pend.push({ path, b64: url.split(',')[1], url }); src = path;
          try { const m = JSON.parse(sessionStorage.getItem('bn-ed-img') || '{}'); m[path] = url; sessionStorage.setItem('bn-ed-img', JSON.stringify(m)); } catch (e2) { /* 太大放不下：部署完成前這台看不到預覽，不影響發布 */ } }
        else if (img0 && rm) { const p0 = img0.getAttribute('src'); if (pend.some(x => x.path === p0)) pend = pend.filter(x => x.path !== p0); else gone.push(p0); }
        if (!title && !body && !src) { msg.textContent = '標題、內文、圖片至少要有一樣。'; return; }
        const html = ED.clean((title ? '<h2>' + esc(title) + '</h2>' : '') + body.split(/\n{2,}/).filter(x => x.trim()).map(p => '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>').join('')
          + (src ? '<figure><img src="' + esc(src) + '" alt="' + esc(cap || title) + '">' + (cap ? '<figcaption>' + esc(cap) + '</figcaption>' : '') + '</figure>' : ''), true);
        pg.add = pg.add || [];
        if (it) { it.html = html; const old = $('[data-ed="' + it.id + '"]'); if (old) old.replaceWith(render(it, old.previousElementSibling)); }
        else { const B = ED.blocks(), nb = B.find(x => x.key === nearKey), a = { id: 'b' + rid(), near: nearKey, html }; if (before) a.before = nearKey; pg.add.push(a);
          const el = render(a, nb.nodes[0]); if (before) nb.nodes[0].parentNode.insertBefore(el, nb.nodes[0]); else { const last = nb.nodes[nb.nodes.length - 1]; last.parentNode.insertBefore(el, last.nextSibling); } }
        saveOrder(); tools(); mark(); dlg.close();
      } catch (err) { msg.textContent = err.message || String(err); }
    };
    dlg.showModal(); $('#ed-f-t', dlg).focus();
  }
  // ---------- 3b. 可換的照片格（img[data-ed-img]）：換照片／移除照片／放回原本的 ----------
  function imgTools() {
    $$('.ed-imgbar').forEach(x => x.remove());
    $$('img[data-ed-img]').forEach(im => { const slot = im.getAttribute('data-ed-img'), box = im.closest('figure') || im.parentNode, pg = page(PAGE), cur = () => (pg.img || {})[slot];
      box.hidden = false; box.style.position = 'relative'; im.style.opacity = cur() === '' ? '.25' : '';
      const d = document.createElement('span'); d.className = 'ed-ui ed-imgbar'; d.setAttribute('contenteditable', 'false');
      d.innerHTML = '<button type="button" data-a="pick">換照片</button>' + (cur() === '' ? '' : '<button type="button" data-a="rm" class="ed-del">移除照片</button>') + (cur() === undefined ? '' : '<button type="button" data-a="orig">放回原本的</button>') + (cur() === '' ? '<i>已移除（訪客看不到）</i>' : '');
      const drop = () => { const v = cur(); if (ED.okImg(v)) { if (pend.some(x => x.path === v)) pend = pend.filter(x => x.path !== v); else gone.push(v); } };
      d.onclick = async e => { const a = e.target.getAttribute && e.target.getAttribute('data-a'); if (!a) return; e.preventDefault(); e.stopPropagation();
        if (a === 'rm') { drop(); pg.img = pg.img || {}; pg.img[slot] = ''; mark(); imgTools(); }
        else if (a === 'orig') { drop(); delete pg.img[slot]; im.src = im.getAttribute('data-ed-img0'); mark(); imgTools(); }
        else { const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/png,image/jpeg,image/webp,image/gif';
          f.onchange = async () => { const file = f.files[0]; if (!file) return;
            try { say('處理圖片中…'); const { blob, ext } = await shrink(file), url = await readURL(blob), path = UP + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + rid() + '.' + ext;
              drop(); pend.push({ path, b64: url.split(',')[1], url }); pg.img = pg.img || {}; pg.img[slot] = path; im.src = url;
              try { const m = JSON.parse(sessionStorage.getItem('bn-ed-img') || '{}'); m[path] = url; sessionStorage.setItem('bn-ed-img', JSON.stringify(m)); } catch (e2) { }
              say('照片已換好，按「儲存並發布」才會上線。'); mark(); imgTools(); } catch (err) { say(err.message || String(err), 'err'); } };
          f.click(); } };
      box.appendChild(d); });
  }
  function render(a, near) { const el = ED.mkBlock(a, near); el.querySelectorAll('img').forEach(im => { const p = pend.find(x => x.path === im.getAttribute('src')); if (p) { im.setAttribute('data-src', p.path); im.src = p.url; } }); blockEditable(el); return el; }

  // ---------- 4. 主選單順序 ----------
  let nd = null;
  function navDown(e) { if (!on || e.button > 0) return; const li = e.target.closest('.nav ul > li'); if (!li || li.querySelector('[data-acct]')) return; nd = { id: e.pointerId, li, x: e.clientX, y: e.clientY, moved: false }; }
  function navMove(e) {
    if (!nd || e.pointerId !== nd.id) return; if (!nd.moved && Math.hypot(e.clientX - nd.x, e.clientY - nd.y) < 7) return;
    if (!nd.moved) { nd.moved = true; nd.li.classList.add('ed-navdrag'); try { nd.li.setPointerCapture(e.pointerId); } catch (err) { } const s = getSelection(); if (s) s.removeAllRanges(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
    e.preventDefault(); const ul = nd.li.parentElement, lis = Array.from(ul.children).filter(x => x !== nd.li && !x.querySelector('[data-acct]')); let best = null, bd = 1e9;
    lis.forEach(x => { const r = x.getBoundingClientRect(), d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)); if (d < bd) { bd = d; best = { x, r }; } });
    if (!best) return; const sameRow = e.clientY >= best.r.top && e.clientY <= best.r.bottom, after = sameRow ? e.clientX > best.r.left + best.r.width / 2 : e.clientY > best.r.top + best.r.height / 2;
    const ref = after ? best.x.nextSibling : best.x; if (ref !== nd.li && nd.li.nextSibling !== ref) ul.insertBefore(nd.li, ref);
  }
  function navUp(e) {
    if (!nd || e.pointerId !== nd.id) return; const d = nd; nd = null; d.li.classList.remove('ed-navdrag'); if (!d.moved) return;
    const ul = d.li.parentElement, acct = Array.from(ul.children).find(x => x.querySelector('[data-acct]')); if (acct) ul.appendChild(acct);
    E.nav = Array.from(ul.children).map(li => { const a = li.querySelector('a'); return a && !a.hasAttribute('data-acct') ? a.getAttribute('href') : null; }).filter(Boolean);
    ED.navApply(E.nav); navTouched = true; mark();
  }

  // ---------- 存檔 ----------
  const b64utf8 = s => { const u = new TextEncoder().encode(s); let b = ''; u.forEach(c => { b += String.fromCharCode(c); }); return btoa(b); };
  const unb64utf8 = s => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0)));
  function tidy(doc) { const P = doc.pages || {}; Object.keys(P).forEach(k => { const p = P[k]; if (p.text && !Object.keys(p.text).length) delete p.text; if (p.add && !p.add.length) delete p.add; if (p.order && !p.order.length) delete p.order; if (p.img && !Object.keys(p.img).length) delete p.img; if (!Object.keys(p).length) delete P[k]; }); return doc; }
  async function save(reset) {
    const A = await auth(), s = sess(), btn = $('.ed-save', bar); btn.disabled = true;
    try {
      const pat = await A.loadPAT(s); if (!pat) throw new Error('這台瀏覽器還沒有 GitHub 寫入權限（PAT）：請先到管理後台設定一次。');
      for (let i = 0; i < pend.length; i++) { say('上傳圖片 ' + (i + 1) + '／' + pend.length + '…'); await A.ghPutB64(pat, pend[i].path, pend[i].b64, 'editor: upload ' + pend[i].path); }
      pend = [];
      let done = null;
      for (let k = 0; k < 3 && !done; k++) {
        say('寫入網站…'); const cur = await A.ghGet(pat, FILE); let R = blank(); if (cur && cur.content) { try { R = JSON.parse(unb64utf8(cur.content)); } catch (e) { R = blank(); } }
        R.schema = 'bnasdaq-edits/1'; R.pages = R.pages || {};
        if (reset) { delete R.pages[PAGE]; } else { ['*', PAGE].forEach(key => { const mine = (E.pages || {})[key]; if (mine && Object.keys(mine).length) R.pages[key] = mine; else delete R.pages[key]; }); if (navTouched) R.nav = E.nav || []; }
        R.updated = new Date().toISOString(); tidy(R);
        const out = await A.ghPutAt(pat, FILE, JSON.stringify(R, null, 1) + '\n', 'editor: ' + (reset ? '還原 ' : '更新 ') + PAGE, cur ? cur.sha : undefined);
        if (!out.conflict) done = R;
      }
      if (!done) throw new Error('網站上的內容剛好被別處改過，請再按一次儲存。');
      for (const p of gone) { try { await A.ghDelete(pat, p, 'editor: remove ' + p); } catch (e) { /* 刪不掉不影響發布 */ } } gone = [];
      try { localStorage.setItem('bn-edits-local', JSON.stringify(done)); } catch (e) { }
      E = JSON.parse(JSON.stringify(done)); dirty = false; navTouched = false; say('已發布：全站約 3 分鐘後生效（這台瀏覽器已經先套用）。', 'ok'); $('.ed-n', bar).textContent = '';
      if (reset) location.reload();
    } catch (err) { say(err.message || String(err), 'err'); btn.disabled = false; }
  }

  // ---------- 開關 ----------
  async function enter() {
    if (on) return; say('');
    try {
      await loadStatic(); const base = ED.state.doc; E = base ? JSON.parse(JSON.stringify(base)) : blank(); E.pages = E.pages || {};
      on = true; document.documentElement.classList.add('ed-on'); bar.classList.add('open'); $('.ed-go', bar).hidden = true; $('.ed-panel', bar).hidden = false;
      ED.state.keys.forEach(k => { if (k.el.__edPend && k.el.__edZh) { k.el.innerHTML = ED.clean(k.el.__edZh); k.el.__edPend = false; k.el.setAttribute('data-ed-t', '1'); } });   // 還在等翻譯、畫面先留原文的段落：編輯時要看到實際存的內容
      textOn(); $$('.ed-block').forEach(blockEditable); tools(); imgTools(); $('.ed-save', bar).disabled = true; $('.ed-n', bar).textContent = '';
      say('點文字直接改；每個區塊左上角的工具列可以拖曳、上下移、插入新區塊；主選單的項目直接拖曳。改完按「儲存並發布」。');
    } catch (err) { say('無法進入編輯者模式：' + (err.message || err), 'err'); }
  }
  function leave() { if (dirty && !confirm('還有沒儲存的修改，確定離開？（離開後修改不會保留）')) return; if (dirty) { location.reload(); return; } on = false; document.documentElement.classList.remove('ed-on'); textOff(); $$('.ed-imgbar').forEach(x => x.remove()); $$('img[data-ed-img]').forEach(im => { im.style.opacity = ''; }); try { ED.imgApply((E.pages || {})[PAGE] || {}); } catch (e) { } $$('.ed-bar').forEach(x => x.remove()); $$('.ed-host').forEach(x => x.classList.remove('ed-host')); bar.classList.remove('open'); $('.ed-go', bar).hidden = false; $('.ed-panel', bar).hidden = true; }
  function init() {
    bar = document.createElement('div'); bar.className = 'ed-ui ed-top';
    bar.innerHTML = '<button type="button" class="ed-ui ed-go">✎ 編輯者模式</button><div class="ed-panel" hidden><b>編輯者模式</b><span class="ed-n"></span><span class="ed-msg" role="status" aria-live="polite"></span>'
      + '<span class="ed-acts"><button type="button" class="ed-ui ed-save" disabled>儲存並發布</button><button type="button" class="ed-ui ed-reset">還原這一頁</button><button type="button" class="ed-ui ed-exit">離開</button></span></div>';
    document.body.appendChild(bar);
    $('.ed-go', bar).addEventListener('click', enter); $('.ed-exit', bar).addEventListener('click', leave); $('.ed-save', bar).addEventListener('click', () => save(false));
    $('.ed-reset', bar).addEventListener('click', () => { if (confirm('把「這一頁」還原成原本的樣子？（這一頁改過的文字、區塊順序、插入的區塊都會移除；主選單與頁首頁尾不受影響）')) { E.pages = E.pages || {}; delete E.pages[PAGE]; save(true); } });
    document.addEventListener('input', onInput, true); document.addEventListener('keydown', onKey, true); document.addEventListener('paste', onPaste, true); document.addEventListener('click', noNav, true); document.addEventListener('click', barClick, true);
    document.addEventListener('pointerdown', dragStart, true); document.addEventListener('pointermove', dragMove, true); document.addEventListener('pointerup', dragEnd, true); document.addEventListener('pointercancel', dragEnd, true);
    document.addEventListener('pointerdown', navDown, true); document.addEventListener('pointermove', navMove, { capture: true, passive: false }); document.addEventListener('pointerup', navUp, true); document.addEventListener('pointercancel', navUp, true);
    window.addEventListener('beforeunload', e => { if (on && dirty) { e.preventDefault(); e.returnValue = ''; } });
    // 2026-12-24 站主：編輯者模式也可以切換語言——切換會重新載入，載入後自動回到編輯者模式
    try { if (sessionStorage.getItem('bn-ed-reopen')) { sessionStorage.removeItem('bn-ed-reopen'); enter(); } } catch (e) { }
  }
  BN.editor = { enter, leave, state: () => ({ on, dirty, E, pend: pend.length }) };
  if (ED.ready) init(); else document.addEventListener('bn:edits', init, { once: true });
})();
