#!/usr/bin/env python3
"""每日市場分析「白話重點與因果鏈」（報告 JSON 的 plain 欄位；2026-12-06 起每一版都要有；說明見 scripts/daily_plain.md）。

站主 2026-12-06 的要求：每日市場分析要像「AI 泡沫流程圖白話版」那樣——把新聞接成因果鏈（產業的、國際政治的），
標出現在走到第幾步、什麼條件會停下來，用國中生、不懂財經的人也聽得懂的話寫；不用多。
publish_daily.py 發布前呼叫 validate()：不齊就不發布（結束碼 1），照訊息補上後重跑。只檢查格式，不含任何策略規則。
"""
TAGS = ('已查', '報導', '推演')
KINDS = ('產業', '國際政治', '政策', '金融')
BAN = ('模型', '策略', '持倉', '26110', '26111', '26112', '26113', 'QLD', 'SHV')

FORMAT = '''  "plain": {
    "one": "一句話結論（60 字內；國中生聽得懂，不用專有名詞）",
    "chains": [   ← 2～4 條；至少 1 條「產業」；有國際政治或政策大事時要有 1 條「國際政治」或「政策」
      {"kind": "產業｜國際政治｜政策｜金融 四選一",
       "title": "這條鏈在講什麼（14 字內，例：AI 賺不賺得到錢）",
       "plain": "白話說明 1～3 句（140 字內）：用生活比喻講，例：大房客收入變少，房東怕收不到租金",
       "steps": [   ← 3～7 步，一步一件事（40 字內），由原因排到結果；A 導致 B 導致 C
         {"t": "OpenAI 營收比自己的目標少近兩成", "tag": "已查"},
         {"t": "出租電腦的公司先跌：CoreWeave −12.23%", "tag": "報導"},
         {"t": "晶片訂單可能被砍", "tag": "推演"}],
       "now": 2,   ← 現在走到第幾步（從 1 算）；第 now 步之後的每一步 tag 都必須是「推演」
       "stop": "什麼條件出現，這條鏈就不會再往下走（60 字內，要具體：哪件事、哪個數字或哪一天）",
       "watch": "接下來看哪一天、哪件事（40 字內；日期寫「12 月 10 日」，不要寫 12/10）"}],
    "dates": [{"d": "12 月 10 日", "t": "聯準會決定要不要升息"}]   ← 0～5 個重點日子（台北時間）
  }
  tag 三選一：「已查」＝這次有打開原始來源或兩個以上獨立來源確認；「報導」＝只有媒體這樣寫、沒有另外查；「推演」＝還沒發生，是照道理往下推，不是預測。'''


def _s(v, lo, hi):
    return isinstance(v, str) and lo <= len(v.strip()) <= hi


def validate(p):
    """回傳問題清單（空＝通過）。"""
    if not isinstance(p, dict):
        return ['缺少 plain 欄位（白話重點與因果鏈）']
    e = []
    if not _s(p.get('one'), 8, 60):
        e.append('plain.one：一句話結論要 8～60 字')
    ch = p.get('chains')
    if not (isinstance(ch, list) and 2 <= len(ch) <= 4):
        return e + ['plain.chains：要 2～4 條因果鏈']
    if not any(isinstance(c, dict) and c.get('kind') == '產業' for c in ch):
        e.append('plain.chains：至少要有 1 條 kind＝「產業」的因果鏈')
    for i, c in enumerate(ch):
        w = f'plain.chains[{i}]'
        if not isinstance(c, dict):
            e.append(f'{w}：應為物件'); continue
        if c.get('kind') not in KINDS:
            e.append(f'{w}.kind：要是 {"｜".join(KINDS)} 其中之一，收到 {c.get("kind")!r}')
        if not _s(c.get('title'), 3, 14):
            e.append(f'{w}.title：3～14 字')
        if not _s(c.get('plain'), 15, 140):
            e.append(f'{w}.plain：白話說明 15～140 字')
        if not _s(c.get('stop'), 8, 60):
            e.append(f'{w}.stop：停下來的條件 8～60 字')
        if not _s(c.get('watch'), 6, 40):
            e.append(f'{w}.watch：接下來看什麼 6～40 字')
        st = c.get('steps')
        if not (isinstance(st, list) and 3 <= len(st) <= 7):
            e.append(f'{w}.steps：要 3～7 步'); continue
        ok = True
        for j, s in enumerate(st):
            if not (isinstance(s, dict) and _s(s.get('t'), 4, 40) and s.get('tag') in TAGS):
                e.append(f'{w}.steps[{j}]：要有 t（4～40 字）與 tag（{"｜".join(TAGS)}）'); ok = False
        n = c.get('now')
        if not (isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= len(st)):
            e.append(f'{w}.now：要是 1～{len(st)} 的整數（現在走到第幾步）'); continue
        if ok:
            late = [j + 1 for j, s in enumerate(st) if j + 1 > n and s['tag'] != '推演']
            if late:
                e.append(f'{w}：now＝{n}，第 {"、".join(map(str, late))} 步在它之後，tag 必須是「推演」（已經發生的事就把 now 往後移）')
            if st[n - 1]['tag'] == '推演':
                e.append(f'{w}：第 {n} 步（now）是「現在走到的位置」，不能是「推演」')
    ds = p.get('dates', [])
    if not (isinstance(ds, list) and len(ds) <= 5 and all(isinstance(d, dict) and _s(d.get('d'), 3, 14) and _s(d.get('t'), 4, 40) for d in ds)):
        e.append('plain.dates：0～5 個 {"d": 日期（3～14 字）, "t": 事情（4～40 字）}')
    import json
    txt = json.dumps(p, ensure_ascii=False)
    bad = [b for b in BAN if b in txt]
    if bad:
        e.append('plain：不要提到策略、模型或持倉（出現：' + '、'.join(bad) + '）')
    if '/' in ''.join(d.get('d', '') for d in ds if isinstance(d, dict)):
        e.append('plain.dates：日期寫「12 月 10 日」，不要寫 12/10')
    return e
