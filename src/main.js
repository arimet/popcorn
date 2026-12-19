import * as E from './engine.js';

const TMDB = 'https://api.themoviedb.org/3', IMG = 'https://image.tmdb.org/t/p/';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nice = s => String(s ?? '').replace(/'/g, '’').replace(/ ([?!:;])/g, ' $1');
const dur = r => `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, '0')}`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const TODAY = isoDate(now), RECENT = isoDate(new Date(now.getFullYear() - 3, now.getMonth(), now.getDate()));

// Ce qui reste dans ce navigateur : clé, réglages, films déjà vus
const KEY = 'popcorn';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(`${KEY}:${k}`)) ?? d } catch { return d } };
const save = (k, v) => { try { localStorage.setItem(`${KEY}:${k}`, JSON.stringify(v)) } catch {} };
const seen = new Set(load('vus', []).filter(Number.isInteger));
const saveSeen = () => save('vus', [...seen]);
const prefs = Object.assign({ night: 'good', start: 'surprise', liked: null, styles: [], time: 0, kids: false, era: 0, french: false }, load('prefs', {}));
const savePrefs = () => save('prefs', prefs);
// Clé fournie au build (VITE_TMDB_KEY), sinon celle saisie dans ce navigateur
const ENV_KEY = String(import.meta.env.VITE_TMDB_KEY || '').trim();
let apiKey = load('cle', '') || ENV_KEY;

// TMDB : jeton de lecture (eyJ…) en en-tête, ou clé d'API courte en paramètre
class KeyError extends Error {}
class NoFilm extends Error {}
async function api(path, params = {}, key = apiKey) {
  const u = new URL(TMDB + path);
  const bearer = key.startsWith('eyJ');
  const p = { language: 'fr-FR', ...params };
  if (!bearer) p.api_key = key;
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  const res = await fetch(u, { headers: bearer ? { Authorization: `Bearer ${key}`, accept: 'application/json' } : { accept: 'application/json' } });
  if (res.status === 401) throw new KeyError('cle');
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  return res.json();
}

// Genres TMDB, et leur poids dans les six envies : rire, frisson, action, émotion, réflexion, évasion
const GN = { 28: 'Action', 12: 'Aventure', 16: 'Animation', 35: 'Comédie', 80: 'Crime', 99: 'Documentaire', 18: 'Drame', 10751: 'Familial', 14: 'Fantastique', 36: 'Histoire', 27: 'Horreur', 10402: 'Musique', 9648: 'Mystère', 10749: 'Romance', 878: 'Science-Fiction', 10770: 'Téléfilm', 53: 'Thriller', 10752: 'Guerre', 37: 'Western' };
const GAX = { 35: [1, 0, 0, 0, 0, 0], 27: [0, 1, 0, 0, 0, 0], 53: [0, .8, .3, 0, 0, 0], 9648: [0, .6, 0, 0, .4, 0], 80: [0, .4, .2, 0, .3, 0], 28: [0, 0, 1, 0, 0, 0], 12: [0, 0, .6, 0, 0, .7], 10752: [0, .2, .6, .3, .4, 0], 37: [0, 0, .5, 0, .2, .2], 18: [0, 0, 0, .7, .5, 0], 10749: [0, 0, 0, 1, 0, 0], 10402: [.2, 0, 0, .5, 0, .2], 10751: [.3, 0, 0, .3, 0, .2], 99: [0, 0, 0, 0, 1, 0], 36: [0, 0, 0, .3, .7, 0], 878: [0, 0, 0, 0, .3, .9], 14: [0, 0, 0, 0, 0, 1], 16: [.3, 0, 0, 0, 0, .5] };
const AX = ['Rire', 'Frisson', 'Action', 'Émotion', 'Réflexion', 'Évasion'];
const STYLES = [
  { k: 'comedie', l: 'Comédie', g: [35] }, { k: 'action', l: 'Action', g: [28] }, { k: 'aventure', l: 'Aventure', g: [12] },
  { k: 'animation', l: 'Animation', g: [16] }, { k: 'policier', l: 'Policier', g: [80] }, { k: 'thriller', l: 'Thriller', g: [53] },
  { k: 'horreur', l: 'Horreur', g: [27] }, { k: 'sf', l: 'Science-fiction', g: [878] }, { k: 'fantastique', l: 'Fantastique', g: [14] },
  { k: 'romance', l: 'Romance', g: [10749] }, { k: 'drame', l: 'Drame', g: [18] }, { k: 'histoire', l: 'Guerre et histoire', g: [10752, 36] },
  { k: 'musical', l: 'Musical', g: [10402] }, { k: 'western', l: 'Western', g: [37] }, { k: 'docu', l: 'Documentaire', g: [99] },
  { k: 'classique', l: 'Classique (avant 1990)', before: '1989-12-31' }
];


// Genres MovieLens (dans l'ordre du fichier de données) et leur équivalent TMDB
const ML_TMDB = [28, 12, 16, 10751, 35, 80, 99, 18, 14, 80, 27, 10402, 9648, 10749, 878, 53, 10752, 37];
const axes = g => { const ax = [0, 0, 0, 0, 0, 0]; for (const id of g) (GAX[id] || []).forEach((v, k) => { ax[k] += v }); return ax.map(v => Math.min(1, v)) };
// Un film de la carte : titre, année et genres d'après MovieLens, en attendant les détails TMDB
const FILMS = new Map();
function F(i) {
  if (!FILMS.has(i)) {
    const g = [...new Set(ML_TMDB.filter((_, b) => (DATA.genre[i] >> b) & 1))];
    FILMS.set(i, { i, id: DATA.tmdb[i], t: DATA.title[i], y: DATA.year[i], p: '', poster: '', g, va: 0, vc: DATA.votes[i], x: axes(g) });
  }
  return FILMS.get(i);
}

// Détails TMDB en français : titre, résumé, affiche, durée, réalisation, genres, classification
const det = new Map();
function details(id) {
  if (!det.has(id)) {
    const pr = api(`/movie/${id}`, { append_to_response: 'credits,release_dates' }).then(async d => {
      const certs = {};
      for (const c of d.release_dates?.results || []) { const v = (c.release_dates || []).map(x => x.certification).find(Boolean); if (v) certs[c.iso_3166_1] = v }
      let p = d.overview || '';
      if (!p) p = (await api(`/movie/${id}`, { language: 'en-US' }).catch(() => ({}))).overview || '';
      const g = (d.genres || []).map(x => x.id);
      return {
        t: d.title || d.original_title, p, poster: d.poster_path || '', y: +(d.release_date || '').slice(0, 4) || undefined, va: d.vote_average || 0, vc: d.vote_count || 0, r: d.runtime || 0,
        d: (d.credits?.crew || []).filter(c => c.job === 'Director').slice(0, 2).map(c => c.name).join(' et '), gn: (d.genres || []).map(x => x.name), g, x: axes(g), certs, tv: g.includes(10770)
      };
    });
    pr.catch(() => det.delete(id));
    det.set(id, pr);
  }
  return det.get(id);
}
const enrich = async f => { if (!f.gn) { const d = await details(f.id); for (const [k, v] of Object.entries(d)) if (v !== undefined) f[k] = v } return f };
// Avec des enfants : animation et films familiaux, ou aventure, comédie, fantastique, SF tous publics.
// Jamais d'horreur, de polar, de thriller ni de guerre (certaines vieilles classifications sont trop larges).
const NOKIDS = [27, 80, 53, 10752], FAMILY = [16, 10751], LIGHT = [12, 14, 35, 878];
const kidsGenres = f => !f.g.some(x => NOKIDS.includes(x)) && f.g.some(x => FAMILY.includes(x) || LIGHT.includes(x));
const kidsOK = f => {
  if (!kidsGenres(f)) return false;
  const us = f.certs?.US, fr = f.certs?.FR;
  if (us) return us === 'G' || (us === 'PG' && !f.g.includes(18)) || (us === 'PG' && f.g.some(x => FAMILY.includes(x)));
  if (f.g.some(x => FAMILY.includes(x))) return !fr || fr === 'U' || fr === 'TP';
  return false;
};
const valid = (g, f, probe) => (probe || !g.time || !f.r || f.r <= g.time) && (!g.kids || kidsOK(f));
const preload = f => new Promise(res => {
  if (!f.poster) return res();
  const im = new Image();
  im.onload = im.onerror = res;
  im.src = `${IMG}w500${f.poster}`;
  setTimeout(res, 2500);
});

// Affiches dessinées : couleur et motif selon l'envie dominante
const PAL = [
  [['#ffd23f', '#ff6b35', '#2b1600'], ['#ffe9a8', '#f25f5c', '#2b1600']],
  [['#140b0c', '#c1121f', '#f4ece1'], ['#0f1418', '#9fb3c8', '#eef3f7']],
  [['#e8461e', '#1b1b1b', '#fff3e6'], ['#f2b705', '#1b1b1b', '#1b1b1b']],
  [['#f7c6c7', '#d1495b', '#3a0d14'], ['#ffd6a5', '#e76f51', '#3a1408']],
  [['#e9e4d8', '#1f6f78', '#111111'], ['#cde4dc', '#22333b', '#111111']],
  [['#1b2a6b', '#7ad7f0', '#f5f0ff'], ['#0d3b4f', '#ffb4a2', '#f2f8ff']]
];
const ACC = ['#ffb703', '#e63946', '#ff5a1f', '#ef476f', '#2a9d8f', '#4cc9f0'];
const FONT = ['bungee', 'anton', 'anton', 'serif', 'serif', 'unb'];
const CW = { anton: .5, bungee: .8, serif: .52, unb: .74 };
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0 };
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 };

function motif(dom, P, acc, r) {
  const [bg, sh, ink] = P;
  const n = (a, b) => +(a + r() * (b - a)).toFixed(1);
  const pt = (cx, cy, a, l) => `${(cx + l * Math.cos(a)).toFixed(1)} ${(cy + l * Math.sin(a)).toFixed(1)}`;
  if (dom === 0) {
    const cx = n(25, 75), cy = n(30, 58), k = 9 + Math.floor(r() * 7);
    let d = '';
    for (let i = 0; i < k; i++) { const a = i / k * 2 * Math.PI; d += `M${cx} ${cy}L${pt(cx, cy, a, 160)}L${pt(cx, cy, a + Math.PI / k, 160)}Z` }
    return `<path d="${d}" fill="${sh}" opacity=".3"/><circle cx="${cx}" cy="${cy}" r="${n(13, 19)}" fill="${sh}"/><circle cx="${n(12, 88)}" cy="${n(74, 86)}" r="${n(3, 5)}" fill="${acc}"/>`;
  }
  if (dom === 1) {
    const cx = n(35, 65), cy = n(30, 46), R = n(20, 27), dx = n(10, 18) * (r() < .5 ? -1 : 1), x = n(14, 86), y = n(58, 82);
    return `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${sh}"/><circle cx="${cx + dx}" cy="${cy - 6}" r="${R}" fill="${bg}"/><path d="M${x} 0V${y}" stroke="${sh}" stroke-width="1.1"/><circle cx="${x}" cy="${y}" r="1.9" fill="${sh}"/><rect y="89" width="100" height="4" fill="${acc}"/>`;
  }
  if (dom === 2) {
    let g = '', x = -44;
    for (let i = 0; i < 7; i++) { const w = n(4, 15); g += `<rect x="${x}" y="-80" width="${w}" height="260" fill="${i === 3 ? acc : sh}"/>`; x += w + n(6, 16) }
    return `<g transform="rotate(${n(-38, -16)} 50 46)">${g}</g>`;
  }
  if (dom === 3) return `<circle cx="${n(30, 44)}" cy="${n(34, 48)}" r="${n(22, 28)}" fill="${sh}"/><circle cx="${n(56, 70)}" cy="${n(46, 60)}" r="${n(17, 23)}" fill="${acc}" opacity=".85"/>`;
  if (dom === 4) {
    const cx = n(28, 72), cy = n(30, 58);
    let g = '';
    for (let i = 1; i <= 8; i++) g += `<circle cx="${cx}" cy="${cy}" r="${i * 7}" fill="none" stroke="${sh}" stroke-width="${i % 3 ? 1 : 2.6}"/>`;
    return `${g}<circle cx="${cx}" cy="${cy}" r="3.2" fill="${acc}"/>`;
  }
  const cx = n(35, 65), cy = n(34, 54), R = n(15, 21);
  let st = '';
  for (let i = 0; i < 18; i++) st += `<circle cx="${n(2, 98)}" cy="${n(2, 90)}" r="${n(.3, .9)}" fill="${ink}"/>`;
  return `${st}<circle cx="${cx}" cy="${cy}" r="${R}" fill="${sh}"/><ellipse cx="${cx}" cy="${cy}" rx="${(R * 1.75).toFixed(1)}" ry="${(R * .42).toFixed(1)}" fill="none" stroke="${acc}" stroke-width="2.2" transform="rotate(${n(-26, -8)} ${cx} ${cy})"/>`;
}

function poster(f, size = 'w500') {
  const r = rng(hash(String(f.id)));
  const order = [0, 1, 2, 3, 4, 5].sort((a, b) => f.x[b] - f.x[a] || a - b);
  const dom = order[0], P = PAL[dom][r() < .5 ? 0 : 1], font = FONT[dom], cw = CW[font];
  const t = nice(f.t), lw = Math.max(1, ...t.split(/\s+/).map(w => w.length));
  const s = Math.min(86 / (lw * cw), Math.sqrt(38 * 86 * .7 / (Math.max(1, t.length) * cw)), 24);
  const img = f.poster ? `<img src="${IMG}${size}${esc(f.poster)}" alt="" decoding="async" loading="lazy">` : '';
  return `<div class="poster f-${font}" style="--pb:${P[0]};--pi:${P[2]}" aria-hidden="true"><svg viewBox="0 0 100 93" preserveAspectRatio="xMidYMid slice">${motif(dom, P, ACC[order[1]], r)}</svg><div class="pz"><span class="pm">${esc([f.d, f.y].filter(Boolean).join(' · '))}</span><span class="pt" style="--s:${s.toFixed(2)}">${esc(t)}</span></div>${img}</div>`;
}
const blank = () => '<div class="poster ph" aria-hidden="true"></div>';

// Réduit les titres dessinés qui débordent
function fit() {
  for (const el of app.querySelectorAll('.pt')) {
    let s = parseFloat(el.style.getPropertyValue('--s')), i = 0;
    const box = el.parentElement;
    while (i++ < 10 && (el.scrollWidth > el.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1)) { s *= .9; el.style.setProperty('--s', s.toFixed(2)) }
  }
}

// Le moteur (engine.js) : une carte des goûts apprise sur 32 millions de notes MovieLens.
// Deux films proches sur la carte plaisent aux mêmes spectateurs. Chaque duel oppose deux films de votre
// zone qui n'ont pas la même ambiance ; votre choix vous déplace sur la carte, et le pronostic est le
// film le plus proche de vous à la fin, jamais montré pendant la partie.
let DATA = null, dataP = null;
class DataError extends Error {}
function loadFilms() {
  if (!dataP) {
    dataP = fetch(`${import.meta.env.BASE_URL}data/films.json`)
      .then(r => { if (!r.ok) throw new DataError(`data ${r.status}`); return r.json() })
      .then(j => (DATA = E.loadData(j)), e => { throw e instanceof DataError ? e : new DataError(e.message) });
    dataP.catch(() => { dataP = null });
  }
  return dataP;
}
let S = null, busy = false, cd = null, view = null, keyMsg = '', progress = 0;
const hist = [];
const seenIdx = () => new Set([...seen].map(id => DATA.byTmdb.get(id)).filter(i => i !== undefined));
const okFilm = e => { if (e instanceof KeyError) throw e; return null };
// Sauvegarde d'une partie pour « Retour » (les listes de films ne changent pas en cours de partie)
const snap = g => JSON.stringify({ ...g, u: [...g.u], shown: [...g.shown], bad: [...g.bad], pool: 0, ans: 0, duelPool: 0 });
const unsnap = (s, ref) => { const o = JSON.parse(s); return Object.assign(o, { pool: ref.pool, ans: ref.ans, duelPool: ref.duelPool, u: Float32Array.from(o.u), shown: new Set(o.shown), bad: new Set(o.bad) }) };
// Films encore en course : le compteur ne remonte jamais
function updateRace(g) { g.racePrev = g.race; g.race = Math.min(g.race || Infinity, E.inRace(DATA, g, seenIdx())) }

// Prépare le prochain duel, vérifie le public et la fiche TMDB, précharge les affiches
async function setDuel(g) {
  const sn = seenIdx();
  for (let tries = 0; tries < 25; tries++) {
    const d = E.nextDuel(DATA, g, sn);
    if (!d) return false;
    const fs = d.map(F);
    await Promise.all(fs.map(f => enrich(f).catch(okFilm)));
    const bad = fs.filter(f => !f.gn || f.tv || !valid(g, f, true));
    bad.forEach(f => g.bad.add(f.i));
    if (bad.length) continue;
    await Promise.all(fs.map(preload));
    g.duel = d; d.forEach(i => g.shown.add(i));
    g.labels = [E.contrast(DATA, d[0], d[1], 2), E.contrast(DATA, d[1], d[0], 2)];
    updateRace(g);
    return true;
  }
  return false;
}
// Le pronostic : les films les plus proches de vous, vérifiés sur TMDB (durée, public)
async function finish(g) {
  const list = E.ranking(DATA, g, seenIdx(), 40), ok = [];
  for (let k = 0; k < list.length && ok.length < 8; k += 8) {
    const batch = list.slice(k, k + 8).map(F);
    await Promise.all(batch.map(f => enrich(f).catch(okFilm)));
    for (const f of batch) { if (f.gn && !f.tv && valid(g, f)) ok.push(f.i); else g.bad.add(f.i) }
  }
  // Les notes TMDB et MovieLens divergent parfois : on préfère ce que TMDB note aussi 6,5 ou plus
  let order = g.nanar ? ok : ok.filter(i => F(i).va >= 6.5);
  if (order.length < 3) order = ok;
  if (!order.length) throw new NoFilm();
  order = order.slice(0, 6);
  await preload(F(order[0]));
  Object.assign(g, { order, tried: [], cur: order[0], watched: null, screen: 'reveal', countdown: true });
  watchFor(F(g.cur));
}
async function resolve(g, i) {
  hist.push(snap({ ...g, screen: 'duel' }));
  const before = g.dna.length;
  E.choose(DATA, g, g.duel, i);
  g.fresh = g.dna.slice(before);
  if (g.round >= E.TOTAL) return finish(g);
  if (!(await setDuel(g))) return finish(g);
}

// Prépare une partie (ou une liste de suggestions) : réglages, point de départ, position de départ sur la carte
async function makeGame() {
  const nanar = prefs.night === 'nanar', st = nanar && prefs.start === 'film' ? 'surprise' : prefs.start;
  if (st === 'film' && !prefs.liked) { toast('Cherchez d’abord un film que vous avez aimé.'); app.querySelector('#q')?.focus(); return null }
  if (st === 'style' && !prefs.styles.filter(k => STYLES.some(x => x.k === k)).length) { toast('Choisissez au moins un genre.'); return null }
  await loadFilms();
  setProgress(.45);
  const opts = { nanar, kids: prefs.kids, time: prefs.time, era: prefs.era, french: prefs.french, styles: st === 'style' ? prefs.styles.filter(k => STYLES.some(x => x.k === k)) : [] };
  let near = null, note = '';
  if (st === 'film') {
    const li = DATA.byTmdb.get(prefs.liked.id);
    if (li !== undefined) opts.liked = li;
    else {
      // Film absent de la carte : on part des autres films de la même réalisation, sinon de ceux que TMDB lui associe
      const recs = async id => (await Promise.all(['recommendations', 'similar'].map(k => api(`/movie/${id}/${k}`).catch(okFilm)))).flatMap(r => r?.results || []);
      const onMap = list => [...new Set(list.map(x => DATA.byTmdb.get(x.id)).filter(i => i !== undefined))];
      const cr = await api(`/movie/${prefs.liked.id}/credits`).catch(okFilm);
      const dirs = (cr?.crew || []).filter(c => c.job === 'Director').slice(0, 2);
      const by = (await Promise.all(dirs.map(d => api(`/person/${d.id}/movie_credits`).catch(okFilm)))).flatMap(r => (r?.crew || []).filter(c => c.job === 'Director'));
      near = onMap(by);
      if (!near.length) near = onMap(await recs(prefs.liked.id)).slice(0, 6);
      if (!near.length) note = `« ${nice(prefs.liked.t)} » n’est pas sur notre carte des goûts : on part de zéro.`;
    }
  }
  const g = Object.assign(E.newGame(DATA, opts), { start: st, styles: opts.styles, kids: prefs.kids, time: prefs.time, era: prefs.era, french: prefs.french, likedInfo: st === 'film' ? { ...prefs.liked } : null, fresh: [], note });
  if (near?.length) {
    for (const i of near) for (let d = 0; d < DATA.k; d++) g.u[d] += DATA.vec[i * DATA.k + d];
    const nu = Math.hypot(...g.u) || 1;
    for (let d = 0; d < DATA.k; d++) g.u[d] *= 2.2 / nu;
  }
  if (g.ans.length < 5) { toast('Pas assez de films pour ces critères. Essayez un autre genre ou moins de filtres.'); return null }
  g.total = g.ans.length;
  return g;
}
async function launch(kind) {
  if (busy) return;
  busy = true; S = null; view = 'loading'; progress = .1; render();
  try {
    const g = await makeGame();
    if (!g) { view = null; render(); return }
    setProgress(.7);
    if (kind === 'direct') {
      g.list = E.suggest(DATA, g, seenIdx(), 90, g.likedInfo ? .35 : 1); g.items = []; g.ptr = 0; g.screen = 'list';
      await fillList(g, 12);
      if (!g.items.length) throw new NoFilm();
    } else {
      g.race = g.total; g.screen = 'duel';
      if (!(await setDuel(g))) { view = null; render(); toast('Pas assez de films pour ces critères. Essayez moins de filtres ou un autre point de départ.'); return }
      hist.length = 0;
    }
    view = null; S = g; render();
    if (g.note) toast(g.note);
  } catch (e) { view = null; render(); fail(e, () => launch(kind)) }
  finally { busy = false }
}
const start = () => launch('duels');
// Suggestions directes : on vérifie sur TMDB (fiche, durée, public) jusqu'à avoir assez de films à montrer
async function fillList(g, want) {
  while (g.items.length < want && g.ptr < g.list.length) {
    const batch = g.list.slice(g.ptr, g.ptr + 8).map(F);
    g.ptr += batch.length;
    await Promise.all(batch.map(f => enrich(f).catch(okFilm)));
    for (const f of batch) if (f.gn && !f.tv && valid(g, f) && !seen.has(f.id)) g.items.push(f.i);
  }
}
function fail(e, retry) {
  if (e instanceof KeyError) { S = null; view = 'key'; keyMsg = 'TMDB a refusé la clé. Vérifiez-la ou collez-en une autre.'; render(); return }
  if (e instanceof NoFilm) { toast('Plus aucun film à deviner pour ces critères. Rejouez avec un autre style ou sans filtre.'); return }
  console.error(e);
  if (e instanceof DataError) { toast('Impossible de charger la carte des films. Vérifiez la connexion.', retry ? 'Réessayer' : '', retry); return }
  toast('TMDB ne répond pas. Vérifiez la connexion et réessayez.', retry ? 'Réessayer' : '', retry);
}

// Écrans
const app = document.getElementById('app');
let demo = null, sugg = [], qSeq = 0, qTimer;
const fmt = n => Number(n).toLocaleString('fr-FR');
// Deux films célèbres et voisins sur la carte, mais d'ambiances différentes, pour l'affiche d'accueil
async function loadDemo() {
  try {
    await loadFilms();
    const big = [];
    for (let i = 0; i < DATA.n; i++) if (DATA.votes[i] > 15000 && DATA.note[i] >= 7.4) big.push(i);
    const a = big[Math.floor(Math.random() * big.length)];
    let b = big[0], bs = -9;
    for (let t = 0; t < 300; t++) {
      const c = big[Math.floor(Math.random() * big.length)];
      if (c === a || !E.contrast(DATA, a, c, 1).length || !E.contrast(DATA, c, a, 1).length) continue;
      // Voisins, mais pas deux épisodes d'une même saga
      const s = E.cosine(DATA, a, c);
      if (s > bs && s < .85 && DATA.title[a].slice(0, 6) !== DATA.title[c].slice(0, 6)) { bs = s; b = c }
    }
    demo = await Promise.all([F(a), F(b)].map(enrich));
    const st = app.querySelector('.stage');
    if (st) { st.innerHTML = stage(); fit() }
  } catch (e) { if (e instanceof KeyError) fail(e) }
}
const stage = () => demo ? `${poster(demo[0], 'w342')}<span class="vs">VS</span>${poster(demo[1], 'w342')}` : `${blank()}<span class="vs">VS</span>${blank()}`;

function filmPanel() {
  const l = prefs.liked;
  if (l) return `<div class="liked">${l.poster ? `<img src="${IMG}w92${esc(l.poster)}" alt="">` : '<span></span>'}<span><b>${esc(nice(l.t))}</b><small>${l.y || ''}</small></span><button type="button" class="ghost" data-act="unlike">Changer</button></div>`;
  return `<input id="q" class="field" type="search" placeholder="Titre d’un film que vous avez aimé" autocomplete="off" aria-label="Rechercher un film" aria-controls="sugg"><div id="sugg" class="sugg" aria-live="polite"></div>`;
}
function stylePanel() {
  const full = prefs.styles.length >= 2;
  return `<div class="chips">${STYLES.map(s => { const on = prefs.styles.includes(s.k); return `<button type="button" class="chipbtn" data-act="style" data-k="${s.k}" aria-pressed="${on}"${full && !on ? ' disabled' : ''}>${s.l}</button>` }).join('')}</div><p class="hint">Un ou deux genres. Avec deux, on cherche d’abord les films qui cochent les deux.</p>`;
}
const pill = (nm, v, label) => `<label class="pill"><input type="radio" name="${nm}" value="${v}"${String(prefs[nm]) === String(v) ? ' checked' : ''}><span>${label}</span></label>`;
const pillCheck = (id, label) => `<label class="pill"><input type="checkbox" id="${id}"${prefs[id] ? ' checked' : ''}><span>${label}</span></label>`;
const RESUME = { duel: 'Reprendre la partie', reveal: 'Revoir le pronostic', list: 'Revoir les suggestions', fiche: 'Revoir les suggestions' };
// Petites icônes dessinées à la main pour les tuiles de départ
const ICON = {
  film: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.9c0 5.6-7.5 10-7.5 10z"/></svg>',
  style: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="3.5"/></svg>',
  surprise: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.4" class="f"/><circle cx="15.5" cy="15.5" r="1.4" class="f"/><circle cx="12" cy="12" r="1.4" class="f"/><circle cx="15.5" cy="8.5" r="1.4" class="f"/><circle cx="8.5" cy="15.5" r="1.4" class="f"/></svg>',
  prize: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3.5h8v5a4 4 0 0 1-8 0z"/><path d="M8 5H4.5v1.5A3.5 3.5 0 0 0 8 10M16 5h3.5v1.5A3.5 3.5 0 0 1 16 10M12 12.5v4M8.5 20.5h7M9.5 16.5h5v4h-5z"/></svg>'
};
const tileStart = (v, label, sub) => `<label class="stile"><input type="radio" name="start" value="${v}"${(prefs.night === 'nanar' && prefs.start === 'film' ? 'surprise' : prefs.start) === v ? ' checked' : ''}><span>${ICON[v]}<b>${label}</b><small>${sub}</small></span></label>`;
// Résumé des filtres, affiché sur la ligne repliée
const filterSum = () => [prefs.era ? `Depuis ${prefs.era}` : 'Toutes époques', prefs.time ? `${dur(prefs.time).replace(' 00', '')} max` : 'Toute durée', prefs.french ? 'Français' : '', prefs.kids ? 'Avec des enfants' : ''].filter(Boolean).join(' · ');
function home() {
  const back = S && S.screen === 'home' && S.prev ? RESUME[S.prev] : '';
  const nanar = prefs.night === 'nanar', start = nanar && prefs.start === 'film' ? 'surprise' : prefs.start;
  const tuned = prefs.era || prefs.time || prefs.french || prefs.kids;
  return `<section class="home${nanar ? ' is-nanar' : ''}">
  <div class="hhero">
    <h1>Le film de ce soir, <span>en six duels.</span></h1>
    <p class="lede">Choisissez entre deux affiches, six fois de suite : Popcorn devine le film qu’il vous faut, et où le voir.</p>
  </div>
  <div class="launch">
  <div class="stage" aria-hidden="true">${stage()}</div>
  <form id="setup" class="setup">
    <fieldset class="mode"><legend>Ce soir, on veut…</legend><div class="switch">
      <label><input type="radio" name="night" value="good"${nanar ? '' : ' checked'}><span>Un bon film <small>noté 7/10 ou plus</small></span></label>
      <label><input type="radio" name="night" value="nanar"${nanar ? ' checked' : ''}><span>Un nanar <small>les ratés cultes</small></span></label>
    </div></fieldset>
    <fieldset class="step"><legend>On part de…</legend><div class="stiles${nanar ? ' two' : ''}">
      ${nanar ? '' : tileStart('film', 'Un film', 'qu’on a aimé')}
      ${tileStart('style', 'Un genre', nanar ? 'action, SF…' : 'comédie, polar…')}
      ${tileStart('surprise', 'Surprends-nous', 'tous les genres')}
    </div>
    <div class="panel" id="p-film"${start === 'film' ? '' : ' hidden'}>${filmPanel()}</div>
    <div class="panel" id="p-style"${start === 'style' ? '' : ' hidden'}>${stylePanel()}</div></fieldset>
    <details class="fdet"${tuned ? ' open' : ''}><summary><span class="flab0">Filtres</span><span class="fsum">${filterSum()}</span></summary><div class="filters">
      <div class="frow"><span class="flab">Époque</span><div class="pills">${pill('era', 0, 'Toutes')}${pill('era', 2010, 'Depuis 2010')}${pill('era', 2020, 'Depuis 2020')}</div></div>
      <div class="frow"><span class="flab">Durée</span><div class="pills">${pill('time', 0, 'Peu importe')}${pill('time', 120, '2 h max')}${pill('time', 105, '1 h 45 max')}</div></div>
      <div class="frow"><span class="flab">Options</span><div class="pills">${pillCheck('french', 'Films français')}${pillCheck('kids', 'Avec des enfants')}</div></div>
    </div></details>
    <div class="actions">
      <button class="go" type="submit">${nanar ? 'Que le navet commence' : 'Lancer les 6 duels'}</button>
      <button class="ghost big" type="button" data-act="direct">Suggestions directes</button>
    </div>
    ${back ? `<button class="link resume" type="button" data-act="resume">${back}</button>` : ''}
  </form>
  </div>
  <section class="disc" aria-label="À découvrir">
    <h2 class="sec">À découvrir</h2>
    <div class="dgrid">
      <div id="weekcard">${weekCard()}</div>
      <button class="dcard awcard" type="button" data-act="awards"><span class="dico">${ICON.prize}</span><span class="wtxt"><span class="kicker">Palmarès des prix</span><b>Les films primés, année par année</b><span class="dsub">Oscars, César, Gérardmer, Saturn… avec les nommés.</span><span class="wgo">Ouvrir le palmarès →</span></span></button>
    </div>
  </section>
  <section class="howto" aria-label="Comment ça marche">
    <h2 class="sec">Comment ça marche</h2>
    <ol class="how">
      <li><span><b>Six duels.</b> Deux films de votre coin de cinéma, deux ambiances : sombre ou drôle, tendu ou contemplatif.</span></li>
      <li><span><b>Des centaines de films sortent de la course</b> à chaque choix.</span></li>
      <li><span><b>Le dernier en lice</b> est notre pronostic, avec la plateforme où le voir.</span></li>
    </ol>
  </section>
</section>
<footer class="site-foot">
  <p class="note">${seen.size ? `${seen.size} film${seen.size > 1 ? 's' : ''} déjà vu${seen.size > 1 ? 's' : ''}, écarté${seen.size > 1 ? 's' : ''} · <button type="button" class="link" data-act="reset-seen">Tout remettre en jeu</button> · ` : ''}<button type="button" class="link" data-act="key">Clé TMDB</button></p>
  <p class="credit">Carte des goûts : <a href="https://grouplens.org/datasets/movielens/" target="_blank" rel="noopener noreferrer">MovieLens</a> (GroupLens, université du Minnesota), complétée d’après TMDB pour les films récents et français. Fiches et affiches : <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a>. Ce site utilise l’API TMDB sans être approuvé ni certifié par TMDB.</p>
</footer>`;
}

function keyScreen() {
  return `<section class="center keyscr">
  <h2>Il faut une clé TMDB</h2>
  <p>Popcorn va chercher les films, les affiches et les plateformes sur TMDB, une base de films gratuite. Pour l’interroger, il faut une clé : elle est gratuite et prend quelques minutes.</p>
  <ol class="steps">
    <li>Créez un compte sur <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener noreferrer">themoviedb.org</a>.</li>
    <li>Dans <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener noreferrer">Paramètres, puis API</a>, demandez une clé pour un usage personnel.</li>
    <li>Copiez le « Jeton d’accès en lecture à l’API » et collez-le ci-dessous.</li>
  </ol>
  <form id="keyform">
    <input id="key" class="field" type="password" autocomplete="off" spellcheck="false" placeholder="eyJhbGciOi…" aria-label="Clé TMDB">
    ${keyMsg ? `<p class="err" role="alert">${esc(keyMsg)}</p>` : ''}
    <div class="start"><button class="go" type="submit">Vérifier et continuer</button>${apiKey ? '<button class="ghost" type="button" data-act="nokey">Annuler</button>' : ''}</div>
  </form>
  <p class="small">La clé reste dans ce navigateur, sur cet appareil.</p>
</section>`;
}
const loading = () => `<section class="center"><h2>On prépare la séance</h2><p>${prefs.night !== 'nanar' && prefs.start === 'film' && prefs.liked ? `On cherche le voisinage ${esc(ofTitle(nice(prefs.liked.t)))} sur la carte des goûts…` : (prefs.night === 'nanar' ? 'Exhumation des ratés les plus célèbres…' : 'On déplie la carte des goûts…')}</p><div class="reel" role="progressbar" aria-label="Chargement" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(progress * 100)}"><i style="width:${Math.round(progress * 100)}%"></i></div></section>`;
function setProgress(v) {
  progress = v;
  const bar = app.querySelector('.reel');
  if (bar) { bar.firstChild.style.width = `${Math.round(v * 100)}%`; bar.setAttribute('aria-valuenow', Math.round(v * 100)) }
}

const tagList = ts => ts.map(t => esc(DATA.tagNames[t])).join(' · ');
const styleNames = g => g.styles.map(k => STYLES.find(s => s.k === k)?.l.replace(/ \(.*\)/, '').toLowerCase()).join(' et ');
function askText(g) {
  const [la, lb] = g.labels;
  const last = g.picks[g.picks.length - 1];
  let lead = '';
  if (last && last.c < 0) lead = 'Ni l’un ni l’autre : on change de coin. ';
  else if (g.round === 0 && g.start === 'style') lead = `Côté ${esc(styleNames(g))} : `;
  else if (g.round === 0 && g.likedInfo) lead = `Autour ${ofBold(nice(g.likedInfo.t))} : `;
  const q = `plutôt <b class="p0">${tagList(la)}</b> ou <b class="p1">${tagList(lb)}</b> ?`;
  const end = g.round === E.TOTAL - 1 ? ' Dernier duel avant le pronostic.' : '';
  return `${lead}${lead && !lead.endsWith('. ') ? 'ce soir' : 'Ce soir'}, ${q}${end}`;
}
const metaLine = f => [f.y, f.r ? dur(f.r) : '', f.d].filter(Boolean).map(esc).join(' · ');
const genreLine = f => [...(f.gn || f.g.map(id => GN[id]).filter(Boolean)).slice(0, 3), f.va ? `★ ${f.va.toFixed(1).replace('.', ',')}` : ''].filter(Boolean).map(esc).join(' · ');

function card(f, i, g) {
  return `<article class="card" data-p="${i}">
    <button class="pick" type="button" data-act="pick" data-i="${i}" aria-label="Plutôt ${esc(nice(f.t))}, ${tagList(g.labels[i])}">${poster(f)}<span class="info"><span class="vibe p${i}">${tagList(g.labels[i])}</span><span class="t">${esc(nice(f.t))}</span><span class="meta">${metaLine(f)}</span><span class="meta">${genreLine(f)}</span><span class="pitch">${esc(nice(f.p))}</span></span></button>
  </article>`;
}
// Votre ADN de ce soir : les traits que vos choix ont retenus, du plus fréquent au moins fréquent
function dnaChips(g, n = 6) {
  const count = new Map();
  for (const t of g.dna) count.set(t, (count.get(t) || 0) + 1);
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, n);
  if (!top.length) return '<span class="chip dim">à découvrir</span>';
  return top.map(([t, c]) => `<span class="chip${(g.fresh || []).includes(t) ? ' new' : ''}">${esc(DATA.tagNames[t])}${c > 1 ? ` <small>×${c}</small>` : ''}</span>`).join('');
}
function duel(g) {
  const [a, b] = g.duel.map(F);
  const pips = Array.from({ length: E.TOTAL }, (_, i) => `<i class="${i < g.round ? 'done' : i === g.round ? 'now' : ''}"></i>`).join('');
  return `<section class="duel${g.round === E.TOTAL - 1 ? ' is-final' : ''}">
  <header class="bar">
    <button class="ghost" type="button" data-act="back"${hist.length ? '' : ' disabled'}>Retour</button>
    <div class="round"><strong>Duel ${g.round + 1} sur ${E.TOTAL}</strong><div class="pips" aria-hidden="true">${pips}</div></div>
    <span></span>
  </header>
  <div class="hud">
    <p class="race"><b data-from="${g.racePrev || g.race}" data-to="${g.race}">${fmt(g.race)}</b> <span>film${g.race > 1 ? 's' : ''} encore en course</span></p>
    <div class="dna"><span class="lab">Votre ADN ce soir</span>${dnaChips(g)}</div>
  </div>
  <p class="ask" tabindex="-1">${askText(g)}</p>
  <div class="arena">${card(a, 0, g)}<span class="vs" aria-hidden="true">VS</span>${card(b, 1, g)}</div>
  <div class="foot"><button class="ghost" type="button" data-act="pick" data-i="-1">Ni l’un ni l’autre</button><p class="hint">Au clavier : ← et →, ↓ pour aucun</p></div>
</section>`;
}
// « l’esprit de Intouchables » devient « l’esprit d’Intouchables », « de Le Prénom » devient « du Prénom »
const ofTitle = t => /^Les /.test(t) ? `des ${t.slice(4)}` : /^Le /.test(t) ? `du ${t.slice(3)}` : /^[AEIOUYÀÂÉÈÊÎÔÛ]/i.test(t) ? `d’${t}` : `de ${t}`;
// « Recommandé à partir de A, B et C » : les films du parcours d'où vient le pronostic
const andList = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} et ${a[a.length - 1]}`;
const ofBold = t => { const o = ofTitle(t), k = o.length - (/^(des|du) /.test(o) ? o.length - o.indexOf(' ') - 1 : t.length); return `${esc(o.slice(0, k))}<b>${esc(o.slice(k))}</b>` };

// Pourquoi ce film : ses traits qui collent à votre ADN, et son plus proche voisin parmi vos choix
function why(g, f) {
  const D = DATA, shared = E.sharedTags(D, g, f.i, 3), near = E.closestPick(D, g, f.i);
  const chips = shared.length ? `<span class="chips">${shared.map(t => `<span class="chip">${esc(D.tagNames[t])}</span>`).join('')}</span>` : '';
  let nb = '';
  if (near >= 0) {
    const k = g.picks.findIndex(p => p.c >= 0 && p.duel[p.c] === near);
    nb = ` Sur la carte des goûts, c’est un proche voisin de <b>${esc(nice(F(near).t))}</b>, ${k >= 0 ? `choisi au duel ${k + 1}` : 'votre point de départ'}.`;
  } else if (g.likedInfo) nb = ` Il est dans le voisinage des films que TMDB associe à <b>${esc(nice(g.likedInfo.t))}</b>.`;
  else nb = ' Vous avez écarté tout ce qu’on vous a montré : voici un film loin de tout ça.';
  return `<div class="why">${chips ? `<p>Ce qui colle à votre soirée :</p>${chips}` : ''}<p>${nb.trim()}</p></div>`;
}

// Où le voir en France, et bande-annonce
const wp = new Map(), wpAsked = new Set();
async function watchFor(f) {
  const i = f.id;
  if (wp.has(i)) return fillWatch(f);
  if (wpAsked.has(i)) return;
  wpAsked.add(i);
  try {
    const d = await api(`/movie/${i}`, { append_to_response: 'videos,watch/providers', include_video_language: 'fr,en' });
    const vids = (d.videos?.results || []).filter(v => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'));
    vids.sort((a, b) => (b.iso_639_1 === 'fr') - (a.iso_639_1 === 'fr') || (b.type === 'Trailer') - (a.type === 'Trailer') || (b.official === true) - (a.official === true));
    wp.set(i, { fr: d['watch/providers']?.results?.FR || null, trailer: vids[0]?.key || '' });
  } catch (e) { wp.set(i, { error: true }) }
  fillWatch(f);
}
function watchHTML(f) {
  const w = wp.get(f.id);
  if (!w) return '<p class="small">Recherche des plateformes…</p>';
  const trailer = w.trailer ? `<a class="link" href="https://www.youtube.com/watch?v=${encodeURIComponent(w.trailer)}" target="_blank" rel="noopener noreferrer">Voir la bande-annonce</a>` : '';
  const jw = `<a class="link" href="https://www.justwatch.com/fr/recherche?q=${encodeURIComponent(f.t)}" target="_blank" rel="noopener noreferrer">Chercher sur JustWatch</a>`;
  const fr = w.fr;
  const groups = [['flatrate', 'Avec abonnement'], ['free', 'Gratuit'], ['ads', 'Gratuit avec pub'], ['rent', 'Location'], ['buy', 'Achat']].filter(([k]) => fr?.[k]?.length);
  if (!groups.length) return `<p class="small">${w.error ? 'Plateformes indisponibles pour l’instant.' : 'Introuvable en streaming en France pour l’instant.'} ${jw}${trailer ? ` · ${trailer}` : ''}</p>`;
  const rows = groups.map(([k, l]) => `<div class="prov"><span>${l}</span><span class="logos">${fr[k].slice(0, 5).map(p => `<span class="pv">${p.logo_path ? `<img src="${IMG}w92${esc(p.logo_path)}" alt="">` : ''}${esc(p.provider_name)}</span>`).join('')}</span></div>`).join('');
  return `${rows}<p class="small">${fr.link ? `<a class="link" href="${esc(fr.link)}" target="_blank" rel="noopener noreferrer">Voir les offres</a> · ` : ''}${trailer ? `${trailer} · ` : ''}Disponibilités : JustWatch</p>`;
}
function fillWatch(f) {
  const el = app.querySelector(`#watch[data-id="${f.id}"]`);
  if (el) el.innerHTML = watchHTML(f);
}

function pathHTML(g) {
  const items = [];
  if (g.likedInfo) {
    const l = g.likedInfo;
    items.push(`<li>${poster({ id: l.id, t: l.t, y: l.y, poster: l.poster, x: axes([]) }, 'w185')}<span><span class="t">${esc(nice(l.t))}</span><span class="meta">Point de départ</span></span></li>`);
  }
  g.picks.forEach((p, k) => {
    const [a, b] = p.duel.map(F);
    if (p.c < 0) { items.push(`<li class="veto"><span class="x" aria-hidden="true">×</span><span><span class="t">Ni l’un ni l’autre</span><span class="meta">Duel ${k + 1} · ${esc(nice(a.t))}, ${esc(nice(b.t))}</span></span></li>`); return }
    const w = p.duel[p.c], l = p.duel[1 - p.c], tags = E.contrast(DATA, w, l, 2);
    items.push(`<li>${poster(F(w), 'w185')}<span><span class="t">${esc(nice(F(w).t))}</span><span class="meta">Duel ${k + 1} · plutôt que ${esc(nice(F(l).t))}</span>${tags.length ? `<span class="vibe p${p.c}">${tagList(tags)}</span>` : ''}</span></li>`);
  });
  return `<ol class="path">${items.join('')}</ol>`;
}
function reveal(g) {
  const f = F(g.cur), D = DATA;
  const kicker = g.cur !== g.order[0] ? (g.nanar ? 'Autre nanar :' : 'Autre pronostic :') : g.nanar ? 'Votre nanar du soir' : 'Notre pronostic pour ce soir';
  const watched = g.watched === g.cur;
  const alts = g.order.filter(i => i !== g.cur && !g.tried.includes(i)).slice(0, 3).map(F);
  return `<section class="reveal${g.countdown ? '' : ' lit'}">
  <div class="hero">
    ${poster(f)}
    <div class="txt">
      <p class="kicker">${kicker}</p>
      <h2 tabindex="-1">${esc(nice(f.t))}</h2>
      <p class="meta">${metaLine(f)}</p>
      <p class="meta">${genreLine(f)}</p>
      <p class="score"><b>${E.match(D, g, f.i)} %</b> de compatibilité <span>· le dernier en course sur ${fmt(g.total)} films</span></p>
      ${!g.nanar && D.note[f.i] < 7 ? '<p class="small">Peu de films notés 7/10 ou plus pour ces critères : celui-ci est le mieux placé parmi ceux notés plus de 5.</p>' : ''}
      <p class="pitch">${esc(nice(f.p))}</p>
      ${why(g, f)}
      <div class="acts">
        <button class="go" type="button" data-act="${watched ? 'unwatch' : 'watch'}">${watched ? 'Bonne séance !' : 'On le regarde'}</button>
        ${watched ? '' : '<button class="ghost" type="button" data-act="seen">Déjà vu</button><button class="ghost" type="button" data-act="nope">Pas convaincus</button>'}
      </div>
      <p class="small">${watched ? 'Noté, il ne vous sera plus proposé. <button type="button" class="link" data-act="unwatch">Annuler</button>' : '<button type="button" class="link" data-act="back">Revenir au dernier duel</button> · <button type="button" class="link" data-act="replay">Rejouer</button>'}</p>
      <div class="watch" id="watch" data-id="${f.id}">${watchHTML(f)}</div>
    </div>
  </div>
  <div class="lower">
    <div>
      <h3>Votre parcours</h3>
      ${pathHTML(g)}
      <div class="dna big"><span class="lab">Votre ADN ce soir</span>${dnaChips(g, 8)}</div>
    </div>
    <div>
      <h3>${alts.length ? 'Juste derrière' : 'Plus d’autre pronostic'}</h3>
      ${alts.length ? '' : '<p class="small">Rejouez pour affiner.</p>'}
      <div class="planb">${alts.map(a => `<button class="mini" type="button" data-act="swap" data-i="${a.i}" aria-label="Choisir plutôt ${esc(nice(a.t))}">${poster(a, 'w185')}<span><span class="t">${esc(nice(a.t))}</span><span class="meta">${metaLine(a)}</span><span class="meta">${E.match(D, g, a.i)} % de compatibilité</span></span></button>`).join('')}</div>
    </div>
  </div>
  <p class="credit">Fiche et affiche : <a href="https://www.themoviedb.org/movie/${f.id}" target="_blank" rel="noopener noreferrer">TMDB</a>. Carte des goûts : MovieLens (GroupLens). Ce site utilise l’API TMDB sans être approuvé ni certifié par TMDB.</p>
</section>`;
}

// Barre du haut, sur tous les écrans
const topbar = scr => `<header class="top"><button class="brand" type="button" data-act="home" aria-label="Popcorn, retour à l’accueil">Popcorn</button>${scr === 'key' && !apiKey ? '' : `<nav class="nav">${scr === 'weekly' ? '' : '<button class="ghost sm" type="button" data-act="weekly">Sélection</button>'}${scr === 'awards' ? '' : '<button class="ghost sm" type="button" data-act="awards">Palmarès</button>'}${scr === 'home' ? '' : '<button class="ghost sm" type="button" data-act="home">Accueil</button>'}</nav>`}</header>`;

// Suggestions directes
const filtersLine = g => [g.nanar ? 'Nanars' : 'Bons films', g.era ? `depuis ${g.era}` : '', g.french ? 'français' : '', g.time ? `${dur(g.time).replace(' 00', '')} max` : '', g.kids ? 'avec des enfants' : ''].filter(Boolean).join(' · ');
function listTitle(g) {
  if (g.likedInfo) return `Si vous avez aimé <b>${esc(nice(g.likedInfo.t))}</b>`;
  if (g.start === 'style') return `Côté <b>${esc(styleNames(g))}</b>`;
  return g.nanar ? 'Nos nanars préférés' : 'Notre sélection';
}
const likedIdx = g => g.liked >= 0 ? g.liked : -1;
function tileTags(g, i) {
  const li = likedIdx(g), ts = li >= 0 ? E.commonTags(DATA, li, i, 2) : [];
  return (ts.length ? ts : E.sharedTags(DATA, g, i, 2)).map(t => `<span class="chip">${esc(DATA.tagNames[t])}</span>`).join('');
}
const prox = (g, i) => { let s = 0, n = 0; for (let d = 0; d < DATA.k; d++) { s += g.u[d] * DATA.vec[i * DATA.k + d]; n += g.u[d] ** 2 } return Math.max(1, Math.min(99, Math.round(100 * s / (Math.sqrt(n) || 1)))) };
const scoreLine = (g, f) => g.likedInfo ? `${prox(g, f.i)} % de proximité` : f.va ? `★ ${f.va.toFixed(1).replace('.', ',')}` : '';
function listScreen(g) {
  const more = g.ptr < g.list.length;
  return `<section class="list">
  <header class="lhead">
    <p class="kicker">Suggestions directes</p>
    <h2 tabindex="-1">${listTitle(g)}</h2>
    <p class="sub">${esc(filtersLine(g))} · ${g.likedInfo ? 'du plus proche au moins proche sur la carte des goûts' : 'les mieux notés, en variant les ambiances'}</p>
    <div class="lacts"><button class="go sm" type="button" data-act="refine">Affiner en 6 duels</button><button class="ghost" type="button" data-act="home">Changer</button></div>
  </header>
  <div class="grid">${g.items.map(i => { const f = F(i); return `<button class="tile" type="button" data-act="open" data-i="${i}">${poster(f, 'w342')}<span class="t">${esc(nice(f.t))}</span><span class="meta">${metaLine(f)}</span><span class="meta score-s">${scoreLine(g, f)}</span><span class="chips">${tileTags(g, i)}</span></button>` }).join('')}</div>
  ${more ? '<div class="morewrap"><button class="ghost big" type="button" data-act="more">Voir plus de films</button></div>' : ''}
</section>`;
}
function fiche(g) {
  const f = F(g.cur), li = likedIdx(g), watched = g.watched === g.cur;
  const tags = li >= 0 ? E.commonTags(DATA, li, f.i, 3) : E.sharedTags(DATA, g, f.i, 3);
  const why = g.likedInfo
    ? `<p>${li >= 0 ? `Sur la carte des goûts, il est proche de <b>${esc(nice(g.likedInfo.t))}</b> : ceux qui ont aimé l’un ont souvent aimé l’autre.` : `Proche des films voisins de <b>${esc(nice(g.likedInfo.t))}</b> sur la carte des goûts.`}</p>`
    : `<p>Parmi les films ${g.start === 'style' ? `côté <b>${esc(styleNames(g))}</b> ` : ''}les mieux notés${g.nanar ? ' (dans leur genre)' : ''}.</p>`;
  return `<section class="reveal lit fiche">
  <button class="ghost backlist" type="button" data-act="tolist">← Retour à la liste</button>
  <div class="hero">
    ${poster(f)}
    <div class="txt">
      <p class="kicker">${listTitle(g).replace(/<\/?b>/g, '')}</p>
      <h2 tabindex="-1">${esc(nice(f.t))}</h2>
      <p class="meta">${metaLine(f)}</p>
      <p class="meta">${genreLine(f)}</p>
      ${g.likedInfo ? `<p class="score"><b>${prox(g, f.i)} %</b> de proximité</p>` : ''}
      <p class="pitch">${esc(nice(f.p))}</p>
      <div class="why">${tags.length ? `<p>${li >= 0 ? 'En commun :' : 'Son ambiance :'}</p><span class="chips">${tags.map(t => `<span class="chip">${esc(DATA.tagNames[t])}</span>`).join('')}</span>` : ''}${why}</div>
      <div class="acts">
        <button class="go" type="button" data-act="${watched ? 'unwatch' : 'watch'}">${watched ? 'Bonne séance !' : 'On le regarde'}</button>
        ${watched ? '' : '<button class="ghost" type="button" data-act="fseen">Déjà vu</button>'}
      </div>
      ${watched ? '<p class="small">Noté, il ne vous sera plus proposé. <button type="button" class="link" data-act="unwatch">Annuler</button></p>' : ''}
      <div class="watch" id="watch" data-id="${f.id}">${watchHTML(f)}</div>
    </div>
  </div>
</section>`;
}

// Palmarès : Oscars, César et grand prix du cinéma fantastique, année par année (données : Wikipédia, fiches : TMDB)
const AWARDS = {
  oscar: { l: 'Oscars', c: { film: 'Meilleur film', intl: 'Meilleur film international', anim: 'Meilleur film d’animation' } },
  cesar: { l: 'César', c: { film: 'Meilleur film', premier: 'Meilleur premier film', etranger: 'Meilleur film étranger', anim: 'Meilleur film d’animation' } },
  fant: { l: 'Fantastique', c: { gerardmer: 'Grand Prix de Gérardmer', avoriaz: 'Grand Prix d’Avoriaz' } },
  sf: { l: 'Science-fiction', c: { saturn: 'Saturn Award du meilleur film de SF' } },
  // Pas de grand prix de référence : le mieux noté de l'année écoulée, d'après la carte des goûts
  thriller: { l: 'Thriller', c: { top: 'Thriller le mieux noté' } },
  western: { l: 'Western', c: { top: 'Western le mieux noté' } }
};
// Ce que montre chaque filtre du palmarès
const AWNOTE = {
  all: 'Par année de cérémonie, qui récompense les films de l’année précédente. Pour chaque prix : le lauréat, puis les nommés du mieux au moins bien noté.',
  oscar: 'Le lauréat, puis les nommés du mieux au moins bien noté.',
  cesar: 'Le lauréat, puis les nommés du mieux au moins bien noté.',
  fant: 'Grand prix du festival de Gérardmer, et de celui d’Avoriaz jusqu’en 1993. Les films en compétition ne sont pas listés : seul le lauréat est montré.',
  sf: 'Saturn Award du meilleur film de science-fiction : le lauréat, puis les nommés du mieux au moins bien noté. Pas de cérémonie certaines années.',
  thriller: 'Pas de grand prix de référence : les thrillers les mieux notés de l’année écoulée sur Popcorn. Les années sans film assez bien noté restent vides.',
  western: 'Pas de grand prix de référence : les westerns les mieux notés de l’année écoulée sur Popcorn. Les années sans film assez bien noté restent vides.'
};
const AWS = { data: null, filter: 'all', decade: null, cur: null, scrollY: 0 };
const FILMSX = new Map();
// Un film du palmarès : celui de la carte des goûts s'il y est, sinon une fiche à part
function FX(id) {
  const i = DATA?.byTmdb.get(id);
  if (i !== undefined) return F(i);
  if (!FILMSX.has(id)) {
    const e = AWS.data?.find(x => x.id === id) || WKS.data?.weeks.flatMap(w => w.f).find(x => x.id === id) || {};
    FILMSX.set(id, { i: null, id, t: e.t || '', y: e.fy, p: '', poster: e.p || '', g: [], va: 0, x: axes([]) });
  }
  return FILMSX.get(id);
}
// Sélection de la semaine : un thème et huit films à découvrir, préparés d'avance (scripts/build_weekly.py).
// La même pour tout le monde ; elle change chaque lundi.
const WKS = { data: null, i: 0, cur: 0, scrollY: 0, p: null };
const DAY = 864e5;
function loadWeekly() {
  WKS.p ??= fetch(`${import.meta.env.BASE_URL}data/weekly.json`).then(r => { if (!r.ok) throw new Error(`weekly ${r.status}`); return r.json() }).then(j => {
    const [y, m, d] = j.start.split('-').map(Number), now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    // Semaines écoulées depuis le premier lundi (arrondi : les changements d'heure décalent d'une heure)
    const n = Math.max(0, Math.floor(Math.round((today - new Date(y, m - 1, d)) / DAY) / 7));
    Object.assign(WKS, { data: j, start: new Date(y, m - 1, d), cur: n, i: n });
    return j;
  }).catch(e => { WKS.p = null; throw e });
  return WKS.p;
}
// Au-delà des semaines préparées, les sélections recommencent depuis le début
const weekOf = i => WKS.data.weeks[i % WKS.data.weeks.length];
function weekRange(i) {
  const a = new Date(WKS.start.getTime() + i * 7 * DAY + 12 * 36e5), b = new Date(a.getTime() + 6 * DAY);
  const day = x => x.getDate() === 1 ? '1er' : x.getDate(), mon = x => x.toLocaleDateString('fr-FR', { month: 'long' });
  return a.getMonth() === b.getMonth() ? `du ${day(a)} au ${day(b)} ${mon(b)}` : `du ${day(a)} ${mon(a)} au ${day(b)} ${mon(b)}`;
}
function weekCard() {
  if (!WKS.data) return '';
  const w = weekOf(WKS.cur);
  return `<button class="dcard weekcard" type="button" data-act="weekly"><span class="wposters" aria-hidden="true">${w.f.slice(0, 4).map(f => `<img src="${IMG}w185${esc(f.p)}" alt="" loading="lazy">`).join('')}</span><span class="wtxt"><span class="kicker">Sélection de la semaine</span><b>${esc(w.t)}</b><span class="dsub">${w.f.length} films bien notés mais peu vus.</span><span class="wgo">Voir la sélection →</span></span></button>`;
}
async function openWeekly() {
  if (busy) return;
  endCountdown(); parkGame();
  try { await loadWeekly() } catch (e) { console.error(e); toast('Impossible de charger la sélection. Vérifiez la connexion.'); return }
  WKS.i = WKS.cur; view = 'weekly'; render();
}
function weeklyScreen() {
  const w = weekOf(WKS.i), i = WKS.i;
  const tile = f => `<button class="tile" type="button" data-act="wopen" data-id="${f.id}">${poster({ id: f.id, t: f.t, y: f.fy, poster: f.p, x: axes([]) }, 'w342')}<span class="t">${esc(nice(f.t))}</span><span class="meta">${f.fy}${seen.has(f.id) ? ' · déjà vu' : ''}</span>${f.w ? `<span class="why">${esc(f.w)}</span>` : ''}</button>`;
  return `<section class="list weekly">
  <header class="lhead">
    <p class="kicker">${i === WKS.cur ? 'Sélection de la semaine' : 'Sélection'} · ${weekRange(i)}</p>
    <h2 tabindex="-1">${esc(w.t)}</h2>
    <p class="sub">${esc(w.b)}</p>
  </header>
  <div class="grid">${w.f.map(tile).join('')}</div>
  <nav class="wnav" aria-label="Autres semaines">
    ${i > 0 ? '<button class="ghost" type="button" data-act="wprev">← Semaine précédente</button>' : '<span></span>'}
    ${i < WKS.cur ? `<button class="ghost" type="button" data-act="wnext">Semaine suivante →</button>` : '<span class="wnext">Nouvelle sélection lundi</span>'}
  </nav>
  <p class="credit">Choisis parmi les films bien notés mais peu vus de la carte des goûts : chaque semaine un thème, jamais deux fois le même film. Fiches et affiches : <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a>.</p>
</section>`;
}

// La partie en cours reste de côté, pour pouvoir la reprendre depuis l'accueil
function parkGame() { if (S && S.screen !== 'home') { S.prev = S.screen; S.screen = 'home' } }
async function openAwards() {
  if (busy) return;
  endCountdown(); parkGame();
  if (!AWS.data) {
    busy = true;
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}data/awards.json`);
      if (!r.ok) throw new Error(`awards ${r.status}`);
      AWS.data = (await r.json()).awards;
      loadFilms().catch(() => null);
    } catch (e) { console.error(e); toast('Impossible de charger le palmarès. Vérifiez la connexion.'); return }
    finally { busy = false }
  }
  view = 'awards'; render();
}
// Intitulé d'une catégorie (au-dessus de sa rangée de films), et ligne d'un prix dans la fiche d'un film
const catLabel = e => e.c === 'top' ? `${AWARDS[e.a].l} · les mieux notés de ${e.y - 1}` : e.a === 'sf' ? 'Saturn Award · Meilleur film de science-fiction' : e.a === 'fant' ? AWARDS.fant.c[e.c] : `${e.a === 'oscar' ? 'Oscar' : 'César'} · ${AWARDS[e.a].c[e.c]}`;
const nth = r => r === 1 ? '1er' : `${r}e`;
const awardLabel = e => e.c === 'top' ? `${AWARDS[e.a].l} · ${nth((e.r || 0) + 1)} des mieux notés de ${e.y - 1}` : `${e.r ? 'Nommé' : 'Lauréat'} · ${catLabel(e)} ${e.y}`;
const ORDER = { oscar: 0, cesar: 1, fant: 2, sf: 3, thriller: 4, western: 5 }, CORDER = { film: 0, intl: 1, etranger: 1, premier: 2, anim: 3, gerardmer: 0, avoriaz: 0, saturn: 0, top: 0 };
function awardsScreen() {
  const list = (AWS.data || []).filter(e => AWS.filter === 'all' || e.a === AWS.filter);
  const decades = [...new Set(list.map(e => Math.floor(e.y / 10) * 10))].sort((a, b) => b - a);
  const dec = decades.includes(AWS.decade) ? AWS.decade : decades[0];
  const years = [...new Set(list.filter(e => Math.floor(e.y / 10) * 10 === dec).map(e => e.y))].sort((a, b) => b - a);
  const fbtn = (f, l) => `<button type="button" class="chipbtn" data-act="afilter" data-f="${f}" aria-pressed="${AWS.filter === f}">${l}</button>`;
  const tile = e => `<button class="tile atile${e.r ? '' : ' win'}" type="button" data-act="aopen" data-id="${e.id}">${poster({ id: e.id, t: e.t, y: e.fy, poster: e.p, x: axes([]) }, 'w342')}<span class="rk">${e.c === 'top' ? `N° ${(e.r || 0) + 1}` : e.r ? 'Nommé' : '★ Lauréat'}</span><span class="t">${esc(nice(e.t))}</span><span class="meta">${e.fy || ''}${seen.has(e.id) ? ' · déjà vu' : ''}</span></button>`;
  // Une rangée par prix : le lauréat, puis les nommés (ou les suivants les mieux notés)
  const cats = y => { const m = new Map(); for (const e of list) if (e.y === y) { const k = `${e.a}/${e.c}`; m.set(k, [...(m.get(k) || []), e]) } return [...m.values()].sort((a, b) => ORDER[a[0].a] - ORDER[b[0].a] || CORDER[a[0].c] - CORDER[b[0].c]) };
  const block = es => `<div class="cat"><h4 class="ctit"><i class="dot b-${es[0].a}" aria-hidden="true"></i>${esc(catLabel(es[0]))}</h4><div class="strip">${es.map(tile).join('')}</div></div>`;
  return `<section class="list awards">
  <header class="lhead">
    <p class="kicker">Palmarès</p>
    <h2 tabindex="-1">Les films primés, année par année</h2>
    <p class="sub">${AWNOTE[AWS.filter] || AWNOTE.all}</p>
    <div class="chips afilters">${fbtn('all', 'Tous les prix')}${fbtn('oscar', 'Oscars')}${fbtn('cesar', 'César')}${fbtn('fant', 'Fantastique')}${fbtn('sf', 'Science-fiction')}${fbtn('thriller', 'Thriller')}${fbtn('western', 'Western')}</div>
    <nav class="decades" aria-label="Décennie">${decades.map(d => `<button type="button" class="dec" data-act="adec" data-d="${d}" aria-pressed="${d === dec}">${d}s</button>`).join('')}</nav>
  </header>
  ${years.map(y => `<section class="yrow" id="y${y}" aria-labelledby="h${y}"><h3 id="h${y}">${y}</h3>${cats(y).map(block).join('')}</section>`).join('')}
  ${decades.indexOf(dec) < decades.length - 1 ? `<div class="morewrap"><button class="ghost" type="button" data-act="adec" data-d="${decades[decades.indexOf(dec) + 1]}" data-top="1">Années ${decades[decades.indexOf(dec) + 1]} →</button></div>` : ''}
  <p class="credit">Palmarès : <a href="https://fr.wikipedia.org" target="_blank" rel="noopener noreferrer">Wikipédia</a>. Fiches et affiches : <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a>.</p>
</section>`;
}
function awardFiche() {
  const f = FX(AWS.cur);
  if (!f.gn && !f.loading) { f.loading = true; enrich(f).then(() => { if (view === 'afiche' && AWS.cur === f.id) render() }, () => null) }
  const prizes = (AWS.data || []).filter(e => e.id === f.id).sort((a, b) => !!a.r - !!b.r || a.y - b.y || ORDER[a.a] - ORDER[b.a]);  // prix d'abord, puis nominations
  const isSeen = seen.has(f.id);
  return `<section class="reveal lit fiche">
  <button class="ghost backlist" type="button" data-act="aback">${AWS.from === 'weekly' ? '← Retour à la sélection' : '← Retour au palmarès'}</button>
  <div class="hero">
    ${poster(f)}
    <div class="txt">
      <p class="kicker">${AWS.from === 'weekly' ? `Sélection · ${esc(weekOf(WKS.i).t)}` : 'Palmarès'}</p>
      <h2 tabindex="-1">${esc(nice(f.t))}</h2>
      ${f.gn ? `<p class="meta">${metaLine(f)}</p><p class="meta">${genreLine(f)}</p>` : `<p class="meta">${f.y || ''}</p>`}
      <ul class="prizes">${prizes.map(e => `<li class="${e.r ? '' : 'won'}"><i class="dot b-${e.a}" aria-hidden="true"></i>${esc(awardLabel(e))}</li>`).join('')}</ul>
      <p class="pitch">${esc(nice(f.p || ''))}</p>
      <div class="acts">
        <button class="go" type="button" data-act="alike">Des films dans le même esprit</button>
        <button class="ghost" type="button" data-act="aseen" aria-pressed="${isSeen}">${isSeen ? 'Vu ✓' : 'Déjà vu'}</button>
      </div>
      <div class="watch" id="watch" data-id="${f.id}">${watchHTML(f)}</div>
    </div>
  </div>
</section>`;
}

let lastScreen = '';
function render() {
  const g = S;
  const scr = !apiKey || view === 'key' ? 'key' : view === 'loading' ? 'loading' : view === 'awards' || view === 'afiche' || view === 'weekly' ? view : !g ? 'home' : g.screen;
  const body = scr === 'key' ? keyScreen() : scr === 'loading' ? loading() : scr === 'home' ? home() : scr === 'reveal' ? reveal(g) : scr === 'list' ? listScreen(g) : scr === 'fiche' ? fiche(g) : scr === 'awards' ? awardsScreen() : scr === 'weekly' ? weeklyScreen() : scr === 'afiche' ? awardFiche() : duel(g);
  app.innerHTML = topbar(scr) + body;
  const k = scr === 'afiche' ? `afiche-${AWS.cur}` : scr === 'weekly' ? `weekly-${WKS.i}` : g && !['key', 'loading', 'home', 'awards'].includes(scr) ? `${scr}-${g.round}-${g.cur ?? ''}` : scr;
  if (k !== lastScreen) {
    window.scrollTo(0, 0);
    if (scr === 'key') app.querySelector('#key')?.focus();
    else if (scr !== 'home') app.querySelector('.ask, h2')?.focus({ preventScroll: true });
    if (scr === 'duel') countRace();
    lastScreen = k;
  }
  fit();
  if (scr === 'reveal') { if (g.countdown && !cd) countdown(); watchFor(F(g.cur)) }
  if (scr === 'fiche') watchFor(F(g.cur));
  if (scr === 'afiche') watchFor(FX(AWS.cur));
  if (scr === 'awards' && AWS.scrollY) { window.scrollTo(0, AWS.scrollY); AWS.scrollY = 0 }
  if (scr === 'weekly' && WKS.scrollY) { window.scrollTo(0, WKS.scrollY); WKS.scrollY = 0 }
  if (scr === 'list' && g.scrollY) { window.scrollTo(0, g.scrollY); g.scrollY = 0 }
}
// Le compteur de films en course défile jusqu'à sa nouvelle valeur
function countRace() {
  const b = app.querySelector('.race b');
  if (!b) return;
  const from = +b.dataset.from, to = +b.dataset.to;
  if (!from || from === to || reduced()) return;
  const t0 = performance.now(), T = 1100;
  b.textContent = fmt(from);
  const step = t => {
    const k = Math.min(1, (t - t0) / T), e = 1 - (1 - k) ** 3;
    b.textContent = fmt(Math.round(from + (to - from) * e));
    if (k < 1 && b.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function pick(i) {
  const g = S;
  if (busy || !g || g.screen !== 'duel') return;
  busy = true;
  let anim = Promise.resolve();
  if (i >= 0 && !reduced()) { app.querySelectorAll('.card').forEach((c, k) => c.classList.add(k === i ? 'win' : 'lose')); anim = wait(420) }
  const slow = setTimeout(() => app.querySelector('.duel')?.classList.add('wait'), 700);
  Promise.all([anim, resolve(g, i)])
    .then(render, e => { if (S === g && hist.length) S = unsnap(hist.pop(), g); render(); fail(e) })
    .finally(() => { clearTimeout(slow); busy = false });
}

// Pronostic suivant : « Déjà vu » l'écarte pour de bon, « Pas convaincus » seulement pour cette fois
function nextGuess(mark) {
  const g = S;
  if (!g || g.screen !== 'reveal') return;
  const old = g.cur, next = g.order.find(i => i !== old && !g.tried.includes(i) && !seen.has(F(i).id));
  if (mark) { seen.add(F(old).id); saveSeen() }
  if (next === undefined) { toast(mark ? 'Noté. Plus d’autre pronostic : rejouez pour affiner.' : 'Plus d’autre pronostic : rejouez pour affiner.'); if (mark) render(); return }
  g.tried.push(old); g.cur = next; g.watched = null;
  render(); watchFor(F(next));
  toast(mark ? `« ${nice(F(old).t)} » écarté, il ne reviendra plus.` : 'Voici le suivant sur la liste.', 'Annuler', () => {
    if (mark) { seen.delete(F(old).id); saveSeen() }
    if (S === g && g.cur === next) { g.tried = g.tried.filter(i => i !== old); g.cur = old; render() }
  });
}

function back() {
  const g = S;
  if (!g || busy || !hist.length) return;
  endCountdown();
  S = unsnap(hist.pop(), g);
  render();
}

// Recherche d'un film aimé
function search(q) {
  clearTimeout(qTimer);
  const box = app.querySelector('#sugg');
  if (q.trim().length < 2) { sugg = []; if (box) box.innerHTML = ''; return }
  const seq = ++qSeq;
  qTimer = setTimeout(async () => {
    try {
      const r = await api('/search/movie', { query: q.trim(), include_adult: false });
      if (seq !== qSeq) return;
      sugg = (r.results || []).filter(x => x.release_date && x.release_date <= TODAY).slice(0, 6);
      const el = app.querySelector('#sugg');
      if (el) el.innerHTML = sugg.length ? sugg.map((x, k) => `<button type="button" data-act="like" data-i="${k}">${x.poster_path ? `<img src="${IMG}w92${esc(x.poster_path)}" alt="">` : '<span></span>'}<span><b>${esc(nice(x.title))}</b><small>${esc(x.release_date.slice(0, 4))}${x.original_title && x.original_title !== x.title ? ` · ${esc(x.original_title)}` : ''}</small></span></button>`).join('') : '<p>Aucun film trouvé.</p>';
    } catch (e) { fail(e) }
  }, 280);
}

const ACTS = {
  pick: b => pick(+b.dataset.i),
  seen: () => nextGuess(true),
  nope: () => nextGuess(false),
  back,
  home: () => {
    if (busy) return;
    endCountdown();
    parkGame();
    view = null; render();
  },
  awards: () => openAwards(),
  afilter: b => { AWS.filter = b.dataset.f; AWS.decade = null; render() },
  adec: b => { AWS.decade = +b.dataset.d; render(); if (b.dataset.top) app.querySelector('.awards .decades')?.scrollIntoView({ block: 'start' }) },
  aopen: b => { AWS.scrollY = window.scrollY; AWS.cur = +b.dataset.id; AWS.from = 'awards'; view = 'afiche'; render() },
  aback: () => { view = AWS.from === 'weekly' ? 'weekly' : 'awards'; render() },
  weekly: () => openWeekly(),
  wprev: () => { WKS.i = Math.max(0, WKS.i - 1); render() },
  wnext: () => { WKS.i = Math.min(WKS.cur, WKS.i + 1); render() },
  wopen: b => { WKS.scrollY = window.scrollY; AWS.cur = +b.dataset.id; AWS.from = 'weekly'; view = 'afiche'; render() },
  aseen: () => { const f = FX(AWS.cur); if (seen.has(f.id)) seen.delete(f.id); else seen.add(f.id); saveSeen(); render() },
  alike: () => {
    const f = FX(AWS.cur);
    Object.assign(prefs, { night: 'good', start: 'film', liked: { id: f.id, t: f.t, y: f.y, poster: f.poster || '' } }); savePrefs();
    view = null; launch('direct');
  },
  resume: () => { S.screen = S.prev || 'duel'; S.prev = null; render() },
  direct: () => launch('direct'),
  refine: () => { S = null; launch('duels') },
  open: b => { S.scrollY = window.scrollY; S.cur = +b.dataset.i; S.watched = null; S.screen = 'fiche'; render() },
  tolist: () => { S.screen = 'list'; render() },
  more: async b => {
    if (busy) return;
    busy = true; b.disabled = true; b.textContent = 'Chargement…';
    const n = S.items.length;
    try { await fillList(S, n + 12); S.scrollY = window.scrollY; render(); app.querySelectorAll('.tile')[n]?.focus() } catch (e) { fail(e) } finally { busy = false }
  },
  fseen: () => {
    const g = S, old = g.cur;
    seen.add(F(old).id); saveSeen();
    g.items = g.items.filter(i => i !== old); g.screen = 'list'; render();
    toast(`« ${nice(F(old).t)} » écarté, il ne reviendra plus.`, 'Annuler', () => { seen.delete(F(old).id); saveSeen(); if (S === g && !g.items.includes(old)) { g.items.push(old); render() } });
  },
  watch: () => { seen.add(S.cur); saveSeen(); S.watched = S.cur; render() },
  unwatch: () => { seen.delete(S.cur); saveSeen(); S.watched = null; render() },
  replay: () => { S = null; start() },
  swap: b => { S.cur = +b.dataset.i; render(); watchFor(F(S.cur)) },
  like: b => {
    const x = sugg[+b.dataset.i];
    if (!x) return;
    prefs.liked = { id: x.id, t: x.title, y: +x.release_date.slice(0, 4), poster: x.poster_path || '' }; savePrefs();
    app.querySelector('#p-film').innerHTML = filmPanel();
    app.querySelector('#setup .go').focus();
  },
  unlike: () => { prefs.liked = null; savePrefs(); app.querySelector('#p-film').innerHTML = filmPanel(); app.querySelector('#q').focus() },
  style: b => {
    const k = b.dataset.k;
    prefs.styles = prefs.styles.includes(k) ? prefs.styles.filter(x => x !== k) : [...prefs.styles, k].slice(-2);
    savePrefs();
    app.querySelector('#p-style').innerHTML = stylePanel();
    app.querySelector(`[data-k="${k}"]`)?.focus();
  },
  key: () => { view = 'key'; keyMsg = ''; render() },
  nokey: () => { view = null; keyMsg = ''; render() },
  'reset-seen': () => {
    const before = [...seen];
    seen.clear(); saveSeen(); render();
    toast(`${before.length} film${before.length > 1 ? 's' : ''} remis en jeu.`, 'Annuler', () => { before.forEach(id => seen.add(id)); saveSeen(); if (!S || S.screen === 'home') render() });
  }
};
app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) ACTS[b.dataset.act]?.(b);
});
app.addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'night') { prefs.night = t.value; savePrefs(); render(); app.querySelector(`input[name=night][value=${t.value}]`)?.focus(); return }
  if (t.name === 'start') { prefs.start = t.value; app.querySelector('#p-film').hidden = t.value !== 'film'; app.querySelector('#p-style').hidden = t.value !== 'style'; if (t.value === 'film') app.querySelector('#q')?.focus() }
  else if (t.name === 'time') prefs.time = +t.value;
  else if (t.name === 'era') prefs.era = +t.value;
  else if (t.id === 'french') prefs.french = t.checked;
  else if (t.id === 'kids') prefs.kids = t.checked;
  else return;
  savePrefs();
  const fs = app.querySelector('.fsum');
  if (fs) fs.textContent = filterSum();
});
app.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') search(t.value);
});
app.addEventListener('keydown', e => {
  if (e.target.id === 'q' && e.key === 'Enter') { e.preventDefault(); app.querySelector('#sugg button')?.click() }
});
app.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'setup') return start();
  if (e.target.id !== 'keyform') return;
  const val = app.querySelector('#key').value.trim();
  if (!val) return;
  const btn = e.target.querySelector('.go');
  btn.disabled = true; btn.textContent = 'Vérification…';
  try {
    await api('/authentication', {}, val);
    apiKey = val; save('cle', val); view = null; keyMsg = ''; demo = null; render(); loadDemo();
  } catch (err) {
    keyMsg = err instanceof KeyError ? 'TMDB a refusé cette clé. Vérifiez que vous avez copié le jeton en entier.' : 'Impossible de joindre TMDB. Vérifiez la connexion.';
    render();
  }
});
// Une affiche TMDB qui ne charge pas laisse voir l'affiche dessinée en dessous
app.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.closest('.poster')?.classList.add('broken') }, true);
document.addEventListener('keydown', e => {
  if (cd) { if ([' ', 'Enter', 'Escape'].includes(e.key)) { e.preventDefault(); endCountdown() } return }
  if (!S || S.screen !== 'duel' || view || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input')) return;
  const i = { ArrowLeft: 0, ArrowRight: 1, ArrowDown: -1 }[e.key];
  if (i === undefined) return;
  e.preventDefault(); pick(i);
});

// Compte à rebours façon amorce de bobine
function countdown() {
  if (reduced()) { S.countdown = false; app.querySelector('.reveal')?.classList.add('lit'); return }
  const el = document.createElement('div');
  el.className = 'leader';
  el.innerHTML = `<div class="ring"><b>3</b></div><p>${S?.nanar ? 'Votre nanar du soir…' : 'Notre pronostic…'}</p>`;
  document.body.append(el);
  let k = 3;
  const b = el.querySelector('b');
  cd = { el, t: setInterval(() => { k--; if (k <= 0) endCountdown(); else b.textContent = k }, 850) };
  el.addEventListener('click', endCountdown);
}
function endCountdown() {
  if (!cd) return;
  const { el, t } = cd;
  clearInterval(t); cd = null;
  el.classList.add('out');
  setTimeout(() => el.remove(), 360);
  if (S) { S.countdown = false; app.querySelector('.reveal')?.classList.add('lit'); app.querySelector('.reveal h2')?.focus({ preventScroll: true }) }
}

// Message en bas d'écran, avec une action facultative
const toastEl = document.getElementById('toast');
let toastT;
function toast(msg, label, fn) {
  toastEl.innerHTML = `<span>${esc(msg)}</span>${label ? `<button type="button">${esc(label)}</button>` : ''}`;
  if (label) toastEl.querySelector('button').onclick = () => { toastEl.classList.remove('on'); fn() };
  toastEl.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('on'), 5500);
}

document.fonts?.ready.then(fit);
render();
// La sélection de la semaine s'affiche sur l'accueil dès qu'elle est chargée
loadWeekly().then(() => { const el = app.querySelector('#weekcard'); if (el) el.innerHTML = weekCard() }, () => null);
if (apiKey) loadDemo();
