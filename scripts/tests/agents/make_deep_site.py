# 公司深度分析的本機測試站：先用 scripts/tests/pwchange/make_test_site.py 建測試站（測試帳號、測試主金鑰），再補上
#   1) 測試用的會員規則金鑰（data/rules-key.json：私鑰用測試主金鑰加密）與 Agent 金鑰（data/agents-key.json；私鑰在 repo 外）
#   2) 假的 agents 分支（一份測試報告 NVDA、索引）與 agents-live 分支（巡檢狀態、事件）——放在 repo 外，由 t_deep.js 攔截 raw.githubusercontent.com 回應
#   3) 用 Python 引擎算好的預期數字（expect.json），給瀏覽器畫面比對
# 全部是假資料，和正式網站的金鑰、帳號、報告無關。
import base64, json, os, subprocess, sys, time
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DST, T = os.environ.get('BN_SITE', '/home/claude/site_test'), os.environ.get('BN_T', '/home/claude/priv/T')
subprocess.run([sys.executable, os.path.join(HERE, '..', 'pwchange', 'make_test_site.py')], check=True)
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'agents')); import deep_lib as L
b = lambda x: base64.b64encode(x).decode()
ck = base64.b64decode(json.load(open(T + '/secrets.json'))['ck'])
def keypair():
    k = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    return (k.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo),
            k.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()),
            k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
mpub, mpk8, _ = keypair(); apub, _, apem = keypair(); xpub, _, _ = keypair()   # x＝別人的金鑰（測「解不開」）
iv = os.urandom(12)
json.dump({'schema': 'bnasdaq-rules-key/1', 'created': '2026-11-30', 'alg': 'RSA-OAEP-3072-SHA256', 'pub': b(mpub), 'priv': {'iv': b(iv), 'ct': b(AESGCM(ck).encrypt(iv, mpk8, None))}}, open(DST + '/data/rules-key.json', 'w'))
json.dump({'schema': 'bnasdaq-agents-key/1', 'created': '2026-11-30', 'alg': 'RSA-OAEP-3072-SHA256', 'pub': b(apub)}, open(DST + '/data/agents-key.json', 'w'))
open(T + '/agent_key.pem', 'wb').write(apem)
A, LV = T + '/agents', T + '/agents-live'
for d in (A + '/deep', LV + '/ev'): os.makedirs(d, exist_ok=True)
rep = json.load(open(os.path.join(HERE, 'fixture_report.json'), encoding='utf-8'))
errs = L.validate(rep); assert not errs, errs
assert L.validate(dict(rep, verdict='<b>x</b> 測試')), '檢查應該擋下 HTML 標籤'
# 檢查通過後再塞進一段 HTML（模擬繞過檢查的報告）：網頁必須整段當成文字顯示，不能執行
rep['blocks'][0]['body'][0]['p'] += '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>'
pubs = L.load_pubs(DST); assert set(pubs) == {'member', 'agent'}
env = L.seal(rep, pubs); json.dump(env, open(A + '/deep/NVDA.enc.json', 'w'))
assert json.loads(L.decrypt(env, 'agent', apem)) == rep                       # Agent 讀得回自己的報告
bad = L.seal(dict(rep, code='MSFT'), {'member': b(xpub)}); json.dump(bad, open(A + '/deep/MSFT.enc.json', 'w'))   # 用別人的公鑰加密：會員解不開
json.dump({'schema': 'bnasdaq-deep-index/1', 'updated': rep['generated'], 'co': {'NVDA': ['A', rep['ver'], rep['generated'][:10]], 'MSFT': ['A', 1, '2026-11-30']}, 'queue': ['AAPL', '2330', '2317']}, open(A + '/index.json', 'w'))
now = int(time.time())
json.dump({'schema': 'bnasdaq-agents-status/1', 'at': now - 900, 'n': 2516, 'src': {}}, open(LV + '/status.json', 'w'))
json.dump({'schema': 'bnasdaq-agents-ev/1', 'code': 'NVDA', 'at': now - 900, 'ev': [[now - 3600, 'news', '【測試】巡檢抓到的新聞 <b>不會變粗體</b>', 'https://example.com/news-1', '測試來源'], [now - 86400, 'filing', '【測試】已整合的事件', 'https://example.com/filing-1', 'SEC']]}, open(LV + '/ev/NVDA.json', 'w'), ensure_ascii=False)
json.dump({'schema': 'bnasdaq-agents-ev/1', 'code': '2330', 'at': now - 900, 'ev': [[now - 7200, 'rev', '【測試】月營收公布', 'https://example.com/rev-1', '證交所'], [now - 9 * 86400, 'ann', '【測試】九天前的重大訊息', 'https://example.com/ann-1', '證交所']]}, open(LV + '/ev/2330.json', 'w'), ensure_ascii=False)
# 預期數字（Python 引擎）
tsy = json.load(open(DST + '/data/treasury.json')); exp = {}
q = L.bands(rep['val'], tsy); exp['NVDA'] = {k: q[k] for k in ('p5', 'p25', 'p50', 'p75', 'p95', 'n')}
for c in ('2330', 'AAPL', '2317'):
    z = L.quant_zones(json.load(open(DST + '/data/fund/%s.json' % c)), json.load(open(DST + '/data/company/%s.json' % c)), tsy)
    exp[c] = {k: z[k] for k in ('buyLo', 'buyHi', 'sellLo', 'sellHi')}; exp[c]['px'] = json.load(open(DST + '/data/fund/%s.json' % c))['price']
json.dump(exp, open(T + '/expect.json', 'w'))
print('deep test site ready:', DST, '| agents:', A, '| live:', LV)
