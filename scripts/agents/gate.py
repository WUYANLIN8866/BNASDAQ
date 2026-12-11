#!/usr/bin/env python3
"""BNASDAQ｜公司專屬 AI Agent 的「要不要動腦」檢查：不用 AI，讀每小時巡檢的結果，決定這一輪要處理哪幾家公司。

Claude 排程任務（Agent 的大腦）每次啟動先跑這支：最後一行是 SKIP 就直接結束（幾乎不耗用量），是 GO 才往下做。
  --mode duty（每小時值班）：已經有 AI 深度研究的公司裡，哪幾家有還沒整合的新事件
       ・有重大事件（重要度 2：財報、申報、重大訊息、月營收）→ 馬上整合
       ・只有一般事件（重要度 1：新聞、專利）→ 距離上次整合滿 config.json 的 news_cooldown_hours（預設 6 小時）才整合，省用量
       ・一輪最多 config.json 的 integrate_per_run 家；重大事件多的排前面
  --mode line（深度報告產線）：取前 new_per_run 家做新的 AI 深度研究。順序＝config.json 的 pin 最優先；其餘一份照 queue（市值順位）、一份取 queue 前 60 家裡「巡檢有重大新事件」的那一家，兩種輪流
  config.json 的 paused＝true 時兩種都 SKIP。
  兩種模式都只處理市值 ≥ 一兆新台幣的公司（2026-12-11 站主修正；美股以 data/tw/latest.json 的美元兌台幣匯率換算；規則在 research_queue.py 的 eligible）。
  讀不到匯率時 SKIP（不猜匯率）。

用法：python3 scripts/agents/gate.py --mode duty|line --agents <agents 分支的工作目錄> --live <agents-live 分支的工作目錄> [--plan <輸出的計畫 JSON 路徑>]
GO 時把計畫寫到 --plan（預設 /tmp/agents_plan.json）：
  {mode, now, stale_min, integrate: [{code, name, ver, hi, mid, ack_to, events: [[UNIX 秒, 類型, 標題, 連結, 來源, 重要度], …]}], new: [{code, name, market, ack_to, hot, events}]}
  ack_to＝發布時要填給 deep_publish.py --ack 的值（整合：這批事件裡最新一筆的時間；新報告：現在）
這個檔不含任何策略規則。
"""
import argparse, json, os, sys, time

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))


def load(p, d):
    try: return json.load(open(p, encoding='utf-8'))
    except Exception: return d


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--mode', required=True, choices=('duty', 'line')); ap.add_argument('--agents', required=True); ap.add_argument('--live', required=True)
    ap.add_argument('--plan', default='/tmp/agents_plan.json'); ap.add_argument('--repo', default=REPO)
    a = ap.parse_args(); now = int(time.time())
    cfg = load(os.path.join(a.agents, 'config.json'), {}); idx = load(os.path.join(a.agents, 'index.json'), {}); ack = load(os.path.join(a.agents, 'ack.json'), {}).get('co') or {}
    st = load(os.path.join(a.live, 'status.json'), {}); co = idx.get('co') or {}
    names = {r[0]: r for r in load(os.path.join(a.repo, 'data', 'agents', 'universe.json'), {}).get('list') or []}
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import research_queue as RQ
    fx = RQ.fx_usdtwd(a.repo)          # 2026-12-11 站主修正：「深度報告的篩選條件是市值一兆台幣以上」（美股換成新台幣再比）
    if not fx: print('SKIP 讀不到美元兌台幣匯率（data/tw/latest.json、data/tw/_fx.json），無法判斷美股市值是否達一兆新台幣'); return 0
    U = RQ.universe(a.repo); mkt = {u['code']: u['mk'] for u in U}
    elig = set(RQ.eligible(U, cfg, fx)); mc = RQ.min_cap(cfg, fx)
    drop = sorted(c for c in co if c not in elig); co = {c: v for c, v in co.items() if c in elig}
    print('市值門檻：≥ %g 十億新台幣（美股以 1 美元＝%.4f 新台幣〔%s，%s〕換算＝≥ %.2f 十億美元）｜達門檻 %d 家（美股 %d、台股 %d）｜已有報告但沒達門檻、不再更新 %d 家：%s' % (
        mc['TWD'], fx['rate'], fx['date'], fx['src'], mc['US'], len(elig), sum(mkt.get(c) == 'US' for c in elig), sum(mkt.get(c) == 'TW' for c in elig), len(drop), '、'.join(drop) or '無'))
    stale = round((now - (st.get('at') or 0)) / 60) if st.get('at') else None
    bad = [v.get('name', k) for k, v in (st.get('src') or {}).items() if not v.get('ok')]
    print('巡檢：%s｜上一輪新事件 %s｜來源異常：%s' % ('%d 分鐘前' % stale if stale is not None else '還沒有結果', json.dumps(st.get('new') or {}, ensure_ascii=False), '、'.join(bad) or '無'))
    print('AI 深度研究 %d 份｜排程中 %d 家｜設定：每輪整合 %s 家、每次新做 %s 份%s' % (len(co), len(idx.get('queue') or []), cfg.get('integrate_per_run', 3), cfg.get('new_per_run', 1), '｜已暫停' if cfg.get('paused') else ''))
    if cfg.get('paused'): print('SKIP config.json 設為暫停'); return 0
    plan = dict(mode=a.mode, now=now, stale_min=stale, integrate=[], new=[])
    if a.mode == 'duty':
        cand = []; cool = float(cfg.get('news_cooldown_hours', 6)) * 3600
        for code, meta in co.items():
            ev = [e for e in (load(os.path.join(a.live, 'ev', code + '.json'), {}).get('ev') or []) if len(e) >= 6 and e[5] >= 1 and e[0] > int(ack.get(code) or 0) and now - e[0] < 7 * 86400]
            if not ev: continue
            hi, mid = sum(1 for e in ev if e[5] >= 2), sum(1 for e in ev if e[5] == 1)
            if not hi and now - int(ack.get(code) or 0) < cool: continue           # 只有一般事件（新聞、專利）：距離上次整合滿 news_cooldown_hours 才整合
            ev.sort(key=lambda e: (-e[5], -e[0]))
            cand.append(dict(code=code, name=(names.get(code) or [0, 0, code])[2], ver=meta[1], hi=hi, mid=mid, ack_to=max(e[0] for e in ev), events=[e[:6] for e in ev[:25]]))
        cand.sort(key=lambda c: (-c['hi'], -c['mid'], c['ack_to']))
        plan['integrate'] = cand[:max(0, int(cfg.get('integrate_per_run', 3)))]
        print('有新事件待整合的公司 %d 家：%s' % (len(cand), '、'.join('%s（重大 %d、一般 %d）' % (c['code'], c['hi'], c['mid']) for c in cand[:12]) or '無'))
        if not plan['integrate']: print('SKIP 沒有需要整合的新事件'); return 0
    else:
        done = idx.get('co') or {}
        q = [c for c in (idx.get('queue') or []) if c not in done and c in elig]
        q += [c for c in RQ.order(U, set(done), [], cfg, fx) if c not in q]          # index.json 的 queue 還沒重排時，補上剛達門檻的公司
        pin = [str(c).upper() for c in cfg.get('pin') or [] if str(c).upper() not in done and str(c).upper() in names and str(c).upper() in elig]
        pend = load(os.path.join(a.live, 'pending.json'), {}).get('co') or {}
        head = [c for c in q if c not in pin][:60]; hot = [c for c in head if (pend.get(c) or {}).get('hi')]          # 前 60 順位裡有重大新事件的公司先做（「有新消息、還沒有報告 → 直接做一份」），小型股不會因此插隊到大型股前面
        rest = [c for c in q if c not in pin]
        if len(done) % 2 == 0 and hot: order = pin + hot[:1] + [c for c in rest if c != hot[0]]      # 一份照事件、一份照市值順位，輪流（用已完成的份數決定輪到誰，不必另外記狀態）
        else: order = pin + rest
        print('排在最前面：%s｜其中因為有重大新事件而提前：%s' % ('、'.join(order[:8]), '、'.join(hot[:8]) or '無'))
        for code in order[:max(0, int(cfg.get('new_per_run', 1)))]:
            r = names.get(code) or [code, 'US', code]
            plan['new'].append(dict(code=code, name=r[2], market='US' if r[1] == 'US' else 'TW', ack_to=now, hot=code in hot,
                                    events=[e[:6] for e in (load(os.path.join(a.live, 'ev', code + '.json'), {}).get('ev') or [])[:40]]))
        if not plan['new']: print('SKIP 排程裡沒有公司（全部做完或 new_per_run＝0）'); return 0
    with open(a.plan, 'w', encoding='utf-8') as f: json.dump(plan, f, ensure_ascii=False, indent=1)
    print('計畫已寫到 %s：%s' % (a.plan, '整合 ' + '、'.join(c['code'] for c in plan['integrate']) if a.mode == 'duty' else '新做 ' + '、'.join(c['code'] for c in plan['new'])))
    print('報告格式：圖表優先（站主 2026-11-30：大量減少文字，用圖片、圖表與流程說明；不要影片）。寫或改報告前先讀 scripts/agents/FORMAT.md；必填 headline、每章 key、advice.act、projects[].lv；圖的種類 bars／cols／stack／flow／time／tiles；不符合時 deep_publish.py 會擋下並說明要補什麼。')
    print('GO')
    return 0


if __name__ == '__main__':
    sys.exit(main())
