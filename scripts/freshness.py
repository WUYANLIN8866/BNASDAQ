#!/usr/bin/env python3
"""BNASDAQ｜全站資料新鮮度看門（公開資料的日期檢查，不含任何策略內容）

2026-12-02 站主：「網站歷史機率走勢沒有更新到最新日期。請檢索所有網站的功能及資料，確認所有在今天應該有最新資料的地方都要有，
並確保每日更新。我不想再看到相同問題出現，請徹底根除並且啟動至少兩種的備援解決方案」。

盤點結果：網站的資料分別由十個 GitHub 流程與幾個 Claude 排程更新，但 (1) GitHub 自己的排程在這個 repo 會晚 3～10 小時、甚至整班略過；
(2) 每支抓資料的程式失敗時都「保留原檔、照常部署」；(3) 沒有任何東西在檢查「現在網站上的資料是不是最新」。所以某一班沒跑、某個來源失敗，
要等到有人看到畫面不對才會發現。這支程式補上第 (3) 點，並自動補抓：

  check：逐項比對「應該到哪一天／多久以內」和「實際到哪裡」（清單見 CHECKS；每一項都寫明顯示在哪一頁、由哪個流程負責）。
  watch：check 之後，替每一個落後的項目啟動負責的流程（同一個流程 20 分鐘內不重複啟動、補不回來就越試越慢（最多 6 小時一次）、已經在跑就不啟動），
         並把結果寫到 status 分支的 freshness.json（只留最新一筆 commit；管理後台「資料新鮮度」讀它）。

狀態：ok＝最新；fixing＝落後、已啟動補抓；stale＝補抓 2 次以上、超過 45 分鐘仍然落後（要人看：來源壞了或今天休市）；warn＝提醒（不啟動任何東西）。
誰來啟動 watch（.github/workflows/watchdog.yml），三個互相獨立的來源，任何一個活著就會跑：
  1. 盤中報價流程 heatmap-live.yml（台股、美股盤前到盤後都在跑）每 20 分鐘啟動一次；
  2. 公司 Agent 每小時巡檢 agents.yml（由 Claude 排程每小時準時啟動，含週末）跑完後啟動一次；
  3. watchdog.yml 自己的 GitHub 排程（會延遲，當最後一道）。
另外 Claude 排程「BNASDAQ 資料新鮮度看門」定時啟動 watch 並在仍然落後時通知站主（不靠 GitHub 排程）。

用法：python3 scripts/freshness.py check [--now 2026-12-02T02:02:00Z] [--offline] [--json]
      python3 scripts/freshness.py watch          （在 GitHub Actions 裡：GITHUB_REPOSITORY、GITHUB_TOKEN）
      結束碼：check＝落後（fixing／stale）的項目數（上限 100）；watch 一律 0（看門自己不能讓流程失敗）。
"""
import os, sys, json, time, base64, datetime as dt, urllib.request, urllib.error
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UTC, ET, TPE = dt.timezone.utc, ZoneInfo('America/New_York'), ZoneInfo('Asia/Taipei')
REPO = os.environ.get('GITHUB_REPOSITORY') or 'WUYANLIN8866/BNASDAQ'
RAW = 'https://raw.githubusercontent.com/' + REPO + '/'
SITE_URL = 'https://bnasdaq.com/'
STATUS_BRANCH, STATUS_FILE = 'status', 'freshness.json'
RETRY_MIN, RETRY_MAX, STALE_MIN, STALE_TRIES = 20, 360, 45, 2

# 紐約證交所休市日（整天休市）。來源：NYSE 公告的 2026～2028 年休市日；每年底要補下一年（check 會在清單快用完時提醒）。
US_HOLIDAYS = set('''
2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25
2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24
2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25
'''.split())
US_HOLIDAYS_UNTIL = '2028-12-31'


def log(*a):
    print('[freshness]', *a, flush=True)


def iso(t):
    return t.astimezone(UTC).strftime('%Y-%m-%dT%H:%M:%SZ')


def parse_ts(s):
    """各種寫法的時間 → datetime（UTC）；讀不懂回 None。接受 UNIX 秒、2026-12-01T22:42:07Z、2026-12-02T08:56:03+08:00、2026-12-01T10:58Z、2026-12-01。"""
    if s is None or s == '':
        return None
    if isinstance(s, (int, float)):
        return dt.datetime.fromtimestamp(s, UTC)
    s = str(s).strip()
    for f in ('%Y-%m-%dT%H:%M:%SZ', '%Y-%m-%dT%H:%MZ', '%Y-%m-%dT%H:%M:%S.%fZ'):
        try:
            return dt.datetime.strptime(s, f).replace(tzinfo=UTC)
        except ValueError:
            pass
    try:
        t = dt.datetime.fromisoformat(s)
        return t.astimezone(UTC) if t.tzinfo else t.replace(tzinfo=UTC)
    except ValueError:
        return None


# ---------- 交易日 ----------
def us_td(d):
    return d.weekday() < 5 and d.isoformat() not in US_HOLIDAYS


def us_last_closed(now, grace_min=0):
    """最近一個已經收盤、而且收盤後過了 grace_min 分鐘的美股交易日（美東 16:00 收盤；提早收盤日照 16:00 算，只會晚一點才要求）。"""
    t = now.astimezone(ET)
    for back in range(12):
        d = (t - dt.timedelta(days=back)).date()
        if us_td(d) and dt.datetime(d.year, d.month, d.day, 16, 0, tzinfo=ET) + dt.timedelta(minutes=grace_min) <= now:
            return d
    return None


def us_prev_td(d):
    d -= dt.timedelta(days=1)
    while not us_td(d):
        d -= dt.timedelta(days=1)
    return d


def us_extended_open(now):
    """現在是不是美股有報價的時段（交易日美東 04:10～19:50；頭尾各留 10 分鐘）。"""
    t = now.astimezone(ET)
    return us_td(t.date()) and dt.time(4, 10) <= t.time() <= dt.time(19, 50)


def tw_last_closed(now, grace_min=0):
    """最近一個已經收盤的台股平日（13:30；這裡不知道台股休市日，所以用到它的檢查都只算提醒，除非盤中報價證明那天有開盤）。"""
    t = now.astimezone(TPE)
    for back in range(8):
        d = (t - dt.timedelta(days=back)).date()
        if d.weekday() < 5 and dt.datetime(d.year, d.month, d.day, 13, 30, tzinfo=TPE) + dt.timedelta(minutes=grace_min) <= now:
            return d
    return None


def tw_open(now):
    t = now.astimezone(TPE)
    return t.weekday() < 5 and dt.time(9, 10) <= t.time() <= dt.time(13, 25)


def edition(now):
    """每日市場分析現在應該是哪一版（2026-11-27 站主定案，台北時間）：04:00～12:00 早上版、12:00～20:00 下午版、20:00～隔天 04:00 晚上版。
    回傳 (版名, 這一版開始的時間)。"""
    t = now.astimezone(TPE)
    h = t.hour
    name, start_h = ('早上版', 4) if 4 <= h < 12 else ('下午版', 12) if 12 <= h < 20 else ('晚上版', 20)
    start = t.replace(hour=start_h, minute=0, second=0, microsecond=0)
    if name == '晚上版' and h < 4:
        start -= dt.timedelta(days=1)
    return name, start


# ---------- 讀資料 ----------
class Src:
    """main 分支的檔案讀本機 checkout；其他分支與正式站用 HTTP（offline 時跳過）。"""

    def __init__(self, root=ROOT, offline=False, fetch=None):
        self.root, self.offline, self.fetch, self.cache = root, offline, fetch, {}

    def local(self, path):
        try:
            with open(os.path.join(self.root, path), encoding='utf-8') as f:
                return json.load(f)
        except Exception:  # noqa
            return None

    def http(self, url):
        if url in self.cache:
            return self.cache[url]
        j = None
        if self.fetch:
            j = self.fetch(url)
        elif not self.offline:
            for k in range(2):
                try:
                    req = urllib.request.Request(url + ('&' if '?' in url else '?') + 't=' + str(int(time.time() // 60)), headers={'User-Agent': 'bnasdaq-freshness', 'Cache-Control': 'no-cache'})
                    with urllib.request.urlopen(req, timeout=20) as r:
                        j = json.loads(r.read().decode('utf-8')); break
                except Exception as e:  # noqa
                    j = None; err = repr(e)[:120]
                    time.sleep(1 + k)
            if j is None:
                log('讀不到', url, err)
        self.cache[url] = j
        return j

    def branch(self, br, path):
        return self.http(RAW + br + '/' + path)

    def site(self, path):
        return self.http(SITE_URL + path)


def age_min(now, ts):
    t = parse_ts(ts)
    return None if t is None else (now - t).total_seconds() / 60


def C(cid, name, where, fix, have, need, ok, sev='hard', note=''):
    """一項檢查的結果。sev：hard＝落後就補抓、補不回來要通知；soft＝落後就補抓，但補不回來只算提醒（可能休市）；info＝只提醒。"""
    return dict(id=cid, name=name, where=where, fix=fix, have='' if have is None else str(have), need=str(need), ok=bool(ok), sev=sev, note=note)


def run_checks(now, S):
    out = []
    add = out.append
    us30, us45 = us_last_closed(now, 30), us_last_closed(now, 45)
    need30, need45 = us30.isoformat(), us45.isoformat()

    # --- 行情（會員專區、管理後台、歷史機率走勢、首頁資料日期）---
    mk = S.local('data/market.json') or {}
    cur = mk.get('current') or {}
    add(C('market', 'QQQ 行情（月線＋本月逐日）', '會員專區、管理後台、每日分析管理員專區、個股對比', 'site.yml', mk.get('asof'), need30, (mk.get('asof') or '') >= need30))
    if (mk.get('asof') or '') == need30:
        add(C('market_final', 'QQQ 最新一天是收盤價（不是盤中價）', '會員專區的正式判斷、換月', 'site.yml', '收盤價' if cur.get('final') else '盤中價', '收盤價', cur.get('final') is True))
    md = S.local('data/market_daily.json') or {}
    add(C('market_daily', 'QQQ 逐日收盤', '會員專區 歷史機率走勢', 'site.yml', md.get('asof'), need30, (md.get('asof') or '') >= need30))
    fh = S.local('data/qqq_fhs.json') or {}
    add(C('fhs', 'QQQ 波動檔', '會員專區 下月機率、歷史機率走勢', 'site.yml', fh.get('asof'), need30, (fh.get('asof') or '') >= need30,
          note='' if fh.get('sig_asof') else '舊格式（沒有 sig_asof）：下一次更新後補上'))
    if mk.get('asof') and fh.get('asof'):
        add(C('fhs_sync', '行情檔與波動檔同一天', '會員專區 歷史機率走勢', 'site.yml', fh.get('asof'), mk.get('asof'), fh.get('asof') == mk.get('asof') or not us_extended_open(now) and fh.get('asof') >= need30 and mk.get('asof') >= need30, sev='soft'))
    hm = S.local('data/heatmap/latest.json') or {}
    add(C('heatmap', '市值熱力圖收盤快照', '每日市場分析 市值熱力圖', 'site.yml', hm.get('session'), need45, (hm.get('session') or '') >= need45))
    home = S.local('data/home.json') or {}
    m_need = (us30.replace(day=1) - dt.timedelta(days=1)).strftime('%Y-%m')
    first_td = us30.replace(day=1)
    while not us_td(first_td):
        first_td += dt.timedelta(days=1)
    if us30 >= first_td:   # 新月份第一個交易日收盤後，首頁回測要延伸到上個月底
        add(C('home', '首頁回測延伸到上個月底', '首頁走勢圖與績效表', 'site.yml', home.get('end'), m_need, (home.get('end') or '') >= m_need))

    # --- 公債 ---
    us_tsy = us_last_closed(now, 240)   # 財政部美東傍晚公布
    tsy = S.local('data/treasury.json') or {}
    lag_ok = lambda have: bool(have) and have >= us_prev_td(us_tsy).isoformat()   # 債市另有休市日（哥倫布日、退伍軍人節）：落後一個交易日只提醒
    h = tsy.get('asof') or ''
    add(C('treasury', '美國公債殖利率', '個股目標價試算、公司深度分析', 'site.yml', h, us_tsy.isoformat(), h >= us_tsy.isoformat(), sev='hard' if not lag_ok(h) else 'soft'))
    add(C('treasury_src', '公債殖利率來源是財政部（全部期別）', '個股目標價試算（用最接近年數的殖利率折現）', 'site.yml', '%d 個期別' % len(tsy.get('tenors') or {}), '8 個期別以上', len(tsy.get('tenors') or {}) >= 8, sev='soft',
          note='只有 3～4 個期別＝財政部來源失敗、正在用 Yahoo 備援'))
    tc = S.local('data/treasury_curve.json') or {}
    h = (tc.get('rows') or [['']])[-1][0]
    add(C('treasury_curve', '公債殖利率曲線', '每日市場分析 債市', 'site.yml', h, us_tsy.isoformat(), h >= us_tsy.isoformat(), sev='hard' if not lag_ok(h) else 'soft'))

    # --- 各市場最新收盤 ---
    tl = S.local('data/tw/latest.json') or {}
    asof = tl.get('asof') or {}
    add(C('latest_us', '美股最新收盤（比較清單）', '個股對比、研究與回測、定期定額、投資組合透視', 'tw-latest.yml', asof.get('US'), need45, (asof.get('US') or '') >= need45))
    uc = S.local('data/lt/us-close.json') or {}
    add(C('us_close', '美股全部代號最新收盤', '投資組合透視、會員持有資產', 'tw-latest.yml', uc.get('asof'), need45, (uc.get('asof') or '') >= need45))
    tw_need = tw_last_closed(now, 60)
    twl = S.branch('heatmap-live', 'tw.json') or {}
    traded = (twl.get('session') or '') == tw_need.isoformat()   # 盤中報價的交易日就是這一天＝那天台股有開盤（隔天開盤後就沒有這個證據了，改算提醒）
    for k, nm in (('TW', '台股上市最新收盤'), ('TWO', '台股上櫃最新收盤')):
        add(C('latest_' + k.lower(), nm, '個股對比、投資組合透視、會員持有資產', 'tw-latest.yml', asof.get(k), tw_need.isoformat(), (asof.get(k) or '') >= tw_need.isoformat(), sev='hard' if traded else 'soft',
              note='' if traded else '台股休市日會顯示落後一天（這裡沒有台股休市日曆）'))
    px = S.local('data/lt/px.json') or {}
    a = age_min(now, px.get('updated'))
    add(C('lt_px', 'ETF 成分股與股價（透視用）', '投資組合透視', 'lookthrough.yml', px.get('updated'), '4 天內', a is not None and a <= 4 * 1440, sev='soft'))

    # --- 每日市場分析（Claude 排程產生，不是 GitHub 流程）---
    ix = S.local('data/daily/index.json') or {}
    t = now.astimezone(TPE)
    today = t.date().isoformat()
    ed, ed_start = edition(now)
    rep_day = ed_start.astimezone(TPE).date().isoformat() if ed != '晚上版' or t.hour >= 20 else (t.date() - dt.timedelta(days=1)).isoformat()
    latest = ix.get('latest') or ''
    rep = S.local('data/daily/' + latest + '.json') or {} if latest else {}
    head = str(rep.get('headline') or '')
    have_ed = next((x for x in ('早上版', '下午版', '晚上版') if head.startswith(x)), '（沒有標版別）')
    since = (now - ed_start).total_seconds() / 60
    add(C('daily_date', '每日市場分析：今天的報告', '每日市場分析', 'claude:daily', latest, rep_day, latest >= rep_day or since < 150))
    add(C('daily_edition', '每日市場分析：版別符合現在的時段', '每日市場分析', 'claude:daily', (latest + ' ' + have_ed).strip(), rep_day + ' ' + ed, (latest >= rep_day and have_ed == ed) or since < 150,
          note='每一版產生約需 2 小時；時段開始 150 分鐘內不算落後'))
    us_rep = us_last_closed(now, 150)
    add(C('daily_session', '每日市場分析：指數表是最近一個收盤日', '每日市場分析 指數表、一週趨勢', 'claude:daily', rep.get('session'), us_rep.isoformat(), (rep.get('session') or '') >= us_rep.isoformat(), sev='info',
          note='早上版 03:52 產生（04:00 上線）時美股還沒收盤；2026-12-02 起台北 05:24 另有「收盤後補版」把今天的報告換成剛收盤的交易日。收盤後 150 分鐘還沒換＝補版沒跑成功（03:52 那一版仍在線上，最新點位看各表「最新」欄）'))

    # --- 即時資料（heatmap-live、agents-live 分支）---
    if not S.offline or S.fetch:
        nw = S.branch('heatmap-live', 'news.json') or {}
        a = age_min(now, nw.get('at'))
        add(C('news', '即時新聞', '每日市場分析 即時新聞、即時頁', 'news.yml', '讀不到' if a is None else '%d 分鐘前' % a, '80 分鐘內', a is not None and a <= 80))
        if us_extended_open(now):
            ul = S.branch('heatmap-live', 'us.json') or {}
            xs = [age_min(now, (S.branch('heatmap-live', f) or {}).get('at')) for f in ('us_pre.json', 'us_post.json')] + [age_min(now, ul.get('at'))]
            xs = [x for x in xs if x is not None]
            a = min(xs) if xs else None
            add(C('live_us', '美股即時報價（盤前／盤中／盤後）', '全站即時股價、熱力圖、會員專區即時機率', 'heatmap-live.yml:US', '讀不到' if a is None else '%d 分鐘前' % a, '12 分鐘內', a is not None and a <= 12))
        if tw_open(now):
            a = age_min(now, twl.get('at'))
            add(C('live_tw', '台股即時報價', '全站即時股價、熱力圖', 'heatmap-live.yml:TW', '讀不到' if a is None else '%d 分鐘前' % a, '12 分鐘內', a is not None and a <= 12, sev='soft', note='台股休市日會顯示落後'))
        ag = S.branch('agents-live', 'status.json') or {}
        a = age_min(now, ag.get('at'))
        add(C('agents', '公司 Agent 每小時巡檢', '公司深度分析、個股頁新聞', 'agents.yml', '讀不到' if a is None else '%d 分鐘前' % a, '130 分鐘內', a is not None and a <= 130))
        # --- 正式站是不是最新的部署（資料先進 main、再部署；部署卡住時 main 新、網站舊）---
        sm = S.site('data/market.json')
        if sm is not None:
            lag = age_min(now, mk.get('updated'))
            behind = (sm.get('asof') or '', sm.get('updated') or '') < (mk.get('asof') or '', mk.get('updated') or '')
            add(C('deploy', '正式站已部署 main 的最新資料', '全站（bnasdaq.com）', 'site.yml', (sm.get('asof') or '') + ' ' + (sm.get('updated') or ''), (mk.get('asof') or '') + ' ' + (mk.get('updated') or ''),
                  not behind or (lag is not None and lag < 25), note='main 更新後 25 分鐘內不算落後'))
        else:
            add(C('deploy', '正式站讀得到', '全站（bnasdaq.com）', '', '讀不到', '讀得到', False, sev='info', note='看門所在的機器讀不到正式站（不一定是網站壞了）'))

    # --- 官方數據公布後抓到了沒（scripts/release_due.py）---
    try:
        sys.path.insert(0, os.path.join(ROOT, 'scripts'))
        import release_due as rd
        cal, tj, st = S.local('data/release-calendar.json'), S.local('data/daily-topics.json'), S.local('data/macro-status.json')
        if cal and tj and st:
            go, wait = rd.due(now, cal, tj.get('topics') or [], st)
            pend = go + wait
            add(C('macro', '官方數據公布後已抓到', '會員專區與管理後台的條件狀態', 'site.yml', '還沒抓到：' + '、'.join(c for c, _ in pend) if pend else '都抓到了', '都抓到了', not go, note='FRED 還沒更新時會顯示等待' if wait and not go else ''))
            a = age_min(now, st.get('last_ok'))
            add(C('macro_ok', '金融環境資料最近一次抓取成功', '會員專區與管理後台', 'site.yml', st.get('last_ok'), '36 小時內', a is not None and a <= 36 * 60 or bool(st.get('frozen')), note='月底凍結中' if st.get('frozen') else ''))
    except Exception as e:  # noqa
        add(C('macro', '官方數據公布檢查', '管理後台', '', '檢查失敗 ' + repr(e)[:80], '', True, sev='info'))
    finally:
        if sys.path and sys.path[0].endswith('scripts'):
            sys.path.pop(0)

    # --- 每週資料與其他 ---
    for path, cid, nm, wf in (('data/fund/NVDA.json', 'fund', '個股基本面（每週）', 'fund.yml'), ('data/company/NVDA.json', 'company', '公司分析資料（每週）', 'company.yml')):
        j = S.local(path) or {}
        a = age_min(now, j.get('updated'))
        add(C(cid, nm, '個股目標價試算、公司分析', wf, j.get('updated'), '9 天內', a is not None and a <= 9.5 * 1440, sev='soft'))
    rs = S.local('data/rules-status.json') or {}
    add(C('rules', '會員規則同步狀態', '會員專區', '', rs.get('state'), 'ok', rs.get('state') == 'ok', sev='info', note=str(rs.get('note') or '')))
    add(C('calendar', '美股休市日曆涵蓋未來 60 天', '這支看門程式', '', US_HOLIDAYS_UNTIL, (now + dt.timedelta(days=60)).date().isoformat(), (now + dt.timedelta(days=60)).date().isoformat() <= US_HOLIDAYS_UNTIL, sev='info',
          note='快用完時請在 scripts/freshness.py 的 US_HOLIDAYS 補下一年'))
    return out


# ---------- 狀態（跨次記住每一項落後多久、補抓幾次）----------
def merge(now, checks, prev):
    old = {c['id']: c for c in (prev or {}).get('checks') or []}
    for c in checks:
        o = old.get(c['id']) or {}
        if c['ok']:
            c.update(state='ok', since='', tries=0, last_try='')
            continue
        still = o.get('state') in ('fixing', 'stale', 'warn') and o.get('since')
        c['since'] = o['since'] if still else iso(now)
        c['tries'], c['last_try'] = (int(o.get('tries') or 0), o.get('last_try') or '') if still else (0, '')
        mins = age_min(now, c['since']) or 0
        if c['sev'] == 'info':
            c['state'] = 'warn'
        elif c['tries'] >= STALE_TRIES and mins >= STALE_MIN:
            c['state'] = 'stale' if c['sev'] == 'hard' else 'warn'
        else:
            c['state'] = 'fixing'
    return checks


def plan(now, checks):
    """要啟動哪些流程：{(workflow, inputs 的 JSON): [檢查代號…]}。claude: 開頭的不是 GitHub 流程（由 Claude 排程看門處理）。同一個流程 RETRY_MIN 分鐘內不重複。"""
    todo = {}
    for c in checks:
        if c['ok'] or not c['fix'] or c['sev'] == 'info' or c['fix'].startswith('claude:'):
            continue
        a = age_min(now, c.get('last_try'))
        if a is not None and a < min(RETRY_MAX, RETRY_MIN * 2 ** min(int(c.get('tries') or 0), 6)):   # 補不回來的（來源壞了、休市）越試越慢：20、40、80… 分鐘，最多 6 小時一次
            continue
        wf, _, arg = c['fix'].partition(':')
        todo.setdefault((wf, json.dumps({'market': arg} if arg else {})), []).append(c['id'])
    return todo


def summary(checks):
    n = {k: sum(1 for c in checks if c.get('state') == k) for k in ('ok', 'fixing', 'stale', 'warn')}
    n['total'] = len(checks)
    return n


def table(checks):
    mark = {'ok': '✅', 'fixing': '🔧', 'stale': '❌', 'warn': '⚠️'}
    rows = ['%s %-16s 實際 %-28s 應該 %-24s %s%s' % (mark.get(c.get('state'), '❌' if not c['ok'] else '✅'), c['id'], c['have'][:28], c['need'][:24], c['name'], ('｜' + c['note']) if c['note'] and not c['ok'] else '') for c in checks]
    return '\n'.join(rows)


# ---------- GitHub ----------
def gh(method, path, body=None, token=None):
    req = urllib.request.Request('https://api.github.com/repos/' + REPO + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + (token or os.environ['GITHUB_TOKEN']), 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'bnasdaq-freshness'})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        return e.code, {'message': e.read()[:200].decode('utf8', 'replace')}
    except Exception as e:  # noqa
        return 0, {'message': repr(e)[:200]}


def busy(wf):
    st, j = gh('GET', f'/actions/workflows/{wf}/runs?per_page=8')
    return st == 200 and any(r.get('status') != 'completed' and r.get('event') in ('workflow_dispatch', 'schedule') for r in j.get('workflow_runs') or [])


def publish(text):
    """status 分支只留最新一筆 commit（不觸發部署）。"""
    readme = '# status\n\n這個分支由 `.github/workflows/watchdog.yml`（scripts/freshness.py）自動覆寫，只留最新一筆 commit：`freshness.json`＝全站資料新鮮度。請勿手動修改。\n'
    st, t = gh('POST', '/git/trees', {'tree': [{'path': STATUS_FILE, 'mode': '100644', 'type': 'blob', 'content': text}, {'path': 'README.md', 'mode': '100644', 'type': 'blob', 'content': readme}]})
    if st != 201:
        log('發布失敗（tree）', st, t.get('message')); return False
    st, c = gh('POST', '/git/commits', {'message': 'freshness ' + time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()), 'tree': t['sha'], 'parents': []})
    if st != 201:
        log('發布失敗（commit）', st, c.get('message')); return False
    st, r = gh('PATCH', '/git/refs/heads/' + STATUS_BRANCH, {'sha': c['sha'], 'force': True})
    if st in (404, 422):
        st, r = gh('POST', '/git/refs', {'ref': 'refs/heads/' + STATUS_BRANCH, 'sha': c['sha']})
    if st not in (200, 201):
        log('發布失敗（ref）', st, r.get('message')); return False
    return True


def watch(now):
    S = Src()
    prev = None
    st, j = gh('GET', f'/contents/{STATUS_FILE}?ref={STATUS_BRANCH}')
    if st == 200 and j.get('content'):
        try:
            prev = json.loads(base64.b64decode(j['content']).decode('utf-8'))
        except Exception:  # noqa
            prev = None
    checks = merge(now, run_checks(now, S), prev)
    actions = list((prev or {}).get('actions') or [])
    for (wf, inputs), ids in plan(now, checks).items():
        if busy(wf):
            ok, why = None, '已經有一班在跑'
        else:
            s2, r = gh('POST', f'/actions/workflows/{wf}/dispatches', {'ref': 'main', 'inputs': json.loads(inputs)})
            ok, why = s2 in (200, 204), '' if s2 in (200, 204) else '啟動失敗 %s %s' % (s2, str(r.get('message'))[:80])
        for c in checks:
            if c['id'] in ids:
                c['last_try'] = iso(now)
                if ok:
                    c['tries'] = int(c.get('tries') or 0) + 1
        actions.append(dict(at=iso(now), workflow=wf + (' ' + inputs if inputs != '{}' else ''), why=ids, ok=ok, note=why))
        log('補抓', wf, inputs, ids, '→', '已啟動' if ok else why)
    for c in checks:   # 啟動之後重算狀態（tries 變了）
        if not c['ok'] and c['sev'] != 'info':
            mins = age_min(now, c['since']) or 0
            c['state'] = ('stale' if c['sev'] == 'hard' else 'warn') if c['tries'] >= STALE_TRIES and mins >= STALE_MIN else 'fixing'
    out = dict(schema='bnasdaq-freshness/1', checked=iso(now), at=int(now.timestamp()), by=os.environ.get('GITHUB_EVENT_NAME') or 'manual', run=os.environ.get('GITHUB_RUN_ID') or '',
               summary=summary(checks), ok=all(c['state'] in ('ok', 'warn') for c in checks), checks=checks, actions=actions[-40:],
               note='全站資料新鮮度（scripts/freshness.py）；公開資料的日期檢查，不含任何策略內容。')
    print(table(checks)); log('結果', out['summary'])
    if not publish(json.dumps(out, ensure_ascii=False, separators=(',', ':'))):
        log('狀態檔沒有寫成功（下一次再寫）')
    p = os.environ.get('GITHUB_STEP_SUMMARY')
    if p:
        with open(p, 'a', encoding='utf-8') as f:
            f.write('### 資料新鮮度 ' + iso(now) + '\n\n| 狀態 | 項目 | 實際 | 應該 | 顯示在 |\n|---|---|---|---|---|\n' + ''.join(
                '| %s | %s | %s | %s | %s |\n' % ({'ok': '✅', 'fixing': '🔧 補抓中', 'stale': '❌ 落後', 'warn': '⚠️'}[c['state']], c['name'], c['have'], c['need'], c['where']) for c in checks))
    return 0


def main(argv):
    mode = argv[1] if len(argv) > 1 else 'check'
    now = dt.datetime.now(UTC)
    if '--now' in argv:
        now = parse_ts(argv[argv.index('--now') + 1])
    if mode == 'watch':
        try:
            return watch(now)
        except Exception as e:  # noqa：看門自己不能讓流程紅燈
            import traceback; traceback.print_exc(); log('看門失敗：', repr(e)[:200]); return 0
    checks = merge(now, run_checks(now, Src(offline='--offline' in argv)), None)
    if '--json' in argv:
        print(json.dumps(dict(checked=iso(now), summary=summary(checks), checks=checks), ensure_ascii=False, indent=1))
    else:
        print('資料新鮮度', iso(now), '（台北 ' + now.astimezone(TPE).strftime('%m-%d %H:%M') + '）'); print(table(checks)); print(summary(checks))
    return min(100, sum(1 for c in checks if c['state'] in ('fixing', 'stale')))


if __name__ == '__main__':
    sys.exit(main(sys.argv))
