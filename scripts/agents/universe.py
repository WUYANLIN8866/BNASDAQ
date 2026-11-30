#!/usr/bin/env python3
"""BNASDAQ｜公司專屬 AI Agent 的公司名單：把 data/company/*.json 整理成一份精簡名單 data/agents/universe.json，給每小時巡檢（scripts/agents/sense.py）比對新聞、公告、專利用。

每家公司一列：[代號, 市場（US／TW／TWO）, 顯示名稱, 英文名稱（美股＝公司全名；台股沒有）, 中文全名（台股上市＝證交所基本資料；其餘由巡檢向櫃買中心補）, 市值（十億美元，排序用）]
每週公司分析資料更新後重跑（.github/workflows/company.yml）；公司有增減時「專屬 Agent」的範圍跟著變。
用法：python3 scripts/agents/universe.py
這個檔不含任何策略規則。
"""
import datetime, glob, json, os
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))


def main():
    fx = 32.0
    try: fx = float(json.load(open(os.path.join(REPO, 'data', 'tw', 'latest.json'), encoding='utf-8'))['fx']['rate']) or fx
    except Exception: pass
    idx = {}
    try: idx = {x[0]: x for x in json.load(open(os.path.join(REPO, 'data', 'tw', 'index.json'), encoding='utf-8'))['list']}
    except Exception: pass
    rows = []
    for f in sorted(glob.glob(os.path.join(REPO, 'data', 'company', '*.json'))):
        code = os.path.basename(f)[:-5]
        if code.startswith('_'): continue
        try: d = json.load(open(f, encoding='utf-8'))
        except Exception: continue
        tw = d.get('market') == 'TW'
        mk = (idx.get(code) or [0, 0, 'TW'])[2] if tw else 'US'
        if tw and mk not in ('TW', 'TWO'): mk = 'TW'
        pf = (d.get('tw') or {}).get('profile') or {}
        name = (d.get('name') or code).strip()
        short = (idx.get(code) or [0, ''])[1] or name
        cap = float(d.get('cap_bn') or 0)
        rows.append([code, mk, name if tw else short, '' if tw else name, (pf.get('full') or '').strip() if tw else '', round(cap / fx if tw else cap, 2)])
    out = {'schema': 'bnasdaq-agents-universe/1', 'updated': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'fx': round(fx, 3), 'n': len(rows),
           'cols': ['代號', '市場', '顯示名稱', '英文名稱', '中文全名', '市值（十億美元）'], 'list': rows}
    os.makedirs(os.path.join(REPO, 'data', 'agents'), exist_ok=True)
    p = os.path.join(REPO, 'data', 'agents', 'universe.json')
    try:
        old = json.load(open(p, encoding='utf-8'))
        if old.get('list') == rows: print('公司名單沒有變化（%d 家）' % len(rows)); return
    except Exception: pass
    with open(p, 'w', encoding='utf-8') as fh: json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
    print('公司名單 %d 家（美股 %d、上市 %d、上櫃 %d）→ data/agents/universe.json' % (len(rows), sum(r[1] == 'US' for r in rows), sum(r[1] == 'TW' for r in rows), sum(r[1] == 'TWO' for r in rows)))


if __name__ == '__main__':
    main()
