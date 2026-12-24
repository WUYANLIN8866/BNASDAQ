#!/usr/bin/env python3
"""編輯者模式改過的內容 → 另一種語言（data/edits.tr.json）。2026-12-24 站主：中文、英文哪一邊改都要自動翻譯。
  python3 scripts/i18n/edits_tr.py --todo  <檔>   列出 data/edits.json 裡還沒有翻譯的段落，寫成 {"雜湊": {"to": "en"｜"zh", "src": "原文 HTML"}}（不改任何網站檔案）
  python3 scripts/i18n/edits_tr.py --apply <檔>   讀 {"雜湊": "翻譯後的 HTML"}，檢查後寫進 data/edits.tr.json（順便清掉已經不在 edits.json 的舊段落）
原文有中文字 → 翻成英文（to＝en）；原文沒有中文字 → 翻成繁體中文（to＝zh）。
雜湊＝assets/site.js 的 hash()（FNV-1a、以 UTF-16 碼元計）對「原文那段 HTML 原字串」算；網站用同一個雜湊找翻譯。"""
import json, os, re, sys, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC, OUT = os.path.join(ROOT, 'data', 'edits.json'), os.path.join(ROOT, 'data', 'edits.tr.json')
HAN, FULL = re.compile(r'[\u3400-\u9fff]'), re.compile(r'[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]')
strip = lambda h: re.sub(r'<[^>]*>', '', h)
is_zh = lambda h: bool(HAN.search(strip(h)))
def jhash(s):
    b = s.encode('utf-16-le'); h = 2166136261
    for i in range(0, len(b), 2): h ^= b[i] | (b[i + 1] << 8); h = (h * 16777619) & 0xFFFFFFFF
    d, o = '0123456789abcdefghijklmnopqrstuvwxyz', ''
    while True:
        o = d[h % 36] + o; h //= 36
        if not h: return o
def sources():
    E = json.load(open(SRC, encoding='utf-8')); out = {}
    for pg in (E.get('pages') or {}).values():
        hs = list((pg.get('text') or {}).values()) + [a.get('html') for a in (pg.get('add') or []) if isinstance(a, dict)]
        for h in hs:
            if isinstance(h, str) and re.search(r'[A-Za-z\u3400-\u9fff]', strip(h)): out[jhash(h)] = h
    return out
def load():
    try: d = json.load(open(OUT, encoding='utf-8')); return d if isinstance(d.get('t'), dict) else {'t': {}}
    except Exception: return {'t': {}}
tags = lambda h: re.findall(r'<\s*(/?[a-zA-Z0-9]+)', h)
attrs = lambda h: sorted(re.findall(r'(?:src|href)\s*=\s*"([^"]*)"', h))
def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ('--todo', '--apply'): print(__doc__); return 2
    S, D = sources(), load(); kept = {k: v for k, v in D['t'].items() if k in S}
    if sys.argv[1] == '--todo':
        todo = {k: {'to': 'en' if is_zh(v) else 'zh', 'src': v} for k, v in S.items() if k not in kept}
        json.dump(todo, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('編輯內容翻譯：要翻 %d 段 → %s' % (len(todo), sys.argv[2]) if todo else '編輯內容翻譯：不用翻'); return 0
    new = json.load(open(sys.argv[2], encoding='utf-8')); bad = []
    for k, src in S.items():
        if k in kept: continue
        t = new.get(k)
        if not isinstance(t, str) or not t.strip(): bad.append('%s：沒有翻譯' % k); continue
        if is_zh(src):
            if FULL.search(t): bad.append('%s：要翻成英文，裡面還有中文字或全形符號「%s」' % (k, ''.join(FULL.findall(t))[:20])); continue
        elif not is_zh(t): bad.append('%s：要翻成繁體中文，裡面沒有中文字' % k); continue
        if tags(t) != tags(src): bad.append('%s：HTML 標籤要和原文一樣、順序相同（原文 %s／翻譯 %s）' % (k, tags(src), tags(t))); continue
        if attrs(t) != attrs(src): bad.append('%s：圖片與連結網址不可以改' % k); continue
        kept[k] = t
    if bad: print('沒有寫入：\n' + '\n'.join(bad)); return 1
    json.dump({'schema': 'bnasdaq-edits-tr/1', 'updated': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 't': dict(sorted(kept.items()))}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('已寫入 data/edits.tr.json：共 %d 段' % len(kept)); return 0
if __name__ == '__main__': sys.exit(main())
