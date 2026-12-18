#!/usr/bin/env python3
"""Palmarès : Oscars, César et grand prix du cinéma fantastique -> public/data/awards.json

Source des lauréats : les pages de palmarès de Wikipédia en français (texte sous licence CC BY-SA ;
on n'en garde que des faits : année, prix, film). Chaque film est relié à sa fiche TMDB par l'identifiant
TMDB de Wikidata (P4947) quand il existe, sinon par une recherche titre + année sur TMDB.

Fantastique : grand prix du festival de Gérardmer (depuis 1994), et de celui d'Avoriaz qu'il a remplacé
(1973-1993). Science-fiction : Saturn Award du meilleur film de science-fiction.
Thriller et western : pas de prix de référence, donc le film le mieux noté de l'année dans public/data/films.json.

Usage :
  set -a; . ./.env.local; set +a        # VITE_TMDB_KEY
  python3 -I scripts/build_awards.py [--cache=dossier]

Wikimedia limite fortement les requêtes : le script attend entre deux appels ; --cache garde les
réponses pour relancer sans tout retélécharger.
"""
import hashlib, json, os, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'data', 'awards.json')
UA = 'popcorn-awards-builder/1.0 (static film site)'
FIRST = 1960  # l'app parle de films à regarder ce soir : on commence aux années 1960

# (cérémonie, catégorie, page Wikipédia, section du palmarès)
PAGES = [
    ('oscar', 'film', 'Oscar du meilleur film', 'Palmarès'),
    ('oscar', 'intl', 'Oscar du meilleur film international', 'Palmarès'),
    ('oscar', 'anim', "Oscar du meilleur film d'animation", 'Palmarès'),
    ('cesar', 'film', 'César du meilleur film', 'Palmarès'),
    ('cesar', 'premier', 'César du meilleur premier film', 'Palmarès'),
    ('cesar', 'etranger', 'César du meilleur film étranger', 'Palmarès'),
    ('cesar', 'anim', "César du meilleur film d'animation", 'Palmarès'),
    ('fant', 'gerardmer', 'Festival international du film fantastique de Gérardmer', 'Grand prix du festival'),
    ('fant', 'avoriaz', "Festival international du film fantastique d'Avoriaz", 'Grand Prix'),
    ('sf', 'saturn', 'Saturn Award du meilleur film de science-fiction', 'Palmarès'),
]
# Genres sans grand prix de référence : le film le mieux noté de l'année, d'après la carte des goûts.
# (clé, genre MovieLens, genre TMDB, note minimale). Rangé avec les cérémonies de l'année suivante,
# comme un prix qui récompenserait les films de l'année écoulée.
TOPS = [('thriller', 'Thriller', 53, 7.2), ('western', 'Western', 37, 6.9)]
FILMS = os.path.join(ROOT, 'public', 'data', 'films.json')
NEXT = 10  # nommés ou suivants montrés après le lauréat, au plus
# Repères qui doivent apparaître : (prix, catégorie, année de cérémonie, identifiant TMDB)
ANCHORS = [('oscar', 'film', 2020, 496243), ('oscar', 'intl', 2020, 496243), ('cesar', 'film', 2024, 915935),
           ('oscar', 'anim', 2002, 808), ('fant', 'gerardmer', 2015, 270303), ('sf', 'saturn', 2010, 19995),
           ('western', 'top', 2013, 68718)]


class Net:
    """Appels HTTP avec cache disque facultatif, pause entre appels et respect de Retry-After."""
    def __init__(self, cache):
        self.cache = cache
        if cache: os.makedirs(cache, exist_ok=True)
        self.last = {}

    def get(self, url, pause=0.0, label=None):
        key = label or url
        path = os.path.join(self.cache, hashlib.sha1(key.encode()).hexdigest() + '.json') if self.cache else None
        if path and os.path.exists(path): return json.load(open(path))
        host = urllib.parse.urlparse(url).netloc
        for k in range(8):
            wait = self.last.get(host, 0) + pause - time.time()
            if wait > 0: time.sleep(wait)
            self.last[host] = time.time()
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60) as r:
                    data = json.load(r)
                break
            except urllib.error.HTTPError as e:
                if e.code == 404: data = None; break
                if e.code not in (429, 500, 502, 503, 504) or k == 7: raise
                time.sleep(int(e.headers.get('Retry-After') or 0) + 10 * (k + 1))
            except (urllib.error.URLError, TimeoutError):
                if k == 7: raise
                time.sleep(10 * (k + 1))
        if path: json.dump(data, open(path, 'w'))
        return data


def wiki(net, params):
    return net.get('https://fr.wikipedia.org/w/api.php?' + urllib.parse.urlencode({**params, 'format': 'json', 'formatversion': 2}), pause=6)


# --- Lecture du palmarès dans le wikitexte -------------------------------------------------------

YEAR = re.compile(r"\[\[[^\]|]*\|\s*'*((?:19|20)\d\d)'*\s*\]\]")
LINK = re.compile(r"''+\s*(?:\{\{(?:[^|{}]+\|)+\s*'*)?\s*\[\[([^\]|]+)(?:\|((?:[^\[\]{}]|\{\{[^{}]*\}\})+))?\]\]")
PLAIN = re.compile(r"(?<!')''([^'\[\]{}|\n]{2,})''(?!')")
RECORD_START = re.compile(r"^[\s*'|]*(?:rowspan=\"?\d+\"?\s*\|\s*'*)?$")


def clean(t):
    t = re.sub(r"\{\{(?:lang|langue)\|[^|{}]+\|([^{}]*)\}\}", r'\1', t, flags=re.I)
    t = re.sub(r"\{\{[^{}]*\}\}", '', t)
    t = re.sub(r"\s*\(\s*\)", '', t)
    return re.sub(r"\s+", ' ', t.replace("'''", '').replace("''", '')).strip(" '")


def section(w, name):
    m = re.search(r'^(=+)\s*' + re.escape(name) + r'\s*\1\s*$', w, re.M)
    if not m: raise SystemExit(f'section « {name} » introuvable')
    rest = w[m.end():]
    e = re.search(r'^={1,%d}[^=].*?=+\s*$' % len(m.group(1)), rest, re.M)
    return rest[:e.start()] if e else rest


def title_of(chunk):
    """(cible du lien, titre affiché) du premier titre en italique d'un morceau de wikitexte, ou None."""
    t = LINK.search(chunk)
    if t: return t.group(1).strip(), clean(t.group(2) or re.sub(r'\s*\(.*?\)$', '', t.group(1)))
    t = PLAIN.search(chunk)
    return (None, clean(t.group(1))) if t else None


def winners(w, name):
    """[(année de cérémonie, cible du lien Wikipédia ou None, titre affiché, rang)] : rang 0 pour les lauréats,
    1, 2… pour les nommés (lignes « ** » des listes, rangées suivantes des tableaux), dans l'ordre de la page."""
    s = re.sub(r'<ref[^>]*/>|<ref.*?</ref>', '', section(w, name), flags=re.S)
    # Une année ouvre un enregistrement en début de ligne de liste (« * ») ou de tableau, jamais dans un nommé
    # (« ** ''[[1917 (film)|1917]]'' » est un film)
    pre = lambda m: s[s.rfind('\n', 0, m.start()) + 1:m.start()]
    marks = [m for m in YEAR.finditer(s) if RECORD_START.match(pre(m)) and '**' not in pre(m)]
    out = []
    for k, m in enumerate(marks):
        rec = s[m.end(): marks[k + 1].start() if k + 1 < len(marks) else len(s)]
        head = re.split(r'\n\*\*|\n\|-', rec)[0]
        y = int(m.group(1))
        if re.search(r'non décerné', head, re.I): continue
        if re.search(r'ex[ -]a?æ?e?quo', head, re.I):
            # Plusieurs lauréats : les lignes suivantes en gras
            found = [x for x in re.finditer(r"^\*\*\s*'''''\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", rec, re.M)]
            # … ou sur la même ligne
            found = found or list(re.finditer(r"'''''\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", head))
            out += [(y, x.group(1).strip(), clean(x.group(2) or x.group(1)), 0) for x in found]
            won = {x.group(1).strip() for x in found}
        else:
            t = title_of(head)
            if not t: print('  illisible', name, y, head[:80].replace('\n', ' ')); continue
            out.append((y, *t, 0))
            won = {t[0] or t[1]}
        # Les nommés
        r = 0
        for chunk in re.split(r'\n\*\*+|\n\|-+', rec)[1:]:
            t = title_of(chunk)
            if not t or (t[0] or t[1]) in won: continue
            r += 1
            out.append((y, *t, r))
    return out


# --- Correspondance avec TMDB ---------------------------------------------------------------------

def norm(t):
    t = unicodedata.normalize('NFKD', t or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', t).strip()


def wikidata_tmdb(net, titles):
    """Cible de lien Wikipédia -> identifiant TMDB (via la page Wikidata du film)."""
    qid = {}
    titles = sorted(set(titles))
    for i in range(0, len(titles), 50):
        r = wiki(net, {'action': 'query', 'prop': 'pageprops', 'ppprop': 'wikibase_item', 'redirects': 1, 'titles': '|'.join(titles[i:i + 50])})
        q = r['query']
        alias = {x['to']: x['from'] for x in q.get('normalized', []) + q.get('redirects', [])}
        alias2 = {x['to']: x['from'] for x in q.get('normalized', [])}
        for p in q['pages']:
            it = p.get('pageprops', {}).get('wikibase_item')
            if not it: continue
            t = p['title']
            src = alias.get(t, t)
            src = alias2.get(src, src)
            qid[src] = it
            qid[t] = it
    ids = sorted(set(qid.values()))
    tm = {}
    for i in range(0, len(ids), 50):
        r = net.get('https://www.wikidata.org/w/api.php?' + urllib.parse.urlencode(
            {'action': 'wbgetentities', 'ids': '|'.join(ids[i:i + 50]), 'props': 'claims', 'format': 'json'}), pause=6)
        for q, e in r.get('entities', {}).items():
            for c in e.get('claims', {}).get('P4947', []):
                v = c.get('mainsnak', {}).get('datavalue', {}).get('value')
                if v and str(v).isdigit(): tm[q] = int(v); break
    return {t: tm[q] for t, q in qid.items() if q in tm}


class Tmdb:
    def __init__(self, net, key): self.net, self.key = net, key

    def call(self, path, **p):
        q = urllib.parse.urlencode(sorted(p.items()))
        return self.net.get(f'https://api.themoviedb.org/3{path}?{q}&api_key={self.key}', pause=.03, label=f'tmdb{path}?{q}')

    def search(self, title, y):
        """Film le plus vu dont le titre correspond, sorti dans les trois années avant la cérémonie."""
        best = None
        for lang in ('fr-FR', 'en-US'):
            r = self.call('/search/movie', query=title, language=lang) or {}
            for x in r.get('results', []):
                fy = int((x.get('release_date') or '0')[:4] or 0)
                if not (y - 3 <= fy <= y): continue
                ok = norm(title) in (norm(x.get('title')), norm(x.get('original_title')))
                score = (ok, x.get('vote_count', 0))
                if ok and (best is None or score > best[0]): best = (score, x['id'])
            if best: break
        return best and best[1]


def top_rated(t):
    """Le film le mieux noté de chaque année, par genre, parmi les films assez vus pour que la note compte."""
    d = json.load(open(FILMS))
    G, est = d['genres'], set(d['est'])
    docu = 1 << G.index('Documentary')
    last = time.gmtime().tm_year - 1  # l'année en cours n'est pas finie
    out = []
    for key, gname, gid, floor in TOPS:
        bit = 1 << G.index(gname)
        for fy in range(FIRST - 1, last + 1):
            # Le premier doit dépasser la note minimale ; les dix suivants sont montrés quelle que soit leur note
            c = [i for i in range(len(d['tmdb'])) if d['year'][i] == fy and d['genre'][i] & bit and not d['genre'][i] & docu
                 and d['runtime'][i] >= 60 and d['votes'][i] >= (2000 if i in est else 500)]
            r = 0
            for i in sorted(c, key=lambda i: -d['note'][i]):
                if r == 0 and d['note'][i] < floor: break
                x = t.call(f"/movie/{d['tmdb'][i]}", language='fr-FR')
                # Le genre doit aussi être celui de TMDB : MovieLens classe « thriller » des films comme Spotlight
                if not x or gid not in [g['id'] for g in x.get('genres', [])]: continue
                e = {'y': fy + 1, 'a': key, 'c': 'top', 'id': x['id'], 't': x.get('title') or d['title'][i],
                     'fy': fy, 'p': x.get('poster_path') or ''}
                if r: e['r'] = r
                out.append(e)
                r += 1
                if r > NEXT: break
        print(f'{key:8} {sum(e["a"] == key and "r" not in e for e in out):3} années')
    return out


def main():
    key = os.environ.get('VITE_TMDB_KEY')
    if not key: sys.exit('VITE_TMDB_KEY manquante (set -a; . ./.env.local; set +a)')
    cache = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--cache=')), None)
    net = Net(cache)
    t = Tmdb(net, key)
    rows = []
    for a, c, page, sec in PAGES:
        w = wiki(net, {'action': 'parse', 'page': page, 'prop': 'wikitext', 'redirects': 1})['parse']['wikitext']
        ws = [x for x in winners(w, sec) if x[0] >= FIRST]
        print(f'{a:6} {c:9} {sum(x[3] == 0 for x in ws):3} lauréats et {sum(x[3] > 0 for x in ws):4} nommés depuis {FIRST}')
        rows += [(a, c, *x) for x in ws]
    # Lien Wikidata pour les lauréats ; les nommés, bien plus nombreux, sont cherchés sur TMDB par titre et année
    # (Wikimedia n'accepte que quelques requêtes par minute)
    linked = wikidata_tmdb(net, [r[3] for r in rows if r[3] and r[5] == 0])
    out, missing = [], []
    for a, c, y, target, title, r in rows:
        i = linked.get(target) if target else None
        d = t.call(f'/movie/{i}', language='fr-FR') if i else None
        if not d or not d.get('id'):
            i = t.search(title, y)
            d = t.call(f'/movie/{i}', language='fr-FR') if i else None
        if not d or not d.get('id'):
            missing.append((a, c, y, title, r)); continue
        fy = int((d.get('release_date') or '0')[:4] or 0) or None
        if fy and not (y - 4 <= fy <= y):
            print('  année suspecte', a, c, y, title, '->', d['id'], d.get('title'), fy)
            if r: continue  # un nommé mal identifié est simplement omis
        va, vc = d.get('vote_average') or 0, d.get('vote_count') or 0
        out.append({'y': y, 'a': a, 'c': c, 'id': d['id'], 't': d.get('title') or d.get('original_title') or title,
                    'fy': fy, 'p': d.get('poster_path') or '', 'r': r, 's': (va * vc + 6.5 * 300) / (vc + 300)})
    # Les nommés, du mieux noté (note TMDB pondérée par le nombre de votes) au moins bien noté
    groups = {}
    for e in out: groups.setdefault((e['y'], e['a'], e['c']), []).append(e)
    out = []
    for g in groups.values():
        win = {e['id'] for e in g if e['r'] == 0}
        out += [{k: v for k, v in e.items() if k not in ('r', 's')} for e in g if e['r'] == 0]
        noms = sorted((e for e in g if e['r'] and e['id'] not in win), key=lambda e: -e['s'])[:NEXT]
        out += [{**{k: v for k, v in e.items() if k not in ('r', 's')}, 'r': k + 1} for k, e in enumerate(noms)]
    out += top_rated(t)
    seen, uniq = set(), []
    for e in sorted(out, key=lambda e: (-e['y'], e['a'], e['c'], e.get('r', 0), e['id'])):
        k = (e['y'], e['a'], e['c'], e['id'])
        if k not in seen: seen.add(k); uniq.append(e)
    for a, c, y, i in ANCHORS:
        ok = any(e['a'] == a and e['c'] == c and e['y'] == y and e['id'] == i and 'r' not in e for e in uniq)
        print('repère', a, c, y, i, 'OK' if ok else 'ABSENT')
    for m in missing:
        if not m[-1]: print('lauréat non trouvé sur TMDB :', *m)
    print(sum(1 for m in missing if m[-1]), 'nommés non trouvés sur TMDB (omis)')
    json.dump({'source': 'Wikipédia (palmarès), carte des goûts Popcorn (mieux notés) et TMDB (fiches)', 'awards': uniq}, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(sum('r' not in e for e in uniq), 'lauréats et', sum('r' in e for e in uniq), 'suivants ->', OUT)


if __name__ == '__main__':
    main()
