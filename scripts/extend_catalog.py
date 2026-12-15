# Place sur la carte des goûts des films absents de MovieLens (récents, français), à partir de leur fiche TMDB.
# Méthode de démarrage à froid : on apprend, sur les films déjà placés, à prédire leur position (et leurs traits
# d'ambiance) depuis leurs mots-clés, genres, réalisation, scénario, distribution, studios, pays, langue, époque,
# et les films que TMDB leur associe. Cf. Gantner et al., « Learning Attribute-to-Feature Mappings for
# Cold-Start Recommendations », ICDM 2010.
# Usage : python3 scripts/extend_catalog.py public/data/films.json cache.jsonl [--eval]
import json, sys, base64, math, collections, datetime
import numpy as np, scipy.sparse as sp
from sklearn.linear_model import Ridge

path, cache_path = sys.argv[1], sys.argv[2]
EVAL = '--eval' in sys.argv
data = json.load(open(path))
n0, K, T = len(data['tmdb']), data['k'], len(data['tags'])
V = np.frombuffer(base64.b64decode(data['vec']), dtype=np.int8).reshape(n0, K) / 127.0
packed = np.frombuffer(base64.b64decode(data['tag']), dtype=np.uint8).reshape(n0, -1)
TG = np.zeros((n0, T)); TG[:, 0::2] = packed >> 4; TG[:, 1::2] = (packed & 15)[:, :T // 2]
nog = set(data.get('nog', []))

info = {}
for line in open(cache_path):
    d = json.loads(line); info[d['id']] = d
cand = json.load(open(cache_path + '.cand.json'))
ok = lambda d: d and not d.get('gone') and not d.get('adult') and d.get('date') and (d.get('runtime') or 0) >= 60 and 10770 not in d['genres'] and d.get('status', 'Released') == 'Released'
# Assez connus en France : les films français dès 120 votes TMDB, anglophones dès 300, les autres dès 800
need = lambda d: 120 if d['lang'] == 'fr' else 300 if d['lang'] == 'en' else 800
new = [t for t in cand if ok(info.get(t)) and info[t]['vc'] >= need(info[t])]
mapped = [t for t in data['tmdb']]
print('carte', n0, 'nouveaux', len(new))

# Caractéristiques d'un film : jetons pondérés par groupe
GW = {'g': 1.6, 'l': 1.2, 'dec': 1.2, 'kw': .6, 'd': 1.6, 'w': 1.0, 'c': .6, 'co': .8, 'ct': .4}
for a in sys.argv:
    if a.startswith('--gw='): GW.update(json.loads(a[5:]))
def toks(d):
    y = int(d['date'][:4]) if d.get('date') else 0
    out = [('g', x) for x in d['genres']] + [('l', d['lang']), ('dec', y // 5 * 5)]
    out += [('kw', x) for x in d['kw']] + [('d', x) for x in d['dir']] + [('w', x) for x in d['wri']]
    out += [('c', x) for x in d['cast']] + [('co', x) for x in d['comp']] + [('ct', x) for x in d['countries']]
    return out
allf = mapped + new
F = [toks(info[t]) if t in info and not info[t].get('gone') else [] for t in allf]
df = collections.Counter(tok for f in F for tok in set(f))
vocab = {tok: i for i, tok in enumerate(t for t, c in df.items() if c >= 2)}
N = len(allf)
rows, cols, vals = [], [], []
for r, f in enumerate(F):
    for tok in set(f):
        j = vocab.get(tok)
        if j is None: continue
        rows.append(r); cols.append(j); vals.append(GW[tok[0]] * math.log(N / df[tok]))
X = sp.csr_matrix((vals, (rows, cols)), shape=(N, len(vocab)))
X = sp.diags(1 / np.sqrt(X.multiply(X).sum(1).A1 + 1e-9)) @ X
print('caractéristiques', len(vocab))

pos = {t: i for i, t in enumerate(mapped)}
def knn(t, allowed, M):
    # Moyenne des films déjà placés que TMDB associe à celui-ci (recommandations, puis similaires)
    d = info.get(t) or {}
    acc, wsum = 0, 0
    for lst, w0 in ((d.get('rec', []), 1.0), (d.get('sim', []), .4)):
        for k, x in enumerate(lst):
            i = pos.get(x)
            if i is None or not allowed[i] or x == t: continue
            w = w0 * (1 - k / 25); acc = acc + w * M[i]; wsum += w
    return (acc / wsum, wsum) if wsum else (None, 0)

SNAP, TAU = 8, 20
for a in sys.argv:
    if a.startswith('--snap='): SNAP, TAU = map(float, a[7:].split(':')); SNAP = int(SNAP)
def unit(a): return a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-9)
def predict(train_idx, test_rows, alpha=1.0, b=0.0):
    allowed = np.zeros(n0, bool); allowed[train_idx] = True
    rv = Ridge(alpha=alpha).fit(X[train_idx], V[train_idx]).predict(X[test_rows])
    good = [i for i in train_idx if i not in nog]
    rt = Ridge(alpha=alpha).fit(X[good], TG[good]).predict(X[test_rows])
    pv, pt = [], []
    for k, r in enumerate(test_rows):
        kv, w = knn(allf[r], allowed, V); kt, _ = knn(allf[r], allowed, TG)
        bb = b * min(1, w / 3)
        pv.append(unit(rv[k]) * (1 - bb) + (unit(kv) * bb if kv is not None else 0))
        pt.append(rt[k] * (1 - bb) + (kt * bb if kt is not None else 0))
    pv = unit(np.array(pv))
    # Une prédiction de régression se tasse vers le centre de la carte : on place plutôt le film au milieu des vrais
    # films dont il est le plus proche, pour qu'il se mêle à eux au lieu de former un îlot de films estimés
    if SNAP:
        tr = np.asarray(train_idx); Sm = pv @ V[tr].T
        top = np.argpartition(-Sm, SNAP, axis=1)[:, :SNAP]
        w = np.exp(TAU * np.take_along_axis(Sm, top, 1)); w /= w.sum(1, keepdims=True)
        pv = unit(np.einsum('nk,nkd->nd', w, V[tr][top]))
    return pv, np.clip(np.array(pt), 0, 15)

if EVAL:
    rng = np.random.default_rng(0)
    perm = rng.permutation(n0); folds = np.array_split(perm, 5)
    years = np.array(data['year']); fr = np.array([data['langs'][x] == 'fr' for x in data['lang']])
    grid = [tuple(map(float, x.split(':'))) for x in sys.argv[sys.argv.index('--eval') + 1].split(',')] if len(sys.argv) > sys.argv.index('--eval') + 1 else [(1, 0)]
    for alpha, b in grid:
        cos, tc, rec10, mix = np.zeros(n0), [], [], []
        for f in folds[:2]:
            tr = np.setdiff1d(perm, f)
            pv, pt = predict(tr, f, alpha, b)
            cos[f] = (pv * V[f]).sum(1)
            # Les 10 plus proches voisins prédits recoupent-ils les vrais ?
            S_true = V[f] @ V[tr].T; S_pred = pv @ V[tr].T
            for k in range(len(f)):
                a = set(np.argsort(-S_true[k])[:10]); bset = set(np.argsort(-S_pred[k])[:10]); rec10.append(len(a & bset) / 10)
            mix.append(np.mean([np.mean(np.argsort(-np.r_[S_pred[k], (pv @ pv.T)[k]])[:10] >= len(tr)) for k in range(0, len(f), 10)]))
            m = [k for k, i in enumerate(f) if i not in nog]
            tc.append(np.mean([np.corrcoef(pt[k], TG[f[k]])[0, 1] for k in m]))
        e = np.concatenate(folds[:2])
        print(f'alpha={alpha} knn={b}: cos {cos[e].mean():.3f} (récents {cos[e][years[e] >= 2015].mean():.3f}, français {cos[e][fr[e]].mean():.3f}) | voisins@10 {np.mean(rec10):.3f} | traits r={np.mean(tc):.3f} | voisins estimés {np.mean(mix):.2f} (part {len(f) / (len(f) + len(tr)):.2f})')
    sys.exit()

# Modèle final, appris sur tous les films de la carte
rows_new = list(range(n0, N))
pv, pt = predict(np.arange(n0), rows_new)

# Note et notoriété sur l'échelle MovieLens, d'après la note et le nombre de votes TMDB des films déjà placés
m = [i for i, t in enumerate(mapped) if t in info and not info[t].get('gone') and info[t]['vc'] > 50]
va = np.array([info[mapped[i]]['va'] for i in m]); lvc = np.log10([info[mapped[i]]['vc'] for i in m])
A = np.c_[np.ones(len(m)), va, lvc]
cn = np.linalg.lstsq(A, np.array(data['note'])[m], rcond=None)[0]
cv = np.linalg.lstsq(np.c_[np.ones(len(m)), lvc], np.log10(np.array(data['votes'])[m]), rcond=None)[0]
print('note ≈ %.2f + %.2f × note TMDB + %.2f × log10(votes)' % tuple(cn), '| votes ML ≈ 10^(%.2f + %.2f × log10(votes TMDB))' % tuple(cv))

TM = {28: 'Action', 12: 'Adventure', 16: 'Animation', 10751: 'Children', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 14: 'Fantasy',
      27: 'Horror', 10402: 'Musical', 9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 53: 'Thriller', 10752: 'War', 37: 'Western'}
G = data['genres']
for k, t in enumerate(new):
    d = info[t]
    data['tmdb'].append(t); data['title'].append(d['title']); data['year'].append(int(d['date'][:4]))
    data['genre'].append(sum(1 << G.index(TM[g]) for g in d['genres'] if g in TM))
    # Note ramenée vers la moyenne quand il y a peu de votes (un film vu par quelques fans n'a pas 8,5)
    # Les tout premiers votes d'un film qui sort sont souvent enthousiastes : ramené plus fort pendant sa première année
    raw = float(cn @ [1, d['va'], math.log10(max(d['vc'], 1))])
    age = (datetime.date.today() - datetime.date.fromisoformat(d['date'])).days / 365
    C = 400 * (1 + 3 * max(0, 1 - age))
    data['note'].append(round((d['vc'] * raw + C * 6.6) / (d['vc'] + C), 2))
    data['votes'].append(int(10 ** (cv @ [1, math.log10(max(d['vc'], 1))])))
    if d['lang'] not in data['langs']: data['langs'].append(d['lang'])
    data['lang'].append(data['langs'].index(d['lang'])); data['runtime'].append(d['runtime'])
Vall = np.vstack([V, pv]); TGall = np.vstack([TG, np.round(pt)]).astype(np.uint8)
data['vec'] = base64.b64encode(np.clip(np.round(Vall * 127), -127, 127).astype(np.int8).tobytes()).decode()
pk = (TGall[:, 0::2] << 4) | np.pad(TGall[:, 1::2], ((0, 0), (0, T % 2)))[:, :TGall[:, 0::2].shape[1]]
data['tag'] = base64.b64encode(pk.astype(np.uint8).tobytes()).decode()
data['nog'] = sorted(nog | set(rows_new))
data['est'] = rows_new  # position estimée d'après la fiche TMDB, pas d'après des notes
data['source'] += ' Films récents et français ajoutés d’après leur fiche TMDB.'
json.dump(data, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
fr = sum(1 for x in data['lang'] if data['langs'][x] == 'fr'); rec = sum(1 for y in data['year'] if y >= 2023)
print('films', len(data['tmdb']), '| français', fr, '| depuis 2023', rec)
