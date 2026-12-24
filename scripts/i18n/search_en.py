#!/usr/bin/env python3
"""英文版站內搜尋索引（2026-12-25 站主：未登入一律英文，搜尋結果也要是英文）。
把各頁原始碼 <main> 裡的文字依 h2 分段，逐個文字節點用 scripts/i18n/en.json＋extra.json 換成英文（查不到英文的節點略過），
寫成 assets/search-index.en.js（window.SEARCH_INDEX_EN，欄位同中文版：page／title／url／text）。search.html 英文畫面用這一份。
用法：python3 scripts/i18n/search_en.py（改過頁面文字或字典後重跑；之後照例跑 scripts/stamp_assets.py）。"""
import glob, json, os, re, sys
from html.parser import HTMLParser

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
CJK = re.compile(r'[\u3400-\u9fff]')
SKIP = {'admin.html', 'member.html', 'login.html', '404.html', 'search.html', 'explore.html'}   # 不公開或沒有內容可搜的頁面
D = json.load(open(os.path.join(HERE, 'en.json'), encoding='utf-8')); D.update(json.load(open(os.path.join(HERE, 'extra.json'), encoding='utf-8')))


def en(t):
    t = ' '.join(t.split())
    if not t:
        return ''
    if t in D:
        return '' if CJK.search(D[t]) else D[t]   # 譯文裡故意留中文的（例：台股名稱舉例）不進英文索引
    return '' if CJK.search(t) else t


class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.main = 0; self.skip = 0; self.h = None; self.title = ''; self.in_title = False; self.h1 = ''; self.in_h1 = False
        self.secs = [{'id': '', 'head': [], 'text': []}]

    def handle_starttag(self, tag, a):
        a = dict(a)
        if tag == 'title': self.in_title = True
        if tag == 'main': self.main = 1
        if not self.main: return
        if tag in ('script', 'style', 'template', 'svg', 'select', 'button', 'form', 'footer', 'nav'): self.skip += 1
        if tag == 'h1': self.in_h1 = True
        if tag == 'h2' and not self.skip:
            self.secs.append({'id': a.get('id') or '', 'head': [], 'text': []}); self.h = self.secs[-1]

    def handle_endtag(self, tag):
        if tag == 'title': self.in_title = False
        if tag == 'main': self.main = 0
        if not self.main: return
        if tag in ('script', 'style', 'template', 'svg', 'select', 'button', 'form', 'footer', 'nav') and self.skip: self.skip -= 1
        if tag == 'h1': self.in_h1 = False
        if tag == 'h2': self.h = None

    def handle_data(self, d):
        if self.in_title: self.title += d
        if not self.main or self.skip: return
        e = en(d)
        if not e: return
        if self.in_h1: self.h1 += e + ' '
        elif self.h is not None: self.h['head'].append(e)
        else: self.secs[-1]['text'].append(e)


def main():
    out = []
    for f in sorted(glob.glob(os.path.join(ROOT, '*.html'))):
        name = os.path.basename(f)
        if name in SKIP: continue
        p = P(); p.feed(open(f, encoding='utf-8').read())
        page = en(p.title.split('｜')[0]) or p.h1.strip() or name
        for i, s in enumerate(p.secs):
            text = re.sub(r'\s+([,.;:!?)])', r'\1', ' '.join(s['text'])).strip()
            head = ' '.join(s['head']).strip() or (p.h1.strip() if i == 0 else '')
            if not head or len(text) < 30: continue
            out.append({'page': page, 'title': head, 'url': name + ('#' + s['id'] if s['id'] else ''), 'text': text[:1400]})
    bad = [o for o in out if CJK.search(json.dumps(o, ensure_ascii=False))]
    if bad:
        print('❌ 英文索引裡還有中文：', bad[0]['url']); sys.exit(1)
    with open(os.path.join(ROOT, 'assets', 'search-index.en.js'), 'w', encoding='utf-8') as fo:
        fo.write('window.SEARCH_INDEX_EN=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(f'英文搜尋索引：{len(out)} 段、{sum(len(o["text"]) for o in out)} 字 → assets/search-index.en.js')


if __name__ == '__main__':
    main()
