"""Construit public/data/films.json à partir de MovieLens (ml-32m pour les notes, ml-25m pour le Tag Genome).

Usage : python3 scripts/build_data.py <dossier ml-32m> <dossier ml-25m> <sortie.json>

Seules des données dérivées sont publiées (positions sur la carte des goûts, étiquettes résumées,
note moyenne et notoriété), jamais les notes elles-mêmes : la licence MovieLens interdit de
redistribuer les données brutes. Source : F. Maxwell Harper et Joseph A. Konstan, 2015,
The MovieLens Datasets: History and Context, ACM TiiS 5(4).
"""
import sys, json, base64, re
import numpy as np, pandas as pd, scipy.sparse as sp, scipy.sparse.linalg as sla

D32, D25, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
K = 24  # dimensions gardées sur la carte

# Étiquettes d'ambiance du Tag Genome, en français
TAGS = {
  'dark': 'sombre', 'funny': 'drôle', 'violent': 'violent', 'atmospheric': 'atmosphérique', 'feel-good': 'feel-good',
  'romantic': 'romantique', 'twist ending': 'twist final', 'slow': 'contemplatif', 'thought-provoking': 'qui fait réfléchir',
  'quirky': 'décalé', 'gritty': 'âpre', 'epic': 'épique', 'tense': 'tendu', 'heartwarming': 'qui réchauffe le cœur',
  'absurd': 'absurde', 'satirical': 'satirique', 'cult film': 'culte', 'surreal': 'surréaliste', 'nostalgic': 'nostalgique',
  'suspense': 'à suspense', 'action packed': 'plein d’action', 'sad': 'triste', 'dialogue driven': 'bavard',
  'philosophical': 'philosophique', 'mindfuck': 'casse-tête', 'stylized': 'stylisé', 'scary': 'qui fait peur', 'gore': 'gore',
  'dark comedy': 'humour noir', 'witty': 'spirituel', 'silly': 'loufoque', 'cheesy': 'kitsch', "so bad it's good": 'nanar culte',
  'emotional': 'émouvant', 'inspirational': 'inspirant', 'intense': 'intense', 'fast paced': 'rythmé', 'great soundtrack': 'grande BO',
  'road trip': 'road movie', 'heist': 'braquage', 'neo-noir': 'néo-noir', 'coming of age': 'récit d’apprentissage',
  'dystopia': 'dystopie', 'space': 'espace', 'time travel': 'voyage dans le temps', 'revenge': 'vengeance',
  'based on a true story': 'histoire vraie', 'biographical': 'biopic', 'war': 'guerre', 'western': 'western', 'musical': 'comédie musicale',
  'animation': 'animation', 'family': 'en famille', 'superhero': 'super-héros', 'zombies': 'zombies', 'serial killer': 'tueur en série',
  'melancholic': 'mélancolique', 'bittersweet': 'doux-amer', 'hilarious': 'hilarant', 'clever': 'malin', 'nonlinear': 'récit éclaté',
  'character study': 'portrait', 'disturbing': 'dérangeant', 'claustrophobic': 'huis clos', 'creepy': 'inquiétant',
  'whimsical': 'fantaisiste', 'visually stunning': 'visuellement superbe', 'loneliness': 'solitude', 'friendship': 'amitié',
  'family drama': 'drame familial', 'politics': 'politique', 'social commentary': 'critique sociale', 'period piece': 'film d’époque',
  'spy': 'espionnage', 'martial arts': 'arts martiaux', 'car chase': 'courses-poursuites', 'adventure': 'aventure', 'magic': 'magie',
  'dreamlike': 'onirique', 'psychological': 'psychologique', 'paranoia': 'paranoïa', 'drugs': 'drogue', 'music': 'musique',
  'sports': 'sport', 'high school': 'lycée', 'christmas': 'Noël', 'mafia': 'mafia', 'prison': 'prison', 'courtroom': 'procès',
  'survival': 'survie', 'post-apocalyptic': 'post-apocalyptique', 'aliens': 'extraterrestres', 'artificial intelligence': 'IA',
  'cyberpunk': 'cyberpunk', 'monster': 'monstres', 'ghosts': 'fantômes', 'supernatural': 'surnaturel', 'great dialogue': 'dialogues ciselés',
  'independent film': 'indé', 'documentary': 'documentaire', 'french': 'français', 'british': 'british', 'anime': 'anime',
}
GENRES = ['Action', 'Adventure', 'Animation', 'Children', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Fantasy', 'Film-Noir',
          'Horror', 'Musical', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller', 'War', 'Western']

mv = pd.read_csv(f'{D32}/movies.csv'); ln = pd.read_csv(f'{D32}/links.csv').dropna(subset=['tmdbId'])
mv['year'] = mv.title.str.extract(r'\((\d{4})\)\s*$').astype(float)
r = pd.read_csv(f'{D32}/ratings.csv', usecols=[0, 1, 2], dtype={'userId': np.int32, 'movieId': np.int32, 'rating': np.float32})
cnt = r.groupby('movieId').size()
yr = mv.set_index('movieId').year
# Assez de notes pour être bien placé sur la carte. Seuil plus bas pour les films récents et pour les films
# non anglophones (leur titre original figure entre parenthèses), moins notés par le public de MovieLens.
foreign = mv.set_index('movieId').title.str.contains(r'\([^()]*[A-Za-zÀ-ÿ][^()]*\)\s*\(\d{4}\)\s*$', regex=True)
need = np.where(yr.reindex(cnt.index).fillna(0) >= 2019, 250, np.where(foreign.reindex(cnt.index).fillna(False), 200, 700))
keep = cnt.index[cnt.values >= need]
keep = np.intersect1d(keep, ln.movieId.values)
r = r[r.movieId.isin(keep)]
r['rc'] = r.rating - r.groupby('userId').rating.transform('mean')
ui = {u: i for i, u in enumerate(r.userId.unique())}; mi = {m: i for i, m in enumerate(keep)}
X = sp.csr_matrix((r.rc.values, (r.userId.map(ui).values, r.movieId.map(mi).values)), shape=(len(ui), len(mi)))
U, s, Vt = sla.svds(X, k=K + 1)
o = np.argsort(-s); s = s[o]; Vt = Vt[o]
V = (Vt.T * np.sqrt(s))[:, 1:]  # le premier axe mesure surtout l'adhésion générale : il sert de note, pas de goût
Vn = V / np.linalg.norm(V, axis=1, keepdims=True)
st = r.groupby('movieId').rating.agg(['mean', 'size']).loc[keep]
m0 = r.rating.mean(); bayes = (st['size'] * st['mean'] + 150 * m0) / (st['size'] + 150)

# Tag Genome (ml-25m) ; les films plus récents héritent des étiquettes de leurs voisins sur la carte
gt = pd.read_csv(f'{D25}/genome-tags.csv'); names = [t for t in TAGS if t in set(gt.tag)]
tid = gt.set_index('tag').loc[names, 'tagId'].values
gs = pd.read_csv(f'{D25}/genome-scores.csv')
gs = gs[gs.tagId.isin(tid)].pivot(index='movieId', columns='tagId', values='relevance')[tid]
T = np.full((len(keep), len(names)), np.nan)
has = np.isin(keep, gs.index.values)
T[has] = gs.loc[keep[has]].values
idx = np.where(has)[0]
for i in np.where(~has)[0]:
    sim = Vn[idx] @ Vn[i]; nb = np.argsort(-sim)[:12]; w = np.maximum(sim[nb], 0) + 1e-6
    T[i] = (T[idx[nb]] * w[:, None]).sum(0) / w.sum()
Tq = np.clip(np.round(T * 15), 0, 15).astype(np.uint8)
packed = (Tq[:, 0::2] << 4) | np.pad(Tq[:, 1::2], ((0, 0), (0, Tq.shape[1] % 2)))[:, :Tq[:, 0::2].shape[1]]

vq = np.clip(np.round(Vn * 127), -127, 127).astype(np.int8)
m = mv.set_index('movieId').loc[keep]; l = ln.set_index('movieId').loc[keep]
gmask = [sum(1 << k for k, gname in enumerate(GENRES) if gname in str(g).split('|')) for g in m.genres]
title = [re.sub(r'\s*\(\d{4}\)\s*$', '', t) for t in m.title]
out = {
  'source': 'Données dérivées de MovieLens 32M et du Tag Genome (GroupLens, Université du Minnesota).',
  'k': K, 'tags': [TAGS[t] for t in names], 'genres': GENRES,
  'tmdb': l.tmdbId.astype(int).tolist(), 'title': title, 'year': m.year.fillna(0).astype(int).tolist(),
  'genre': gmask, 'note': np.round(bayes.values * 2, 2).tolist(), 'votes': st['size'].astype(int).tolist(),
  'nog': np.where(~has)[0].tolist(),  # films sans Tag Genome : étiquettes estimées d'après leurs voisins
  'vec': base64.b64encode(vq.tobytes()).decode(), 'tag': base64.b64encode(packed.astype(np.uint8).tobytes()).decode(),
}
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print('films', len(keep), 'tags', len(names), 'avec genome', int(has.sum()), 'octets', len(json.dumps(out)))
