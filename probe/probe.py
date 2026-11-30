# 暫時的來源實測（從 GitHub runner 讀各個公開來源，只印出狀態與開頭幾百字）；確認後會移除。
import gzip, json, sys, time, urllib.request, urllib.error, zlib
UA_SEC = 'BNASDAQ Research bnasdaq-bot@users.noreply.github.com'
UA_B = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
UA_Y = 'Mozilla/5.0 (BNASDAQ agents fetch)'
def get(u, ua=UA_B, hdr=None, timeout=40):
    h = {'User-Agent': ua, 'Accept': '*/*', 'Accept-Encoding': 'gzip, deflate', 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8'}; h.update(hdr or {})
    t0 = time.time()
    try:
        r = urllib.request.urlopen(urllib.request.Request(u, headers=h), timeout=timeout); b = r.read(); enc = r.headers.get('Content-Encoding', '')
        if enc == 'gzip': b = gzip.decompress(b)
        elif enc == 'deflate': b = zlib.decompress(b)
        return r.status, r.headers.get('Content-Type', ''), b, time.time() - t0
    except urllib.error.HTTPError as e:
        b = e.read()
        try:
            if e.headers.get('Content-Encoding', '') == 'gzip' or b[:2] == b'\x1f\x8b': b = gzip.decompress(b)
        except Exception: pass
        return e.code, e.headers.get('Content-Type', ''), b[:3000], time.time() - t0
    except Exception as e:
        return 0, '', repr(e).encode()[:300], time.time() - t0
def show(name, u, ua=UA_B, hdr=None, n=700, js=None):
    st, ct, b, dt = get(u, ua, hdr)
    print('\n=== %s\n%s\n-> %s | %s | %d bytes | %.1fs' % (name, u, st, ct, len(b), dt))
    t = b.decode('utf-8', 'replace')
    if js and st == 200:
        try: js(json.loads(t)); return
        except Exception as e: print('json err', repr(e)[:200])
    print(t[:n].replace('\n', ' '))
def lst(j):
    if isinstance(j, list): print('list', len(j)); print(json.dumps(j[:2], ensure_ascii=False)[:900]); 
    else: print('dict keys', list(j.keys())[:20]); print(json.dumps(j, ensure_ascii=False)[:900])

import re
T = int(time.time())
def text_only(b): return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', b))
st, ct, b, dt = get('https://www.sec.gov/files/company_tickers.json', UA_SEC); print('SEC 403 body:', st, text_only(b.decode('utf-8', 'replace'))[:700])
for ua in ('BNASDAQ Research admin@bnasdaq.com', 'Mozilla/5.0 (compatible; BNASDAQ/1.0; +https://bnasdaq.com)', UA_B):
    st, ct, b, dt = get('https://data.sec.gov/submissions/CIK0001045810.json', ua, {'Host': 'data.sec.gov'}); print('SEC ua test', ua[:40], '->', st, len(b))
show('SEC rss press', 'https://www.sec.gov/news/pressreleases.rss', UA_SEC, n=300)
show('Nasdaq sec-filings NVDA', 'https://api.nasdaq.com/api/company/NVDA/sec-filings?limit=8&sortColumn=filed&sortOrder=desc&IsQuoteMedia=true', UA_B, {'Accept': 'application/json'}, n=1800)
show('Nasdaq earnings calendar', 'https://api.nasdaq.com/api/calendar/earnings?date=2026-11-24', UA_B, {'Accept': 'application/json'}, n=1200)
show('Nasdaq press releases NVDA', 'https://api.nasdaq.com/api/news/topic/press_release?q=symbol:nvda|assetclass:stocks&limit=5&offset=0', UA_B, {'Accept': 'application/json'}, n=900)
show('Nasdaq earnings-date NVDA', 'https://api.nasdaq.com/api/analyst/NVDA/earnings-date', UA_B, {'Accept': 'application/json'}, n=600)
def cn(j):
    d = (j.get('items') or {}); data = d.get('data') or []
    print('total', d.get('total'), 'n', len(data)); [print(json.dumps({k: a.get(k) for k in ('newsId', 'title', 'publishAt', 'market', 'categoryName')}, ensure_ascii=False)[:420]) for a in data[:3]]
for cat in ('announcement', 'tw_announcement', 'anue_live', 'tw_stock_announcement', 'tw_bull', 'tw_macro', 'us_stock', 'eu_asia_stock', 'tech', 'all'):
    show('cnyes ' + cat, 'https://api.cnyes.com/media/api/v1/newslist/category/%s?limit=30&startAt=%d&endAt=%d' % (cat, T - 6 * 3600, T), UA_Y, js=cn, n=200)
show('Yahoo RSS 2330.TW', 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=2330.TW&region=TW&lang=zh-Hant-TW', UA_Y, n=1200)
show('Yahoo RSS item sample NVDA', 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=NVDA&region=US&lang=en-US', UA_Y, n=2600)
st, ct, b, dt = get('https://patentsgazette.uspto.gov/'); t = b.decode('utf-8', 'replace'); print('eOG root links:', sorted(set(re.findall(r'href="([^"]*(?:week\d+|patentee|OG)[^"]*)"', t)))[:40])
st, ct, b, dt = get('https://patentsgazette.uspto.gov/week47/OG/TOC.htm'); t = b.decode('utf-8', 'replace'); print('TOC links sample:', sorted(set(re.findall(r'href="([^"#]+)"', t)))[:40])
for u in ('https://patentsgazette.uspto.gov/week47/OG/patentee/alphaN.htm', 'https://patentsgazette.uspto.gov/week47/OG/patentee/index.html', 'https://patentsgazette.uspto.gov/week47/OG/index.html', 'https://patentsgazette.uspto.gov/week47/', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alphaN_Utility.html', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alpha_N_Utility.htm', 'https://patentsgazette.uspto.gov/week47/OG/geographical/index.html'):
    st, ct, b, dt = get(u); t = b.decode('utf-8', 'replace'); print(u, '->', st, len(b), sorted(set(re.findall(r'href="([^"#]+)"', t)))[:25] if st == 200 else '')
import urllib.parse
def gp(q): return 'https://patents.google.com/xhr/query?url=' + urllib.parse.quote(q, safe='') + '&exp='
def gpshow(j):
    r = j.get('results') or {}; print('total', r.get('total_num_results'), 'pages', r.get('total_num_pages'))
    for c in (r.get('cluster') or [])[:1]:
        for x in (c.get('result') or [])[:6]:
            p = x.get('patent') or {}; print(json.dumps({k: p.get(k) for k in ('publication_number', 'title', 'assignee', 'publication_date', 'filing_date', 'grant_date', 'priority_date')}, ensure_ascii=False)[:330])
show('GP TSMC en after', gp('assignee=Taiwan Semiconductor Manufacturing&after=publication:20261101&sort=new'), UA_B, js=gpshow)
show('GP TSMC zh TW', gp('assignee=台灣積體電路製造股份有限公司&country=TW&after=publication:20261001&sort=new'), UA_B, js=gpshow)
show('GP NVDA granted only', gp('assignee=NVIDIA&after=publication:20261101&status=GRANT&sort=new&num=10'), UA_B, js=gpshow)
show('GP MediaTek zh', gp('assignee=聯發科技股份有限公司&after=publication:20261101&sort=new&num=10'), UA_B, js=gpshow)
show('TPEx 綜合損益 一般業', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap06_O_ci', js=lst, n=300)
show('TIPO twpat', 'https://twpat.tipo.gov.tw/', n=200)
show('TIPO gpss', 'https://gpss.tipo.gov.tw/', n=200)
