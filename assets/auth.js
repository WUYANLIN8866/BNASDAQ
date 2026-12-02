/* BNASDAQ 帳號／加密／GitHub 寫入（純前端；帳號檔 data/accounts.json 只存雜湊與包裝後的金鑰）
   - 密碼驗證：PBKDF2-SHA256（310,000 次）→ 32 bytes → base64 與 accounts.json 的 auth.hash 比對
   - 規則金鑰 CK：以「密碼派生金鑰（另一個 salt）」用 AES-GCM 包裝，存在每個帳號的 wrap 欄位；登入後解開 CK → 解密 data/rules.enc.json → 在瀏覽器執行規則
  - 第 2 版規則（rules.enc.json 有 ek 欄位）：CK 先解開 data/rules-key.json 的 RSA 私鑰，再解開規則的一次性金鑰；發布規則只需要公鑰
   - 管理員寫入：GitHub Contents API（fine-grained PAT，只存在管理員自己的瀏覽器，且以 CK 加密）
   - 個人金鑰 UK：登入時由密碼導出、只放在這次登入的 session；會員持有資產跨裝置同步用它加密（assets/mh-core.js）
   - 更改密碼（2026-11-23）：流程在 assets/pwchange.js；這裡提供帶版本寫入（ghPutAt）與「等待生效的新密碼」登入（pendingCred） */
(function () {
  'use strict';
  const REPO = 'WUYANLIN8866/BNASDAQ';
  const API = 'https://api.github.com/repos/' + REPO + '/contents/';
  const ITER = 310000;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = { enc: u8 => btoa(String.fromCharCode(...u8)), dec: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)) };
  const b64utf8 = { enc: str => { const u = enc.encode(str); let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(bin); }, dec: s => dec.decode(b64.dec(s.replace(/\n/g, ''))) };
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));

  async function pbkdf2(password, saltU8, iter, bits) {
    const km = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltU8, iterations: iter }, km, bits));
  }
  async function aesKey(raw, usages) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, usages || ['encrypt', 'decrypt']); }
  async function aesEnc(raw, dataU8) { const iv = rnd(12); const k = await aesKey(raw, ['encrypt']); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, dataU8)); return { iv: b64.enc(iv), ct: b64.enc(ct) }; }
  async function aesDec(raw, ivB64, ctB64) { const k = await aesKey(raw, ['decrypt']); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.dec(ivB64) }, k, b64.dec(ctB64))); }

  // ---------- accounts file ----------
  async function fetchJSON(path) {
    try { const r = await fetch(path + '?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) return await r.json(); } catch (e) { }
    // fallback: GitHub API (immediately after the admin writes, Pages may still be deploying)
    const r = await fetch(API + path + '?ref=main&t=' + Date.now(), { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('無法讀取 ' + path);
    const j = await r.json(); return JSON.parse(b64utf8.dec(j.content));
  }
  // pat（選填，管理後台用）：帶權杖讀 GitHub 那一份——不受未登入每小時 60 次的限制，一定拿得到檔案版本（_sha；存檔時用來確認沒有蓋掉別人的修改）
  async function fetchAccounts(pat) {
    // prefer the API copy when it is newer (the Pages copy may lag a deploy)
    let site = null, api = null;
    try { const r = await fetch('data/accounts.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) site = await r.json(); } catch (e) { }
    for (const auth of pat ? [true, false] : [false]) {   // 帶權杖讀不到（例如權杖過期）就照舊不帶權杖讀
      try { const r = await fetch(API + 'data/accounts.json?ref=main&t=' + Date.now(), { headers: Object.assign({ Accept: 'application/vnd.github+json' }, auth ? { Authorization: 'Bearer ' + pat } : {}), cache: 'no-store' }); if (r.ok) { const j = await r.json(); api = JSON.parse(b64utf8.dec(j.content)); api._sha = j.sha; break; } } catch (e) { }
    }
    // GitHub 那一份讀得到就用它：它是 main 分支的最新版本，網站那一份只會一樣或較舊（部署需要時間）。
    //   （2026-11-23 以前是比兩份的「更新時間」；那個時間是寫入端裝置的時鐘，兩台裝置時鐘有落差時可能誤選到較舊的網站那一份，再存檔就會把別人的修改蓋掉。）
    if (api) return api; if (site) return site; throw new Error('無法讀取帳號資料，請稍後再試。');
  }

  // ---------- 等待生效的新密碼（2026-11-23「更改密碼」；assets/pwchange.js） ----------
  // 會員送出更改密碼後，新密碼要等管理員登入、由管理員的瀏覽器寫進帳號檔，才會在所有裝置生效（本站沒有伺服器，會員自己寫不進帳號檔）。
  // 送出的那台裝置會把新的驗證資料記在 localStorage 'bn-pwc:' + 帳號＝{ base, at, rec: { auth, wrap } }——內容和之後公開在帳號檔裡的一樣
  //   （密碼雜湊＋用新密碼包裝的主金鑰），所以在那台裝置上新密碼馬上就能登入；瀏覽器的密碼管理員先換成新密碼也不會被擋在門外。
  // 只在「帳號檔還是送出當時那一份」（base＝當時的 auth.salt）時採用：帳號檔一變（新密碼已生效，或管理員另外重設）這份就作廢。
  // 帳號不存在、已停用時走不到這裡；管理員帳號不走這條路（管理員改密碼是直接寫入）。超過 30 天沒生效也作廢。
  const PEND = 'bn-pwc:', PEND_MS = 30 * 864e5;
  function pendingCred(rec) {
    try {
      const p = JSON.parse(localStorage.getItem(PEND + rec.user) || 'null'), a = p && p.rec && p.rec.auth, w = p && p.rec && p.rec.wrap;
      if (!a || !w || rec.role === 'admin' || p.base !== rec.auth.salt || !(Date.now() - Date.parse(p.at) < PEND_MS)) return null;
      if (![a.salt, a.hash, w.salt, w.iv, w.ct].every(x => typeof x === 'string' && x)) return null;
      return { auth: { salt: a.salt, iter: ITER, hash: a.hash }, wrap: { salt: w.salt, iter: ITER, iv: w.iv, ct: w.ct } };
    } catch (e) { return null; }
  }

  // ---------- login ----------
  async function login(user, password) {
    const db = await fetchAccounts();
    const rec = (db.accounts || []).find(a => a.user.toLowerCase() === user.trim().toLowerCase());
    if (!rec) throw new Error('帳號或密碼錯誤。');
    if (rec.active === false) throw new Error('此帳號已停用，請聯絡管理員。');
    const h = b64.enc(await pbkdf2(password, b64.dec(rec.auth.salt), rec.auth.iter || ITER, 256));
    let cred = rec;   // 用哪一份驗證資料登入：帳號檔那一份，或這台裝置上「等待生效的新密碼」（見下方 pendingCred）
    if (h !== rec.auth.hash) {
      const p = pendingCred(rec);
      if (!p || b64.enc(await pbkdf2(password, b64.dec(p.auth.salt), ITER, 256)) !== p.auth.hash) throw new Error('帳號或密碼錯誤。');
      cred = p;
    }
    const wk = await pbkdf2(password, b64.dec(cred.wrap.salt), cred.wrap.iter || ITER, 256);
    let ck;
    try { ck = await aesDec(wk, cred.wrap.iv, cred.wrap.ct); }
    catch (e) { if (cred === rec) throw e; try { localStorage.removeItem(PEND + rec.user); } catch (e2) { } throw new Error('帳號或密碼錯誤。'); }
    // 個人金鑰 UK＝SHA-256('bnasdaq-user-key-v1|' ‖ 包裝金鑰)：只能由這個帳號的密碼導出，其他會員算不出來（CK 是全體會員共用的，UK 不是）。
    // 用途：加密要跨裝置同步的個人資料（會員持有資產，見 assets/mh-core.js）。密碼被重設或更改後，UK 會換一把。
    const lab = enc.encode('bnasdaq-user-key-v1|'), buf = new Uint8Array(lab.length + wk.length); buf.set(lab); buf.set(wk, lab.length);
    const uk = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    // 模型權限（見下方「模型權限」）：這個帳號可以看到哪些模型，登入時先記在 session；會員專區、每日市場分析每次開啟都會重讀帳號檔更新
    const models = modelsOf(rec); let codes = null;
    try { codes = codesOf(models, await strategies()); } catch (e) { codes = null; }
    const sess = { user: rec.user, role: rec.role, ck: b64.enc(ck), uk: b64.enc(uk), ts: Date.now(), models, codes };
    sessionStorage.setItem('bn-session', JSON.stringify(sess));
    return sess;
  }

  // ---------- 模型權限（2026-11-22 站主：在管理後台控制每個帳號可以看到哪幾個模型的資訊，預設只看得到入門模型） ----------
  // data/accounts.json 每個帳號的 models＝這個帳號可以看到的模型，存的是 data/strategies.json 的 role（fund、sat、sat2、sat3…），
  //   不是策略代號：代號改名時授權不用跟著改。沒有 models 欄位＝預設 DEFAULT_MODELS（只有 fund＝入門模型）；管理員固定可以看全部。
  // session 裡：models＝role 清單（管理員是 '*'）、codes＝對應的策略代號（給 assets/site.js 判斷「會員專屬」名稱要不要顯示）。
  // 範圍：會員登入後才看得到的模型資訊（會員專區的本月持有、下月機率、翻轉價位、策略差額；每日市場分析的模型影響；會員專屬模型的名稱與數字）。
  //   公開頁面本來就對所有訪客公開的回測，不受這個設定影響。
  // 這一層是顯示權限（決定畫面顯示哪些模型）；會員規則仍以會員共用的主金鑰（CK）加密，每個模型各自加密屬於另一階段的工作。
  const DEFAULT_MODELS = ['fund'];
  let STRATP = null;
  function strategies() {   // 公開的策略登記：[{ role, code, section, … }]
    if (!STRATP) STRATP = fetch('data/strategies.json?t=' + Date.now(), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('無法讀取模型清單（' + r.status + '）'); return r.json(); })
      .then(j => (j.strategies || []).filter(x => x && x.role && x.code)).catch(e => { STRATP = null; throw e; });
    return STRATP;
  }
  // 模型顯示順序（2026-11-24 站主：讓管理員可以更改模型顯示順序）：管理後台存在 data/site.json 的 model_order（策略代號的陣列）。
  //   會員專區的模型卡片與本月持有、會員持有資產的策略差額、管理後台的訊號明細與模型權限、每日市場分析的管理員專區都照這個順序；
  //   沒列到的模型排在後面（維持專案 B 區的順序）。公開頁的回測圖不受影響（線的顏色跟著策略走）。
  let ORDP = null;
  function modelOrder() {
    if (!ORDP) ORDP = fetch('data/site.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : {}).then(j => Array.isArray(j.model_order) ? j.model_order.filter(x => typeof x === 'string') : []).catch(() => []);
    return ORDP;
  }
  function sortModels(list, order, key) {   // key：取出策略代號的函式（預設 x.id）；order 裡找不到的照原順序排在後面
    const k = key || (x => x.id), ix = new Map((order || []).map((c, i) => [c, i]));
    return (list || []).map((x, i) => [x, i]).sort((a, b) => { const ia = ix.has(k(a[0])) ? ix.get(k(a[0])) : 1e6 + a[1], ib = ix.has(k(b[0])) ? ix.get(k(b[0])) : 1e6 + b[1]; return ia - ib; }).map(p => p[0]);
  }
  function modelsOf(rec) { return rec.role === 'admin' ? '*' : Array.isArray(rec.models) ? rec.models.filter(x => typeof x === 'string') : DEFAULT_MODELS.slice(); }
  function codesOf(models, list) { return list.filter(x => models === '*' || models.indexOf(x.role) >= 0).map(x => x.code); }
  // g＝grants() 的結果；st＝規則裡的一條策略（{ id：策略代號, ref：專案節次 }）。代號對不上時（規則與公開頁改名的時間差）改用節次對照
  function allowed(g, st) {
    if (!g) return false; if (g.models === '*') return true;
    const x = g.list.find(s => s.code === st.id) || g.list.find(s => s.section && s.section === st.ref);
    return !!x && g.models.indexOf(x.role) >= 0;
  }
  // 重讀帳號檔，確認這次登入的帳號現在可以看到哪些模型：回傳 { models, codes, list }。
  //   帳號已被刪除或停用 → 清掉這次登入並重新載入（會員頁會回到登入頁，公開頁變回訪客畫面）。
  //   權限和登入時記下的不同（管理員剛改過；或是這次改版前就登入的舊 session）→ 更新 session 後重新載入一次，讓整頁用同一份權限重畫。
  async function grants(sess) {
    const [db, list] = await Promise.all([fetchAccounts(), strategies()]);
    const rec = (db.accounts || []).find(a => a.user === sess.user);
    const hold = () => new Promise(() => { });   // 頁面正在重新載入：不再往下畫
    if (!rec || rec.active === false) { sessionStorage.removeItem('bn-session'); location.reload(); return hold(); }
    const models = modelsOf(rec), codes = codesOf(models, list), g = { models, codes, list };
    if (JSON.stringify([sess.role, sess.models, sess.codes]) !== JSON.stringify([rec.role, models, codes])) {
      sess.role = rec.role; sess.models = models; sess.codes = codes;
      let again = false;
      try {
        sessionStorage.setItem('bn-session', JSON.stringify(sess));
        const last = +sessionStorage.getItem('bn-grants-reload') || 0;   // 保險：10 秒內最多重新載入一次，避免任何意外造成一直重整
        if (Date.now() - last > 10000) { sessionStorage.setItem('bn-grants-reload', String(Date.now())); again = true; }
      } catch (e) { again = false; }
      if (again) { location.reload(); return hold(); }
    }
    return g;
  }
  function session() { try { return JSON.parse(sessionStorage.getItem('bn-session') || 'null'); } catch (e) { return null; } }
  function logout() { sessionStorage.removeItem('bn-session'); location.href = 'login.html'; }
  function require(role) { const s = session(); if (!s || (role && s.role !== role && s.role !== 'admin')) { location.replace('login.html?next=' + encodeURIComponent(location.pathname.split('/').pop())); return null; } return s; }

  // ---------- rules ----------
  async function loadRules(sess) {
    if (window.BN_RULES) return window.BN_RULES;
    const r = await fetch('data/rules.enc.json?t=' + Date.now(), { cache: 'no-store' }); const j = await r.json();
    let src, pk = null;
    if (j.ek) {
      // 第 2 版：規則用一次性 AES 金鑰加密，該金鑰再用「會員規則公鑰」（RSA-OAEP-SHA256）包裝；
      // 對應的私鑰以會員主金鑰（CK）加密後存在 data/rules-key.json，所以只有登入的會員能解開，而發布規則的一方不需要任何秘密
      const kf = await (await fetch('data/rules-key.json?t=' + Date.now(), { cache: 'no-store' })).json();
      pk = await crypto.subtle.importKey('pkcs8', await aesDec(b64.dec(sess.ck), kf.priv.iv, kf.priv.ct), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
      const dk = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, pk, b64.dec(j.ek)));
      src = dec.decode(await aesDec(dk, j.iv, j.ct));
      // 規則用到的金融環境月資料（data/macro.enc.json，GitHub Actions 每天由 FRED 公開資料產生、用同一把會員規則公鑰加密）；
      // 沒有或解不開時設為 null，由規則自己決定怎麼處理（例如沿用規則內建的歷史資料）
      try {
        const mj = await (await fetch('data/macro.enc.json?t=' + Date.now(), { cache: 'no-store' })).json();
        const mk = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, pk, b64.dec(mj.ek.member)));
        window.BN_MACRO = JSON.parse(dec.decode(await aesDec(mk, mj.iv, mj.ct)));
      } catch (e) { window.BN_MACRO = null; }
    } else {
      src = dec.decode(await aesDec(b64.dec(sess.ck), j.iv, j.ct));
    }
    (new Function(src))();
    if (!window.BN_RULES) throw new Error('規則載入失敗');
    // 第 2 版金融環境月資料（規則表示需要時才載入；同樣由 GitHub Actions 每天由 FRED 公開資料產生、用會員規則公鑰加密）：
    //   data/macro2.enc.json＝最新；data/macro2/asof-YYYY-MM.enc.json＝各月月底定案檔（寫一次不再改，所以可以讓瀏覽器快取），清單在 data/macro2/index.json。
    // 結果放在 window.BN_MACRO2＝{ ready, latest, asof }；某一份讀不到就是 null，清單讀不到 ready＝false，由規則決定怎麼處理（不會拿別的月份的資料頂替）
    if (pk && window.BN_RULES.macroAfter) {
      const dec2 = async (url, opt) => { const mj = await (await fetch(url, opt)).json(); const mk = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, pk, b64.dec(mj.ek.member))); return JSON.parse(dec.decode(await aesDec(mk, mj.iv, mj.ct))); };
      const M2 = { ready: false, latest: null, asof: {} };
      try { M2.latest = await dec2('data/macro2.enc.json?t=' + Date.now(), { cache: 'no-store' }); } catch (e) { M2.latest = null; }
      try {
        const r2 = await fetch('data/macro2/index.json?t=' + Date.now(), { cache: 'no-store' });
        const months = r2.status === 404 ? [] : ((await r2.json()).months || []);
        if (r2.status !== 404 && !r2.ok) throw new Error('index ' + r2.status);
        await Promise.all(months.filter(m => m > window.BN_RULES.macroAfter).map(async m => { try { M2.asof[m] = await dec2('data/macro2/asof-' + m + '.enc.json'); } catch (e) { M2.asof[m] = null; } }));
        M2.ready = true;
      } catch (e) { M2.ready = false; }
      window.BN_MACRO2 = M2;
    }
    window.BN_RULES._src = src;
    return window.BN_RULES;
  }

  // ---------- account records (admin) ----------
  async function makeRecord(user, password, role, ckRaw, note) {
    const sa = rnd(16), sw = rnd(16);
    const hash = b64.enc(await pbkdf2(password, sa, ITER, 256));
    const wk = await pbkdf2(password, sw, ITER, 256);
    const w = await aesEnc(wk, ckRaw);
    return { user, role, created: new Date().toISOString().slice(0, 10), active: true, note: note || '', auth: { salt: b64.enc(sa), iter: ITER, hash }, wrap: { salt: b64.enc(sw), iter: ITER, iv: w.iv, ct: w.ct } };
  }
  // ---------- 管理員查看密碼（2026-11-19 使用者要求：管理員要能看到、編輯、刪除所有帳號的帳號密碼） ----------
  // 密碼驗證仍只用雜湊（auth.hash）；另外為管理員存一份「只有管理員解得開」的密碼副本：
  //   accounts.json 頂層 view＝{ pub：RSA-OAEP-3072 公鑰, owner：管理員帳號, priv：私鑰（pkcs8）用管理員的個人金鑰 UK 以 AES-GCM 包裝 }
  //   每個帳號 pv＝用 view.pub 加密的密碼（RSA-OAEP-SHA256）。會員只有共用的 CK，沒有管理員的 UK，所以解不開別人的密碼。
  //   管理員改自己的密碼時，UK 會換，私鑰要用新 UK 重新包裝（rewrapView）。
  const OAEP = { name: 'RSA-OAEP', hash: 'SHA-256' };
  async function ukFrom(password, wrap) {
    const wk = await pbkdf2(password, b64.dec(wrap.salt), wrap.iter || ITER, 256);
    const lab = enc.encode('bnasdaq-user-key-v1|'), buf = new Uint8Array(lab.length + wk.length); buf.set(lab); buf.set(wk, lab.length);
    return new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  }
  async function viewSetup(sess) {
    const kp = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const pub = b64.enc(new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey)));
    const pk8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
    const w = await aesEnc(b64.dec(sess.uk), pk8);
    return { schema: 'bnasdaq-pwview/1', alg: 'RSA-OAEP-3072-SHA256', owner: sess.user, created: new Date().toISOString().slice(0, 10), pub, priv: w };
  }
  async function sealPw(view, password) {
    const k = await crypto.subtle.importKey('spki', b64.dec(view.pub), OAEP, false, ['encrypt']);
    return b64.enc(new Uint8Array(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, k, enc.encode(password))));
  }
  let VIEWKEY = null;
  async function openPw(view, sess, pv) {
    if (!view || !pv) return null;
    if (!VIEWKEY || VIEWKEY.pub !== view.pub) {
      const pk8 = await aesDec(b64.dec(sess.uk), view.priv.iv, view.priv.ct);
      VIEWKEY = { pub: view.pub, key: await crypto.subtle.importKey('pkcs8', pk8, OAEP, false, ['decrypt']) };
    }
    return dec.decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, VIEWKEY.key, b64.dec(pv)));
  }
  async function rewrapView(view, sess, newPassword, newRec) {   // 管理員自己的密碼改了：用新 UK 重新包裝私鑰
    const pk8 = await aesDec(b64.dec(sess.uk), view.priv.iv, view.priv.ct);
    return Object.assign({}, view, { priv: await aesEnc(await ukFrom(newPassword, newRec.wrap), pk8) });
  }
  function genPassword() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'; const u = rnd(14); return Array.from(u, x => A[x % A.length]).join(''); }

  // ---------- GitHub writes (admin PAT) ----------
  async function savePAT(sess, pat) { const e = await aesEnc(b64.dec(sess.ck), enc.encode(pat)); localStorage.setItem('bn-pat', JSON.stringify(e)); }
  // 2026-11-19 使用者：「用管理員權限在網頁新增刪除修改帳號，不用特別需要跑 GitHub」→ PAT 另存一份在 accounts.json 的 adminPat
  // （用管理員的個人金鑰 UK 加密，只有管理員解得開）；任何裝置登入管理員後自動取用，不必每台瀏覽器重新貼。
  async function patBox(ukB64OrU8, pat, owner) { const k = typeof ukB64OrU8 === 'string' ? b64.dec(ukB64OrU8) : ukB64OrU8; return Object.assign({ owner, saved: new Date().toISOString().slice(0, 10) }, await aesEnc(k, enc.encode(pat))); }
  async function loadPAT(sess) {
    try { const e = JSON.parse(localStorage.getItem('bn-pat') || 'null'); if (e) return dec.decode(await aesDec(b64.dec(sess.ck), e.iv, e.ct)); } catch (err) { }
    try {
      if (sess.role !== 'admin' || !sess.uk) return null;
      const db = await fetchAccounts(), box = db.adminPat;
      if (!box || box.owner !== sess.user) return null;
      const pat = dec.decode(await aesDec(b64.dec(sess.uk), box.iv, box.ct));
      try { await savePAT(sess, pat); } catch (e) { }
      return pat;
    } catch (err) { return null; }
  }
  function clearPAT() { localStorage.removeItem('bn-pat'); }
  async function ghGet(pat, path) { const r = await fetch(API + path + '?ref=main&t=' + Date.now(), { headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat } }); if (r.status === 404) return null; if (!r.ok) throw new Error('GitHub 讀取失敗（' + r.status + '）'); return await r.json(); }
  async function ghPut(pat, path, text, message) {
    const cur = await ghGet(pat, path);
    const body = { message, content: b64utf8.enc(text), branch: 'main' }; if (cur && cur.sha) body.sha = cur.sha;
    const r = await fetch(API + path, { method: 'PUT', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) { } throw new Error('GitHub 寫入失敗（' + r.status + '）' + (m ? '：' + m : '')); }
    return await r.json();
  }
  // 帶版本寫入（2026-11-23）：sha＝讀取當時的檔案版本。檔案在那之後被別處改過 → GitHub 拒絕（409），回傳 { conflict: true }，不會蓋掉別人的修改。
  //   沒給 sha（讀取當時拿不到版本）→ 和 ghPut 一樣先查目前版本再寫。成功回傳 { sha：寫入後的新版本 }。
  //   用在帳號檔：會員更改密碼由管理員的瀏覽器自動套用，可能和管理後台的其他修改同時發生（admin.html 的 saveDB、assets/pwchange.js）。
  async function ghPutAt(pat, path, text, message, sha) {
    let at = sha; if (!at) { const cur = await ghGet(pat, path); at = cur && cur.sha; }
    const body = { message, content: b64utf8.enc(text), branch: 'main' }; if (at) body.sha = at;
    const r = await fetch(API + path, { method: 'PUT', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 409) return { conflict: true };
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) { } if (r.status === 422 && /sha|does not match/i.test(m || '')) return { conflict: true }; throw new Error('GitHub 寫入失敗（' + r.status + '）' + (m ? '：' + m : '')); }
    let j = null; try { j = await r.json(); } catch (e) { }
    return { sha: (j && j.content && j.content.sha) || '' };
  }
  // 二進位檔（圖片）：content 為 base64（不經 UTF-8 轉換）
  async function ghPutB64(pat, path, b64content, message) {
    const cur = await ghGet(pat, path);
    const body = { message, content: b64content, branch: 'main' }; if (cur && cur.sha) body.sha = cur.sha;
    const r = await fetch(API + path, { method: 'PUT', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) { } throw new Error('GitHub 上傳失敗（' + r.status + '）' + (m ? '：' + m : '')); }
    return await r.json();
  }
  async function ghDelete(pat, path, message) {
    const cur = await ghGet(pat, path); if (!cur || !cur.sha) return null;
    const r = await fetch(API + path, { method: 'DELETE', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat, 'Content-Type': 'application/json' }, body: JSON.stringify({ message, sha: cur.sha, branch: 'main' }) });
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) { } throw new Error('GitHub 刪除失敗（' + r.status + '）' + (m ? '：' + m : '')); }
    return await r.json();
  }
  async function ghTest(pat) { const r = await fetch('https://api.github.com/repos/' + REPO, { headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat } }); if (!r.ok) throw new Error('PAT 無法讀取 repo（' + r.status + '）'); const j = await r.json(); if (!j.permissions || !j.permissions.push) throw new Error('PAT 沒有寫入權限（Contents: Read and write）'); return j; }
  async function ghDispatch(pat, wf, inputs) { const r = await fetch('https://api.github.com/repos/' + REPO + '/actions/workflows/' + (wf || 'site.yml') + '/dispatches', { method: 'POST', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + pat, 'Content-Type': 'application/json' }, body: JSON.stringify(inputs ? { ref: 'main', inputs } : { ref: 'main' }) }); if (r.status !== 204) throw new Error('無法觸發更新（' + r.status + '）；PAT 需要 Actions: Read and write'); }

  window.BN = window.BN || {};
  BN.auth = { REPO, ITER, DEFAULT_MODELS, strategies, modelOrder, sortModels, modelsOf, codesOf, allowed, grants, patBox, ukFrom, viewSetup, sealPw, openPw, rewrapView, login, session, logout, require, loadRules, fetchJSON, fetchAccounts, makeRecord, genPassword, savePAT, loadPAT, clearPAT, ghGet, ghPut, ghPutAt, ghPutB64, ghDelete, ghTest, ghDispatch, aesEnc, aesDec, pbkdf2, b64, rnd };
})();
