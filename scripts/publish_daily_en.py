#!/usr/bin/env python3
"""每日市場分析的英文版（2026-12-23 站主同意：排程同時產出英文版，網站英文畫面才看得到完整分析）。
英文版＝把今天已發布的中文報告 data/daily/<今天>.json 裡「含中文的字串」逐句換成英文，其餘（結構、數字、代碼、網址）原封不動，
寫成 data/daily/<今天>.en.json；generated 和中文版相同（網頁用它確認兩份是同一版，對不上就顯示中文版）。
翻過的句子記在 data/daily/tm.en.json（中文 → 英文），同一天後面幾版只要翻新增或改過的句子。

用法（都在發布中文版 publish_daily.py 成功之後做）：
  python3 scripts/publish_daily_en.py --todo /tmp/daily_work/en_todo.json
      列出還沒有英文的句子，寫成 {"編號": "中文句子", …}；印出筆數。0 筆時直接寫出英文版。
  python3 scripts/publish_daily_en.py --apply /tmp/daily_work/en_done.json
      en_done.json＝{"編號": "English sentence", …}（編號和 en_todo.json 相同、一句都不能少）。
      檢查通過就寫 data/daily/<今天>.en.json 與 tm.en.json；不通過會列出哪幾個編號有問題（結束碼 1），修正後重跑。
翻譯規則（--apply 會檢查）：譯文不得留下中文字；原文裡的數字、百分比、股票代號要照樣出現在譯文；不加原文沒有的內容。
不翻、原樣保留的：不含中文的字串、步驟標記（已查／報導／推演）、階段（盤前／盤中／盤後）、「約 4.9 兆」這種市值欄、headline 開頭的版別（早上版：…）。
--now 模擬現在時間（測試用）。"""
import argparse, datetime as dt, json, os, re, sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_daily as cd  # noqa: E402

CJK = re.compile(r'[\u3400-\u9fff]')
KEEP = {'已查', '報導', '推演', '盤前', '盤中', '盤後'}
CAP = re.compile(r'^(約\s*)?[\d.]+\s*兆$')
EDITION = re.compile(r'^([^：；，。]{1,8}版)：')
NUM = re.compile(r'\d+(?:\.\d+)?')
TM = os.path.join(cd.DIR, 'tm.en.json')


def need(s):
    return isinstance(s, str) and bool(CJK.search(s)) and s not in KEEP and not CAP.match(s)


# 2026-12-25：報告的長段落是「這一版：… 前一版：… 前一版：…」一路接下去，整段當一句翻的話每一版都要把整串重翻（排程常翻不完，
# 英文版就沒跟上）。改成以「前一版：」切段，一段一段記在譯文記憶，新的一版只要翻最前面新增的那一段；英文用 PREV_EN 接回去。
PREV = re.compile(r'\s*前一版：\s*')
PREV_EN = ' Previous edition: '
PREV_EN_RE = re.compile(r'\s*Previous (?:edition|version)s?:\s*')


def segs(s):
    return PREV.split(s)


def tr(s, tm):
    return PREV_EN.join(tm[p] if need(p) else p for p in segs(s))


def seed(tm):
    """舊的譯文記憶是整段一句：段數對得上的拆成一段一段補進去（只在記憶裡還沒有那一段時）。"""
    for k, v in list(tm.items()):
        ks = segs(k)
        if len(ks) < 2 or not isinstance(v, str):
            continue
        vs = PREV_EN_RE.split(v)
        if len(vs) == len(ks):
            for a, b in zip(ks, vs):
                if need(a) and a not in tm and b.strip() and not bad(a, b):
                    tm[a] = b.strip()
    return tm


def split_head(s):
    m = EDITION.match(s)
    return (m.group(0), s[m.end():]) if m else ('', s)


def strings(rep):
    """報告裡要翻的句子（依出現順序、不重複）。headline 去掉版別再翻。"""
    out, seen = [], set()

    def add(s):
        for p in segs(s) if isinstance(s, str) else []:
            if need(p) and p not in seen:
                seen.add(p); out.append(p)

    def walk(o, key=None):
        if isinstance(o, str):
            add(split_head(o)[1] if key == 'headline' else o)
        elif isinstance(o, dict):
            for k, v in o.items():
                walk(v, k)
        elif isinstance(o, list):
            for v in o:
                walk(v, key)
    walk(rep)
    return out


def build(rep, tm):
    def conv(o, key=None):
        if isinstance(o, str):
            if key == 'headline':
                h, body = split_head(o)
                return h + (tr(body, tm) if need(body) else body)
            return tr(o, tm) if need(o) else o
        if isinstance(o, dict):
            return {k: conv(v, k) for k, v in o.items()}
        if isinstance(o, list):
            return [conv(v, key) for v in o]
        return o
    return conv(rep)


def bad(zh, en):
    if not isinstance(en, str) or not en.strip():
        return '沒有譯文'
    if CJK.search(en):
        return '譯文還有中文字：' + ''.join(CJK.findall(en))[:20]
    zn, miss = NUM.findall(en.replace(',', '')), []
    for n in NUM.findall(zh.replace(',', '')):
        if n in zn:
            zn.remove(n)
        elif len(n) > 1 or '.' in n:      # 個位數常被寫成英文（three）或月份名稱，不檢查
            miss.append(n)
    if len(miss) > max(1, len(NUM.findall(zh)) // 4):   # 日期「12 月 22 日」→ Dec 22 會少掉月份數字，容許少量
        return '原文的數字沒有出現在譯文：' + '、'.join(miss[:8])
    return ''


def main():
    ap = argparse.ArgumentParser(description='每日市場分析英文版')
    ap.add_argument('--todo'); ap.add_argument('--apply'); ap.add_argument('--now')
    a = ap.parse_args()
    now = (cd.parse_time(a.now) if a.now else dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    day = cd.taipei_date(now)
    path = os.path.join(cd.DIR, day + '.json')
    if not os.path.exists(path):
        print(f'❌ 今天（台北 {day}）的中文報告還沒發布：先跑 publish_daily.py'); sys.exit(1)
    rep = cd.load(path)
    tm = seed(cd.load(TM) if os.path.exists(TM) else {})
    want = strings(rep)
    todo = [s for s in want if s not in tm]
    if a.apply:
        done, errs = cd.load(a.apply), []
        for i, s in enumerate(todo):
            en = done.get(str(i))
            why = bad(s, en)
            if why:
                errs.append(f'編號 {i}：{why}｜原文：{s[:60]}')
            else:
                tm[s] = ' '.join(en.split())
        if errs:
            print(f'英文版檢查不通過（{len(errs)}／{len(todo)} 句），沒有寫入任何檔案：')
            for e in errs[:40]:
                print('  ❌ ' + e)
            sys.exit(1)
        todo = []
    if todo:
        if not a.todo:
            print(f'❌ 還有 {len(todo)} 句沒有英文：先用 --todo 列出來'); sys.exit(1)
        os.makedirs(os.path.dirname(os.path.abspath(a.todo)), exist_ok=True)
        with open(a.todo, 'w', encoding='utf-8') as f:
            json.dump({str(i): s for i, s in enumerate(todo)}, f, ensure_ascii=False, indent=1)
        print(f'要翻 {len(todo)} 句（全份 {len(want)} 句，其餘沿用先前的譯文）→ {a.todo}')
        return
    out = build(rep, tm)
    out['lang'] = 'en'
    with open(os.path.join(cd.DIR, day + '.en.json'), 'w', encoding='utf-8') as f:
        f.write(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
    # 譯文記憶只留「今天這份」與「前一份報告」用到的句子，檔案不會一直變大
    keep = set(want)
    idx = cd.load(cd.INDEX)
    prev = max((i['date'] for i in idx.get('items') or [] if (i.get('date') or '') < day), default=None)
    if prev and os.path.exists(os.path.join(cd.DIR, prev + '.json')):
        keep |= set(strings(cd.load(os.path.join(cd.DIR, prev + '.json'))))
    with open(TM, 'w', encoding='utf-8') as f:
        f.write(json.dumps({k: v for k, v in tm.items() if k in keep}, ensure_ascii=False, indent=0, sort_keys=True) + '\n')
    print(f'已寫入 data/daily/{day}.en.json（{len(want)} 句英文，generated {rep.get("generated")}，和中文版同一版）；tm.en.json {len([k for k in tm if k in keep])} 句')


if __name__ == '__main__':
    main()
