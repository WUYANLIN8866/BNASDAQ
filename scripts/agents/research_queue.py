#!/usr/bin/env python3
"""BNASDAQ｜公司專屬 AI Agent：排出「AI 深度研究」的先後順序，寫進 agents 分支的 index.json（queue）。

規則（全部公開、可重現）：
  1) config.json 的 pin（站主或 Agent 指定要先做的代號；例如最近有重大事件的公司）排最前面
  2) 其餘公司：美股、台股各自依市值由大到小排名，兩邊輪流各取一家（美 1、台 1、美 2、台 2…），直到其中一邊排完
  3) 同一家公司的美國存託憑證（TSM、UMC、ASX、CHT）緊接在台股本尊後面（研究可以沿用，只需換幣別重估）
  4) 已經有 AI 深度研究的公司（index.json 的 co）不在 queue 裡
範圍（2026-12-07 站主：「只有市值一兆美金以上的公司才會分析」「台股市值一兆台幣以上的公司才會分析」）＝data/company/*.json 裡市值達門檻的公司：美股 ≥ 一兆美元、台股 ≥ 一兆新台幣（各用自己的掛牌幣別；存託憑證當美股算，沒達一兆美元就不做）。
門檻可用 agents 分支 config.json 的 min_cap 改（{"US": 十億美元, "TW": 十億新台幣}）。達門檻的名單寫進 index.json 的 elig，網頁（assets/deep.js）和 gate.py 都照它判斷；沒達門檻的公司不排程、不整合新事件、網頁不顯示深度分析（已經做過的報告檔留在 agents 分支不刪）。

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


MIN_CAP = {'US': 1000.0, 'TW': 1000.0}   # 2026-12-07 站主：只分析市值一兆以上的公司。美股＝一兆美元（cap_bn 單位十億美元）、台股＝一兆新台幣（cap_bn 單位十億新台幣）；各以自己的掛牌幣別算，ADR 當美股算


def min_cap(cfg):
    m = dict(MIN_CAP); c = (cfg or {}).get('min_cap') or {}
    for k in m:
        try: m[k] = float(c[k])
        except Exception: pass
    return m


def eligible(U, cfg=None):
    """市值達門檻的公司代號（依市值由大到小）。門檻可用 agents 分支 config.json 的 min_cap 改：{"US": 十億美元, "TW": 十億新台幣}。"""
    m = min_cap(cfg)
    return [u['code'] for u in sorted(U, key=lambda u: (u['mk'], -u['cap'], u['code'])) if u['cap'] >= m[u['mk']]]


def order(U, done, pin, cfg=None):
    ok = set(eligible(U, cfg)); U = [u for u in U if u['code'] in ok]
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
    done = set(idx.get('co') or {})
    idx['queue'] = order(U, done, cfg.get('pin') or [], cfg)
    idx['elig'] = eligible(U, cfg); idx['min_cap'] = min_cap(cfg)
    idx['universe'] = len(U); idx['n'] = len(done)
    idx['updated'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    with open(ip, 'w', encoding='utf-8') as f: json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    print('公司 %d 家（美股 %d、台股 %d）｜市值達門檻 %d 家（美股 ≥ %g 十億美元、台股 ≥ %g 十億新台幣）｜已有 AI 深度研究 %d（其中達門檻 %d）｜排程中 %d｜前 12 順位：%s' % (len(U), sum(u['mk'] == 'US' for u in U), sum(u['mk'] == 'TW' for u in U), len(idx['elig']), idx['min_cap']['US'], idx['min_cap']['TW'], len(done), len(done & set(idx['elig'])), len(idx['queue']), '、'.join(idx['queue'][:12])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
