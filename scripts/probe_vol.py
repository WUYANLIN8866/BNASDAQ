import json, sys, time
sys.path.insert(0, 'scripts')
import heatmap_live as H
def show(name, f):
    try: print('==', name); f()
    except Exception as e: print('ERR', name, repr(e))
def spark():
    for iv in ('5m', '15m'):
        st, body = H.http(f'https://query2.finance.yahoo.com/v7/finance/spark?symbols=AAPL,ANT,MDLN&range=1d&interval={iv}&_={int(time.time())}', timeout=12)
        j = json.loads(body)
        for r in j['spark']['result']:
            resp = r['response'][0]; q = resp['indicators']['quote'][0]
            print(iv, r['symbol'], 'quote keys', sorted(q.keys()), 'n', len(resp.get('timestamp') or []), {k: (q[k] or [])[-3:] for k in q}, 'meta vol', resp['meta'].get('regularMarketVolume'))
def spark_ind():
    st, body = H.http(f'https://query2.finance.yahoo.com/v7/finance/spark?symbols=AAPL,MSFT&range=1d&interval=15m&indicators=close,volume&_={int(time.time())}', timeout=12)
    j = json.loads(body)
    for r in j['spark']['result']:
        q = r['response'][0]['indicators']['quote'][0]; print(r['symbol'], sorted(q.keys()), {k: (q[k] or [])[-3:] for k in q})
def spark8():
    st, body = H.http(f'https://query2.finance.yahoo.com/v8/finance/spark?symbols=AAPL,MSFT&range=1d&interval=15m&_={int(time.time())}', timeout=12)
    j = json.loads(body); print({k: sorted(v.keys()) for k, v in j.items()})
def chart():
    t0 = time.time(); ok = 0
    for s in ['AAPL', 'ANT', 'NVDA', 'MSFT', 'GOOGL', 'AMZN', 'META', 'TSLA', 'AVGO', 'COST'] * 3:
        try:
            st, body = H.http(f'https://query2.finance.yahoo.com/v8/finance/chart/{s}?range=1d&interval=15m&_={int(time.time()*1000)}', timeout=12)
            r = json.loads(body)['chart']['result'][0]; q = r['indicators']['quote'][0]; ok += 1
            if ok <= 2: print(s, sorted(q.keys()), 'n', len(r['timestamp']), 'vol tail', q['volume'][-4:], 'close tail', q['close'][-4:], 'ts tail', r['timestamp'][-4:], 'rmv', r['meta'].get('regularMarketVolume'))
        except Exception as e: print('chart ERR', s, repr(e))
    print('chart 30 req ok', ok, 'sec', round(time.time() - t0, 2))
def cnbc():
    for k in range(2):
        st, body = H.http(H.CNBC_URL + 'AAPL|ANT|MDLN|BRK.B' + f'&_={int(time.time())}', timeout=10)
        q = json.loads(body)['FormattedQuoteResult']['FormattedQuote']
        for a in q:
            if k == 0 and a.get('symbol') == 'AAPL': print('fields', sorted(a.keys()))
            print(a.get('symbol'), {x: a.get(x) for x in ('last', 'last_time', 'volume', 'fullVolume', 'volume_alt', 'tendayavgvol', 'curmktstatus')})
        time.sleep(20)
def tw():
    url = 'https://tw.stock.yahoo.com/_td-stock/api/resource/StockServices.stockList;symbols=2330.TW,2317.TW,6488.TWO'
    st, body = H.http(url, ua=H.BUA, headers={'Referer': 'https://tw.stock.yahoo.com/', 'Accept-Language': 'zh-TW,zh;q=0.9'}, timeout=10)
    for a in json.loads(body): print(a.get('symbol'), sorted(a.keys())); print({k: a.get(k) for k in a if 'ol' in k.lower() or 'urnover' in k.lower() or 'mount' in k.lower()})
    st, body = H.http(f'https://query2.finance.yahoo.com/v7/finance/spark?symbols=2330.TW,6488.TWO&range=1d&interval=5m&_={int(time.time())}', timeout=12)
    for r in json.loads(body)['spark']['result']:
        q = r['response'][0]['indicators']['quote'][0]; print(r['symbol'], sorted(q.keys()), 'n', len(r['response'][0].get('timestamp') or []))
    st, body = H.http(f'https://query2.finance.yahoo.com/v8/finance/chart/2330.TW?range=1d&interval=5m', timeout=12)
    r = json.loads(body)['chart']['result'][0]; q = r['indicators']['quote'][0]; print('chart 2330', sorted(q.keys()), 'n', len(r['timestamp']), q['volume'][:3], q['volume'][-3:])
for n, f in [('spark', spark), ('spark indicators=', spark_ind), ('spark v8', spark8), ('chart', chart), ('cnbc', cnbc), ('tw', tw)]: show(n, f)
