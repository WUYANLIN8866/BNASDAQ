#!/usr/bin/env python3
"""BNASDAQ｜公司專屬 AI Agent 的每小時巡檢（不用 AI、不耗用量；GitHub Actions 每小時跑一次，.github/workflows/agents.yml）

站主 2026-11-30：「為每一家有資料的美股台股公司建立一個專屬 AI Agent，每小時都去看市場的最新新聞／資訊／財報／國家專利」。
做法：每小時由這支程式巡檢全部公司的公開來源，把新事件寫進 agents-live 分支（每家公司一個檔）；有重大新事件的公司列進 pending.json，
      Claude 排程任務（Agent 的大腦）每小時只處理 pending 裡的公司——讀事件、整合進那家公司的深度分析、重估價值區間。

來源（2026-11-30 從 GitHub runner 逐一實測；每個來源各自失敗不影響其他來源，結果寫在 status.json）
  新聞   鉅亨網各新聞分類（每則新聞帶有相關股票代號；台股、美股都有）＋ Yahoo Finance 個股新聞 RSS（美股每小時全部；台股每小時依市值輪流）
         ＋ 本站原有的 Google 新聞（heatmap-live 分支 news-co.json，149 家）
  公告   台股重大訊息：鉅亨網「公告」分類（轉載公開資訊觀測站，當天即時）＋ 證交所、櫃買中心 OpenAPI 每日重大訊息（補漏）
         美股申報：Nasdaq 的 SEC filings 清單（8-K、10-Q、10-K、6-K、20-F、委託書、發行文件；每小時輪流約 90 家，每家約 6 小時看一次）
  財報   台股：證交所、櫃買中心 OpenAPI 的每月營收、各業別季綜合損益（偵測到新的月份／季別就記一筆）
         美股：Nasdaq 財報行事曆（當天與前一天公布的 EPS、預估、驚喜幅度；一次涵蓋全部公司）
  專利   美國：美國專利商標局《Official Gazette》每週二的專利權人索引（官方、當週核准的發明專利；依公司英文名稱比對）
         台灣：Google Patents（收錄智慧財產局公開／公告資料，約落後 1～2 個月；依公司中文全名查詢，每小時輪流約 40 家）
         （智慧財產局與美國專利商標局的官方查詢 API 都要申請金鑰，拿到金鑰後可以直接換上）

輸出（agents-live 分支；只留最新一筆 commit）
  ev/<代號>.json  {schema, code, at, ev: [[UNIX 秒, 類型, 標題, 連結, 來源, 重要度, id], …]}（新到舊，最多 60 筆）
                  類型：news 新聞／ann 重大訊息／filing 申報／rev 月營收／earn 財報／pat 專利；重要度：2 重大、1 一般、0 背景（第一次建檔時回補的舊資料一律 0）
  pending.json    還沒被 Agent 整合的事件（重要度 ≥ 1、晚於 agents 分支 ack.json 記的時間）：{co: {代號: {hi, mid, last, tops}}}
  status.json     這一輪的時間、各來源結果
  state.json      各來源讀到哪裡（輪流的位置、每家公司最新的營收月份與季別…）

用法
  python3 scripts/agents/sense.py --live <agents-live 分支的工作目錄> [--only cnyes,yahoo,…] [--dry] [--max-yahoo N]
這個檔不含任何策略規則。
"""
import argparse, concurrent.futures as cf, datetime as dt, email.utils, gzip, hashlib, html, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request, zlib
import xml.etree.ElementTree as XET

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
UA_B = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
UA_Y = 'Mozilla/5.0 (BNASDAQ agents fetch)'      # Yahoo、鉅亨網：瀏覽器 UA 會被回 429（scripts/heatmap_live.py 實測）
RAW = 'https://raw.githubusercontent.com/WUYANLIN8866/BNASDAQ/'
TPE = dt.timezone(dt.timedelta(hours=8)); NOW = time.time()
KEEP, NEWS_DAYS, OTHER_DAYS = 60, 21, 150
LOGS = []
ONLY = set()          # --only 指定的來源（手動重跑時不看「這一期已處理」）


def log(*a):
    s = dt.datetime.now(TPE).strftime('%H:%M:%S') + ' ' + ' '.join(str(x) for x in a); LOGS.append(s); print(s, flush=True)


def http(url, ua=UA_B, headers=None, timeout=25):
    h = {'User-Agent': ua, 'Accept': '*/*', 'Accept-Encoding': 'gzip, deflate', 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8'}; h.update(headers or {})
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout); b = r.read(); enc = r.headers.get('Content-Encoding', '')
        if enc == 'gzip' or b[:2] == b'\x1f\x8b': b = gzip.decompress(b)
        elif enc == 'deflate': b = zlib.decompress(b)
        return r.status, b
    except urllib.error.HTTPError as e:
        return e.code, b''
    except Exception as e:  # noqa
        return 0, repr(e).encode()[:200]


def get_json(url, ua=UA_B, headers=None, timeout=25, tries=2):
    for k in range(tries):
        st, b = http(url, ua, headers, timeout)
        if st == 200:
            try: return json.loads(b)
            except Exception: pass
        if st in (401, 403, 404, 422): break
        time.sleep(1.5 + k)
    return None


def sha(t): return hashlib.sha1(t.encode('utf-8')).hexdigest()[:12]
def norm(t): return re.sub(r'[\s\W_]+', '', str(t or '').lower())
def roc_ts(d, t='120000'):
    """民國日期（1151129）＋時間（114702）→ UNIX 秒（台北時間）"""
    d, t = str(d or '').strip(), str(t or '').strip().zfill(6)
    try: return int(dt.datetime(int(d[:-4]) + 1911, int(d[-4:-2]), int(d[-2:]), int(t[:2]), int(t[2:4]), int(t[4:6]), tzinfo=TPE).timestamp())
    except Exception: return None
def num(x):
    try: v = float(str(x).replace(',', '').strip()); return v if v == v else None
    except Exception: return None
def yi(v): return None if v is None else v / 1e5          # 千元 → 億元
def fnum(v, d=1): return '—' if v is None else ('%.' + str(d) + 'f') % v
def sgn(v, d=1): return '—' if v is None else ('%+.' + str(d) + 'f%%') % v


# ---------------------------------------------------------------- 公司名單與名稱比對
SUFFIX = re.compile(r'[,\s]+(Inc\.?|Incorporated|Corporation|Corp\.?|Co\.?|Company|Ltd\.?|Limited|plc|PLC|N\.?V\.?|S\.?A\.?|AG|SE|ADR|L\.?L\.?C\.?|L\.?P\.?|Holdings?|Group|Technologies|Technology|International|Class [A-C].*|\(Class [A-C]\)|Common Stock|\(The\)|& Co\.?)$', re.I)
# 新聞標題裡的叫法、專利權人名稱和上市名稱不同的大公司（專利通常登記在子公司名下）
ALIAS = {'GOOGL': ('Google', 'Alphabet', 'Waymo', 'DeepMind'), 'GOOG': ('Google', 'Alphabet'), 'META': ('Meta', 'Facebook', 'Instagram', 'WhatsApp'), 'AMZN': ('Amazon', 'AWS'), 'MSFT': ('Microsoft',), 'AAPL': ('Apple',),
         'NVDA': ('Nvidia', 'NVIDIA'), 'TSLA': ('Tesla',), 'SPCX': ('SpaceX', 'Starlink'), 'AVGO': ('Broadcom',), 'BRK-B': ('Berkshire',), 'JPM': ('JPMorgan', 'JP Morgan'), 'LLY': ('Eli Lilly', 'Lilly'), 'WMT': ('Walmart',),
         'AMD': ('AMD', 'Advanced Micro Devices'), 'MU': ('Micron',), 'INTC': ('Intel',), 'QCOM': ('Qualcomm',), 'TXN': ('Texas Instruments',), 'ORCL': ('Oracle',), 'CRM': ('Salesforce',), 'NFLX': ('Netflix',), 'PLTR': ('Palantir',),
         'COST': ('Costco',), 'XOM': ('Exxon',), 'JNJ': ('Johnson & Johnson', 'J&J'), 'PG': ('Procter & Gamble', 'P&G'), 'KO': ('Coca-Cola',), 'DIS': ('Disney',), 'BA': ('Boeing',), 'TSM': ('TSMC', 'Taiwan Semiconductor'), 'ASML': ('ASML',),
         'IBM': ('IBM',), 'CSCO': ('Cisco',), 'ADBE': ('Adobe',), 'TMUS': ('T-Mobile',), 'GE': ('GE Aerospace', 'General Electric'), 'GM': ('General Motors', 'GM'), 'F': ('Ford',), 'T': ('AT&T',), 'V': ('Visa',), 'MA': ('Mastercard',), 'HD': ('Home Depot',)}
# 公司簡稱本身是常見英文字（Target、Block、Strategy、Visa…）：不能只看那個字，改用這裡的寫法（正規表示式，照原樣使用）
AMBIG = {'TGT': (r"Target(?:'s|,? Corp| stock| shares| stores| CEO| earnings| sales| \(TGT)", r'(?:Walmart|Costco|Amazon|Kohl.s|Best Buy|Kroger)(?:,| and| or| vs\.?) Target', r'Target(?:,| and| or| vs\.?) (?:Walmart|Costco|Amazon|Kroger)', r'^Target (?!Price|Date|Range|Raised|Hiked|Cut |Lifted|Lowered|Boosted)'),
         'MSTR': (r'MicroStrategy', r"Strategy(?:'s|,? Inc| stock| shares| \(MSTR)", r'Saylor', r'^Strategy (?:Buys|Adds|Acquires|Purchases|Sells|Reports|Raises|Announces|Stock|Shares)'),
         'XYZ': (r"Block(?:'s|,? Inc| stock| shares| \(XYZ| \(SQ)", r'Cash App', r'Jack Dorsey', r'^Block (?:Reports|Shares|Stock|Lays|Cuts|Raises|Beats|Misses|Announces|to )'),
         'NWSA': (r'News Corp',), 'NWS': (r'News Corp',), 'NDAQ': (r"Nasdaq(?:,? Inc| CEO|'s Friedman)", r'Adena Friedman'),
         'BKNG': (r'Booking Holdings', r'Booking\.com', r"Booking's"), 'SO': (r'Southern Co(?:mpany|\.)?(?![A-Za-z])', r'Georgia Power', r'Plant Vogtle'),
         'PGR': (r"Progressive(?:'s| Corp| Insurance| stock| shares)", r'^Progressive (?:Reports|Posts|Announces|Stock|Shares)'), 'CCL': (r"Carnival(?:'s| Corp| Cruise| stock| shares| plc)", r'^Carnival '),
         'WAT': (r"Waters(?:' | Corp| stock| shares)",), 'DOV': (r"Dover(?:'s| Corp| stock| shares)", r'^Dover (?!Street)'), 'FLEX': (r"Flex(?:'s| Ltd| stock| shares)", r'^Flex (?:Reports|Stock|Shares|Announces|to )'),
         'EIX': (r'Edison International', r'Southern California Edison', r'SoCal Edison'), 'BALL': (r"Ball(?:'s| Corp| stock| shares)",), 'TYL': (r'Tyler Tech',), 'EG': (r'Everest (?:Group|Re)',), 'ALGN': (r'Align Tech', r'Invisalign'),
         'MOS': (r"Mosaic(?:'s| Co(?![a-z])| stock| shares)", r'^Mosaic '), 'COHR': (r"Coherent(?:'s| Corp| stock| shares)", r'^Coherent '), 'MRSH': (r'Marsh (?:&|and) McLennan', r'Marsh McLennan', r"Marsh(?:'s| stock| shares)"),
         'V': (r"(?<!H-1B )(?<!Golden )Visa(?! [Ff]ee| [Bb]an| [Pp]rogram| [Rr]ule| [Pp]olic| [Aa]pplica| [Hh]older| [Rr]estrict| [Ww]aiver| [Ll]otter| [Ff]ree| [Oo]verstay| [Bb]ond)(?![A-Za-z0-9])",), 'ZBRA': (r'Zebra Tech', r'^Zebra ')}
PAT_ALIAS = {'GOOGL': ('GOOGLE', 'WAYMO', 'DEEPMIND', 'VERILY LIFE SCIENCES', 'X DEVELOPMENT'), 'META': ('META PLATFORMS', 'META PLATFORMS TECHNOLOGIES', 'FACEBOOK'), 'AMZN': ('AMAZON TECHNOLOGIES', 'AMAZON COM SERVICES', 'ZOOX'),
             'MSFT': ('MICROSOFT TECHNOLOGY LICENSING',), 'NVDA': ('NVIDIA', 'MELLANOX'), 'AVGO': ('AVAGO TECHNOLOGIES INTERNATIONAL SALES PTE', 'BROADCOM', 'VMWARE'), 'QCOM': ('QUALCOMM',), 'AMD': ('ADVANCED MICRO DEVICES', 'ATI TECHNOLOGIES ULC', 'XILINX'),
             'CSCO': ('CISCO',), 'ORCL': ('ORACLE',), 'IBM': ('INTERNATIONAL BUSINESS MACHINES',), 'ASML': ('ASML NETHERLANDS B V',), 'SPCX': ('SPACE EXPLORATION',), 'TSLA': ('TESLA',), 'JNJ': ('JANSSEN', 'ETHICON', 'DEPUY SYNTHES'),
             'LLY': ('ELI LILLY',), 'MRK': ('MERCK SHARP & DOHME',), 'RTX': ('RTX', 'RAYTHEON', 'PRATT & WHITNEY'), 'GE': ('GENERAL ELECTRIC', 'GE AEROSPACE'), 'HON': ('HONEYWELL',), 'T': ('AT&T INTELLECTUAL PROPERTY',), 'VZ': ('VERIZON PATENT AND LICENSING',),
             'GM': ('GM GLOBAL TECHNOLOGY OPERATIONS', 'GENERAL MOTORS'), 'F': ('FORD GLOBAL TECHNOLOGIES', 'FORD MOTOR'), 'DOW': ('DOW GLOBAL TECHNOLOGIES',), 'DE': ('DEERE &',), 'LMT': ('LOCKHEED MARTIN',), 'NOC': ('NORTHROP GRUMMAN SYSTEMS',), 'MMM': ('3M INNOVATIVE PROPERTIES',),
             'ABT': ('ABBOTT LABORATORIES', 'ABBOTT DIABETES CARE', 'ABBOTT CARDIOVASCULAR SYSTEMS'), 'BSX': ('BOSTON SCIENTIFIC SCIMED',), 'ISRG': ('INTUITIVE SURGICAL OPERATIONS',), 'LRCX': ('LAM RESEARCH',), 'KLAC': ('KLA',), 'WDC': ('WESTERN DIGITAL TECHNOLOGIES',), 'STX': ('SEAGATE TECHNOLOGY',),
             'DELL': ('DELL PRODUCTS',), 'HPQ': ('HEWLETT PACKARD DEVELOPMENT',), 'HPE': ('HEWLETT PACKARD ENTERPRISE DEVELOPMENT',), 'COF': ('CAPITAL ONE SERVICES',), 'BAC': ('BANK OF AMERICA',), 'JPM': ('JPMORGAN CHASE BANK',), 'WFC': ('WELLS FARGO BANK',),
             'V': ('VISA INTERNATIONAL SERVICE ASSOCIATION',), 'MA': ('MASTERCARD INTERNATIONAL',), 'PG': ('PROCTER & GAMBLE',), 'KMB': ('KIMBERLY CLARK WORLDWIDE',), 'CL': ('COLGATE PALMOLIVE',), 'TMO': ('THERMO FISHER SCIENTIFIC', 'LIFE TECHNOLOGIES'), 'BMY': ('BRISTOL MYERS SQUIBB',),
             'SLB': ('SCHLUMBERGER TECHNOLOGY',), 'HAL': ('HALLIBURTON ENERGY SERVICES',), 'XOM': ('EXXONMOBIL TECHNOLOGY AND ENGINEERING', 'EXXONMOBIL CHEMICAL PATENTS'), 'CVX': ('CHEVRON U S A',), 'TXN': ('TEXAS INSTRUMENTS',), 'ON': ('SEMICONDUCTOR COMPONENTS INDUSTRIES',), 'NXPI': ('NXP B V', 'NXP USA'),
             'MRVL': ('MARVELL ASIA PTE',), 'DIS': ('DISNEY ENTERPRISES',), 'CMCSA': ('COMCAST CABLE COMMUNICATIONS',), 'CHTR': ('CHARTER COMMUNICATIONS OPERATING',), 'TMUS': ('T MOBILE USA', 'T MOBILE INNOVATIONS'), 'AAPL': ('APPLE',), 'INTC': ('INTEL',), 'MU': ('MICRON TECHNOLOGY',),
             'AMAT': ('APPLIED MATERIALS',), 'TGT': ('TARGET BRANDS',), 'COHR': ('II VI DELAWARE',), 'BKNG': ('BOOKING COM',), 'BA': ('BOEING',), 'CAT': ('CATERPILLAR',), 'NKE': ('NIKE',), 'PFE': ('PFIZER',), 'MDT': ('MEDTRONIC',), 'UBER': ('UBER TECHNOLOGIES',), 'PYPL': ('PAYPAL',), 'ADBE': ('ADOBE',), 'CRM': ('SALESFORCE',),
             '2330': ('TAIWAN SEMICONDUCTOR MANUFACTURING',), '2317': ('HON HAI PRECISION INDUSTRY',), '2454': ('MEDIATEK',), '2308': ('DELTA ELECTRONICS',), '2303': ('UNITED MICROELECTRONICS',),
             '3711': ('ADVANCED SEMICONDUCTOR ENGINEERING', 'SILICONWARE PRECISION INDUSTRIES'), '2382': ('QUANTA COMPUTER',), '2357': ('ASUSTEK COMPUTER',), '3008': ('LARGAN PRECISION',), '2379': ('REALTEK SEMICONDUCTOR',), '3034': ('NOVATEK MICROELECTRONICS',),
             '2409': ('AUO',), '3481': ('INNOLUX',), '2408': ('NANYA TECHNOLOGY',), '2344': ('WINBOND ELECTRONICS',), '2337': ('MACRONIX',), '2353': ('ACER',), '2376': ('GIGA BYTE TECHNOLOGY',), '2377': ('MICRO STAR INTL',), '3231': ('WISTRON',),
             '2356': ('INVENTEC',), '2324': ('COMPAL ELECTRONICS',), '4938': ('PEGATRON',), '2301': ('LITE ON TECHNOLOGY',), '2395': ('ADVANTECH',), '6669': ('WIWYNN',), '3037': ('UNIMICRON TECHNOLOGY',), '2345': ('ACCTON TECHNOLOGY',), '6488': ('GLOBALWAFERS',),
             '3443': ('GLOBAL UNICHIP',), '5347': ('VANGUARD INTERNATIONAL SEMICONDUCTOR',), '6770': ('POWERCHIP SEMICONDUCTOR MANUFACTURING',), '2327': ('YAGEO',), '3661': ('ALCHIP TECHNOLOGIES',), '2449': ('KING YUAN ELECTRONICS',), '8046': ('NAN YA PRINTED CIRCUIT BOARD',)}
TWIN = {'2330': 'TSM', '2303': 'UMC', '3711': 'ASX', '2412': 'CHT'}
PSUF = re.compile(r'\b(INC|INCORPORATED|CORPORATION|CORP|CO|COMPANY|LTD|LIMITED|LLC|L L C|PLC|N V|S A|AG|SE|GMBH|KK|HOLDINGS|HOLDING|GROUP|THE)$')


def pnorm(t):
    """專利權人名稱正規化：大寫、去標點、反覆去掉結尾的公司型態用字"""
    s = re.sub(r'^THE ', '', re.sub(r'[^A-Z0-9&]+', ' ', html.unescape(str(t or '')).upper()).strip())
    while True:
        s2 = PSUF.sub('', s).strip()
        if s2 == s: return s
        s = s2


class Universe:
    def __init__(self, repo):
        j = json.load(open(os.path.join(repo, 'data', 'agents', 'universe.json'), encoding='utf-8'))
        self.rows = j['list']; self.by = {r[0]: r for r in self.rows}; self.codes = set(self.by)
        self.us = sorted((r for r in self.rows if r[1] == 'US'), key=lambda r: -r[5]); self.tw = sorted((r for r in self.rows if r[1] != 'US'), key=lambda r: -r[5])
        self.keys = {}
        for r in self.rows:
            code = r[0]
            if r[1] == 'US':
                short = r[3] or r[2]
                while True:
                    s2 = SUFFIX.sub('', short).strip(' ,.')
                    if s2 == short: break
                    short = s2
                if code in AMBIG: pats = tuple(re.compile(x) for x in AMBIG[code])
                else: pats = tuple(re.compile(r'(?<![A-Za-z0-9])' + re.escape(k) + r'(?![A-Za-z0-9])') for k in set(ALIAS.get(code, ())) | ({short} if len(short) >= 4 else set()))
                ex = r'(?:NYSE|NASDAQ|Nasdaq|NasdaqGS):\s?'; c = re.escape(code.replace('-', '.'))      # 代號只認 $NVDA、(NVDA)、NASDAQ: NVDA 這幾種寫法；一兩個字母的代號不認單純括號
                self.keys[code] = (pats, re.compile((r'(?:\$|\((?:' + ex + r')?|' + ex + r')' if len(code) >= 3 else r'(?:\$|\(?' + ex + r')') + c + r'(?![A-Za-z0-9])'))
            else:
                self.keys[code] = (r[2], code)
        self.pat = {}                                   # 正規化後的專利權人名稱 → 代號
        for r in self.us:
            n = pnorm(r[3])
            if len(n) >= 5: self.pat.setdefault(n, r[0])
        for code, names in PAT_ALIAS.items():
            if code in self.by:
                for n in names: self.pat[pnorm(n)] = code
        pre = {pnorm(n): c for c, ns in PAT_ALIAS.items() if c in self.by for n in ns}
        for n, c in self.pat.items():
            if len(n) >= 6 and ' ' not in n and c not in AMBIG: pre.setdefault(n, c)          # 單一個字、夠長的公司名稱才當開頭比對（避免 GENERAL、AMERICAN 這類共同開頭）
        self.pat_prefix = sorted(pre.items(), key=lambda x: -len(x[0]))

    def mentions(self, code, title):
        k = self.keys.get(code)
        if not k: return False
        if self.by[code][1] == 'US':
            return any(p.search(title) for p in k[0]) or bool(k[1].search(title))
        name, c = k
        return (len(name) >= 2 and name in title) or bool(re.search(r'(?<!\d)' + re.escape(c) + r'(?!\d)', title))

    def patentee(self, name):
        n = pnorm(name)
        if n in self.pat: return self.pat[n]
        for p, c in self.pat_prefix:
            if n == p or n.startswith(p + ' '): return c
        return None


# ---------------------------------------------------------------- 事件檔
class Store:
    def __init__(self, live, first):
        self.live, self.first, self.mem, self.dirty, self.new = live, first, {}, set(), {}

    def load(self, code):
        if code not in self.mem:
            try: self.mem[code] = json.load(open(os.path.join(self.live, 'ev', code + '.json'), encoding='utf-8')).get('ev') or []
            except Exception: self.mem[code] = []
        return self.mem[code]

    def drop(self, code, eid):
        ev = self.load(code); keep = [e for e in ev if e[6] != eid]
        if len(keep) != len(ev): self.mem[code] = keep; self.dirty.add(code)

    def add(self, code, ts, ty, title, url, src, mat, eid, seed=False, replace=False):
        """加一筆事件；已經有同一個 id（或同一天、同類型、標題相同）就不加。回傳是否為新事件。replace＝同一個 id 已存在時更新它的標題與連結（不算新事件）。"""
        title = re.sub(r'\s+', ' ', html.unescape(str(title or ''))).strip()[:200]
        if not title or not ts: return False
        ev = self.load(code); nt = norm(title)[:40]
        if replace:
            for e in ev:
                if e[6] == eid:
                    if e[2] != title or e[3] != url: e[2], e[3] = title, (url if str(url).startswith('https://') else ''); self.dirty.add(code)
                    return False
        for e in ev:
            if e[6] == eid or (ty in ('news', 'ann') and e[1] == ty and abs(e[0] - ts) < 2 * 86400 and norm(e[2])[:40] == nt): return False
            if ty == 'ann' and e[1] == 'ann' and abs(e[0] - ts) < 86400 and (norm(e[2])[:18] in nt or nt[:18] in norm(e[2])): return False
        if seed or self.first or NOW - ts > 4 * 86400: mat = 0          # 回補的舊資料不觸發 Agent
        ev.append([int(ts), ty, title, url if str(url).startswith('https://') else '', src, int(mat), eid])
        self.dirty.add(code); self.new[ty] = self.new.get(ty, 0) + 1
        return True

    def flush(self):
        os.makedirs(os.path.join(self.live, 'ev'), exist_ok=True)
        for code in self.dirty:
            ev = sorted(self.mem[code], key=lambda e: -e[0])
            ev = [e for e in ev if NOW - e[0] < (NEWS_DAYS if e[1] == 'news' else OTHER_DAYS) * 86400][:KEEP]
            self.mem[code] = ev
            with open(os.path.join(self.live, 'ev', code + '.json'), 'w', encoding='utf-8') as f:
                json.dump({'schema': 'bnasdaq-agents-ev/1', 'code': code, 'at': int(NOW), 'ev': ev}, f, ensure_ascii=False, separators=(',', ':'))
        return len(self.dirty)


# ---------------------------------------------------------------- 來源
ANN_KEY = re.compile(r'(財務報告|財報|自結|盈餘|股利|配息|合併|收購|併購|分割|減資|增資|私募|庫藏股|董事長|(?<!副)總經理|執行長|財務長|辭任|解任|澄清|訴訟|仲裁|裁罰|擴廠|建廠|停工|復工|火災|災害|罷工|下市|終止上市|變更交易|全額交割|簽訂|合約|訂單|授權|公開收購|解散|重整|破產|退票|違約|減損|虧損|財測|重大訊息說明記者會|處分.{0,12}(?:股權|股票|不動產|土地|廠房)|取得.{0,12}(?:股權|不動產|土地|廠房))')


def src_cnyes(U, S, st):
    """鉅亨網各分類：每則新聞的 market 欄帶有相關股票（TWS:代號／USS:代號）。公告分類＝公開資訊觀測站重大訊息（當天即時）。"""
    t0 = int(st.get('cn_at') or 0); t0 = max(t0 - 900, NOW - 3 * 86400) if t0 else NOW - 26 * 3600
    n_news = n_ann = pages = 0; ok = True
    for cat in ('tw_stock', 'us_stock', 'headline', 'wd_stock', 'tw_quo', 'announcement'):
        p = 1
        while p <= 8:
            j = get_json('https://api.cnyes.com/media/api/v1/newslist/category/%s?limit=30&page=%d&startAt=%d&endAt=%d' % (cat, p, t0, NOW + 60), UA_Y)
            if not j: ok = ok and p > 1; break
            pages += 1; it = (j.get('items') or {}); data = it.get('data') or []
            for a in data:
                title, nid, at = str(a.get('title') or '').strip(), a.get('newsId'), num(a.get('publishAt'))
                if not title or not nid or not at: continue
                codes = []
                for m in a.get('market') or []:
                    sym = str((m or {}).get('symbol') or '')
                    c = str((m or {}).get('code') or '').upper().replace('.', '-')
                    if sym.startswith(('TWS:', 'USS:')) and c in U.codes and c not in codes: codes.append(c)
                url = 'https://news.cnyes.com/news/id/%d' % int(nid)
                if cat == 'announcement' or str(a.get('categoryName') or '').endswith('公告'):
                    t2 = re.sub(r'^[^:：]{1,12}[:：]\s*', '', title)
                    for c in codes[:1]:
                        d = dt.datetime.fromtimestamp(at, TPE).strftime('%Y%m%d')
                        n_ann += S.add(c, at, 'ann', t2, url, '公開資訊觀測站（鉅亨網轉載）', 2 if ANN_KEY.search(t2) else 1, 'a:%s:%s' % (d, sha(norm(t2)[:30])))
                else:
                    if re.match(r'^(盤中速報|外匯速報|期貨速報|盤後速報)', title): continue
                    for c in codes[:8]:
                        n_news += S.add(c, at, 'news', title, url, '鉅亨網', 1 if (len(codes) <= 3 or U.mentions(c, title)) else 0, 'n:' + sha(norm(title)))
            if p >= int(it.get('last_page') or 1) or not data: break
            p += 1
    if ok: st['cn_at'] = int(NOW)
    return dict(ok=ok, n=pages, new=n_news + n_ann, note='新聞 %d、公告 %d（%d 頁）' % (n_news, n_ann, pages))


def src_tw_ann(U, S, st):
    """證交所、櫃買中心 OpenAPI 每日重大訊息（每天一批；補鉅亨網沒轉載到的）"""
    new = 0; got = 0
    for url, kc, kt in (('https://openapi.twse.com.tw/v1/opendata/t187ap04_L', '公司代號', ('主旨 ', '主旨')), ('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O', 'SecuritiesCompanyCode', ('主旨',))):
        j = get_json(url, timeout=60)
        if not isinstance(j, list): continue
        got += 1
        for r in j:
            c = str(r.get(kc) or '').strip(); t = next((str(r.get(k) or '').strip() for k in kt if r.get(k)), '')
            ts = roc_ts(r.get('發言日期'), r.get('發言時間'))
            if c in U.codes and t and ts:
                new += S.add(c, ts, 'ann', t, '', '公開資訊觀測站' + ('（證交所）' if 'twse' in url else '（櫃買中心）'), 2 if ANN_KEY.search(t) else 1, 'a:%s:%s' % (dt.datetime.fromtimestamp(ts, TPE).strftime('%Y%m%d'), sha(norm(t)[:30])))
    return dict(ok=got == 2, n=got, new=new)


def src_tw_rev(U, S, st):
    """每月營收：偵測到新的資料年月就記一筆（第一次建檔＝回補，不觸發）"""
    rev = st.setdefault('rev', {}); new = got = 0
    for url in ('https://openapi.twse.com.tw/v1/opendata/t187ap05_L', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O'):
        j = get_json(url, timeout=90)
        if not isinstance(j, list): continue
        got += 1
        for r in j:
            c, ym = str(r.get('公司代號') or '').strip(), str(r.get('資料年月') or '').strip()
            if c not in U.codes or not re.match(r'^\d{5}$', ym) or ym <= rev.get(c, ''): continue
            seed = c not in rev; rev[c] = ym
            v, yoy, mom, ytd = num(r.get('營業收入-當月營收')), num(r.get('營業收入-去年同月增減(%)')), num(r.get('營業收入-上月比較增減(%)')), num(r.get('累計營業收入-前期比較增減(%)'))
            y, m = int(ym[:3]) + 1911, int(ym[3:])
            title = '%d 年 %d 月營收 %s 億元（年增 %s、月增 %s）；前 %d 月累計年增 %s' % (y, m, fnum(yi(v), 2 if (yi(v) or 0) < 10 else 1), sgn(yoy), sgn(mom), m, sgn(ytd))
            note = str(r.get('備註') or '').strip()
            if note and note != '-': title += '｜公司說明：' + note[:60]
            ts = (roc_ts(r.get('出表日期'), '180000') or NOW) if seed else NOW
            new += S.add(c, ts, 'rev', title, '', '證交所／櫃買中心 每月營收', 2, 'r:' + ym, seed=seed)
    return dict(ok=got == 2, n=got, new=new)


def src_tw_q(U, S, st):
    """各業別季綜合損益（累計）：偵測到新的年度季別就記一筆"""
    q = st.setdefault('q', {}); new = got = 0
    for base, kc, ky, ks in (('https://openapi.twse.com.tw/v1/opendata/t187ap06_L_', '公司代號', '年度', '季別'), ('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap06_O_', 'SecuritiesCompanyCode', 'Year', 'Season')):
        for kind in ('ci', 'basi', 'bd', 'fh', 'ins', 'mim'):
            j = get_json(base + kind, timeout=90)
            if not isinstance(j, list): continue
            got += 1
            for r in j:
                c, y, s = str(r.get(kc) or '').strip(), str(r.get(ky) or '').strip(), str(r.get(ks) or '').strip()
                if c not in U.codes or not y.isdigit() or not s.isdigit(): continue
                key = '%s-%s' % (y, s)
                if key <= q.get(c, ''): continue
                seed = c not in q; q[c] = key
                rv = next((num(r.get(k)) for k in ('營業收入', '淨收益', '收益', '收入') if num(r.get(k)) is not None), None)
                ni = next((num(r.get(k)) for k in ('淨利（淨損）歸屬於母公司業主', '本期淨利（淨損）', '本期稅後淨利（淨損）') if num(r.get(k)) is not None), None)
                eps = num(r.get('基本每股盈餘（元）'))
                title = '%d 年%s財報（累計）：營收 %s 億元、歸屬母公司淨利 %s 億元、EPS %s 元' % (int(y) + 1911, '第 1 季' if s == '1' else '前 %s 季' % s, fnum(yi(rv)), fnum(yi(ni)), fnum(eps, 2))
                new += S.add(c, NOW if not seed else NOW - 5 * 86400, 'earn', title, '', '證交所／櫃買中心 財務報告', 2, 'e:' + key, seed=seed)
    return dict(ok=got >= 2, n=got, new=new)


def src_us_earn(U, S, st):
    """Nasdaq 財報行事曆：美東今天與昨天；已公布（有 EPS）的記一筆財報事件，還沒公布的記一筆預告"""
    seen = st.setdefault('earn', {}); new = got = 0
    et = dt.datetime.now(dt.timezone(dt.timedelta(hours=-5)))
    for d in (et, et - dt.timedelta(days=1)):
        ds = d.strftime('%Y-%m-%d')
        j = get_json('https://api.nasdaq.com/api/calendar/earnings?date=' + ds, UA_B, {'Accept': 'application/json'}, timeout=30)
        rows = ((j or {}).get('data') or {}).get('rows')
        if rows is None: continue
        got += 1
        for r in rows:
            c = str(r.get('symbol') or '').upper().replace('.', '-').replace('/', '-')
            if c not in U.codes: continue
            fq, eps, fc, sp = str(r.get('fiscalQuarterEnding') or ''), str(r.get('eps') or '').strip(), str(r.get('epsForecast') or '').strip(), num(r.get('surprise'))
            url = 'https://www.nasdaq.com/market-activity/stocks/%s/earnings' % c.lower().replace('-', '.')
            if eps and eps not in ('N/A', '--'):
                if seen.get(c) == fq: continue
                seen[c] = fq
                new += S.add(c, NOW, 'earn', '公布 %s 季財報：EPS %s（市場預估 %s%s）' % (fq, eps, fc or '—', '' if sp is None else '，%+.1f%%' % sp), url, 'Nasdaq 財報行事曆', 2, 'e:' + fq)
            elif ds == et.strftime('%Y-%m-%d'):
                new += S.add(c, NOW, 'earn', '預定 %s（美東）公布 %s 季財報（市場預估 EPS %s）' % (ds, fq, fc or '—'), url, 'Nasdaq 財報行事曆', 1, 'e:plan:' + fq)
    return dict(ok=got >= 1, n=got, new=new)


FORMS = {'8-K': ('8-K 重大事件報告', 2), '10-Q': ('10-Q 季報', 2), '10-K': ('10-K 年報', 2), '6-K': ('6-K 外國發行人報告', 2), '20-F': ('20-F 外國發行人年報', 2), '40-F': ('40-F 年報', 2), '8-K/A': ('8-K/A 重大事件報告（修正）', 2), '10-Q/A': ('10-Q/A 季報（修正）', 2), '10-K/A': ('10-K/A 年報（修正）', 2),
         'DEF 14A': ('DEF 14A 股東會委託書', 1), 'DEFA14A': ('DEFA14A 委託書補充資料', 1), 'S-1': ('S-1 發行登記', 1), 'S-3': ('S-3 發行登記', 1), 'S-3ASR': ('S-3ASR 發行登記', 1), '424B5': ('424B5 發行說明書', 1), '424B2': ('424B2 發行說明書', 0),
         'SC 13D': ('SC 13D 大股東持股', 1), 'SC 13D/A': ('SC 13D/A 大股東持股（修正）', 1), 'SC TO-T': ('SC TO-T 公開收購', 2), 'SC 14D9': ('SC 14D9 公開收購回應', 2), '425': ('425 合併相關溝通文件', 2), 'S-4': ('S-4 合併發行登記', 2), '15-12B': ('15-12B 終止登記', 2), '25': ('25 下市通知', 2), 'NT 10-Q': ('NT 10-Q 季報延遲申報', 2), 'NT 10-K': ('NT 10-K 年報延遲申報', 2)}


def one_filing(code):
    sym = code.replace('-', '.')
    j = get_json('https://api.nasdaq.com/api/company/%s/sec-filings?limit=14&sortColumn=filed&sortOrder=desc&IsQuoteMedia=true' % urllib.parse.quote(sym), UA_B, {'Accept': 'application/json'}, timeout=20)
    rows = ((j or {}).get('data') or {}).get('rows')
    return code, rows


def src_us_filings(U, S, st, k=90):
    """Nasdaq 的 SEC filings 清單：每小時輪流 k 家（市值大的在前面，一輪約 6 小時）"""
    order = [r[0] for r in U.us]; cur = int(st.get('nq_cur') or 0) % max(1, len(order)); batch = [order[(cur + i) % len(order)] for i in range(min(k, len(order)))]
    first = set(st.setdefault('nq_seen', [])); new = ok = 0
    with cf.ThreadPoolExecutor(6) as ex:
        for code, rows in ex.map(one_filing, batch):
            if rows is None: continue
            ok += 1; seed = code not in first
            for r in rows:
                form = str(r.get('formType') or '').strip().upper()
                if form not in FORMS: continue
                try: d = dt.datetime.strptime(str(r.get('filed') or ''), '%m/%d/%Y').replace(hour=21, tzinfo=dt.timezone.utc)
                except Exception: continue
                ts = min(d.timestamp(), NOW)
                if NOW - ts > 30 * 86400: continue
                link = str(((r.get('view') or {}).get('htmlLink')) or '')
                per = str(r.get('period') or '')
                new += S.add(code, ts, 'filing', '%s（申報日 %s%s）' % (FORMS[form][0], d.strftime('%Y-%m-%d'), '；期間 ' + per if per else ''), link, 'SEC 申報（Nasdaq 轉載）', FORMS[form][1], 'f:%s:%s:%s' % (form, d.strftime('%Y%m%d'), sha(per + link[-40:])[:6]), seed=seed or NOW - ts > 2 * 86400)
            if seed: st['nq_seen'].append(code)
    st['nq_cur'] = (cur + len(batch)) % max(1, len(order))
    return dict(ok=ok >= len(batch) * 0.6, n=ok, new=new, note='這一輪 %d 家（從第 %d 家起）' % (len(batch), cur + 1))


def one_rss(args):
    code, url = args
    st, b = http(url, UA_Y, timeout=15)
    if st != 200: return code, None
    out = []
    try:
        for it in XET.fromstring(b).iter('item'):
            t, u, pd = (it.findtext('title') or '').strip(), (it.findtext('link') or '').strip(), it.findtext('pubDate')
            try: at = int(email.utils.parsedate_to_datetime(pd).timestamp())
            except Exception: continue
            if t and u.startswith('https://'): out.append((t, u.split('?.tsrc=')[0], at))
    except Exception: return code, None
    return code, out


def src_yahoo(U, S, st, k_tw=260, cap=None):
    """Yahoo Finance 個股新聞 RSS：美股每小時全部；台股每小時依市值輪流 k_tw 家。只留標題提到這家公司的（避免大盤新聞洗版）。"""
    tw = [r[0] for r in U.tw]; cur = int(st.get('y_cur') or 0) % max(1, len(tw)); pick = [tw[(cur + i) % len(tw)] for i in range(min(k_tw, len(tw)))]
    # 台股前 120 大每小時都看（不佔輪流名額）
    top = tw[:120]; pick = top + [c for c in pick if c not in top]
    jobs = [(r[0], 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%s&region=US&lang=en-US' % urllib.parse.quote(r[0])) for r in U.us]
    jobs += [(c, 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%s.%s&region=TW&lang=zh-Hant-TW' % (c, U.by[c][1])) for c in pick]
    if cap: jobs = jobs[:cap]
    new = ok = 0
    with cf.ThreadPoolExecutor(8) as ex:
        for code, items in ex.map(one_rss, jobs):
            if items is None: continue
            ok += 1
            for t, u, at in items:
                if NOW - at > 3 * 86400: continue
                m = re.match(r'^【公告】\s*(.+)$', t)
                if m and U.by[code][1] != 'US':
                    t2, nm = m.group(1), U.by[code][2]
                    if not t2.startswith(nm): continue                      # 別家公司的公告
                    t2 = t2[len(nm):].lstrip('*＊ :：-')
                    new += S.add(code, at, 'ann', t2, u, '公開資訊觀測站（Yahoo 股市轉載）', 2 if ANN_KEY.search(t2) else 1, 'a:%s:%s' % (dt.datetime.fromtimestamp(at, TPE).strftime('%Y%m%d'), sha(norm(t2)[:30])))
                    continue
                if not U.mentions(code, t): continue
                new += S.add(code, at, 'news', t, u, 'Yahoo Finance', 1, 'n:' + sha(norm(t)))
    st['y_cur'] = (cur + k_tw) % max(1, len(tw))
    return dict(ok=ok >= len(jobs) * 0.5, n=ok, new=new, note='美股 %d 家＋台股 %d 家，回應 %d' % (len(U.us), len(pick), ok))


def src_site_news(U, S, st):
    """本站原有的每小時 Google 新聞（heatmap-live 分支 news-co.json；兆元企業＋那斯達克 100、台灣 50 成分股）"""
    j = get_json(RAW + 'heatmap-live/news-co.json', timeout=30); new = 0
    if not j or not isinstance(j.get('co'), dict): return dict(ok=False, n=0, new=0)
    for c, v in j['co'].items():
        c = str(c).upper()
        if c not in U.codes: continue
        for a in (v.get('items') if isinstance(v, dict) else v) or []:
            t, u, at = a.get('t'), a.get('u'), a.get('at')
            if t and u and at: new += S.add(c, at, 'news', t, u, a.get('s') or 'Google 新聞', 1, 'n:' + sha(norm(t)))
    return dict(ok=True, n=len(j['co']), new=new)


def eog_week(now=None):
    """美國專利商標局公報：每週二出刊，weekNN＝當年第幾個星期二"""
    d = dt.datetime.fromtimestamp(now or NOW, dt.timezone(dt.timedelta(hours=-5))).date()
    tue = d - dt.timedelta(days=(d.weekday() - 1) % 7)
    first = dt.date(tue.year, 1, 1); first += dt.timedelta(days=(1 - first.weekday()) % 7)
    return tue, (tue - first).days // 7 + 1


def src_uspto(U, S, st):
    """USPTO Official Gazette 專利權人索引（每週二）：依公司名稱彙總當週核准的發明專利"""
    tue, wk = eog_week(); key = '%d-%02d' % (tue.year, wk)
    if st.get('eog2') == key and 'uspto' not in ONLY: return dict(ok=True, n=0, new=0, note='%s 已處理' % key)
    base = 'https://patentsgazette.uspto.gov/week%02d/OG/patentee/' % wk
    found = {}; pages = 0; miss = {}
    for ch in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
        stc, b = http(base + 'alpha%s_Utility.html' % ch, timeout=60)
        if stc != 200 or len(b) < 2000: continue
        t = b.decode('windows-1252', 'replace')
        if pages == 0:
            m = re.search(r'ISSUED ON THE (\d+)\w* DAY OF (\w+), (\d{4})', t)
            if not m or int(m.group(1)) != tue.day or int(m.group(3)) != tue.year: return dict(ok=True, n=0, new=0, note='%s 這一期還沒出刊' % key)
        pages += 1
        for m in re.finditer(r'<div class="list_item1">(?:<a name="([^"]*)">)?([^<]*?): See--(?:</a>)?</div>(.*?)(?=<div class="list_item1">|</body>)', t, re.S):
            name = html.unescape(m.group(2)).strip()        # 名稱不可跨標籤：索引裡另有一種「姓名＋發明名稱＋專利號」的條目，沒有 See--，不能被併進下一個名稱
            org = re.search(r'\b(INC|INCORPORATED|CORP|CORPORATION|LLC|LTD|CO|COMPANY|LIMITED|GMBH|AG|PLC|L\.P|LP|B\.V|N\.V|S\.A|KK|UNIVERSITY|INSTITUTE)\b', name.upper())
            if ',' in name and not org: continue      # 「姓, 名」＝發明人
            code = U.patentee(name)
            pats = re.findall(r'<a href="([^"]+)">(\d{7,9})</a>\s*Cl\.(?:&#xa0;|\s)*([A-Z]\d{2}[A-Z])', m.group(3))
            if not pats: continue
            if not code:
                if org: miss[name] = miss.get(name, 0) + len(pats)
                continue
            f = found.setdefault(code, dict(n=0, cls={}, names={}))
            f['n'] += len(pats); old = f['names'].get(name) or [0, m.group(1) or '', ch]; old[0] += len(pats); f['names'][name] = old   # 同一家公司可能用好幾個名義（母公司、子公司）登記
            for href, no, cl in pats: f['cls'][cl] = f['cls'].get(cl, 0) + 1
    if pages < 20: return dict(ok=False, n=pages, new=0, note='只讀到 %d 頁' % pages)
    new = 0; done = set()
    ts = dt.datetime(tue.year, tue.month, tue.day, 12, tzinfo=dt.timezone(dt.timedelta(hours=-5))).timestamp()
    for code, f in found.items():
        cls = '、'.join('%s×%d' % kv for kv in sorted(f['cls'].items(), key=lambda kv: -kv[1])[:4])
        nm = sorted(f['names'].items(), key=lambda kv: -kv[1][0]); top = nm[0]
        who = '、'.join('%s %d 件' % (k, v[0]) for k, v in nm[:3]) + ('等 %d 個名義' % len(nm) if len(nm) > 3 else '') if len(nm) > 1 else top[0]
        url = base + 'alpha%s_Utility.html%s' % (top[1][2], '#' + top[1][1] if top[1][1] else '')
        for c2 in [code] + ([TWIN[code]] if TWIN.get(code) in U.codes else []):
            done.add(c2); new += S.add(c2, ts, 'pat', '美國專利商標局 %s 公報：新獲准 %d 件發明專利（%s；主要分類 %s）' % (tue.strftime('%Y-%m-%d'), f['n'], who, cls), url, 'USPTO Official Gazette', 1, 'p:us:' + key, replace=True)
    try: codes = [x[:-5] for x in os.listdir(os.path.join(S.live, 'ev')) if x.endswith('.json')]
    except Exception: codes = []
    for c in codes:                                             # 同一期重跑時，把之前比對錯、這次已不成立的專利事件拿掉
        if c not in done: S.drop(c, 'p:us:' + key)
    st['eog2'] = key; st.pop('eog', None)
    top = sorted(miss.items(), key=lambda kv: -kv[1])[:15]
    return dict(ok=True, n=pages, new=new, note='%s：%d 家公司有新專利' % (key, len(found)), unmatched=[[k[:60], v] for k, v in top])      # unmatched＝這一期件數最多、但不在本站公司名單（或還沒設定別名）的專利權人


def one_gp(args):
    code, full, after = args
    q = 'assignee=%s&country=TW&after=publication:%s&sort=new&num=10' % (full, after)
    j = get_json('https://patents.google.com/xhr/query?url=' + urllib.parse.quote(q, safe='') + '&exp=', UA_B, timeout=20, tries=1)
    if not j or 'results' not in j: return code, None
    out = []
    for cl in (j['results'].get('cluster') or [])[:1]:
        for x in (cl.get('result') or []):
            p = x.get('patent') or {}
            if p.get('publication_number') and p.get('publication_date'): out.append((p['publication_number'], re.sub(r'<[^>]+>', '', html.unescape(p.get('title') or '')).strip(), p['publication_date'], bool(p.get('grant_date'))))
    return code, (int(j['results'].get('total_num_results') or 0), out)


def src_tw_pat(U, S, st, k=40):
    """Google Patents（智慧財產局公開／公告；約落後 1～2 個月）：依中文全名查詢，每小時輪流 k 家"""
    full = st.setdefault('tw_full', {})
    if NOW - (st.get('tw_full_at') or 0) > 7 * 86400:           # 上櫃公司的中文全名：櫃買中心基本資料（每週更新一次）
        j = get_json('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', timeout=60)
        if isinstance(j, list):
            for r in j:
                c = str(r.get('SecuritiesCompanyCode') or r.get('公司代號') or '').strip(); n = str(r.get('CompanyName') or r.get('公司名稱') or '').strip()
                if c in U.codes and n.endswith('公司'): full[c] = n
            st['tw_full_at'] = int(NOW)
    names = [(r[0], r[4] or full.get(r[0])) for r in U.tw]; names = [x for x in names if x[1]]
    if not names: return dict(ok=False, n=0, new=0, note='沒有公司全名')
    cur = int(st.get('gp_cur') or 0) % len(names); batch = [names[(cur + i) % len(names)] for i in range(min(k, len(names)))]
    last = st.setdefault('gp_last', {}); new = ok = 0
    jobs = [(c, n, (last.get(c) or (dt.datetime.fromtimestamp(NOW - 75 * 86400, TPE).strftime('%Y%m%d')))) for c, n in batch]
    with cf.ThreadPoolExecutor(2) as ex:
        for code, res in ex.map(one_gp, jobs):
            if res is None: continue
            ok += 1; total, items = res
            if not items: continue
            newest = max(x[2] for x in items); seed = code not in last
            if last.get(code) and newest.replace('-', '') <= last[code]: continue
            last[code] = newest.replace('-', '')
            name = dict(batch)[code]; af = next(j[2] for j in jobs if j[0] == code)
            title = '智慧財產局專利（Google Patents 收錄）：%s-%s-%s 以來新公開／公告 %d 件，最新一批 %s：%s' % (af[:4], af[4:6], af[6:], total, newest, '；'.join(x[1][:50] for x in items[:3]))
            url = 'https://patents.google.com/?assignee=%s&country=TW&sort=new' % urllib.parse.quote(name)
            try: ts = dt.datetime.strptime(newest, '%Y-%m-%d').replace(hour=12, tzinfo=TPE).timestamp()
            except Exception: ts = NOW
            new += S.add(code, ts, 'pat', title, url, 'Google Patents（智慧財產局資料）', 1, 'p:tw:' + newest, seed=seed)
    st['gp_cur'] = (cur + len(batch)) % len(names)
    return dict(ok=ok >= len(batch) * 0.5, n=ok, new=new, note='這一輪 %d 家（共 %d 家有中文全名）' % (len(batch), len(names)))


SOURCES = [('cnyes', '鉅亨網新聞與公告', src_cnyes, 0), ('tw_ann', '證交所／櫃買 重大訊息', src_tw_ann, 3 * 3600), ('tw_rev', '證交所／櫃買 每月營收', src_tw_rev, 3 * 3600), ('tw_q', '證交所／櫃買 季財報', src_tw_q, 6 * 3600),
           ('us_earn', 'Nasdaq 財報行事曆', src_us_earn, 0), ('us_filings', 'SEC 申報（Nasdaq）', src_us_filings, 0), ('yahoo', 'Yahoo Finance 個股新聞', src_yahoo, 0), ('site_news', '本站 Google 新聞', src_site_news, 0),
           ('uspto', '美國專利商標局公報', src_uspto, 6 * 3600), ('tw_pat', 'Google Patents（台灣專利）', src_tw_pat, 0)]


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--live', required=True); ap.add_argument('--repo', default=REPO); ap.add_argument('--only', default=''); ap.add_argument('--dry', action='store_true'); ap.add_argument('--max-yahoo', type=int, default=0)
    a = ap.parse_args(); t0 = time.time()
    U = Universe(a.repo); os.makedirs(a.live, exist_ok=True)
    sp = os.path.join(a.live, 'state.json')
    try: st = json.load(open(sp, encoding='utf-8'))
    except Exception: st = {}
    first = not st; S = Store(a.live, first); due = st.setdefault('due', {}); only = set(x for x in a.only.split(',') if x); res = {}; ONLY.update(only)
    log('公司 %d 家（美股 %d、台股 %d）%s' % (len(U.rows), len(U.us), len(U.tw), '｜第一次建檔：這一輪的事件只當背景資料，不觸發 Agent' if first else ''))
    for key, name, fn, every in SOURCES:
        if only and key not in only: continue
        if every and not only and NOW - (due.get(key) or 0) < every - 300:
            res[key] = dict(name=name, ok=True, n=0, new=0, skip=True, at=int(due.get(key) or 0)); continue
        t1 = time.time()
        try: r = fn(U, S, st, cap=a.max_yahoo) if key == 'yahoo' and a.max_yahoo else fn(U, S, st)
        except Exception as e:  # noqa
            r = dict(ok=False, n=0, new=0, note='程式錯誤：' + repr(e)[:160])
        r.update(name=name, at=int(NOW), sec=round(time.time() - t1, 1)); res[key] = r
        if r.get('ok') and every: due[key] = int(NOW)
        log('%s %s：%s｜新事件 %d｜%.1f 秒%s' % ('✓' if r.get('ok') else '✗', name, r.get('n'), r.get('new'), r['sec'], '｜' + r['note'] if r.get('note') else ''))
    # 還沒被 Agent 整合的事件
    ack = (get_json(RAW + 'agents/ack.json', timeout=20) or {}).get('co') or {}
    pend = {}
    try: codes = [f[:-5] for f in os.listdir(os.path.join(a.live, 'ev')) if f.endswith('.json')]
    except Exception: codes = []
    for code in set(codes) | S.dirty:
        ev = [e for e in S.load(code) if e[5] >= 1 and e[0] > (ack.get(code) or 0) and NOW - e[0] < 7 * 86400]
        if not ev: continue
        ev.sort(key=lambda e: (-e[5], -e[0]))
        pend[code] = dict(hi=sum(1 for e in ev if e[5] >= 2), mid=sum(1 for e in ev if e[5] == 1), last=max(e[0] for e in ev), tops=[[e[0], e[1], e[2][:80]] for e in ev[:3]])
    n_dirty = len(S.dirty); took = round(time.time() - t0, 1)
    if only:                                                    # 只跑部分來源時，其他來源沿用上一輪的結果（狀態檔永遠列出全部來源）
        try: prev = json.load(open(os.path.join(a.live, 'status.json'), encoding='utf-8')).get('src') or {}
        except Exception: prev = {}
        res = dict(prev, **res)
    status = dict(schema='bnasdaq-agents-status/1', at=int(NOW), took=took, n=len(U.rows), us=len(U.us), tw=len(U.tw), first=first, new=S.new, changed=n_dirty, pending=len(pend), src=res,
                  every='每小時（GitHub Actions 排程；逾時由 Agent 值班任務補啟動）', runs=int(st.get('runs') or 0) + 1)
    log('這一輪：新事件 %s｜更新 %d 家公司的事件檔｜待整合 %d 家｜%.1f 秒' % (json.dumps(S.new, ensure_ascii=False), n_dirty, len(pend), took))
    if a.dry:
        by = {}
        for code in S.dirty:
            for e in S.mem[code]: by.setdefault(e[1], []).append((e[0], code, e[2], e[5], e[4], e[3]))
        for ty, L in by.items():
            L.sort(reverse=True); print('--- %s（%d 筆）' % (ty, len(L)))
            for e in L[:8]: print('   ', dt.datetime.fromtimestamp(e[0], TPE).strftime('%m/%d %H:%M'), e[1], 'm%d' % e[3], e[2][:110], '|', e[4], '|', e[5][:70])
        log('（--dry：沒有寫檔）'); return 0
    S.flush(); st['runs'] = status['runs']; st['at'] = int(NOW)
    for p, o in ((sp, st), (os.path.join(a.live, 'status.json'), status), (os.path.join(a.live, 'pending.json'), dict(schema='bnasdaq-agents-pending/1', at=int(NOW), co=pend))):
        with open(p, 'w', encoding='utf-8') as f: json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
    if not os.path.exists(os.path.join(a.live, 'README.md')):
        open(os.path.join(a.live, 'README.md'), 'w', encoding='utf-8').write('# agents-live\n\n公司專屬 AI Agent 每小時巡檢的結果（公開資訊：新聞標題與連結、公告、申報、月營收、財報、專利）。由 main 分支 `scripts/agents/sense.py` 經 `.github/workflows/agents.yml` 自動覆寫（只留最新一筆 commit），請勿手動修改。\n')
    bad = [k for k, r in res.items() if not r.get('ok')]
    if os.environ.get('GITHUB_ACTIONS') and bad: print('::warning title=agents-sense::來源失敗：' + '、'.join(res[k]['name'] for k in bad))
    return 0


if __name__ == '__main__':
    sys.exit(main())
