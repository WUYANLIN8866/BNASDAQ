// 語言（英文預設、每個帳號各自設定）測試。用法：cd scripts/tests/pwchange && python3 make_test_site.py && node ../i18n/t_i18n.js
// 對象：assets/i18n.js、assets/i18n/en-*.js、assets/site.js 的「會員專屬」標籤。測試站、假 GitHub 與登入方式同 scripts/tests/pwchange（見該資料夾 README）。
const L = require('../pwchange/lib'); const { check } = L;
const CJK = /[\u3400-\u9fff]/;
const PAGES = ['index', 'about', 'daily', 'research', 'dca', 'taiwan', 'valuation', 'lookthrough', 'calculator', 'explore', 'risk', 'faq', 'data', 'news', 'plans', 'search', 'login', 'member', 'admin', '404'];
const st = p => p.evaluate(() => ({ lang: document.documentElement.lang, title: document.title, btn: (document.querySelector('.langbtn') || {}).textContent, nav: (document.querySelector('#mainmenu a') || {}).textContent, h1: (document.querySelector('h1') || {}).textContent, body: document.body.innerText }));
(async () => {
  const srv = await L.serve(L.SITE, L.PORT), E = await L.boot(), PW = L.SEC.pw;
  try {
    // 1. 訪客：預設英文
    let c = await E.ctx({ lang: 'none' }), p = await E.page(c, 'guest');
    await c.addInitScript(() => { try { if (localStorage.getItem('bn-lang') === 'none') localStorage.removeItem('bn-lang'); } catch (e) { } });
    await p.goto(L.BASE + 'index.html'); await p.waitForTimeout(1500); let s = await st(p);
    check('訪客第一次來：<html lang="en">', s.lang === 'en', s.lang);
    check('分頁標題是英文', s.title === 'Home | BNASDAQ', s.title);
    check('主選單第一項是 Home', s.nav === 'Home', s.nav);
    check('訪客有語言切換鈕「中文」，它的左邊是頁首的登入鈕（2026-12-28 站主）', s.btn === '中文' && await p.evaluate(() => { const l = document.querySelector('.brand .htools .hlogin'), b = document.querySelector('.brand .htools .langbtn'); return getComputedStyle(l).display !== 'none' && l.nextElementSibling === b && l.getBoundingClientRect().right <= b.getBoundingClientRect().left; }), s.btn);
    check('大標題沒有中文', !CJK.test(s.h1), s.h1);
    check('訪客看到 Members only、看不到 BNASDAQ-26113', /Members only/.test(s.body) && !/BNASDAQ-26113/.test(s.body));
    check('首頁金額換算成 M／B（沒有「萬」「億」）', !/[萬億]/.test(await p.evaluate(() => document.querySelector('.hero').innerText)));
    // 2. 訪客改不了中文：網址 ?lang=zh、舊的 bn-lang 記錄都不算
    await p.goto(L.BASE + 'faq.html?lang=zh'); await p.waitForTimeout(800); s = await st(p);
    check('訪客用 ?lang=zh：仍是英文', s.lang === 'en' && s.title === 'FAQ | BNASDAQ', [s.lang, s.title]);
    await p.evaluate(() => localStorage.setItem('bn-lang', 'zh')); await p.goto(L.BASE + 'faq.html'); await p.waitForTimeout(800); s = await st(p);
    check('訪客瀏覽器留有舊的中文設定（bn-lang＝zh）：仍是英文', s.lang === 'en', [s.lang, s.btn]);
    await Promise.all([p.waitForNavigation(), p.click('.langbtn')]); await p.waitForTimeout(1500); s = await st(p);
    check('訪客按「中文」：整頁變中文、按鈕變 EN、重新整理後仍是中文', s.lang === 'zh-Hant' && s.btn === 'EN' && /常見問題/.test(s.title), [s.lang, s.btn, s.title]);
    await Promise.all([p.waitForNavigation(), p.click('.langbtn')]); await p.waitForTimeout(1500); s = await st(p);
    check('訪客再按「EN」：回到英文', s.lang === 'en' && s.btn === '中文', [s.lang, s.btn]);
    await c.close();
    // 2b. 不會被「新版自動重新載入」誤判而多載一次（中文不載入字典、英文多載一支字典，兩種都不能被當成舊版）
    for (const lg of ['zh', 'en']) { c = await E.ctx({ lang: lg }); p = await E.page(c, 'nav-' + lg); let nav = 0; p.on('framenavigated', f => { if (f === p.mainFrame()) nav++; });
      await p.goto(L.BASE + 'daily.html'); await p.waitForTimeout(7000); check((lg === 'zh' ? '中文' : '英文') + '畫面開 7 秒：沒有自己重新載入', nav === 1, nav); await c.close(); }
    // 3. 帳號各自設定：M_DEF 設中文、M_TWO 維持英文（同一台瀏覽器）
    c = await E.ctx({ lang: 'en' }); p = await E.page(c, 'M_DEF');
    await E.login(p, 'M_DEF', PW.M_DEF); await p.waitForTimeout(2500); s = await st(p);
    check('M_DEF 登入：預設英文、出現切換鈕「中文」', s.lang === 'en' && /Member Area/.test(s.title) && s.btn === '中文', [s.lang, s.title, s.btn]);
    const n0 = E.gh.list(L.PRIV, 'lang1').length;
    await Promise.all([p.waitForNavigation(), p.click('.langbtn')]); await p.waitForTimeout(2500); s = await st(p);
    check('M_DEF 切到中文', s.lang === 'zh-Hant' && /會員專區/.test(s.title), [s.lang, s.title]);
    check('記在帳號名下（bn-lang:M_DEF＝zh）', await p.evaluate(() => localStorage.getItem('bn-lang:M_DEF') === 'zh'));
    const files = E.gh.list(L.PRIV, 'lang1');
    check('寫到同步用的私人 repo（lang1/ 多一個檔）', files.length === n0 + 1, files);
    check('雲端內容＝{lang:"zh"}', files.length && JSON.parse(E.gh.get(L.PRIV, files[0])).lang === 'zh');
    await p.evaluate(() => BN.auth.logout()); await p.waitForURL(/login\.html/); await p.waitForTimeout(500); s = await st(p);
    check('登出後變回英文（訪客自己的語言設定）、切換鈕是「中文」', s.lang === 'en' && s.btn === '中文', [s.lang, s.btn]);
    await E.login(p, 'M_TWO', PW.M_TWO); await p.waitForTimeout(2000); s = await st(p);
    check('同一台瀏覽器換 M_TWO 登入：英文（不受 M_DEF 影響）', s.lang === 'en', s.lang);
    await p.evaluate(() => BN.auth.logout()); await p.waitForURL(/login\.html/);
    await E.login(p, 'M_DEF', PW.M_DEF); await p.waitForTimeout(2000); s = await st(p);
    check('M_DEF 再登入：中文', s.lang === 'zh-Hant', s.lang);
    await c.close();
    // 4. 另一台裝置登入 M_DEF：跟著雲端變中文
    c = await E.ctx({ lang: 'en' }); p = await E.page(c, 'M_DEF@2');
    await E.login(p, 'M_DEF', PW.M_DEF); await p.waitForTimeout(6000); s = await st(p);
    check('另一台裝置登入 M_DEF：自動換成中文', s.lang === 'zh-Hant' && /會員專區/.test(s.title), [s.lang, s.title]);
    await c.close();
    // 5. 管理員英文：看得到 BNASDAQ-26113；管理後台主內容維持中文
    c = await E.ctx({ lang: 'en' }); p = await E.page(c, 'ADMIN_T');
    await E.login(p, 'ADMIN_T', PW.ADMIN_T); await p.goto(L.BASE + 'index.html'); await p.waitForTimeout(2500); s = await st(p);
    check('管理員英文首頁：顯示 BNASDAQ-26113 原名', /BNASDAQ-26113/.test(s.body) && s.lang === 'en');
    await p.goto(L.BASE + 'admin.html'); await p.waitForTimeout(3000);
    check('管理後台：選單英文、主內容維持中文', await p.evaluate(() => document.querySelector('#mainmenu a').textContent === 'Home' && /[\u3400-\u9fff]/.test(document.querySelector('main').innerText)));
    await c.close();
    // 6. 英文全站巡一遍：0 個程式錯誤；長文區以外不留中英夾雜的句子
    let visits = 0; const errs = [], mixed = [], over = [];
    for (const who of ['guest', 'M_ALL', 'ADMIN_T']) for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      c = await E.ctx({ viewport: vp, lang: 'en' }); p = await E.page(c, 'en:' + who + '@' + vp.width);
      if (who !== 'guest') await E.login(p, who, PW[who]);
      for (const pg of PAGES) {
        const e0 = E.errors.length; await p.goto(L.BASE + pg + '.html', { waitUntil: 'load' }); await p.waitForTimeout(pg === 'member' || pg === 'admin' || pg === 'daily' ? 6000 : 1200); visits++;
        E.errors.slice(e0).forEach(e => errs.push(who + ' ' + pg + ': ' + e.text.slice(0, 140)));
        const r = await p.evaluate(() => { const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const el = n.parentElement, v = n.nodeValue; if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.nodeName) || el.closest('[data-i18n-skip],[translate="no"],main.i18n-zh')) continue; if (/[\u3400-\u9fff]{2}/.test(v) && /[A-Za-z]{4,} [A-Za-z]{3,}/.test(v) && n.__zh !== undefined) out.push(v.trim().slice(0, 80)); } return { out, sw: document.documentElement.scrollWidth, iw: innerWidth }; });
        r.out.forEach(x => mixed.push(who + ' ' + pg + ': ' + x));
        if (r.sw > r.iw + 1) over.push(who + '@' + vp.width + ' ' + pg + ' ' + r.sw + '>' + r.iw);
      }
      await c.close();
    }
    check('英文畫面共 ' + visits + ' 次開頁：0 個程式錯誤', errs.length === 0, errs.slice(0, 8));
    console.log('  中英夾雜的句子（翻了一部分、含公司中文名等）：' + mixed.length + ' 句'); mixed.slice(0, 40).forEach(x => console.log('     ', x));
    console.log('  橫向溢出：' + (over.join('；') || '無'));
  } catch (e) { check('測試流程沒有中斷', false, String(e && e.stack || e).slice(0, 600)); }
  await E.close(); srv.close(); process.exit(L.summary() ? 1 : 0);
})();
