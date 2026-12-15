# Télécharge depuis TMDB ce qu'il faut pour placer de nouveaux films sur la carte des goûts :
# films récents et films français absents de MovieLens, et les mêmes informations pour les films déjà placés.
# Usage : VITE_TMDB_KEY=… python3 scripts/tmdb_fetch.py public/data/films.json cache.jsonl
import json, os, sys, ssl, datetime, urllib.request, urllib.parse, concurrent.futures as cf

path, cache_path = sys.argv[1], sys.argv[2]
key = os.environ['VITE_TMDB_KEY']
ctx = ssl.create_default_context(cafile=os.environ.get('SSL_CERT_FILE') or None)
TODAY = datetime.date.today().isoformat()

def api(p, **q):
    q['api_key'] = key
    url = f'https://api.themoviedb.org/3{p}?{urllib.parse.urlencode(q)}'
    for _ in range(5):
        try:
            with urllib.request.urlopen(url, context=ctx, timeout=25) as r: return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception: pass
    return None

def discover(**q):
    ids, page = [], 1
    while page <= 500:
        r = api('/discover/movie', include_adult='false', include_video='false', page=page, **q)
        if not r or not r.get('results'): break
        ids += [x['id'] for x in r['results'] if 10770 not in x.get('genre_ids', [])]
        if page >= r.get('total_pages', 0): break
        page += 1
    return ids

data = json.load(open(path))
known = set(data['tmdb'])
cand = set()
# Films récents (depuis 2023, la fin de MovieLens) assez vus pour qu'on les connaisse
cand |= set(discover(**{'primary_release_date.gte': '2023-01-01', 'primary_release_date.lte': TODAY, 'vote_count.gte': 150, 'sort_by': 'vote_count.desc', 'with_runtime.gte': 60}))
# Films français de toutes les époques
cand |= set(discover(**{'with_original_language': 'fr', 'primary_release_date.lte': TODAY, 'vote_count.gte': 120, 'sort_by': 'vote_count.desc', 'with_runtime.gte': 60}))
cand -= known
print('candidats', len(cand), flush=True)

cache = {}
if os.path.exists(cache_path):
    for line in open(cache_path):
        d = json.loads(line); cache[d['id']] = d

def slim(tid):
    d = api(f'/movie/{tid}', language='fr-FR', append_to_response='keywords,credits,recommendations,similar')
    if not d: return {'id': tid, 'gone': True}
    crew = d.get('credits', {}).get('crew', [])
    return {
        'id': tid, 'title': d.get('title') or d.get('original_title'), 'otitle': d.get('original_title'),
        'date': d.get('release_date') or '', 'lang': d.get('original_language') or '', 'runtime': d.get('runtime') or 0,
        'va': d.get('vote_average') or 0, 'vc': d.get('vote_count') or 0, 'pop': d.get('popularity') or 0,
        'genres': [g['id'] for g in d.get('genres', [])], 'kw': [k['id'] for k in d.get('keywords', {}).get('keywords', [])],
        'dir': [c['id'] for c in crew if c.get('job') == 'Director'], 'wri': [c['id'] for c in crew if c.get('job') in ('Screenplay', 'Writer')][:3],
        'cast': [c['id'] for c in d.get('credits', {}).get('cast', [])[:6]], 'comp': [c['id'] for c in d.get('production_companies', [])][:4],
        'countries': [c['iso_3166_1'] for c in d.get('production_countries', [])],
        'rec': [x['id'] for x in d.get('recommendations', {}).get('results', [])], 'sim': [x['id'] for x in d.get('similar', {}).get('results', [])],
        'adult': d.get('adult', False), 'status': d.get('status'),
    }

todo = [t for t in list(known) + sorted(cand) if t not in cache]
print('à télécharger', len(todo), flush=True)
with open(cache_path, 'a') as out, cf.ThreadPoolExecutor(16) as ex:
    for k, d in enumerate(ex.map(slim, todo)):
        out.write(json.dumps(d, ensure_ascii=False) + '\n')
        if k % 1000 == 0: print(k, flush=True); out.flush()
json.dump(sorted(cand), open(cache_path + '.cand.json', 'w'))
print('ok')
