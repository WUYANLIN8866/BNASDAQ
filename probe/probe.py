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
st, ct, b, dt = get('https://patentsgazette.uspto.gov/week47/OG/issue_home.html'); t = b.decode('utf-8', 'replace'); print('issue_home', st, len(b)); print(sorted(set(re.findall(r'href="([^"#]+)"', t)))[:80]); print(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', t))[:600])
st, ct, b, dt = get('https://patentsgazette.uspto.gov/week47/OG/patentee/alphaN_Utility.html'); t = b.decode('utf-8', 'replace'); i = t.find('NVIDIA'); print('alphaN', st, len(b), 'idx', i); print(t[:1500]); print('.....'); print(t[max(0, i - 1500):i + 2500])
for u in ('https://patentsgazette.uspto.gov/week47/OG/patentee/alphaT_Utility.html', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alphaA_Design.html', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alpha0_Utility.html', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alphaOther_Utility.html', 'https://patentsgazette.uspto.gov/week48/OG/issue_home.html', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alphaN_Plant.html', 'https://patentsgazette.uspto.gov/week47/OG/patentee/alphaN_Reissue.html'):
    st, ct, b, dt = get(u); print(u, '->', st, len(b))
st, ct, b, dt = get('https://patentsgazette.uspto.gov/week47/OG/patentee/alphaT_Utility.html'); t = b.decode('utf-8', 'replace'); i = t.find('Taiwan Semiconductor'); print('TSMC idx', i); print(t[max(0, i - 300):i + 1200])
st, ct, b, dt = get('https://api.cnyes.com/media/api/v1/newslist/category/announcement?limit=5', UA_Y); j = json.loads(b); print(json.dumps((j['items']['data'] or [])[0], ensure_ascii=False)[:1500])
