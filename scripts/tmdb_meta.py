# Ajoute à public/data/films.json la langue originale et la durée de chaque film, d'après TMDB.
# Usage : VITE_TMDB_KEY=… python3 scripts/tmdb_meta.py public/data/films.json cache.json
import json, os, sys, ssl, urllib.request, concurrent.futures as cf

path, cache_path = sys.argv[1], sys.argv[2]
key = os.environ['VITE_TMDB_KEY']
data = json.load(open(path))
cache = json.load(open(cache_path)) if os.path.exists(cache_path) else {}
ctx = ssl.create_default_context(cafile=os.environ.get('SSL_CERT_FILE') or None)

def get(tid):
    url = f'https://api.themoviedb.org/3/movie/{tid}?api_key={key}'
    for _ in range(4):
        try:
            with urllib.request.urlopen(url, context=ctx, timeout=20) as r:
                d = json.load(r)
                return tid, [d.get('original_language') or '', d.get('runtime') or 0]
        except urllib.error.HTTPError as e:
            if e.code == 404: return tid, ['', 0]
        except Exception:
            pass
    return tid, None

todo = [t for t in data['tmdb'] if str(t) not in cache]
with cf.ThreadPoolExecutor(16) as ex:
    for k, (tid, v) in enumerate(ex.map(get, todo)):
        if v is not None: cache[str(tid)] = v
        if k % 500 == 0: print(k, len(todo), flush=True); json.dump(cache, open(cache_path, 'w'))
json.dump(cache, open(cache_path, 'w'))
langs = sorted({cache.get(str(t), ['', 0])[0] for t in data['tmdb']})
data['langs'] = langs
data['lang'] = [langs.index(cache.get(str(t), ['', 0])[0]) for t in data['tmdb']]
data['runtime'] = [cache.get(str(t), ['', 0])[1] for t in data['tmdb']]
json.dump(data, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
print('ok', len(cache), 'langues', len(langs), 'sans durée', sum(1 for r in data['runtime'] if not r))
