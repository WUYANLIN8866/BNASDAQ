#!/usr/bin/env python3
"""scripts/freshness.py 的測試（不連網路；用法：python3 scripts/tests/freshness/test_freshness.py）
用假的資料夾與固定的時間，檢查：交易日與時段的判斷、每一種落後都抓得到、補抓的節流與狀態升級。"""
import os, sys, json, tempfile, datetime as dt
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import freshness as F

P = F.parse_ts
n_ok = n_bad = 0


def ok(c, name, extra=None):
    global n_ok, n_bad
    if c: n_ok += 1
    else: n_bad += 1
    print(('✅ ' if c else '❌ ') + name + ('' if c or extra is None else '　→ ' + str(extra)))


# ---- 交易日 ----
T = lambda s: P(s)   # 台北時間用 +08:00 寫
ok(F.us_last_closed(T('2026-12-02T10:02:00+08:00'), 30).isoformat() == '2026-12-01', '台北 12/2 10:02 → 最近收盤的美股交易日＝12/01')
ok(F.us_last_closed(T('2026-12-02T05:20:00+08:00'), 30).isoformat() == '2026-11-30', '收盤後 20 分鐘（寬限 30）→ 還是 11/30')
ok(F.us_last_closed(T('2026-12-02T05:31:00+08:00'), 30).isoformat() == '2026-12-01', '收盤後 31 分鐘 → 12/01')
ok(F.us_last_closed(T('2026-11-27T10:00:00+08:00'), 30).isoformat() == '2026-11-25', '感恩節隔天早上（台北）→ 11/25（11/26 休市）')
ok(F.us_last_closed(T('2026-12-07T10:00:00+08:00'), 30).isoformat() == '2026-12-04', '週一早上（台北）→ 上週五')
ok(F.us_last_closed(T('2026-07-07T04:31:00+08:00'), 30).isoformat() == '2026-07-06', '夏令時間：台北 04:31 → 當天已收盤（16:00 EDT＝台北 04:00）')
ok(F.edition(T('2026-12-02T10:02:00+08:00'))[0] == '早上版' and F.edition(T('2026-12-02T12:00:00+08:00'))[0] == '下午版' and F.edition(T('2026-12-03T03:59:00+08:00'))[0] == '晚上版', '每日市場分析的三個時段')
ok(F.us_extended_open(T('2026-12-02T18:00:00+08:00')) and not F.us_extended_open(T('2026-12-02T10:00:00+08:00')) and not F.us_extended_open(T('2026-12-06T22:00:00+08:00')), '美股有報價的時段（盤前到盤後；週末不算）')
ok(P('2026-12-01T10:58Z') and P(1796176867) and P('2026-12-02T08:56:03+08:00') and P('2026-11-29') and P('x') is None, '各種時間寫法都讀得懂')


# ---- 假的網站資料夾 ----
def site(**over):
    d = tempfile.mkdtemp(prefix='bn-fresh-')
    base = {
        'data/market.json': dict(asof='2026-12-01', updated='2026-12-01T22:42:07Z', current=dict(m='2026-12', final=True)),
        'data/market_daily.json': dict(asof='2026-12-01'), 'data/qqq_fhs.json': dict(asof='2026-12-01', sig_asof=0.02),
        'data/heatmap/latest.json': dict(session='2026-12-01'), 'data/home.json': dict(end='2026-11'),
        'data/treasury.json': dict(asof='2026-12-01', tenors={k: 4 for k in 'abcdefghijklm'}), 'data/treasury_curve.json': dict(rows=[['2026-11-30', 4], ['2026-12-01', 4]]),
        'data/tw/latest.json': dict(asof=dict(TW='2026-12-01', TWO='2026-12-01', US='2026-12-01')), 'data/lt/us-close.json': dict(asof='2026-12-01'),
        'data/lt/px.json': dict(updated='2026-12-01T10:58Z'), 'data/daily/index.json': dict(latest='2026-12-02'),
        'data/daily/2026-12-02.json': dict(headline='早上版：…', session='2026-12-01'),
        'data/fund/NVDA.json': dict(updated='2026-11-29'), 'data/company/NVDA.json': dict(updated='2026-11-29T02:34:57Z'), 'data/rules-status.json': dict(state='ok'),
    }
    base.update(over)
    for p, j in base.items():
        if j is None: continue
        os.makedirs(os.path.dirname(os.path.join(d, p)), exist_ok=True); json.dump(j, open(os.path.join(d, p), 'w'))
    return d


NOW = T('2026-12-02T10:02:00+08:00')
LIVE = {'heatmap-live/news.json': dict(at=NOW.timestamp() - 15 * 60), 'heatmap-live/tw.json': dict(at=NOW.timestamp() - 20, session='2026-12-02'), 'agents-live/status.json': dict(at=NOW.timestamp() - 30 * 60),
        'site:data/market.json': dict(asof='2026-12-01', updated='2026-12-01T22:42:07Z')}


def run(now=NOW, live=None, **over):
    L = dict(LIVE); L.update(live or {})
    def fetch(url):
        for k, v in L.items():
            if (k.startswith('site:') and url == F.SITE_URL + k[5:]) or url == F.RAW + k: return v
        return None
    return {c['id']: c for c in F.merge(now, F.run_checks(now, F.Src(root=site(**over), fetch=fetch)), None)}


def bad(R): return sorted(k for k, c in R.items() if not c['ok'])


R = run()
ok(bad(R) == [], '全部最新：沒有任何一項落後', bad(R))
ok(len(R) >= 26, '檢查項目數 ≥ 26', len(R))
R = run(**{'data/market_daily.json': dict(asof='2026-11-30')}); ok(bad(R) == ['market_daily'] and R['market_daily']['fix'] == 'site.yml', '逐日收盤停在 11/30 → 抓到，負責流程 site.yml', bad(R))
R = run(**{'data/qqq_fhs.json': dict(asof='2026-11-30')}); ok(set(bad(R)) == {'fhs', 'fhs_sync'}, '波動檔停在 11/30 → 抓到', bad(R))
R = run(**{'data/market.json': dict(asof='2026-12-01', updated='2026-12-01T19:58:33Z', current=dict(final=False))}); ok('market_final' in bad(R), '收盤後還是盤中價 → 抓到', bad(R))
R = run(**{'data/treasury_curve.json': dict(rows=[['2026-11-30', 4]])}); ok(bad(R) == ['treasury_curve'], '殖利率曲線停在 11/30 → 抓到（今天實際的情況）', bad(R))
R = run(**{'data/treasury.json': dict(asof='2026-12-01', tenors={'3m': 4, '5y': 4, '10y': 4, '30y': 4})}); ok(bad(R) == ['treasury_src'], '殖利率只有 4 個期別（財政部來源失敗、用備援）→ 抓到（今天實際的情況）', bad(R))
R = run(**{'data/daily/2026-12-02.json': dict(headline='早上版：…', session='2026-11-30')}); ok(bad(R) == ['daily_session'] and R['daily_session']['fix'].startswith('claude:'), '早上版的指數表還是 11/30 收盤 → 抓到（今天實際的情況）', bad(R))
R = run(now=T('2026-12-02T15:00:00+08:00')); ok('daily_edition' in bad(R), '下午 3 點還是早上版 → 抓到', bad(R))
R = run(now=T('2026-12-02T13:30:00+08:00')); ok('daily_edition' not in bad(R), '下午版時段剛開始 90 分鐘（還在產生）→ 不算落後', bad(R))
R = run(**{'data/daily/index.json': dict(latest='2026-12-01')}); ok('daily_date' in bad(R), '今天的報告還沒出 → 抓到', bad(R))
R = run(live={'heatmap-live/news.json': dict(at=NOW.timestamp() - 200 * 60)}); ok(bad(R) == ['news'] and R['news']['fix'] == 'news.yml', '即時新聞 200 分鐘沒更新 → 抓到', bad(R))
R = run(live={'agents-live/status.json': dict(at=NOW.timestamp() - 300 * 60)}); ok(bad(R) == ['agents'], '公司巡檢 5 小時沒跑 → 抓到', bad(R))
R = run(live={'site:data/market.json': dict(asof='2026-11-30', updated='2026-12-01T12:56:00Z')}); ok(bad(R) == ['deploy'], '正式站還是舊的部署（main 已經是新的）→ 抓到', bad(R))
R = run(now=T('2026-12-02T18:30:00+08:00'), live={'heatmap-live/us.json': dict(at=T('2026-12-02T17:40:00+08:00').timestamp())}, **{'data/daily/2026-12-02.json': dict(headline='下午版：…', session='2026-12-01')})
ok('live_us' in bad(R) and R['live_us']['fix'] == 'heatmap-live.yml:US', '美股盤前時段、即時報價 50 分鐘沒更新 → 抓到', bad(R))
R = run(**{'data/tw/latest.json': dict(asof=dict(TW='2026-11-30', TWO='2026-12-01', US='2026-12-01'))}); ok(bad(R) == ['latest_tw'] and R['latest_tw']['sev'] == 'soft', '台股收盤落後一天、沒有證據顯示昨天有開盤 → 只算提醒', bad(R))
R = run(now=T('2026-12-02T15:00:00+08:00'), **{'data/daily/2026-12-02.json': dict(headline='下午版：…', session='2026-12-01')})
ok('latest_tw' in bad(R) and R['latest_tw']['sev'] == 'hard', '台股今天有開盤（盤中報價是今天）、收盤後 90 分鐘收盤價還是昨天 → 一定要補', [bad(R)])
R = run(**{'data/fund/NVDA.json': dict(updated='2026-11-15')}); ok(bad(R) == ['fund'], '每週基本面超過 9 天沒更新 → 抓到', bad(R))

# ---- 補抓的節流與狀態升級 ----
now = NOW
cs = F.merge(now, [F.C('market_daily', 'x', 'y', 'site.yml', '2026-11-30', '2026-12-01', False), F.C('news', 'n', 'y', 'news.yml', '', '', False), F.C('daily_session', 'd', 'y', 'claude:daily', '', '', False), F.C('rules', 'r', 'y', '', '', 'ok', False, sev='info')], None)
pl = F.plan(now, cs)
ok(set(k[0] for k in pl) == {'site.yml', 'news.yml'} and cs[0]['state'] == 'fixing' and cs[3]['state'] == 'warn', '第一次發現：啟動 site.yml、news.yml；Claude 排程負責的與純提醒的不啟動', list(pl))
for c in cs[:2]: c['tries'], c['last_try'] = 1, F.iso(now)
prev = dict(checks=cs)
t2 = now + dt.timedelta(minutes=10); c2 = F.merge(t2, [F.C('market_daily', 'x', 'y', 'site.yml', '2026-11-30', '2026-12-01', False)], prev)
ok(F.plan(t2, c2) == {} and c2[0]['since'] == F.iso(now), '10 分鐘後還落後：不重複啟動（節流），落後起算時間不變')
t3 = now + dt.timedelta(minutes=41); c3 = F.merge(t3, [F.C('market_daily', 'x', 'y', 'site.yml', '2026-11-30', '2026-12-01', False)], prev)
ok(len(F.plan(t3, c3)) == 1 and c3[0]['state'] == 'fixing', '41 分鐘後還落後：再啟動一次（試過 1 次 → 間隔 40 分鐘）')
c3[0]['tries'], c3[0]['last_try'] = 2, F.iso(t3)
t4 = now + dt.timedelta(minutes=60); c4 = F.merge(t4, [F.C('market_daily', 'x', 'y', 'site.yml', '2026-11-30', '2026-12-01', False)], dict(checks=c3))
ok(c4[0]['state'] == 'stale', '補抓 2 次、超過 45 分鐘仍落後 → 升級成「落後」（Claude 排程看門會通知站主）', c4[0])
c5 = F.merge(t4, [F.C('market_daily', 'x', 'y', 'site.yml', '2026-12-01', '2026-12-01', True)], dict(checks=c4))
ok(c5[0]['state'] == 'ok' and c5[0]['tries'] == 0, '補上之後 → 恢復正常、計數歸零')
soft = F.merge(t4, [F.C('latest_tw', 'x', 'y', 'tw-latest.yml', '', '', False, sev='soft')], dict(checks=[dict(id='latest_tw', state='fixing', since=F.iso(now), tries=3, last_try=F.iso(now))]))
ok(soft[0]['state'] == 'warn', '可能是休市的項目補不回來 → 只算提醒，不通知')
c6 = [dict(F.C('x', 'x', 'y', 'site.yml', '', '', False), tries=9, last_try=F.iso(now), since=F.iso(now), state='stale')]
ok(F.plan(now + dt.timedelta(hours=5), c6) == {} and len(F.plan(now + dt.timedelta(hours=6, minutes=1), c6)) == 1, '一直補不回來：最多 6 小時啟動一次（不會每 20 分鐘重新部署）')

print('\n%d 項通過、%d 項失敗' % (n_ok, n_bad))
sys.exit(1 if n_bad else 0)
