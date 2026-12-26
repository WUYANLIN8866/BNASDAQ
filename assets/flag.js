/* BNASDAQ｜旗艦模型（BNASDAQ-26113）的數字只給開通的會員看（2026-12-26）
   - 旗艦模型的回測序列、參數檢驗統計與頁面上寫死的旗艦數字都不以明文放在網站上：
     assets/bt-sat3.js（每月延伸的序列）與 assets/flag-fixed.js（固定不變的部分）只有密文，由 scripts/flagship.py 產生。
     加密方式同會員規則（data/rules-key.json 的公鑰包一次性金鑰）；私鑰以會員主金鑰加密，登入後才解得開。
   - 沒登入、或登入但沒開通旗艦模型：這支程式什麼都不下載，BN.V3＝false，各頁把旗艦的欄位顯示成「會員專屬」、圖上不畫。
   - 開通的會員與管理員：第一次開頁時下載並解開，存在這個分頁的 sessionStorage（關掉分頁或登出就沒了），重新載入一次後照常顯示。
   - 必須在 site.js、bt.js 之後，period.js 之前載入。 */
(function () {
  'use strict';
  const BN = window.BN = window.BN || {}, KEY = 'bn-flag', CODE = 'BNASDAQ-26113', TTL = 6 * 3600e3;
  const FILES = ['assets/bt-sat3.js', 'assets/flag-fixed.js'];
  BN.V3 = false;
  const store = { get(k) { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }, del(k) { try { sessionStorage.removeItem(k); } catch (e) { } } };
  const S = store.get('bn-session');
  if (!S || !S.ck || !BN.canSee || !BN.canSee(CODE)) { store.del(KEY); return; }

  // ---- 套用：把旗艦序列接回 BT、SAT3_NB，並把頁面上「會員專屬」的段落換回完整內容 ----
  function apply(d) {
    const T = window.BT, s = d.series, p = d.fixed.ext30;
    if (T && T.eq && s) {
      T.eq.sat3 = s.eq; T.daily.sat3 = s.daily; T.first = Object.assign(T.first || {}, s.first); T.sw = Object.assign(T.sw || {}, { sat3: s.sw });
      if (p) {
        T.eq.sat3_30 = s.eq.map((v, i) => i < p.m0 ? null : i < p.m0 + p.eq.length ? p.eq[i - p.m0] : v);
        T.daily.sat3_30 = s.daily.map((v, j) => j < p.j0 ? null : j < p.j0 + p.daily.length ? p.daily[j - p.j0] : v);
        T.first = Object.assign(T.first, { sat3_30: p.first });
      }
    }
    window.SAT3_NB = d.fixed.nb;
    BN.V3 = true; BN.flagWalk = d.fixed.walk;
    const page = location.pathname.split('/').pop() || 'index.html', X = (d.fixed.text || {})[page] || {}, en = !!(BN.i18n && BN.i18n.lang === 'en');
    const fill = () => document.querySelectorAll('[data-fl]').forEach(el => {
      const t = X[el.getAttribute('data-fl')]; if (!t) return;
      if (en) el.setAttribute('data-i18n-skip', '');
      el.innerHTML = en ? t.en : t.zh;   // 內容是站方自己加密的檔案（AES-GCM 會驗證沒被改過）
      el.querySelectorAll('[data-mo]').forEach(x => { x.textContent = CODE; });   // 走到這裡的都是開通的會員，名稱直接顯示代號
    });
    fill(); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
  }
  const c = store.get(KEY);
  if (c && c.u === S.user && c.d && Date.now() - c.ts < TTL) { try { apply(c.d); return; } catch (e) { console.error(e); store.del(KEY); } }

  // ---- 第一次：下載、解開、記住、重新載入 ----
  const b64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0)), sub = crypto.subtle;
  const aes = async (raw, iv, ct) => new Uint8Array(await sub.decrypt({ name: 'AES-GCM', iv: b64(iv) }, await sub.importKey('raw', raw, 'AES-GCM', false, ['decrypt']), b64(ct)));
  (async () => {
    const kf = await (await fetch('data/rules-key.json', { cache: 'no-cache' })).json();
    const pk = await sub.importKey('pkcs8', await aes(b64(S.ck), kf.priv.iv, kf.priv.ct), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
    const [series, fixed] = await Promise.all(FILES.map(async f => {
      const s = await (await fetch(f, { cache: 'no-cache' })).text(), j = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
      return JSON.parse(new TextDecoder().decode(await aes(new Uint8Array(await sub.decrypt({ name: 'RSA-OAEP' }, pk, b64(j.ek))), j.iv, j.ct)));
    }));
    const last = +(store.get('bn-flag-reload') || 0);   // 保險：20 秒內最多重新載入一次
    if (store.set(KEY, { u: S.user, ts: Date.now(), d: { series, fixed } }) && Date.now() - last > 20000) { store.set('bn-flag-reload', Date.now()); location.reload(); }
  })().catch(e => { console.warn('旗艦模型資料暫時解不開：', e && e.message); });
})();
