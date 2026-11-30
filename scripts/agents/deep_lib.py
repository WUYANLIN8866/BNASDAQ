#!/usr/bin/env python3
"""BNASDAQ｜公司深度分析（會員專屬）共用程式庫

1. 估值引擎：和 valuation.html「個股目標價試算」逐式相同（網頁與這裡任一邊改了，scripts/tests/agents/t_engine.js 會不通過）
     合理價 ＝ EPS × (1+g)^N × 出場本益比 ÷ (1+r)^N；r ＝ 最接近 N 年的美債殖利率 ＋ 股市風險溢價
     g、出場本益比各取 11 點、N 每一年一點（超過 11 年取 11 點）→ 排序後取第 5、25、50、75、95 百分位
     價值買進區間＝第 5～25 百分位；合理區間＝第 25～75；價值賣出區間＝第 75～95
2. 加密：報告全文用一次性 AES-256-GCM 金鑰加密，金鑰再用 RSA-OAEP-3072-SHA256 分別包給
     member＝會員規則公鑰（data/rules-key.json 的 pub；私鑰以會員主金鑰加密，只有登入的會員解得開）
     agent ＝公司 Agent 公鑰（data/agents-key.json 的 pub；私鑰只在 Claude 排程任務的提示詞裡，Agent 每小時整合新事件時用它讀回自己上一版報告）
   發布端不需要任何秘密；公開 repo 裡只有密文。
3. 報告格式檢查（schema bnasdaq-deep/1）：見 validate()。

這個檔不含任何策略規則。
"""
import base64, datetime, hashlib, json, math, os, re

SCHEMA = 'bnasdaq-deep/1'
ENC_SCHEMA = 'bnasdaq-deep-enc/1'
ALG = 'RSA-OAEP-3072-SHA256+AES-256-GCM'
TENORS = [('1m', 1 / 12), ('2m', 2 / 12), ('3m', 3 / 12), ('4m', 4 / 12), ('6m', 6 / 12), ('1y', 1), ('2y', 2), ('3y', 3),
          ('5y', 5), ('7y', 7), ('10y', 10), ('20y', 20), ('30y', 30)]
ZONES = ['超跌區', '價值買進區', '合理區', '價值賣出區', '過熱區']          # 對應試算器的 非常便宜／便宜／合理／偏貴／昂貴
K = 11


# ---------------------------------------------------------------- 估值引擎（與 valuation.html 相同）
def js_round(x):
    return math.floor(x + 0.5)


def steps(lo, hi, k):
    if hi < lo:
        lo, hi = hi, lo
    return [lo + (hi - lo) * i / (k - 1) for i in range(k)]


def pct(sorted_vals, p):
    i = (len(sorted_vals) - 1) * p
    lo, hi = math.floor(i), math.ceil(i)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (i - lo)


def nearest_tenor(tsy, n):
    avail = [t for t in TENORS if (tsy.get('tenors') or {}).get(t[0]) is not None]
    if not avail:
        return None
    best = avail[0]
    for t in avail:
        if abs(t[1] - n) < abs(best[1] - n):
            best = t
    return best[0], tsy['tenors'][best[0]]


def fair(E, g, n, pe, r):
    return E * (1 + g) ** n * pe / (1 + r) ** n


def bands(val, tsy):
    """val＝{eps, gLo, gHi（%）, nLo, nHi（年）, peLo, peHi（倍）, erp（%，預設 4）}；tsy＝data/treasury.json。
    回傳 {min,p5,p25,p50,p75,p95,max,n,nM,peM,gM,rM,tenorM,yM}；EPS ≤ 0 回傳 None（虧損公司不適用）。"""
    E = float(val['eps'])
    if not E > 0:
        return None
    gLo, gHi = float(val['gLo']) / 100, float(val['gHi']) / 100
    nLo, nHi = js_round(float(val['nLo'])), js_round(float(val['nHi']))
    peLo, peHi = float(val['peLo']), float(val['peHi'])
    erp = float(val.get('erp', 4)) / 100
    if not (nLo >= 1 and nHi >= 1 and peLo > 0 and peHi > 0):
        raise ValueError('成長年數至少 1 年、出場本益比必須大於 0')
    gs, pes = steps(gLo, gHi, K), steps(peLo, peHi, K)
    nl, nh = min(nLo, nHi), max(nLo, nHi)
    ns = list(range(nl, nh + 1))
    if len(ns) > K:
        seen, use = set(), []
        for v in (js_round(x) for x in steps(nl, nh, K)):
            if v not in seen:
                seen.add(v); use.append(v)
        ns = use
    rates = {}
    for n in ns:
        t = nearest_tenor(tsy, n)
        if not t:
            raise ValueError('沒有美債殖利率資料')
        rates[n] = (t[1] / 100 + erp, t[0], t[1])
    vals = sorted(fair(E, g, n, pe, rates[n][0]) for g in gs for n in ns for pe in pes)
    nM = ns[(len(ns) - 1) // 2]
    q = dict(min=vals[0], p5=pct(vals, .05), p25=pct(vals, .25), p50=pct(vals, .5), p75=pct(vals, .75), p95=pct(vals, .95), max=vals[-1],
             n=len(vals), nM=nM, peM=(peLo + peHi) / 2, gM=(gLo + gHi) / 2, rM=rates[nM][0], tenorM=rates[nM][1], yM=rates[nM][2])
    q['_vals'] = vals
    return q


def zone(P, q):
    return 0 if P < q['p5'] else 1 if P < q['p25'] else 2 if P <= q['p75'] else 3 if P <= q['p95'] else 4


def rank(P, q):
    v = q['_vals']
    return sum(1 for x in v if x < P) / len(v)


def implied_g(P, val, q):
    """目前股價隱含的每年成長率（中位年數、中位出場本益比；與試算器的 gBE 相同）"""
    return (P * (1 + q['rM']) ** q['nM'] / (float(val['eps']) * q['peM'])) ** (1 / q['nM']) - 1


def val_ref(val, tsy, px):
    """報告發布當下的參考值（網頁會用最新股價與殖利率即時重算，這份只是「寫報告那一刻」的快照，方便逆向驗算）"""
    q = bands(val, tsy)
    if q is None:
        return None
    out = dict(tsy_asof=tsy.get('asof'), px=px, q={k: round(q[k], 4) for k in ('min', 'p5', 'p25', 'p50', 'p75', 'p95', 'max')}, n=q['n'],
               nM=q['nM'], peM=q['peM'], rM=round(q['rM'], 6), tenorM=q['tenorM'])
    if px and px > 0:
        out['zone'] = zone(px, q); out['rank'] = round(rank(px, q), 4); out['gBE'] = round(implied_g(px, val, q), 6)
    return out


# ---------------------------------------------------------------- 量化體檢的兩組假設（與 assets/deep.js 的 lenses() 相同；還沒輪到 AI 深度研究的公司用）
def _median(a):
    v = sorted(x for x in a if x is not None and math.isfinite(x))
    if not v: return None
    return v[(len(v) - 1) // 2] if len(v) % 2 else (v[len(v) // 2 - 1] + v[len(v) // 2]) / 2


def quant_lenses(F, D):
    """F＝data/fund/<代號>.json、D＝data/company/<代號>.json。回傳 {'O': 樂觀假設, 'C': 保守假設, 'norm': …}；沒有正的 EPS 回傳 None。
    樂觀＝公開試算器的自動參數；保守＝成長率減半、出場本益比壓在 15～25 倍以內、近四季淨利率高於近年中位數時 EPS 依比例打回中位數。"""
    p = (F or {}).get('params')
    if not p or not (p.get('eps') or 0) > 0: return None
    O = dict(eps=float(p['eps']), gLo=float(p['gLo']), gHi=float(p['gHi']), nLo=float(p['nLo']), nHi=float(p['nHi']), peLo=float(p['peLo']), peHi=float(p['peHi']), erp=4)
    A, T = (D or {}).get('A') or {}, (D or {}).get('T') or {}
    ni = A.get('ni') or []
    nmH = [ni[i] / r for i, r in enumerate(A.get('rev') or []) if r is not None and r > 0 and i < len(ni) and ni[i] is not None]
    nmH = [x for x in nmH if math.isfinite(x)]
    nmT = T['ni'] / T['rev'] if (T.get('rev') or 0) > 0 and T.get('ni') is not None else None
    nmM = _median(nmH)
    epsC, norm = O['eps'], None
    if len(nmH) >= 3 and nmT is not None and nmT > 0 and nmM is not None and 0 < nmM < nmT:
        epsC = O['eps'] * nmM / nmT; norm = dict(nmT=nmT, nmM=nmM)
    peHi, peLo = min(O['peHi'], 25), min(O['peLo'], 15)
    if not peLo < peHi: peLo = max(1, peHi * 0.6)
    C = dict(eps=epsC, gLo=O['gLo'] / 2, gHi=O['gHi'] / 2, nLo=O['nLo'], nHi=O['nHi'], peLo=peLo, peHi=peHi, erp=4)
    return dict(O=O, C=C, norm=norm)


def quant_zones(F, D, tsy):
    """量化體檢的價值區間：買進＝保守假設的第 5～25 百分位；賣出＝樂觀假設的第 75～95 百分位。"""
    L = quant_lenses(F, D)
    if not L: return None
    qC, qO = bands(L['C'], tsy), bands(L['O'], tsy)
    if not qC or not qO: return None
    return dict(buyLo=qC['p5'], buyHi=qC['p25'], sellLo=max(qO['p75'], qC['p25'] * 1.0001), sellHi=max(qO['p95'], qC['p25'] * 1.0002), qC=qC, qO=qO, L=L)


def max_dd(arr):
    pk, dd = -math.inf, 0.0
    for v in arr or []:
        if v is None or not v > 0: continue
        if v > pk: pk = v
        else: dd = min(dd, v / pk - 1)
    return dd


# ---------------------------------------------------------------- 加密
def _b(x):
    return base64.b64encode(x).decode()


def encrypt(plain, pubs):
    """pubs＝{名稱: 公鑰（SPKI DER 的 base64）}。回傳 (ek, iv, ct)。"""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    dk = AESGCM.generate_key(bit_length=256); iv = os.urandom(12)
    ct = AESGCM(dk).encrypt(iv, plain, None)
    assert AESGCM(dk).decrypt(iv, ct, None) == plain
    oaep = padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
    ek = {name: _b(serialization.load_der_public_key(base64.b64decode(pub)).encrypt(dk, oaep)) for name, pub in pubs.items()}
    return ek, _b(iv), _b(ct)


def decrypt(env, name, private_pem):
    """用私鑰（PEM bytes）解開信封；name＝ek 裡的名稱（Agent 用 'agent'）。"""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    key = serialization.load_pem_private_key(private_pem, password=None)
    oaep = padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
    dk = key.decrypt(base64.b64decode(env['ek'][name]), oaep)
    plain = AESGCM(dk).decrypt(base64.b64decode(env['iv']), base64.b64decode(env['ct']), None)
    if env.get('pt_sha') and hashlib.sha256(plain).hexdigest() != env['pt_sha']:
        raise ValueError('解開的內容與 pt_sha 不符')
    return plain


def load_pubs(repo):
    """讀兩把公鑰：member（一定要有）、agent（data/agents-key.json；沒有就只包給會員）。"""
    pubs = {'member': json.load(open(os.path.join(repo, 'data', 'rules-key.json'), encoding='utf-8'))['pub']}
    p = os.path.join(repo, 'data', 'agents-key.json')
    if os.path.exists(p):
        pubs['agent'] = json.load(open(p, encoding='utf-8'))['pub']
    return pubs


def seal(report, pubs):
    """報告（dict）→ 加密信封（dict）。公開欄位只有代號、層級、版本、更新時間。"""
    plain = json.dumps(report, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode('utf-8')
    ek, iv, ct = encrypt(plain, pubs)
    return dict(schema=ENC_SCHEMA, alg=ALG, code=report['code'], tier=report['tier'], ver=report['ver'], updated=report['generated'],
                pt_sha=hashlib.sha256(plain).hexdigest(), ek=ek, iv=iv, ct=ct)


# ---------------------------------------------------------------- 報告格式檢查
ADVICE_KEYS = ('zero', 'part', 'heavy')          # 零持股、部分持股（<30%）、重倉（>50%）
FIG_KINDS = ('bars', 'cols', 'stack', 'flow', 'time', 'tiles')   # 圖：橫條、分組直條、組成、流程、時間軸、重點數字（網頁直接顯示，並串成動態導覽）
BLOCK_KINDS = ('p', 'ul', 'h', 'note', 'tbl', 'kv') + FIG_KINDS   # 文字與長表格在網頁上預設收起（2026-11-30 站主：大量減少文字，文不如表、表不如圖、圖不如影）
PROSE_MAX, P_MAX, FIG_MIN = 9000, 600, 6     # 內文文字（p＋ul＋note）總字數上限、單段上限、全篇至少幾張圖（其中至少 1 張流程圖）
REQ_BLOCKS_A = ('past', 'now', 'future', 'dims', 'multi')   # 過去表現、現在定位與商業模式、未來展望與專案進度、十四面向深度解讀、多維度觀點
# 公開策略代號可以出現在站上，但會員報告不得帶出任何模型條件：下列字樣（模型內部方法名）一律不准出現
FORBID = re.compile(r'(\b(?:ANFIS|OCSVM|ADWIN|LARS|DTW|ESN|LOESS|GHE)\b|Cornish-Fisher|Nadaraya|Butterworth|Q-learning|赫斯特|回聲狀態|費波納契回撤|TWEXAFEGSMTH|OILPRICEx|AAAFFM|WPSFD49207|CPILFESL|DPCERA3M086SBEA|CUMFNS|W875RX1|T1YFFM|EXJPUSx|TB3SMFFM)')
TAG = re.compile(r'</?(?:b|i|u|p|br|div|span|a|script|style|img|table|tr|td|th|ul|ol|li|h[1-6]|strong|em|iframe|svg)\b', re.I)
URL_OK = re.compile(r'^https://[^\s<>"\']+$')


def _txt(x, where, errs, lo=1, hi=6000):
    if not isinstance(x, str) or not (lo <= len(x.strip()) <= hi):
        errs.append('%s：要是 %d～%d 字的文字' % (where, lo, hi)); return
    if '<' in x and TAG.search(x):
        errs.append('%s：不可含 HTML 標籤（網頁會整段跳脫，請改用純文字；粗體用 **文字**）' % where)
    if FORBID.search(x):
        errs.append('%s：含有不可出現在會員報告的模型內部字樣（%s）' % (where, FORBID.search(x).group(0)))


def _body(body, where, errs):
    if not isinstance(body, list) or not body:
        errs.append(where + '：body 要是非空陣列'); return
    for i, b in enumerate(body):
        w = '%s[%d]' % (where, i)
        if not isinstance(b, dict) or len(b) != 1 or next(iter(b)) not in BLOCK_KINDS:
            errs.append(w + '：每一塊只能有一個鍵，種類＝' + '／'.join(BLOCK_KINDS)); continue
        k, v = next(iter(b.items()))
        if k in ('p', 'h', 'note'):
            _txt(v, w + '.' + k, errs, hi=80 if k == 'h' else P_MAX)
        elif k == 'ul':
            if not isinstance(v, list) or not v: errs.append(w + '.ul：要是非空陣列')
            else: [_txt(t, '%s.ul[%d]' % (w, j), errs) for j, t in enumerate(v)]
        elif k == 'kv':
            if not isinstance(v, list) or not all(isinstance(r, list) and len(r) == 2 for r in v): errs.append(w + '.kv：要是 [[名稱, 內容], …]')
            else: [(_txt(r[0], w + '.kv', errs, hi=80), _txt(str(r[1]), w + '.kv', errs)) for r in v]
        elif k == 'tbl':
            if not isinstance(v, dict) or not isinstance(v.get('head'), list) or not isinstance(v.get('rows'), list) or not v['rows']:
                errs.append(w + '.tbl：要有 head（陣列）與 rows（非空陣列）'); continue
            n = len(v['head'])
            if not (2 <= n <= 8): errs.append(w + '.tbl：欄數要 2～8')
            for j, r in enumerate(v['rows']):
                if not isinstance(r, list) or len(r) != n: errs.append('%s.tbl.rows[%d]：欄數要等於表頭的 %d 欄' % (w, j, n))
                else: [_txt(str(c), '%s.tbl.rows[%d]' % (w, j), errs, lo=0, hi=1200) for c in r]
            [_txt(str(c), w + '.tbl.head', errs, hi=60) for c in v['head']]
            if v.get('cap') is not None: _txt(v['cap'], w + '.tbl.cap', errs, hi=200)
            if v.get('fold') not in (None, True, False): errs.append(w + '.tbl.fold 要是 true 或 false（true＝已經畫成圖的明細表，網頁預設收起）')
        elif k in FIG_KINDS:
            _fig(k, v, w + '.' + k, errs)


def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _s(x, lo, hi):
    return isinstance(x, str) and lo <= len(x.strip()) <= hi


def _fig(k, v, w, errs):
    """圖的格式（名稱都要短：圖上放不下長句，長句請寫進 p 或 tbl）。"""
    if not isinstance(v, dict): errs.append(w + '：要是物件'); return
    if v.get('tour') not in (None, True, False): errs.append(w + '.tour 要是 true 或 false（true＝這張圖放進動態導覽；全篇都沒標時自動取每章第一張圖與流程圖）')
    for key, hi in (('title', 60), ('note', 200), ('unit', 12)):
        if v.get(key): _txt(v[key], w + '.' + key, errs, hi=hi)
    it = v.get('steps' if k == 'flow' else 'items')
    lim = {'bars': (2, 14), 'cols': (2, 12), 'stack': (2, 6), 'flow': (2, 8), 'time': (3, 8), 'tiles': (2, 6)}[k]
    if not isinstance(it, list) or not (lim[0] <= len(it) <= lim[1]) or not all(isinstance(r, list) and r for r in it):
        errs.append('%s：%s 要是 %d～%d 項的陣列' % (w, 'steps' if k == 'flow' else 'items', lim[0], lim[1])); return
    ok = True
    if k == 'bars': ok = all(len(r) == 2 and _s(r[0], 1, 24) and _num(r[1]) for r in it); hint = 'items＝[[名稱（≤24 字）, 數值], …]，可以有負值；可加 title、unit、note'
    elif k == 'cols':
        n = len(it[0]); ok = 2 <= n <= 5 and all(len(r) == n and _s(r[0], 1, 14) and all(_num(x) for x in r[1:]) for r in it)
        se = v.get('series'); ok = ok and (se is None or (isinstance(se, list) and len(se) == n - 1 and all(_s(x, 1, 16) for x in se)))
        hint = 'items＝[[標籤（≤14 字）, 數值1, 數值2…（1～4 個）], …]，每列個數相同；多個數列時加 series＝[名稱…]；可加 title、unit'
    elif k == 'stack': ok = all(len(r) == 2 and _s(r[0], 1, 20) and _num(r[1]) and r[1] >= 0 for r in it) and sum(r[1] for r in it if len(r) == 2 and _num(r[1])) > 0; hint = 'items＝[[名稱（≤20 字）, 數值（≥0）], …]，畫成一條 100% 橫條；可加 title、unit'
    elif k == 'flow': ok = all(1 <= len(r) <= 2 and _s(r[0], 1, 16) and (len(r) == 1 or _s(r[1], 0, 28)) for r in it) and v.get('loop') in (None, True, False); hint = 'steps＝[[步驟名稱（≤16 字）, 一句說明（≤28 字，可省略）], …]；最後一步回到第一步時加 loop:true'
    elif k == 'time': ok = all(2 <= len(r) <= 3 and _s(r[0], 1, 12) and _s(r[1], 1, 34) and (len(r) == 2 or r[2] in ('+', '0', '-')) for r in it); hint = "items＝[[日期（≤12 字）, 事件（≤34 字）, '+'｜'0'｜'-'（可省略）], …]，依時間先後排"
    else: ok = all(2 <= len(r) <= 4 and _s(r[0], 1, 16) and _s(str(r[1]), 1, 14) and (len(r) < 3 or r[2] is None or _s(r[2], 0, 24)) and (len(r) < 4 or r[3] in ('+', '0', '-')) for r in it); hint = "items＝[[名稱（≤16 字）, 數字或短語（≤14 字）, 補充（≤24 字，可省略）, '+'｜'0'｜'-'（可省略）], …]"
    if not ok: errs.append('%s：格式不對，要是 %s' % (w, hint)); return
    for r in it:
        for x in r:
            if isinstance(x, str) and x: _txt(x, w, errs, lo=0, hi=60)


def _figs(body):
    return [next(iter(b)) for b in (body or []) if isinstance(b, dict) and len(b) == 1 and next(iter(b)) in FIG_KINDS]


def _prose(body):
    n = 0
    for b in body or []:
        if not isinstance(b, dict) or len(b) != 1: continue
        k, v = next(iter(b.items()))
        if k in ('p', 'note') and isinstance(v, str): n += len(v)
        elif k == 'ul' and isinstance(v, list): n += sum(len(t) for t in v if isinstance(t, str))
    return n


def validate(rep):
    """回傳錯誤訊息清單（空＝通過）。Tier A＝AI 深度研究；Tier Q 的量化體檢由網頁即時計算、不走這裡。"""
    errs = []
    if not isinstance(rep, dict): return ['報告要是 JSON 物件']
    if rep.get('schema') != SCHEMA: errs.append('schema 要是 ' + SCHEMA)
    if not re.match(r'^[0-9A-Z][0-9A-Z.-]{0,9}$', str(rep.get('code', ''))): errs.append('code 格式不對')
    if rep.get('tier') != 'A': errs.append('tier 要是 A')
    if not (isinstance(rep.get('ver'), int) and rep['ver'] >= 1): errs.append('ver 要是 ≥ 1 的整數')
    try: datetime.datetime.strptime(rep.get('generated', ''), '%Y-%m-%dT%H:%M:%SZ')
    except Exception: errs.append('generated 要是 UTC 時間 YYYY-MM-DDTHH:MM:SSZ')
    for k, hi in (('name', 60), ('verdict', 400)): _txt(rep.get(k), k, errs, hi=hi)
    _txt(rep.get('headline'), 'headline（一句話結論，6～48 字；網頁最上面的大字，完整結論 verdict 預設收起）', errs, lo=6, hi=48)
    if rep.get('market') not in ('US', 'TW'): errs.append('market 要是 US 或 TW')
    if rep.get('cur') not in ('USD', 'TWD'): errs.append('cur 要是 USD 或 TWD')
    # 估值假設
    v = rep.get('val')
    if v is not None:
        if not isinstance(v, dict): errs.append('val 要是物件或 null')
        else:
            for k in ('eps', 'gLo', 'gHi', 'nLo', 'nHi', 'peLo', 'peHi'):
                if not (isinstance(v.get(k), (int, float)) and math.isfinite(v[k])): errs.append('val.%s 要是數字' % k)
            if not errs:
                if not v['eps'] > 0: errs.append('val.eps 要大於 0（虧損公司請把 val 設成 null，並在 val_none 說明改用什麼方法）')
                if not (-50 <= v['gLo'] <= v['gHi'] <= 150): errs.append('val.gLo ≤ gHi，範圍 −50～150（%）')
                if not (1 <= v['nLo'] <= v['nHi'] <= 30): errs.append('val.nLo ≤ nHi，範圍 1～30（年）')
                if not (1 <= v['peLo'] <= v['peHi'] <= 150): errs.append('val.peLo ≤ peHi，範圍 1～150（倍）')
                if not (0 <= v.get('erp', 4) <= 12): errs.append('val.erp 範圍 0～12（%）')
            if not (isinstance(v.get('why'), list) and len(v['why']) >= 4): errs.append('val.why：每個假設都要寫理由（至少 4 條：EPS、成長率、年數、出場本益比）')
            else: [_txt(t, 'val.why[%d]' % i, errs) for i, t in enumerate(v['why'])]
    elif not isinstance(rep.get('val_none'), str) or len(rep['val_none']) < 20:
        errs.append('val 是 null 時要有 val_none（至少 20 字：為何不適用、改看什麼）')
    # 三類投資人：每類 5 段（超跌區、價值買進區、合理區、價值賣出區、過熱區）
    a = rep.get('advice')
    if not isinstance(a, dict): errs.append('advice 要是物件')
    else:
        for k in ADVICE_KEYS:
            if not (isinstance(a.get(k), list) and len(a[k]) == 5): errs.append('advice.%s 要有 5 段（依序：%s）' % (k, '、'.join(ZONES)))
            else: [_txt(t, 'advice.%s[%d]' % (k, i), errs, lo=20, hi=900) for i, t in enumerate(a[k])]
        act = a.get('act')   # 行動矩陣：三類投資人 × 五個區間，每格一個短語（網頁畫成矩陣圖，完整說明收在展開裡）
        if not (isinstance(act, dict) and all(isinstance(act.get(k), list) and len(act[k]) == 5 and all(_s(t, 2, 10) for t in act[k]) for k in ADVICE_KEYS)):
            errs.append('advice.act：要有 zero、part、heavy 各 5 個短語（每個 2～10 字，依序：%s），例：["先查證再分批", "分批建立", "小額或等待", "觀望等回檔", "不追價"]' % '、'.join(ZONES))
        else: [_txt(t, 'advice.act.' + k, errs, hi=10) for k in ADVICE_KEYS for t in act[k]]
    # 內文
    bl = rep.get('blocks')
    if not isinstance(bl, list) or not bl: errs.append('blocks 要是非空陣列')
    else:
        ids = []
        for i, b in enumerate(bl):
            if not isinstance(b, dict) or not re.match(r'^[a-z][a-z0-9]{1,15}$', str(b.get('id', ''))): errs.append('blocks[%d].id 要是小寫英數' % i); continue
            ids.append(b['id']); _txt(b.get('h'), 'blocks[%s].h' % b['id'], errs, hi=80); _body(b.get('body'), 'blocks[%s].body' % b['id'], errs)
            _txt(b.get('key'), 'blocks[%s].key（這一章的一句話重點，6～90 字；顯示在章節標題下，也是動態導覽的字幕）' % b['id'], errs, lo=6, hi=90)
            if b['id'] in REQ_BLOCKS_A and not _figs(b.get('body')): errs.append('blocks[%s]：必要章節至少要有 1 張圖（%s）；文不如表、表不如圖' % (b['id'], '／'.join(FIG_KINDS)))
        figs = [k for b in bl if isinstance(b, dict) for k in _figs(b.get('body'))]
        if len(figs) < FIG_MIN: errs.append('圖太少：全篇只有 %d 張圖，至少要 %d 張（%s）' % (len(figs), FIG_MIN, '／'.join(FIG_KINDS)))
        if 'flow' not in figs: errs.append('至少要有 1 張流程圖（flow）：商業模式怎麼賺錢、錢怎麼流、事情的因果順序')
        prose = sum(_prose(b.get('body')) for b in bl if isinstance(b, dict))
        if prose > PROSE_MAX: errs.append('內文文字太多：p＋ul＋note 共 %d 字，上限 %d 字（把數字改畫成 bars／cols／stack，順序與因果改畫成 flow／time，重點數字改成 tiles）' % (prose, PROSE_MAX))
        if len(set(ids)) != len(ids): errs.append('blocks 的 id 重複')
        for need in REQ_BLOCKS_A:
            if need not in ids: errs.append('缺少必要章節 blocks.id＝%s' % need)
    # 專案進度、追蹤指標、事件整合、來源
    pj = rep.get('projects')
    if not (isinstance(pj, list) and len(pj) >= 2): errs.append('projects：至少 2 個專案／目標的進度')
    else:
        for i, p in enumerate(pj):
            for k in ('name', 'goal', 'status', 'evidence', 'next'):
                _txt((p or {}).get(k), 'projects[%d].%s' % (i, k), errs, hi=700)
            if (p or {}).get('lv') not in ('g', 'a', 'r'): errs.append('projects[%d].lv 要是 g（順利）、a（留意）或 r（受阻）：網頁用燈號顯示' % i)
            if (p or {}).get('tag') is not None: _txt(p['tag'], 'projects[%d].tag（狀態短語）' % i, errs, hi=14)
    w = rep.get('watch')
    if not (isinstance(w, list) and len(w) >= 3): errs.append('watch：至少 3 個要持續追蹤的領先指標')
    else:
        for i, x in enumerate(w):
            for k in ('k', 'why', 'trigger'): _txt((x or {}).get(k), 'watch[%d].%s' % (i, k), errs, hi=500)
    for i, e in enumerate(rep.get('log') or []):
        if not re.match(r'^\d{4}-\d{2}-\d{2}$', str((e or {}).get('d', ''))): errs.append('log[%d].d 要是 YYYY-MM-DD' % i)
        if (e or {}).get('impact') not in ('+', '0', '-'): errs.append('log[%d].impact 要是 +、0 或 -' % i)
        _txt((e or {}).get('t'), 'log[%d].t' % i, errs, hi=300); _txt((e or {}).get('note'), 'log[%d].note' % i, errs, hi=900)
        if e.get('u') and not URL_OK.match(e['u']): errs.append('log[%d].u 要是 https 連結' % i)
    s = rep.get('sources')
    if not (isinstance(s, list) and len(s) >= 5): errs.append('sources：至少 5 個來源（原始文件優先）')
    else:
        for i, x in enumerate(s):
            _txt((x or {}).get('t'), 'sources[%d].t' % i, errs, hi=300)
            if not URL_OK.match(str((x or {}).get('u', ''))): errs.append('sources[%d].u 要是 https 連結' % i)
    lm = rep.get('limits')
    if not (isinstance(lm, list) and len(lm) >= 2): errs.append('limits：至少 2 條這份報告的限制')
    else: [_txt(t, 'limits[%d]' % i, errs) for i, t in enumerate(lm)]
    n = len(json.dumps(rep, ensure_ascii=False))
    if n > 220000: errs.append('報告太大（%d 字元，上限 220,000）' % n)
    return errs
