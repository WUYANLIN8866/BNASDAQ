#!/usr/bin/env python3
"""BNASDAQ｜公司 Agent 讀回自己的上一版深度報告（用 Agent 私鑰解開 agents 分支的密文）。

用法：python3 scripts/agents/deep_open.py <deep/代號.enc.json> --key <Agent 私鑰.pem> --to <輸出的明文.json>
  私鑰與輸出的明文都必須放在 repo 與 agents 分支資料夾以外（放在裡面會被拒絕）。
這個檔不含任何策略規則，也不含任何報告內容。
"""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import deep_lib as L
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('enc'); ap.add_argument('--key', required=True); ap.add_argument('--to', required=True)
    a = ap.parse_args()
    root = os.path.realpath(REPO) + os.sep
    for p in (a.key, a.to):
        if os.path.realpath(p).startswith(root): print('✗ 私鑰與明文不可放在網站 repo 裡：%s' % p); return 2
    if os.path.realpath(a.to).startswith(os.path.realpath(os.path.dirname(os.path.dirname(os.path.abspath(a.enc)))) + os.sep): print('✗ 明文不可寫進 agents 分支的資料夾'); return 2
    env = json.load(open(a.enc, encoding='utf-8'))
    if 'agent' not in (env.get('ek') or {}): print('✗ 這份報告沒有包給 Agent（ek 裡沒有 agent）'); return 1
    rep = json.loads(L.decrypt(env, 'agent', open(a.key, 'rb').read()))
    with open(a.to, 'w', encoding='utf-8') as f: json.dump(rep, f, ensure_ascii=False, indent=1)
    print('✓ %s 第 %d 版（%s）已解開 → %s' % (rep['code'], rep['ver'], rep['generated'], a.to)); return 0


if __name__ == '__main__':
    sys.exit(main())
