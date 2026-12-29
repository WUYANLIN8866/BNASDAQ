#!/usr/bin/env python3
"""每日市場分析：把每個美股交易日的六個指數收盤整理成一個小檔 data/daily/closes.json（2026-12-29）。

網頁的「本月累積走勢」圖用它現算（當日收盤 ÷ 上個月最後一個交易日收盤 × 100），不再用報告裡 week_path 的累計數字
（那個欄位跨了好幾週之後混進「單日漲跌」和「累計漲跌」兩種數字，圖會畫錯）。
來源＝data/daily/<台北日期>.json 的 session（美股交易日）與 indices[].close；同一個交易日有好幾份報告時取台北日期最新的那一份。
只有公開行情，不含任何策略內容。publish_daily.py 每次發布後會自動重建；也可以單獨執行：python3 scripts/daily_closes.py
"""
import datetime as dt, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, 'data', 'daily')
OUT = os.path.join(DIR, 'closes.json')
KEYS = ['NDX', 'SOX', 'SPX', 'DJI', 'RUT', 'IXIC']


def build(write=True):
    best = {}
    for fn in sorted(os.listdir(DIR)):
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}\.json', fn):
            continue
        try:
            with open(os.path.join(DIR, fn), encoding='utf-8') as f:
                r = json.load(f)
        except (OSError, ValueError):
            continue
        s = r.get('session')
        if not isinstance(s, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', s):
            continue
        c = {x.get('key'): x.get('close') for x in (r.get('indices') or []) if isinstance(x, dict)}
        row = [c.get(k) for k in KEYS]
        if all(isinstance(v, (int, float)) and v > 0 for v in row):
            best[s] = row  # 檔名排序＝台北日期由舊到新，後面的蓋掉前面的
    rows = [[s] + [round(float(v), 4) for v in best[s]] for s in sorted(best)]
    obj = {'schema': 'bnasdaq-daily-closes/1', 'keys': KEYS, 'rows': rows,
           'note': '每列＝美股交易日與六個指數的收盤（取自本站當日報告）；缺的交易日代表那一天沒有報告。'}
    if write:
        old = None
        if os.path.exists(OUT):
            try:
                with open(OUT, encoding='utf-8') as f:
                    old = json.load(f)
            except (OSError, ValueError):
                old = None
        if not old or old.get('rows') != rows or old.get('keys') != KEYS:
            obj['updated'] = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
            with open(OUT, 'w', encoding='utf-8') as f:
                f.write(json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + '\n')
    return obj


if __name__ == '__main__':
    o = build()
    print('data/daily/closes.json：%d 個交易日（%s～%s）' % (len(o['rows']), o['rows'][0][0], o['rows'][-1][0]))
