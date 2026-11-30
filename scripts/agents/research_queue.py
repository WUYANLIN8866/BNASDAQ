#!/usr/bin/env python3
"""BNASDAQ｜公司專屬 AI Agent：排出「AI 深度研究」的先後順序，寫進 agents 分支的 index.json（queue）。

規則（全部公開、可重現）：
  1) config.json 的 pin（站主或 Agent 指定要先做的代號；例如最近有重大事件的公司）排最前面
  2) 其餘公司：美股、台股各自依市值由大到小排名，兩邊輪流各取一家（美 1、台 1、美 2、台 2…），直到其中一邊排完
  3) 同一家公司的美國存託憑證（TSM、UMC、ASX、CHT）緊接在台股本尊後面（研究可以沿用，只需換幣別重估）
  4) 已經有 AI 深度研究的公司（index.json 的 co）不在 queue 裡
範圍＝data/company/*.json 全部公司（底線開頭的不是公司）。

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


def order(U, done, pin):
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
    idx['queue'] = order(U, done, cfg.get('pin') or [])
    idx['universe'] = len(U); idx['n'] = len(done)
    idx['updated'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    with open(ip, 'w', encoding='utf-8') as f: json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    print('公司 %d 家（美股 %d、台股 %d）｜已有 AI 深度研究 %d｜排程中 %d｜前 12 順位：%s' % (len(U), sum(u['mk'] == 'US' for u in U), sum(u['mk'] == 'TW' for u in U), len(done), len(idx['queue']), '、'.join(idx['queue'][:12])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
