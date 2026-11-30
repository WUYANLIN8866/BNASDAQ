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
        return e.code, e.headers.get('Content-Type', ''), e.read()[:400], time.time() - t0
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
T = int(time.time())
show('SEC tickers', 'https://www.sec.gov/files/company_tickers.json', UA_SEC, js=lambda j: print('n', len(j), json.dumps(list(j.values())[:2])))
show('SEC current 8-K atom', 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&company=&dateb=&owner=include&count=100&output=atom', UA_SEC, n=1800)
show('SEC current all atom start=0', 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=&company=&dateb=&owner=exclude&start=0&count=100&output=atom', UA_SEC, n=600)
show('SEC submissions NVDA', 'https://data.sec.gov/submissions/CIK0001045810.json', UA_SEC, js=lambda j: print({k: j['filings']['recent'][k][:6] for k in ('form', 'filingDate', 'acceptanceDateTime', 'primaryDocument', 'accessionNumber', 'items', 'primaryDocDescription')}))
show('TWSE 重大訊息 上市', 'https://openapi.twse.com.tw/v1/opendata/t187ap04_L', js=lst)
show('TPEx 重大訊息 上櫃', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O', js=lst)
show('TWSE 月營收 上市', 'https://openapi.twse.com.tw/v1/opendata/t187ap05_L', js=lst)
show('TPEx 月營收 上櫃', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O', js=lst)
show('TWSE 綜合損益 一般業', 'https://openapi.twse.com.tw/v1/opendata/t187ap06_L_ci', js=lst)
def cn(j):
    d = (j.get('items') or {}); print('keys', list(j.keys()), 'items keys', list(d.keys())[:12]); data = d.get('data') or []
    print('n', len(data)); [print(json.dumps({k: a.get(k) for k in ('newsId', 'title', 'publishAt', 'market', 'stock', 'keyword', 'categoryName')}, ensure_ascii=False)[:500]) for a in data[:4]]
for cat in ('tw_stock', 'us_stock', 'tw_stock_news', 'wd_stock', 'headline', 'tw_quo', 'us_stock_live'):
    show('cnyes ' + cat, 'https://api.cnyes.com/media/api/v1/newslist/category/%s?limit=30' % cat, UA_Y, js=cn)
show('cnyes tw_stock page2 range', 'https://api.cnyes.com/media/api/v1/newslist/category/tw_stock?limit=30&page=2&startAt=%d&endAt=%d' % (T - 86400, T), UA_Y, js=cn)
show('cnyes keyword 2330', 'https://ess.api.cnyes.com/ess/api/v1/news/keyword?q=2330&limit=5&page=1', UA_Y, n=900)
show('Yahoo RSS NVDA', 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=NVDA&region=US&lang=en-US', UA_Y, n=900)
show('Yahoo RSS multi', 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=NVDA,AAPL,MSFT&region=US&lang=en-US', UA_Y, n=500)
show('Google News NVDA', 'https://news.google.com/rss/search?q=intitle%3ANvidia%20when%3A2d&hl=en-US&gl=US&ceid=US%3Aen', UA_B, n=700)
show('Nasdaq RSS NVDA', 'https://www.nasdaq.com/feed/rssoutbound?symbol=NVDA', UA_B, n=500)
show('Nasdaq news api', 'https://api.nasdaq.com/api/news/topic/articlebysymbol?q=nvda|stocks&offset=0&limit=5&fallback=false', UA_B, {'Accept': 'application/json'}, n=700)
show('USPTO eOG root', 'https://patentsgazette.uspto.gov/', n=600)
show('USPTO eOG week47 patentee', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alphaN_Utility.htm', n=800)
show('USPTO eOG week47 TOC', 'https://patentsgazette.uspto.gov/week47/OG/TOC.htm', n=1500)
show('USPTO ODP bulk page', 'https://data.uspto.gov/bulkdata/datasets/ptblxml', n=400)
show('USPTO ODP api products', 'https://api.uspto.gov/api/v1/datasets/products/ptblxml', n=400)
show('USPTO ODP search no key', 'https://api.uspto.gov/api/v1/patent/applications/search?q=applicationMetaData.firstApplicantName:NVIDIA&limit=2', n=400)
show('PatentsView search', 'https://search.patentsview.org/api/v1/patent/?q={"_gte":{"patent_date":"2026-11-01"}}', n=300)
show('Google Patents xhr', 'https://patents.google.com/xhr/query?url=assignee%3DNVIDIA%26after%3Dpublication%3A20261001%26sort%3Dnew&exp=', UA_B, n=900)
show('TIPO PatentPub no tk', 'https://cloud.tipo.gov.tw/S220/opdataapi/api/PatentPub?format=json&top=3', n=900)
show('TIPO PatentRights no tk date', 'https://cloud.tipo.gov.tw/S220/opdataapi/api/PatentRights?format=json&top=3&applclass=1&publishbdate=20261101&publishedate=20261130', n=900)
show('data.gov.tw 41663', 'https://data.gov.tw/api/v2/rest/dataset/41663', n=1500)
show('TIPO opdata page', 'https://cloud.tipo.gov.tw/S220/opdata/detail/PatentPub', n=500)
