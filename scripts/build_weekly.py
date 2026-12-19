#!/usr/bin/env python3
"""Sélection de la semaine -> public/data/weekly.json

Chaque semaine (du lundi au dimanche), un thème et huit films à découvrir : bien notés mais peu vus,
choisis dans la carte des goûts (public/data/films.json). Un film n'est jamais proposé deux fois.
Les thèmes tournent dans un ordre fixe ; un thème revient l'année suivante avec d'autres films, ou est
sauté s'il n'en reste plus assez. La semaine de Noël et celle d'Halloween ont leur thème.

Usage :
  set -a; . ./.env.local; set +a        # VITE_TMDB_KEY (titres français et affiches)
  python3 -I scripts/build_weekly.py [--weeks=104] [--cache=fichier.json] [--dry]

--dry n'appelle pas TMDB et affiche, pour chaque thème, le nombre de films possibles.
"""
import datetime, json, re, math, os, random, sys, time, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILMS = os.path.join(ROOT, 'public', 'data', 'films.json')
OUT = os.path.join(ROOT, 'public', 'data', 'weekly.json')
START = datetime.date(2026, 12, 14)  # premier lundi
PER_WEEK = 8

# Découvrir : bien noté, mais hors des films que tout le monde a vus
NOTE_MIN = 7.2
ML_VOTES = (300, 12000)     # nombre de notes MovieLens
TMDB_VOTES = (300, 3000)    # films ajoutés d'après TMDB : nombre de votes TMDB
TMDB_POPULAR = 4000         # au-delà de ce nombre de votes TMDB, le film est trop connu (MovieLens sous-compte les films récents)
OLD = (1970, 3)             # au plus 3 films d'avant 1970 par semaine, sauf thème d'époque
LAST_YEAR = datetime.date.today().year - 1  # les films de l'année en cours ont une note encore peu sûre
NOLABEL = {16, 32, 37, 52, 98, 99, 100, 101, 102}  # pas des raisons de regarder un film
MOOD = set(range(38)) | {56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 78, 79, 97}

# (clé, titre, accroche, filtre). Filtre : g = un de ces genres MovieLens, ng = aucun de ces genres,
# lang = langue originale, y = années, tags = {trait: pertinence minimale (0 à 15)}, tany = au moins un de
# ces traits, rt = durée maximale, note = note minimale propre au thème.
THEMES = [
    ('coree', 'Le cinéma coréen', 'Polars à couper le souffle, drames féroces, humour grinçant : la Corée du Sud à son meilleur.', {'lang': ['ko']}),
    ('japon', 'Le Japon en prises de vue réelles', 'Loin de l’animation : des drames, des polars et des chefs-d’œuvre méconnus du cinéma japonais.', {'lang': ['ja'], 'ng': ['Animation']}),
    ('anime', 'L’animation japonaise', 'Au-delà de Ghibli : des films d’animation japonais qui méritent le détour.', {'lang': ['ja'], 'g': ['Animation']}),
    ('italie', 'Le cinéma italien', 'Comédies à l’italienne, drames et polars de la péninsule.', {'lang': ['it']}),
    ('hispano', 'Espagne et Amérique latine', 'Le meilleur du cinéma en espagnol et en portugais.', {'lang': ['es', 'pt']}),
    ('nord', 'Le froid du Nord', 'Suède, Danemark, Norvège, Finlande, Islande : un cinéma sec, drôle et souvent glaçant.', {'lang': ['sv', 'da', 'no', 'fi', 'is']}),
    ('europe', 'L’Europe de l’Est et l’Allemagne', 'Des films allemands, russes, polonais ou tchèques à rattraper.', {'lang': ['de', 'ru', 'pl', 'cs', 'hu', 'sr', 'ro', 'sk', 'uk', 'bs', 'sh', 'mk']}),
    ('chine', 'Hong Kong et la Chine', 'Polars de Hong Kong, arts martiaux et grandes fresques chinoises.', {'lang': ['cn', 'zh']}),
    ('monde', 'Tour du monde', 'Iran, Inde, Turquie, Israël, Thaïlande… des films venus d’ailleurs.', {'lang': ['ar', 'fa', 'hi', 'bn', 'te', 'tr', 'he', 'th', 'vi', 'id', 'el', 'hy', 'ku', 'mn', 'tn', 'bo']}),
    ('frpolar', 'Polars à la française', 'Flics, truands et nuits blanches : le polar français.', {'lang': ['fr'], 'g': ['Crime', 'Thriller']}),
    ('frcomedie', 'Comédies françaises', 'Des comédies françaises drôles pour de bon, moins vues qu’elles ne le méritent.', {'lang': ['fr'], 'g': ['Comedy'], 'ng': ['Children']}),
    ('frdrame', 'Drames français', 'Des drames français justes et forts.', {'lang': ['fr'], 'g': ['Drama'], 'ng': ['Comedy', 'Crime', 'Thriller']}),
    ('british', 'So British', 'Humour pince-sans-rire, polars anglais et drames d’outre-Manche.', {'tags': {101: 10}}),
    ('sfpensive', 'Science-fiction qui fait réfléchir', 'Moins d’explosions, plus d’idées : de la SF qui reste en tête.', {'g': ['Sci-Fi'], 'tany': {8: 10, 23: 10, 7: 9}}),
    ('westerncrep', 'Westerns crépusculaires', 'Des westerns âpres et mélancoliques, loin des cow-boys triomphants.', {'g': ['Western'], 'note': 7.0}),
    ('neonoir', 'Néo-noir', 'Ombres, fatalité et personnages troubles.', {'tags': {40: 10}}),
    ('huisclos', 'Huis clos', 'Un lieu, quelques personnages, et une tension qui monte.', {'tags': {63: 10}}),
    ('twist', 'Le twist final', 'Des films qui vous retournent à la fin. On ne vous dit rien de plus.', {'tags': {6: 11}}),
    ('cassetete', 'Casse-tête', 'Des films à démêler, qui demandent toute votre attention.', {'tags': {24: 10}}),
    ('road', 'Road movies', 'Prendre la route, et voir ce qui arrive.', {'tags': {38: 10}}),
    ('braquage', 'Braquages', 'Des plans parfaits qui ne se passent jamais comme prévu.', {'tags': {39: 10}}),
    ('espions', 'Espions', 'Agents doubles, secrets d’État et paranoïa.', {'tags': {73: 10}}),
    ('humournoir', 'Humour noir', 'Des comédies qui rient de ce qui ne devrait pas faire rire.', {'g': ['Comedy'], 'tags': {28: 10}}),
    ('feelgood', 'Pour se faire du bien', 'Des films qui réchauffent, sans être niais.', {'tany': {4: 11, 13: 11}, 'ng': ['Horror']}),
    ('apprentissage', 'Grandir', 'Récits d’apprentissage : l’adolescence, les premières fois, les premiers chagrins.', {'tags': {41: 10}}),
    ('proces', 'Au tribunal', 'Films de procès : la vérité se joue à la barre.', {'tags': {88: 9}}),
    ('vrai', 'Histoires vraies', 'Des histoires qu’on croirait inventées, et qui ne le sont pas.', {'tags': {46: 11}}),
    ('temps', 'Voyages dans le temps', 'Boucles, paradoxes et allers-retours.', {'tags': {44: 10}}),
    ('dystopie', 'Dystopies', 'Des futurs dont on ne veut pas.', {'tags': {42: 10}}),
    ('survie', 'Survivre', 'Seul contre la nature, ou contre les autres.', {'tags': {89: 10}}),
    ('horreur', 'Frissons d’ambiance', 'De l’horreur qui installe la peur plutôt que de la jeter au visage.', {'g': ['Horror'], 'tany': {3: 10, 64: 10}}),
    ('fantomes', 'Fantômes et surnaturel', 'Maisons hantées, esprits et phénomènes inexpliqués.', {'tany': {95: 12, 96: 12}}),
    ('musical', 'Ça chante', 'Comédies musicales et films où la musique est le cœur du récit.', {'tany': {50: 10, 82: 11}}),
    ('guerre', 'Au cœur de la guerre', 'Des films de guerre qui marquent.', {'g': ['War']}),
    ('martiaux', 'Arts martiaux', 'Des combats chorégraphiés comme des ballets.', {'tags': {74: 10}}),
    ('mafia', 'La mafia', 'Familles, loyautés et trahisons.', {'tags': {86: 10}}),
    ('prison', 'Derrière les barreaux', 'Films de prison et d’évasion.', {'tags': {87: 10}}),
    ('sport', 'Esprit sportif', 'Le sport comme on l’aime au cinéma : pour ce qu’il raconte des gens.', {'tags': {83: 10}}),
    ('beau', 'Pour les yeux', 'Des films visuellement superbes, à voir sur le plus grand écran possible.', {'tags': {66: 12}}),
    ('dialogues', 'Dialogues ciselés', 'Des films où chaque réplique fait mouche.', {'tags': {97: 11}}),
    ('melancolie', 'Douce mélancolie', 'Des films doux-amers, qui laissent une trace.', {'tany': {56: 13, 57: 13}}),
    ('reve', 'Entre rêve et réalité', 'Films oniriques et surréalistes.', {'tany': {78: 11, 17: 11}}),
    ('satire', 'Satires', 'Des films qui se moquent du pouvoir, de l’argent et de nous.', {'tags': {15: 11}}),
    ('romcom', 'Comédies romantiques', 'Des histoires d’amour drôles et pas mièvres.', {'g': ['Comedy'], 'tags': {5: 10}}),
    ('parano', 'Paranoïa', 'Complots, surveillance et doute permanent.', {'tags': {80: 10}}),
    ('psy', 'Thrillers psychologiques', 'Des esprits qui vacillent, et le spectateur avec eux.', {'g': ['Thriller'], 'tags': {79: 11}}),
    ('aventure', 'Grande aventure', 'Partir loin, avec du souffle.', {'tags': {76: 10}, 'g': ['Adventure']}),
    ('famille', 'À voir en famille', 'Des films pour tous les âges, qui plaisent aussi aux grands.', {'g': ['Children'], 'ng': ['Horror']}),
    ('docu', 'Documentaires', 'Le réel, plus fort que la fiction.', {'g': ['Documentary']}),
    ('court', 'Moins d’1 h 30', 'Des films courts et efficaces, pour un soir de semaine.', {'rt': 90}),
    ('noir', 'Films noirs', 'Le film noir des origines : détectives, femmes fatales et pluie sur la ville.', {'g': ['Film-Noir']}),
    ('y60', 'Pépites des années 60', 'Des films des années 60 à (re)découvrir.', {'y': (1960, 1969)}),
    ('y70', 'Pépites des années 70', 'Le cinéma des années 70, libre et audacieux.', {'y': (1970, 1979)}),
    ('y80', 'Pépites des années 80', 'Des années 80 moins connues qu’on ne croit.', {'y': (1980, 1989)}),
    ('y90', 'Pépites des années 90', 'Des années 90 à rattraper.', {'y': (1990, 1999)}),
    ('y00', 'Pépites des années 2000', 'Des films des années 2000 passés sous les radars.', {'y': (2000, 2009)}),
    ('recents', 'Récents et passés inaperçus', 'Des films de ces dernières années qui méritent mieux que leur succès.', {'y': (2021, 2100)}),
]
# Semaines spéciales : (mois, jour) contenu dans la semaine -> thème
SPECIAL = {
    (12, 25): ('noel', 'Films de Noël', 'Pour les soirées de fêtes : des films de Noël qui ne sont pas que sucrés.', {'tags': {85: 9}, 'note': 6.6}),
    (10, 31): ('halloween', 'Pour Halloween', 'Des films qui font vraiment peur.', {'g': ['Horror'], 'tags': {26: 10}}),
}


def load():
    d = json.load(open(FILMS))
    T = len(d['tags'])
    raw = __import__('base64').b64decode(d['tag'])
    half = (T + 1) // 2
    tag = lambda i, t: (raw[i * half + t // 2] & 15) if t & 1 else (raw[i * half + t // 2] >> 4)
    return d, tag


def candidates(d, tag, flt, used):
    G = d['genres']
    est, guessed = set(d['est']), set(d['nog'])
    bits = lambda names: sum(1 << G.index(x) for x in names)
    gb, ngb = bits(flt.get('g', [])), bits(flt.get('ng', []))
    docu = 0 if 'Documentary' in flt.get('g', []) else 1 << G.index('Documentary')
    langs = {d['langs'].index(x) for x in flt.get('lang', []) if x in d['langs']}
    y0, y1 = flt.get('y', (0, 9999))
    out = []
    for i in range(len(d['tmdb'])):
        if d['tmdb'][i] in used: continue
        g = d['genre'][i]
        if gb and not g & gb or g & ngb or g & docu: continue
        if langs and d['lang'][i] not in langs: continue
        if not y0 <= d['year'][i] <= min(y1, LAST_YEAR): continue
        rt = d['runtime'][i]
        if rt and (rt < 60 or rt > flt.get('rt', 999)) or ('rt' in flt and not rt): continue
        if d['note'][i] < flt.get('note', NOTE_MIN): continue
        lo, hi = TMDB_VOTES if i in est else ML_VOTES
        if not lo <= d['votes'][i] <= hi: continue
        # Les traits estimés (films absents du Tag Genome) ne servent pas à choisir un thème
        need = list(flt.get('tags', {}).items()) + list(flt.get('tany', {}).items())
        if need and i in guessed and any(t not in MOOD for t, _ in need): continue
        if any(tag(i, t) < v for t, v in flt.get('tags', {}).items()): continue
        if flt.get('tany') and not any(tag(i, t) >= v for t, v in flt['tany'].items()): continue
        out.append(i)
    # Les mieux notés d'abord, avec un léger avantage aux moins vus
    return sorted(out, key=lambda i: -(d['note'][i] - .15 * math.log10(max(d['votes'][i], 1))))


def why(d, tag, i):
    """Trois traits marquants du film, pour dire en un coup d'œil pourquoi il est là."""
    guessed = i in set(d['nog'])
    ts = [t for t in range(len(d['tags'])) if t not in NOLABEL and (not guessed or t in MOOD) and tag(i, t) >= 9]
    return ' · '.join(d['tags'][t] for t in sorted(ts, key=lambda t: -tag(i, t))[:3])


class Tmdb:
    def __init__(self, key, cache):
        self.key, self.path = key, cache
        self.c = json.load(open(cache)) if cache and os.path.exists(cache) else {}

    def movie(self, i):
        k = str(i)
        if k not in self.c or (self.c[k] and 'vc' not in self.c[k]):
            url = f'https://api.themoviedb.org/3/movie/{i}?' + urllib.parse.urlencode({'language': 'fr-FR', 'api_key': self.key})
            for n in range(4):
                try:
                    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'popcorn-weekly/1.0'}), timeout=30) as r:
                        x = json.load(r)
                    self.c[k] = {'t': x.get('title') or x.get('original_title'), 'p': x.get('poster_path') or '', 'vc': x.get('vote_count') or 0,
                                 'y': int((x.get('release_date') or '0')[:4] or 0), 'g': [g['name'] for g in x.get('genres', [])]}
                    break
                except urllib.error.HTTPError as e:
                    if e.code == 404: self.c[k] = None; break
                    if n == 3: raise
                    time.sleep(2 * (n + 1))
        return self.c[k]

    def save(self):
        if self.path: json.dump(self.c, open(self.path, 'w'))


def main():
    weeks = int(next((a.split('=')[1] for a in sys.argv if a.startswith('--weeks=')), 104))
    cache = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--cache=')), None)
    dry = '--dry' in sys.argv
    d, tag = load()
    if dry:
        for k, t, _, f in THEMES + list(SPECIAL.values()):
            print(f'{len(candidates(d, tag, f, set())):4}  {k:14} {t}')
        return
    key = os.environ.get('VITE_TMDB_KEY')
    if not key: sys.exit('VITE_TMDB_KEY manquante (set -a; . ./.env.local; set +a)')
    tm = Tmdb(key, cache)
    order = THEMES[:]
    random.Random(2026).shuffle(order)
    used, out, pos = set(), [], 0
    try:
        for w in range(weeks):
            mon = START + datetime.timedelta(weeks=w)
            days = {((mon + datetime.timedelta(days=k)).month, (mon + datetime.timedelta(days=k)).day) for k in range(7)}
            special = [SPECIAL[x] for x in SPECIAL if x in days]
            tries = special + [order[(pos + k) % len(order)] for k in range(len(order))]
            for n, (k, title, blurb, flt) in enumerate(tries):
                films, prefixes, old = [], set(), 0
                period = flt.get('y', (0, 9999))[1] < OLD[0] or 'Film-Noir' in flt.get('g', [])
                for i in candidates(d, tag, flt, used):
                    # Pas deux films d'une même saga (« Le Frère » et « Le Frère 2 »)
                    pre = re.sub(r'\s*(\d+|ii|iii|iv)$', '', d['title'][i].split(':')[0].split(' (')[0].lower())[:14]
                    if pre in prefixes: continue
                    if d['year'][i] < OLD[0] and not period and old >= OLD[1]: continue
                    x = tm.movie(d['tmdb'][i])
                    if not x or not x['p'] or x['vc'] > TMDB_POPULAR: continue
                    old += d['year'][i] < OLD[0]
                    films.append({'id': d['tmdb'][i], 't': x['t'], 'fy': x['y'] or d['year'][i], 'p': x['p'],
                                  'w': why(d, tag, i) or ' · '.join(x['g'][:2])})
                    prefixes.add(pre)
                    if len(films) == PER_WEEK: break
                if len(films) == PER_WEEK:
                    if n >= len(special): pos = (pos + n - len(special) + 1) % len(order)
                    used |= {f['id'] for f in films}
                    out.append({'k': k, 't': title, 'b': blurb, 'f': films})
                    break
            else:
                sys.exit(f'plus assez de films pour la semaine du {mon}')
            print(mon, k, '|', ' ; '.join(f"{f['t']} ({f['fy']})" for f in films))
    finally:
        tm.save()
    json.dump({'start': START.isoformat(), 'weeks': out}, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'semaines ->', OUT)


if __name__ == '__main__':
    main()
