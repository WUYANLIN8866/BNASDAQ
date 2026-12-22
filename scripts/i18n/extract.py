#!/usr/bin/env python3
"""i18n：從網站原始碼抽出所有會顯示給使用者的中文片段（HTML 文字節點、屬性、JS 字串常值）。
用法（網站根目錄）：python3 scripts/i18n/extract.py            → 印出統計，寫 scripts/i18n/strings.json
片段＝一段不含 HTML 標籤、不含 ${…} 的連續文字（和瀏覽器裡的文字節點對得上；程式用 + 接起來的句子會是好幾個片段）。
詳細說明見 README.md「語言（英文／中文）」。"""
import glob, html, json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CJK = re.compile(r'[\u3400-\u9fff]')
ATTR = re.compile(r'''(?:title|aria-label|placeholder|alt|data-tip|data-label|content|value|label)\s*=\s*(?:"([^"]*)"|'([^']*)')''')
TAG = re.compile(r'<!--.*?-->|<[A-Za-z/!][^<>]*>', re.S)
# 不抽的檔：資料檔（回測數列、搜尋索引）
SKIP_JS = {'search-index.js'}
# 畫面會直接顯示其內容的小型資料檔（公告、指數名稱、主題、公布行事曆…）；來源名稱是「data:檔名」，每一頁的字典都會帶
DATA_JSON = ['site.json', 'home.json', 'indices.json', 'release-calendar.json', 'daily-topics.json']
DATA_SKIP_KEYS = {'note', 'source', 'about', '_note', 'comment', 'schema', 'kw', 're', 'rule', 'error', 'how'}

def frags(text):
    """一段可能含標籤的文字 → 片段清單（含標籤裡的屬性值）"""
    out = []
    for m in ATTR.finditer(text):
        v = m.group(1) if m.group(1) is not None else m.group(2)
        if CJK.search(v): out.append(v)
    for part in TAG.split(text):
        out.append(part)
    res = []
    for p in out:
        p = html.unescape(p).replace('\u00a0', ' ')
        for line in re.split(r'[\r\n]+', p):
            line = re.sub(r'\s+', ' ', line).strip()
            if re.search(r'''=["']|</|/>|^[^<]*>|<[^>]*$''', line) and re.search(r'[<>]', line):   # 被字串常值切斷的半個標籤：只留標籤外的文字
                for piece in re.split(r'<[^<>]*>?|^[^<>]*>', line):
                    piece = piece.strip()
                    if CJK.search(piece) and not re.search(r'''=["']''', piece): res.append(piece)
                continue
            if CJK.search(line): res.append(line)
    return res

def js_strings(src):
    """簡易 JS 詞法掃描：回傳所有字串常值（樣板字串在 ${} 處切開）"""
    out = []; i = 0; n = len(src); last = ''   # last＝前一個有意義的字元，用來分辨除號和正規表示式
    def tmpl(i):
        buf = []; parts = []
        while i < n:
            c = src[i]
            if c == '\\': buf.append(esc(src[i:i+6])[0]); i += esc(src[i:i+6])[1]; continue
            if c == '`': parts.append(''.join(buf)); return parts, i + 1
            if c == '$' and i + 1 < n and src[i+1] == '{':
                parts.append(''.join(buf)); buf = []; d = 1; i += 2; st = i
                while i < n and d:
                    ch = src[i]
                    if ch in '\'"':
                        q = ch; i += 1
                        while i < n and src[i] != q: i += 2 if src[i] == '\\' else 1
                    elif ch == '`':
                        sub, i2 = tmpl(i + 1); out.extend(sub); i = i2 - 1
                    elif ch == '{': d += 1
                    elif ch == '}': d -= 1
                    i += 1
                inner = src[st:i-1]
                out.extend(js_strings(inner))
                continue
            buf.append(c); i += 1
        parts.append(''.join(buf)); return parts, i
    def esc(s):
        c = s[1] if len(s) > 1 else ''
        if c == 'n': return '\n', 2
        if c == 't': return ' ', 2
        if c == 'u' and re.match(r'\\u[0-9a-fA-F]{4}', s): return chr(int(s[2:6], 16)), 6
        if c == 'x' and re.match(r'\\x[0-9a-fA-F]{2}', s): return chr(int(s[2:4], 16)), 4
        if c == '\n': return '', 2
        return c, 2
    while i < n:
        c = src[i]
        if c == '/' and i + 1 < n and src[i+1] == '/':
            j = src.find('\n', i); i = n if j < 0 else j; continue
        if c == '/' and i + 1 < n and src[i+1] == '*':
            j = src.find('*/', i + 2); i = n if j < 0 else j + 2; continue
        if c in '\'"':
            q = c; i += 1; buf = []
            while i < n and src[i] != q:
                if src[i] == '\\': ch, k = esc(src[i:i+6]); buf.append(ch); i += k
                elif src[i] == '\n': break
                else: buf.append(src[i]); i += 1
            i += 1; out.append(''.join(buf)); last = 'x'; continue
        if c == '`':
            parts, i = tmpl(i + 1); out.extend(parts); last = 'x'; continue
        if c == '/' and (last in '(,=:[!&|?{};+-*%<>~^' or last == '' or re.search(r'(?:return|typeof|case|in|of)\s*$', src[max(0, i-8):i])):
            j = i + 1; cls = False
            while j < n and src[j] != '\n':
                if src[j] == '\\': j += 2; continue
                if src[j] == '[': cls = True
                elif src[j] == ']': cls = False
                elif src[j] == '/' and not cls: break
                j += 1
            i = j + 1; last = 'x'; continue
        if not c.isspace(): last = c
        i += 1
    return out

def html_parts(s):
    """HTML 檔 → (標記文字, [內嵌 script 內容])"""
    scripts = []
    def take(m):
        if re.search(r'type\s*=\s*["\']?(?:application/(?:ld\+)?json|speculationrules)', m.group(1) or ''): return ''
        scripts.append(m.group(2)); return ''
    s2 = re.sub(r'<script\b([^>]*)>(.*?)</script>', take, s, flags=re.S | re.I)
    s2 = re.sub(r'<style\b[^>]*>.*?</style>', '', s2, flags=re.S | re.I)
    return s2, scripts

def collect():
    by = {}   # 片段 → set(來源)
    def add(fr, src):
        for f in fr: by.setdefault(f, set()).add(src)
    for f in sorted(glob.glob(os.path.join(ROOT, '*.html'))):
        name = os.path.basename(f); s = open(f, encoding='utf-8').read()
        markup, scripts = html_parts(s)
        add(frags(markup), name)
        for sc in scripts:
            for lit in js_strings(sc): 
                if CJK.search(lit): add(frags(lit), name)
    for f in sorted(glob.glob(os.path.join(ROOT, 'assets', '*.js'))):
        name = os.path.basename(f)
        if name in SKIP_JS or name.startswith('i18n'): continue
        for lit in js_strings(open(f, encoding='utf-8').read()):
            if CJK.search(lit): add(frags(lit), name)
    def walk(o, src, key=None):
        if isinstance(o, str):
            if key not in DATA_SKIP_KEYS and CJK.search(o) and len(o) < 400 and not re.search(r'\\b|\|.*\|', o): add(frags(o), src)
        elif isinstance(o, dict):
            for k, v in o.items():
                if CJK.search(k) and len(k) < 40: add([k], src)
                walk(v, src, k)
        elif isinstance(o, list):
            for v in o: walk(v, src, key)
    for f in DATA_JSON:
        try: walk(json.load(open(os.path.join(ROOT, 'data', f), encoding='utf-8')), 'data:' + f)
        except Exception as e: print('skip', f, e, file=sys.stderr)
    return by

if __name__ == '__main__':
    by = collect()
    out = [{'zh': k, 'src': sorted(v)} for k, v in sorted(by.items(), key=lambda kv: (sorted(kv[1])[0], kv[0]))]
    json.dump(out, open(os.path.join(ROOT, 'scripts', 'i18n', 'strings.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    tot = sum(len(CJK.findall(o['zh'])) for o in out)
    print(len(out), 'fragments', tot, 'cjk chars')
    per = {}
    for o in out: per[o['src'][0]] = per.get(o['src'][0], 0) + len(CJK.findall(o['zh']))
    for k, v in sorted(per.items(), key=lambda kv: -kv[1]): print(' ', k, v)
