#!/usr/bin/env python3
"""BNASDAQ｜公司專屬 AI Agent：只把「已經看過到哪個時間的巡檢事件」往前推（不改報告、不加版本）。

值班時發現某家公司的新事件都和基本面無關（比對錯公司、重複轉載、例行公告）時用這支：
  python3 scripts/agents/ack.py <代號> <UNIX 秒> --out <agents 分支的工作目錄>
有需要寫進報告的事件請改用 deep_publish.py（它會一併更新 ack.json）。
這個檔不含任何策略規則。
"""
import argparse, json, os, sys


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('code'); ap.add_argument('ts', type=int); ap.add_argument('--out', required=True); a = ap.parse_args()
    code = a.code.upper(); p = os.path.join(a.out, 'ack.json')
    idx = json.load(open(os.path.join(a.out, 'index.json'), encoding='utf-8'))
    if code not in (idx.get('co') or {}): print('✗ %s 還沒有 AI 深度研究，不需要記錄' % code); return 1
    try: ack = json.load(open(p, encoding='utf-8'))
    except Exception: ack = {'schema': 'bnasdaq-agents-ack/1', 'co': {}}
    old = int((ack.setdefault('co', {})).get(code) or 0)
    if a.ts <= old: print('%s 已經記錄到 %d，不用更新' % (code, old)); return 0
    ack['co'][code] = a.ts
    with open(p, 'w', encoding='utf-8') as f: json.dump(ack, f, ensure_ascii=False, separators=(',', ':'))
    print('✓ %s：已看過的事件時間 %d → %d' % (code, old, a.ts)); return 0


if __name__ == '__main__':
    sys.exit(main())
