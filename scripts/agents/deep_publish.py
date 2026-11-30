#!/usr/bin/env python3
"""BNASDAQ｜發布一份公司深度分析（AI 深度研究）：檢查格式 → 補上估值快照 → 加密 → 寫進 agents 分支的工作目錄並更新索引。

用法：
  python3 scripts/agents/deep_publish.py <報告.json> --out <agents 分支的工作目錄> [--repo <網站 repo 根目錄>] [--ack <UNIX 秒>] [--dry]
    <報告.json>：明文報告（schema bnasdaq-deep/1），必須放在 repo 與 --out 以外的地方（明文不得進任何公開分支；放在裡面會被拒絕）
    --out      ：agents 分支 checkout 出來的資料夾；寫 deep/<代號>.enc.json、index.json
    --repo     ：讀公鑰（data/rules-key.json、data/agents-key.json）、殖利率（data/treasury.json）、最新股價（data/fund/<代號>.json）；預設＝這支程式所在的 repo
    --ack      ：這一版已經把每小時巡檢「這個時間以前」的事件都看過、整合進來了（寫進 ack.json；預設＝現在）。scripts/agents/gate.py 會印出該填的值
    --dry      ：只檢查、印出估值快照，不寫檔
結束碼：0＝成功；1＝格式檢查沒過（訊息逐條列出，改完報告再跑）；2＝其他錯誤。

估值快照（val.ref）：用發布當下的殖利率與最新收盤算出的第 5／25／50／75／95 百分位、目前落在哪一區、隱含成長率——
  只是「寫報告那一刻」的紀錄，方便之後逆向驗算；網頁顯示時一律用最新股價與殖利率即時重算。
這個檔不含任何策略規則，也不含任何報告內容。
"""
import argparse, datetime, json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import deep_lib as L

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '..', '..'))


def inside(path, root):
    a, b = os.path.realpath(path), os.path.realpath(root)
    return a == b or a.startswith(b + os.sep)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('report'); ap.add_argument('--out', required=True); ap.add_argument('--repo', default=REPO); ap.add_argument('--ack', type=int, default=0); ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    if inside(a.report, a.repo) or inside(a.report, a.out):
        print('✗ 報告明文不可放在網站 repo 或 agents 分支的資料夾裡（公開）；請放在別的地方，例如 /home/claude/deep_work/'); return 2
    try: rep = json.load(open(a.report, encoding='utf-8'))
    except Exception as e: print('✗ 讀不到報告或不是合法 JSON：%s' % e); return 2
    rep.setdefault('generated', datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'))
    errs = L.validate(rep)
    code = str(rep.get('code', ''))
    cpath = os.path.join(a.repo, 'data', 'company', code + '.json')
    if not errs and not os.path.exists(cpath): errs.append('data/company/%s.json 不存在：這檔不在本站的公司資料範圍' % code)
    if not errs:
        D = json.load(open(cpath, encoding='utf-8'))
        if (D.get('market') == 'TW') != (rep['market'] == 'TW'): errs.append('market 與公司資料不符')
        if D.get('cur') and D['cur'] != rep['cur']: errs.append('cur 與公司資料的股價幣別（%s）不符' % D['cur'])
    if errs:
        print('✗ 格式檢查沒過（%d 項）：' % len(errs)); [print('  - ' + e) for e in errs]; return 1
    # 估值快照
    tsy = json.load(open(os.path.join(a.repo, 'data', 'treasury.json'), encoding='utf-8'))
    px = None
    try: px = float(json.load(open(os.path.join(a.repo, 'data', 'fund', code + '.json'), encoding='utf-8')).get('price') or 0) or None
    except Exception: pass
    if px is None: px = (D.get('m') or {}).get('last_px')
    if rep.get('val'):
        ref = L.val_ref(rep['val'], tsy, px); rep['val']['ref'] = ref; q = ref['q']
        print('估值快照（殖利率 %s、股價 %s）：價值買進區間 %.2f～%.2f｜中位數 %.2f｜價值賣出區間 %.2f～%.2f｜%d 種情境' % (ref['tsy_asof'], px, q['p5'], q['p25'], q['p50'], q['p75'], q['p95'], ref['n']))
        if 'zone' in ref: print('目前落在：%s（第 %.0f 百分位；股價隱含每年成長 %.1f%%）' % (L.ZONES[ref['zone']], ref['rank'] * 100, ref['gBE'] * 100))
        if not (q['p5'] < q['p25'] < q['p75'] < q['p95']): print('✗ 區間沒有遞增，請檢查假設'); return 1
    else: print('這份報告沒有價值區間（val＝null）：%s' % rep.get('val_none', '')[:80])
    n = len(json.dumps(rep, ensure_ascii=False))
    print('報告：%s %s｜第 %d 版｜%s｜%d 字元｜章節 %d｜專案 %d｜追蹤指標 %d｜事件整合 %d｜來源 %d' % (code, rep['name'], rep['ver'], rep['generated'], n, len(rep['blocks']), len(rep['projects']), len(rep['watch']), len(rep.get('log') or []), len(rep['sources'])))
    if a.dry: print('（--dry：沒有寫檔）'); return 0
    pubs = L.load_pubs(a.repo)
    if 'agent' not in pubs: print('✗ 找不到 data/agents-key.json（Agent 公鑰）：沒有它，Agent 之後讀不回這份報告'); return 2
    env = L.seal(rep, pubs)
    os.makedirs(os.path.join(a.out, 'deep'), exist_ok=True)
    with open(os.path.join(a.out, 'deep', code + '.enc.json'), 'w', encoding='utf-8') as f: json.dump(env, f, separators=(',', ':'))
    ip = os.path.join(a.out, 'index.json')
    try: idx = json.load(open(ip, encoding='utf-8'))
    except Exception: idx = {'schema': 'bnasdaq-deep-index/1', 'co': {}, 'queue': []}
    idx.setdefault('co', {})[code] = ['A', rep['ver'], rep['generated'][:10]]
    idx['queue'] = [c for c in idx.get('queue') or [] if c != code]
    idx['updated'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'); idx['n'] = len(idx['co'])
    with open(ip, 'w', encoding='utf-8') as f: json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    kp = os.path.join(a.out, 'ack.json')
    try: ack = json.load(open(kp, encoding='utf-8'))
    except Exception: ack = {'schema': 'bnasdaq-agents-ack/1', 'co': {}}
    ack.setdefault('co', {})[code] = max(int(ack['co'].get(code) or 0), int(a.ack or time.time()))
    with open(kp, 'w', encoding='utf-8') as f: json.dump(ack, f, ensure_ascii=False, separators=(',', ':'))
    print('✓ 已加密寫入 %s（收件人：%s）；索引共 %d 份 AI 深度研究、排程中 %d 家' % (os.path.join('deep', code + '.enc.json'), '、'.join(sorted(env['ek'])), idx['n'], len(idx['queue'])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
