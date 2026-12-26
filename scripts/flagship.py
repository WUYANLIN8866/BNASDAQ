#!/usr/bin/env python3
"""旗艦模型（BNASDAQ-26113）的數字只給開通的會員看：把明文加密成網站上的密文（2026-12-26）。

網站上只放密文，明文不可以提交進這個公開 repo：
  assets/bt-sat3.js     每月延伸的回測序列（檔名不變；原本是明文，現在是密文）——每月由 scripts/bt_live/run_monthly.py 呼叫本程式重新加密
  assets/flag-fixed.js  固定不變的部分：30 年延伸前段、參數隨機抖動統計、頁面上寫死的旗艦數字與段落（中英文）
解密在瀏覽器進行（assets/flag.js），只有登入而且開通旗艦模型的會員與管理員會載入。

加密方式同會員規則：內容用一次性 AES-256-GCM 金鑰加密，該金鑰用 data/rules-key.json 的 RSA-OAEP-SHA256 公鑰包起來；產生密文不需要任何秘密。
chk 欄位是明文序列的 SHA-256，讓每月延伸時能確認「歷史部分和上次逐值相同」，不必解密。

用法
  python3 scripts/flagship.py series <明文 bt-sat3.js>        → assets/bt-sat3.js
  python3 scripts/flagship.py fixed  <明文 fixed.json>        → assets/flag-fixed.js（明文必須放在 repo 外面）
  python3 scripts/flagship.py --check                         部署前檢查：兩個檔都是密文、repo 裡沒有旗艦明文檔
"""
import base64, hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERIES, FIXED = os.path.join(ROOT, 'assets', 'bt-sat3.js'), os.path.join(ROOT, 'assets', 'flag-fixed.js')
PLAIN_NAMES = ('assets/bt-sat3-30.js', 'assets/sat3-nb.js')
NOTE = '/* BNASDAQ-26113（旗艦模型）的資料：密文，只有開通的會員登入後由 assets/flag.js 解開。由 scripts/flagship.py 產生，請勿手改。 */\n'
b64 = lambda b: base64.b64encode(b).decode()
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))


def parse_plain(path):
    """讀產生器輸出的明文 bt-sat3.js：回傳 {eq, daily, first, sw}；不是明文就回傳 None"""
    s = open(path, encoding='utf-8').read()
    k = s.find('(window.BT,')
    return None if k < 0 else json.loads(s[k + len('(window.BT,'):s.rindex(');')])


def read_enc(path):
    s = open(path, encoding='utf-8').read()
    j = json.loads(s[s.index('{'):s.rindex('}') + 1])
    if j.get('schema') != 'bnasdaq-flag/1' or not all(isinstance(j.get(k), str) for k in ('ek', 'iv', 'ct')):
        raise ValueError(os.path.basename(path) + ' 不是旗艦密文')
    return j


def sha(a):
    return hashlib.sha256(dump(a).encode()).hexdigest()


def chk(s):
    return {'m': len(s['eq']), 'd': len(s['daily']), 'eq': sha(s['eq']), 'daily': sha(s['daily'])}


def history_same(s, old):
    """新序列的歷史部分是否和上次加密時逐值相同（old＝上次的 chk）"""
    return len(s['eq']) >= old['m'] and len(s['daily']) >= old['d'] and sha(s['eq'][:old['m']]) == old['eq'] and sha(s['daily'][:old['d']]) == old['daily']


def seal(obj, extra=None):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    kf = json.load(open(os.path.join(ROOT, 'data', 'rules-key.json'), encoding='utf-8'))
    pub = serialization.load_der_public_key(base64.b64decode(kf['pub']))
    key, iv = AESGCM.generate_key(256), os.urandom(12)
    ek = pub.encrypt(key, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    return dict({'schema': 'bnasdaq-flag/1'}, **(extra or {}), ek=b64(ek), iv=b64(iv), ct=b64(AESGCM(key).encrypt(iv, dump(obj).encode(), None)))


def write(path, j):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(NOTE + 'window.BN_FLAG_ENC=' + dump(j) + ';\n')
    os.replace(tmp, path)


def write_series(s):
    write(SERIES, seal(s, {'chk': chk(s)}))


def check():
    bad = []
    for p in (SERIES, FIXED):
        try:
            read_enc(p)
        except Exception as e:
            bad.append('%s：%s' % (os.path.relpath(p, ROOT), e))
    bad += [n + '：旗艦明文檔不可以放在公開 repo' for n in PLAIN_NAMES if os.path.exists(os.path.join(ROOT, n))]
    return bad


def main(a):
    if a == ['--check']:
        bad = check()
        print('\n'.join('❌ ' + x for x in bad) or '旗艦模型：網站上只有密文（通過）')
        return 1 if bad else 0
    if len(a) == 2 and a[0] == 'series':
        s = parse_plain(a[1])
        if not s:
            print('❌ 不是產生器輸出的明文 bt-sat3.js'); return 1
        write_series(s); print('已加密：assets/bt-sat3.js（%d 個月、%d 個交易日）' % (len(s['eq']), len(s['daily']))); return 0
    if len(a) == 2 and a[0] == 'fixed':
        src = os.path.abspath(a[1])
        if src.startswith(ROOT + os.sep):
            print('❌ 明文請放在 repo 外面'); return 1
        j = json.load(open(src, encoding='utf-8'))
        if not all(k in j for k in ('ext30', 'nb', 'text', 'walk')):
            print('❌ fixed.json 缺欄位'); return 1
        write(FIXED, seal(j)); print('已加密：assets/flag-fixed.js'); return 0
    print(__doc__); return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
