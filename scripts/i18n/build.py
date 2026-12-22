#!/usr/bin/env python3
"""i18n：由 scripts/i18n/en.json（中文片段 → 英文）產生每一頁的英文字典 assets/i18n/en-<頁面>.js，並確認每個 HTML 的 <head> 都有載入 assets/i18n.js。
用法（網站根目錄）：
  python3 scripts/i18n/build.py            產生字典，列出還沒翻的片段數
  python3 scripts/i18n/build.py --todo N   把還沒翻的片段寫到 /tmp/i18n_todo.json 並印出前 N 筆（編號｜來源｜中文）
  python3 scripts/i18n/build.py --merge F  把 F（每行「編號<TAB>英文」，編號對應 /tmp/i18n_todo.json）併進 en.json
  python3 scripts/i18n/build.py --check    有還沒翻的片段就以狀態 1 結束（給檢查流程用）
每一頁的字典＝那一頁 HTML 自己的片段＋它載入的每支 assets/*.js 的片段＋共用（site.js、auth.js、editor.js）＋ scripts/i18n/extra.json（資料檔裡的名稱等，全站共用）。
產生後要跑 python3 scripts/stamp_assets.py 更新版本號。"""
import glob, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import extract
EN = os.path.join(HERE, 'en.json'); EXTRA = os.path.join(HERE, 'extra.json'); TODO = '/tmp/i18n_todo.json'
ALWAYS = {'site.js', 'auth.js', 'editor.js', 'freshui.js'}
load = lambda p: json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}
def save(p, d): json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=0, sort_keys=True)

def main():
    en = load(EN); extra = load(EXTRA); by = extract.collect()
    if '--merge' in sys.argv:
        todo = json.load(open(TODO, encoding='utf-8')); n = 0
        for line in open(sys.argv[sys.argv.index('--merge') + 1], encoding='utf-8'):
            line = line.rstrip('\n')
            if not line.strip() or '\t' not in line: continue
            i, t = line.split('\t', 1)
            en[todo[int(i)]['zh']] = t; n += 1
        save(EN, en); print('merged', n, '→', len(en)); return
    miss = [{'zh': k, 'src': sorted(v)} for k, v in sorted(by.items(), key=lambda kv: (sorted(kv[1])[0], kv[0])) if k not in en]
    if '--todo' in sys.argv:
        want = [a for a in sys.argv[sys.argv.index('--todo') + 1:] if not a.startswith('--')]
        n = int(want[0]) if want else 200; only = want[1] if len(want) > 1 else None
        if only: miss = [m for m in miss if any(o in m['src'][0] for o in only.split(','))]
        save(TODO, miss)
        for i, m in enumerate(miss[:n]): print('%d|%s' % (i, m['zh']))
        print('# total untranslated', len(miss)); return
    os.makedirs(os.path.join(ROOT, 'assets', 'i18n'), exist_ok=True)
    pages = sorted(glob.glob(os.path.join(ROOT, '*.html'))); total = 0
    for f in pages:
        name = os.path.basename(f); s = open(f, encoding='utf-8').read()
        srcs = {name} | ALWAYS | set(re.findall(r'assets/([A-Za-z0-9_.-]+\.js)', s))
        srcs |= {k2 for v2 in by.values() for k2 in v2 if k2.startswith('data:')}
        d = dict(extra)
        for k, v in by.items():
            if (v & srcs) and k in en: d[k] = en[k]
        out = os.path.join(ROOT, 'assets', 'i18n', 'en-' + name[:-5] + '.js')
        body = '/* 由 scripts/i18n/build.py 產生，請勿手改（改 scripts/i18n/en.json） */\nBN.i18n.add(' + json.dumps(d, ensure_ascii=False, separators=(',', ':'), sort_keys=True) + ');\n'
        if not os.path.exists(out) or open(out, encoding='utf-8').read() != body: open(out, 'w', encoding='utf-8').write(body)
        total += len(body.encode())
        # 字典的版本寫在 data-dv（網址用 ?h=，不用 ?v=）：site.js「新版自動重新載入」與 mroll.js 會比對 HTML 裡所有 assets/…?v= 和畫面上實際載入的檔案，
        # 中文畫面不載入字典，寫成 ?v= 會被當成「這一頁是舊的」而多重新載入一次
        import hashlib
        dv = hashlib.sha256(body.encode()).hexdigest()[:10]
        tag = '<script src="assets/i18n.js?v=0" data-dict="en-%s" data-dv="%s"></script>\n' % (name[:-5], dv)
        s2 = re.sub(r'<script src="assets/i18n\.js\?v=([A-Za-z0-9]+)"[^>]*></script>\n?', lambda m: tag.replace('?v=0', '?v=' + m.group(1)), s)
        if 'assets/i18n.js' not in s2:
            at = s2.find('<link rel="icon"'); at = at if at >= 0 else s2.find('</head>')
            s2 = s2[:at] + tag + s2[at:]
        if s2 != s: open(f, 'w', encoding='utf-8').write(s2)
    stale = [k for k in en if k not in by]
    print('pages %d｜字典合計 %.0f KB｜已翻 %d｜未翻 %d｜en.json 裡已不在原始碼的片段 %d' % (len(pages), total / 1024, len(by) - len(miss), len(miss), len(stale)))
    if '--check' in sys.argv and miss:
        for m in miss[:40]: print('  未翻：', m['src'][0], '|', m['zh'][:80])
        sys.exit(1)
if __name__ == '__main__': main()
