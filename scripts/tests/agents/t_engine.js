// 估值引擎逐值比對：assets/deep.js（瀏覽器）對 scripts/agents/deep_lib.py（Python）。隨機 300 組假設＋真實殖利率檔＋量化體檢的兩組假設。
// 用法：node scripts/tests/agents/t_engine.js
const { execFileSync } = require('child_process'), path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..', '..');
global.window = {}; require(path.join(ROOT, 'assets', 'deep.js')); const E = window.BN.deep._engine;
const TSY = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'treasury.json'), 'utf8'));
let seed = 20261130; const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const cases = []; for (let i = 0; i < 300; i++) { const gLo = -10 + rnd() * 40, nLo = 1 + Math.floor(rnd() * 12), peLo = 5 + rnd() * 30;
  cases.push({ eps: +(0.2 + rnd() * 120).toFixed(4), gLo: +gLo.toFixed(2), gHi: +(gLo + rnd() * 40).toFixed(2), nLo, nHi: nLo + Math.floor(rnd() * 18), peLo: +peLo.toFixed(2), peHi: +(peLo + rnd() * 40).toFixed(2), erp: +(2 + rnd() * 5).toFixed(2), px: +(5 + rnd() * 900).toFixed(2) }); }
const CODES = ['NVDA', '2330', 'AAPL', 'MSFT', 'KO', '2317', 'TSLA', 'JPM', '2454', 'AMZN'];
const py = `
import json, sys
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'scripts', 'agents'))}); import deep_lib as L
root = ${JSON.stringify(ROOT)}; tsy = json.load(open(root + '/data/treasury.json')); cases = json.load(sys.stdin); out = {'cases': [], 'quant': {}}
for c in cases:
    q = L.bands(c, tsy); out['cases'].append([q[k] for k in ('min', 'p5', 'p25', 'p50', 'p75', 'p95', 'max')] + [q['n'], L.implied_g(c['px'], c, q)])
for code in ${JSON.stringify(CODES)}:
    F = json.load(open(root + '/data/fund/%s.json' % code)); D = json.load(open(root + '/data/company/%s.json' % code)); z = L.quant_zones(F, D, tsy)
    out['quant'][code] = None if not z else [z['buyLo'], z['buyHi'], z['sellLo'], z['sellHi'], z['L']['C']['eps'], L.max_dd([x[1] for x in D.get('p5y') or []])]
print(json.dumps(out))`;
const P = JSON.parse(execFileSync('python3', ['-c', py], { input: JSON.stringify(cases), maxBuffer: 1 << 26 }).toString());
let bad = 0, worst = 0; const rel = (a, b) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));
cases.forEach((c, i) => { const q = E.bands(c, TSY), js = [q.min, q.p5, q.p25, q.p50, q.p75, q.p95, q.max, q.n, E.impliedG(c.px, q)]; js.forEach((v, k) => { const d = rel(v, P.cases[i][k]); worst = Math.max(worst, d); if (d > 1e-9) { bad++; if (bad < 5) console.log('不符', i, k, v, P.cases[i][k]); } }); });
console.log((bad ? 'FAIL  ' : '  ok  ') + '隨機 300 組假設 × 9 個數字：最大相對誤差 ' + worst.toExponential(2));
let bad2 = 0;
CODES.forEach(code => { const F = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'fund', code + '.json'), 'utf8')), D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'company', code + '.json'), 'utf8')), L = E.lenses(F, D), p = P.quant[code];
  if (!L || !p) { if (!!L !== !!p) { bad2++; console.log('不符（有無）', code); } return; }
  const qC = E.bands(L.C, TSY), qO = E.bands(L.O, TSY), js = [qC.p5, qC.p25, Math.max(qO.p75, qC.p25 * 1.0001), Math.max(qO.p95, qC.p25 * 1.0002), L.C.eps, E.maxDD((D.p5y || []).map(x => x[1]))];
  js.forEach((v, k) => { if (rel(v, p[k]) > 1e-9 && Math.abs(v - p[k]) > 1e-12) { bad2++; console.log('不符', code, k, v, p[k]); } }); });
console.log((bad2 ? 'FAIL  ' : '  ok  ') + '量化體檢的價值區間、保守 EPS、5 年最大跌幅：' + CODES.length + ' 檔逐值相符');
process.exit(bad || bad2 ? 1 : 0);
