#!/usr/bin/env python3
"""BNASDAQ｜公司專屬 AI Agent：排出「AI 深度研究」的先後順序，寫進 agents 分支的 index.json（queue）。

規則（全部公開、可重現）：
  1) config.json 的 pin（站主或 Agent 指定要先做的代號；例如最近有重大事件的公司）排最前面
  2) 其餘公司：美股、台股各自依市值由大到小排名，兩邊輪流各取一家（美 1、台 1、美 2、台 2…），直到其中一邊排完
  3) 同一家公司的美國存託憑證（TSM、UMC、ASX、CHT）緊接在台股本尊後面（研究可以沿用，只需換幣別重估）
  4) 已經有 AI 深度研究的公司（index.json 的 co）不在 queue 裡
範圍（2026-12-11 站主修正：「深度報告的篩選條件是市值一兆台幣以上」，取代 2026-12-07 的「美股一兆美元、台股一兆新台幣」）＝
  data/company/*.json 裡「市值換成新台幣 ≥ 一兆」的公司：台股＝cap_bn（十億新台幣）；美股（含存託憑證）＝cap_bn（十億美元）× 美元兌台幣匯率。
  匯率＝data/tw/latest.json 的 fx.rate（每個台股交易日更新，Yahoo TWD=X）；讀不到改用 data/tw/_fx.json 最後一個月；都讀不到就不判斷（gate.py 會 SKIP）。
  網頁（assets/deep.js）讀同一個匯率檔、用同一個算法，所以排程和網頁看到的名單一致。
門檻可用 agents 分支 config.json 的 min_cap_twd 改（十億新台幣；1000＝一兆新台幣）。達門檻的名單寫進 index.json 的 elig（另寫 min_cap、fx 給網頁顯示）；沒達門檻的公司不排程、不整合新事件、網頁不顯示深度分析（已經做過的報告檔留在 agents 分支不刪）。

用法：python3 scripts/agents/research_queue.py --out <agents 分支的工作目錄> [--repo <網站 repo>]
這個檔不含任何策略規則。
"""
import argparse, datetime, glob, json, os, sys
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
ADR = {'TSM': '2330', 'UMC': '2303', 'ASX': '3711', 'CHT': '2412'}


def universe(repo):
    out = []
    for f in sorted(glob.glob(os.path.join(repo, 'data', 'company', '*.json'))):
        code = os.path.basename(f)[:-5]
        if code.startswith('_'): continue
        try: d = json.load(open(f, encoding='utf-8'))
        except Exception: continue
        out.append(dict(code=code, mk='TW' if d.get('market') == 'TW' else 'US', cap=float(d.get('cap_bn') or 0), name=d.get('name') or code))
    return out


MIN_CAP_TWD = 1000.0   # 十億新台幣；1000＝一兆新台幣（2026-12-11 站主：「深度報告的篩選條件是市值一兆台幣以上」，美股、台股同一個門檻）


def fx_usdtwd(repo):
    """美元兌台幣匯率（1 美元＝幾元新台幣）→ {'rate', 'date', 'src'}；都讀不到回 None。網頁 assets/deep.js 讀同一個檔。"""
    try:
        f = json.load(open(os.path.join(repo, 'data', 'tw', 'latest.json'), encoding='utf-8')).get('fx') or {}
        r = float(f.get('rate') or 0)
        if 20 < r < 60: return {'rate': r, 'date': f.get('date'), 'src': f.get('source') or 'data/tw/latest.json'}
    except Exception: pass
    try:
        m = json.load(open(os.path.join(repo, 'data', 'tw', '_fx.json'), encoding='utf-8')).get('months') or {}
        k = max(m); r = float(m[k])
        if 20 < r < 60: return {'rate': r, 'date': k, 'src': 'data/tw/_fx.json（該月最後一筆）'}
    except Exception: pass
    return None


def _rate(fx):
    return (fx.get('rate') if isinstance(fx, dict) else fx) or None


def min_cap(cfg, fx=None):
    """門檻：TWD＝十億新台幣（全部公司共用）；TW＝同 TWD；US＝換成十億美元（TWD ÷ 匯率，只給顯示用；沒有匯率時 None）。"""
    t = MIN_CAP_TWD
    try: t = float((cfg or {})['min_cap_twd'])
    except Exception: pass
    r = _rate(fx)
    return {'TWD': t, 'TW': t, 'US': t / r if r else None}


def cap_twd(u, fx):
    """市值（十億新台幣）：台股直接用 cap_bn；美股＝cap_bn（十億美元）× 匯率，沒有匯率時 None。"""
    if u['mk'] == 'TW': return u['cap']
    r = _rate(fx)
    return u['cap'] * r if r else None


def eligible(U, cfg=None, fx=None):
    """市值換成新台幣 ≥ 門檻的公司代號（依市場、市值由大到小）。門檻可用 agents 分支 config.json 的 min_cap_twd 改（十億新台幣）。"""
    t = min_cap(cfg, fx)['TWD']
    if _rate(fx) is None and any(u['mk'] == 'US' for u in U): raise ValueError('讀不到美元兌台幣匯率，無法判斷美股市值是否達一兆新台幣')
    return [u['code'] for u in sorted(U, key=lambda u: (u['mk'], -u['cap'], u['code'])) if cap_twd(u, fx) >= t]


def order(U, done, pin, cfg=None, fx=None):
    ok = set(eligible(U, cfg, fx)); U = [u for u in U if u['code'] in ok]
    by = {u['code']: u for u in U}
    us = sorted((u for u in U if u['mk'] == 'US' and u['code'] not in ADR), key=lambda u: (-u['cap'], u['code']))
    tw = sorted((u for u in U if u['mk'] == 'TW'), key=lambda u: (-u['cap'], u['code']))
    adr_of = {v: k for k, v in ADR.items()}
    q, seen = [], set()

    def push(c):
        if c in by and c not in seen and c not in done: seen.add(c); q.append(c)
    for c in pin or []: push(str(c).upper())
    i = 0
    while i < max(len(us), len(tw)):
        if i < len(us): push(us[i]['code'])
        if i < len(tw):
            push(tw[i]['code'])
            if tw[i]['code'] in adr_of: push(adr_of[tw[i]['code']])
        i += 1
    for c in ADR: push(c)
    return q


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--out', required=True); ap.add_argument('--repo', default=REPO); a = ap.parse_args()
    U = universe(a.repo)
    ip, cp = os.path.join(a.out, 'index.json'), os.path.join(a.out, 'config.json')
    try: idx = json.load(open(ip, encoding='utf-8'))
    except Exception: idx = {'schema': 'bnasdaq-deep-index/1', 'co': {}}
    try: cfg = json.load(open(cp, encoding='utf-8'))
    except Exception: cfg = {}
    fx = fx_usdtwd(a.repo)
    if not fx: print('讀不到美元兌台幣匯率（data/tw/latest.json、data/tw/_fx.json），沒有更新 index.json'); return 1
    done = set(idx.get('co') or {})
    idx['queue'] = order(U, done, cfg.get('pin') or [], cfg, fx)
    idx['elig'] = eligible(U, cfg, fx); mc = min_cap(cfg, fx)
    idx['min_cap'] = {'TWD': mc['TWD'], 'TW': mc['TW'], 'US': round(mc['US'], 4)}; idx['fx'] = fx
    idx['universe'] = len(U); idx['n'] = len(done)
    idx['updated'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    with open(ip, 'w', encoding='utf-8') as f: json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    mk = {u['code']: u['mk'] for u in U}; E = idx['elig']
    print('公司 %d 家（美股 %d、台股 %d）｜市值 ≥ %g 十億新台幣（美股以 1 美元＝%.4f 新台幣〔%s，%s〕換算＝≥ %.2f 十億美元）的公司 %d 家（美股 %d、台股 %d）｜已有 AI 深度研究 %d（其中達門檻 %d）｜排程中 %d｜前 12 順位：%s' % (
        len(U), sum(u['mk'] == 'US' for u in U), sum(u['mk'] == 'TW' for u in U), mc['TWD'], fx['rate'], fx['date'], fx['src'], mc['US'],
        len(E), sum(mk[c] == 'US' for c in E), sum(mk[c] == 'TW' for c in E), len(done), len(done & set(E)), len(idx['queue']), '、'.join(idx['queue'][:12])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
