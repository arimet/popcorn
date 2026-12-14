const TMDB = 'https://api.themoviedb.org/3', IMG = 'https://image.tmdb.org/t/p/';
// Profil : six envies, récent, français, animation, bien noté, puis les genres un par un
const GDIM = [35, 27, 53, 28, 12, 878, 14, 18, 10749, 80, 10751, 9648, 10752, 36, 37, 10402, 99];
const TOTAL = 6, D = 10 + GDIM.length;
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
const prefs = Object.assign({ night: 'good', start: 'surprise', liked: null, styles: [], mode: 'solo', names: ['', ''], time: 0, kids: false }, load('prefs', {}));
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
  { k: 'francais', l: 'Film français', lang: 'fr' }, { k: 'classique', l: 'Classique', before: '1989-12-31' }, { k: 'recent', l: 'Récent', after: RECENT }
];

// Un film devient un vecteur : six envies, puis récent, français, animation, bien noté
function mk(r) {
  const y = +(r.release_date || '').slice(0, 4) || 0;
  const g = r.genre_ids || (r.genres || []).map(x => x.id);
  const ax = [0, 0, 0, 0, 0, 0];
  for (const id of g) (GAX[id] || []).forEach((v, i) => { ax[i] += v });
  const va = r.vote_average || 0;
  return { id: r.id, t: r.title || r.original_title || '', y, p: r.overview || '', poster: r.poster_path || '', g, va, vc: r.vote_count || 0,
    x: [...ax.map(v => Math.min(1, v)), clamp((y - 1975) / 45, 0, 1), r.original_language === 'fr' ? 1 : 0, g.includes(16) ? 1 : 0, clamp((va - 6) / 2.5, 0, 1), ...GDIM.map(id => g.includes(id) ? .7 : 0)] };
}
const usable = r => r && r.poster_path && r.overview && r.release_date && r.release_date <= TODAY && !r.adult;
const WD = [1, 1, 1, 1, 1, 1, .5, .5, .6, .4, ...GDIM.map(() => .5)];
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const dist = (a, b) => Math.sqrt(a.x.reduce((s, v, i) => s + WD[i] * (v - b.x[i]) ** 2, 0));

// Détails d'un film (durée, réalisation, genres, classification), mis en cache
const det = new Map();
function details(id) {
  if (!det.has(id)) {
    const pr = api(`/movie/${id}`, { append_to_response: 'credits,release_dates' }).then(d => {
      const certs = {};
      for (const c of d.release_dates?.results || []) { const v = (c.release_dates || []).map(x => x.certification).find(Boolean); if (v) certs[c.iso_3166_1] = v }
      return { r: d.runtime || 0, d: (d.credits?.crew || []).filter(c => c.job === 'Director').slice(0, 2).map(c => c.name).join(' et '), gn: (d.genres || []).map(x => x.name), certs };
    });
    pr.catch(() => det.delete(id));
    det.set(id, pr);
  }
  return det.get(id);
}
const enrich = async f => { if (!f.gn) Object.assign(f, await details(f.id)); return f };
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
  const img = f.poster ? `<img src="${IMG}${size}${esc(f.poster)}" alt="" decoding="async">` : '';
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

// Le moteur : chaque duel est une question. Les deux films servent de repères, la réponse
// affine un modèle d'envies par joueur, et le pronostic vient d'une autre réserve de films,
// jamais montrés pendant la partie.
let S = null, busy = false, cd = null, view = null, keyMsg = '', progress = 0;
const hist = [];
const players = g => g.mode === 'duo' ? 2 : 1;
const F = (g, id) => g.films[id];
const name = (g, p) => (g.names[p] || '').trim() || `Joueur ${p + 1}`;
const sig = v => 1 / (1 + Math.exp(-v));
// Ce qu'on sait d'avance d'un film : bien noté (ou bien raté), recommandé à partir du film aimé
const prior = (g, f) => (g.nanar ? .25 * (5.5 - f.va) : .45 * (f.va - 7)) + (g.bonus[f.id] || 0);
const score = (g, p, f) => dot(g.w[p], f.c) + prior(g, f);
const GOOD = 7, LOW = 5, NANAR = 5.5;

// Les pronostics possibles, du plus probable au moins probable. À deux : on maximise le moins content des deux
// Notés 7/10 ou plus d'abord ; plus de 5/10 seulement s'il n'en reste presque plus
function answers(g, skip = [], low = false) {
  const n = players(g);
  const ok = id => !seen.has(id) && !g.shown.includes(id) && !g.bad.includes(id) && !skip.includes(id);
  let list = g.ans.filter(ok);
  if (low || list.length < 6) list = list.concat(g.low.filter(ok));
  list = list.map(id => F(g, id));
  if (!list.length) return [];
  const z = Array.from({ length: n }, (_, p) => {
    const v = list.map(f => score(g, p, f));
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) || 1;
    return v.map(x => (x - m) / sd);
  });
  const sc = list.map((f, i) => n === 1 ? z[0][i] : Math.min(z[0][i], z[1][i]) + .3 * (z[0][i] + z[1][i]));
  return list.map((f, i) => [f, sc[i]]).sort((a, b) => b[1] - a[1]).map(o => o[0]);
}
// Les repères encore disponibles, sans jamais griller les meilleurs pronostics
function probes(g) {
  const list = g.probes.filter(id => !g.shown.includes(id) && !g.bad.includes(id));
  const keep = new Set(answers(g).slice(0, 10).map(f => f.id));
  const free = list.filter(id => !keep.has(id));
  return (free.length >= 4 ? free : list).map(id => F(g, id));
}
// Le duel le plus utile : deux films repères qui coupent en deux les pronostics encore en course,
// et dont on ne devine pas d'avance lequel vous préférerez
const NTOP = [90, 60, 40, 25, 15, 10];
function questionDuel(g) {
  const P = probes(g);
  if (P.length < 2) return null;
  const top = answers(g).slice(0, NTOP[g.round] ?? 10);
  const n = players(g);
  let best = null, bs = -1;
  for (let t = 0; t < 260; t++) {
    const a = P[Math.floor(Math.random() * P.length)], b = P[Math.floor(Math.random() * P.length)];
    if (a === b) continue;
    const d = a.c.map((v, i) => v - b.c[i]), nd = Math.sqrt(dot(d, d));
    if (nd < .6) continue;
    let split = 1;
    if (top.length > 2) {
      const pr = top.map(f => dot(d, f.c) / nd), m = pr.reduce((s, x) => s + x, 0) / pr.length;
      split = Math.sqrt(pr.reduce((s, x) => s + (x - m) ** 2, 0) / pr.length);
    }
    let u = 0;
    for (let p = 0; p < n; p++) { const q = sig(dot(g.w[p], d)); u += 4 * q * (1 - q) / n }
    const s = split * (.25 + u) * Math.min(1, nd / 1.4) * (.85 + Math.random() * .3);
    if (s > bs) { bs = s; best = [a.id, b.id] }
  }
  return best;
}

// Détails TMDB (durée, public) vérifiés d'un coup pour les films susceptibles de sortir
async function screen(g, list, probe) {
  if (!g.kids && !(g.time && !probe)) return;
  await Promise.all(list.filter(f => !f.gn).slice(0, 24).map(f => enrich(f).catch(() => null)));
  for (const f of list) if (f.gn && !valid(g, f, probe) && !g.bad.includes(f.id)) g.bad.push(f.id);
}
// Prépare le prochain duel, vérifie le public avec les détails TMDB, précharge les affiches
async function setDuel(g) {
  let ok = false;
  for (let tries = 0; tries < 30 && !ok; tries++) {
    await screen(g, probes(g), true);
    g.duel = questionDuel(g);
    if (!g.duel) return false;
    const fs = g.duel.map(id => F(g, id));
    await Promise.all(fs.map(enrich));
    const bad = fs.filter(f => !valid(g, f, true));
    bad.forEach(f => g.bad.push(f.id));
    ok = !bad.length;
  }
  if (!ok) return false;
  await Promise.all(g.duel.map(id => preload(F(g, id))));
  g.shown.push(...g.duel); g.turn = 0; g.pending = null;
  return true;
}
function vote(g, p, i) {
  const [a, b] = g.duel.map(id => F(g, id));
  if (i < 0) { g.w[p] = g.w[p].map((v, k) => v - .9 * (a.c[k] + b.c[k])); return }
  const win = i ? b : a, lose = i ? a : b;
  const d = win.c.map((v, k) => v - lose.c[k]);
  const gr = 1 - sig(dot(g.w[p], d));
  g.w[p] = g.w[p].map((v, k) => v + 2.4 * gr * d[k]);
}
// Avant le pronostic, va chercher sur TMDB d'autres films dans les genres que vos réponses font ressortir
async function refill(g) {
  const n = players(g);
  const like = GDIM.map((id, k) => [id, Math.min(...g.w.slice(0, n).map(w => w[10 + k]))]).filter(([, v]) => v > .4).sort((a, b) => b[1] - a[1]);
  if (!like.length || g.start === 'film') return;
  const P = { ...baseParams(g), ...(g.nanar ? {} : GOODP), sort_by: 'vote_count.desc' };
  if (g.start === 'style') return;
  const sets = [like[0][0]];
  if (like[1] && like[1][1] > like[0][1] * .6) sets.unshift(`${like[0][0]},${like[1][0]}`);
  const res = await Promise.all(sets.flatMap(gs => [1, 2].map(page => api('/discover/movie', { ...P, with_genres: gs, page }).catch(() => ({ results: [] })))));
  for (const r of res) for (const x of r.results || []) {
    if (!usable(x) || g.films[x.id] || (x.vote_count || 0) < g.minVc) continue;
    if (g.kids && !kidsGenres({ g: x.genre_ids || [] })) continue;
    const f = mk(x);
    if (g.nanar ? f.va > NANAR : f.va < GOOD) continue;
    f.c = f.x.map((v, i) => v - g.mean[i]);
    g.films[f.id] = f; g.ids.push(f.id); g.ans.push(f.id);
  }
}
// Le pronostic, et quelques autres en réserve, qui respectent durée et public
async function finish(g) {
  await refill(g);
  const order = [];
  for (const low of [false, true]) {
    const rank = answers(g, order, low).slice(0, 30);
    for (let k = 0; k < rank.length && order.length < 6; k += 8) {
      const batch = rank.slice(k, k + 8);
      await Promise.all(batch.map(f => enrich(f).catch(() => null)));
      for (const f of batch) { if (order.length < 6 && f.gn && valid(g, f)) order.push(f.id); else if (!(f.gn && valid(g, f))) g.bad.push(f.id) }
    }
    if (order.length >= 3 || g.nanar) break;
  }
  if (!order.length) throw new NoFilm();
  await preload(F(g, order[0]));
  g.order = order; g.tried = [];
  g.cur = order[0]; g.watched = null; g.screen = 'reveal'; g.countdown = true;
  watchFor(g.cur);
}
async function resolve(g, choices) {
  hist.push(JSON.stringify({ ...g, turn: 0, pending: null, screen: 'duel' }));
  choices.forEach((c, p) => vote(g, p, c));
  g.picks.push({ duel: g.duel.slice(), c: choices.slice() });
  if (g.round === TOTAL - 1) return finish(g);
  g.round++;
  if (!(await setDuel(g))) return finish(g);
  g.screen = g.mode === 'duo' ? 'verdict' : 'duel';
}

// Les films de la partie : des repères connus pour les duels, et les pronostics possibles
function baseParams(g) {
  const p = { include_adult: false, include_video: false, 'primary_release_date.lte': TODAY, 'with_runtime.gte': 60, 'vote_count.gte': 150 };
  if (g.time) p['with_runtime.lte'] = g.time;
  if (g.kids) { p.certification_country = 'US'; p['certification.lte'] = 'PG'; p.without_genres = NOKIDS.join(',') }
  if (g.nanar) { p['vote_average.lte'] = NANAR; p['vote_count.gte'] = 250 }
  return p;
}
const GOODP = { 'vote_average.gte': GOOD };
async function buildPool(g) {
  const B = baseParams(g), jobs = [], bonus = {};
  let liked = null, minVc = 300;
  let zone = B;
  const famous = (P, pages) => pages.forEach(page => jobs.push(['/discover/movie', { ...P, ...(g.nanar ? {} : { 'vote_average.gte': 6 }), sort_by: 'vote_count.desc', page }, 0]));
  const good = (P, pages, sort = 'vote_count.desc') => { if (!g.nanar) pages.forEach(page => jobs.push(['/discover/movie', { ...P, ...GOODP, sort_by: sort, page }, 0])) };
  if (g.start === 'film') {
    const id = g.liked.id;
    liked = mk(await api(`/movie/${id}`));
    jobs.push([`/movie/${id}/recommendations`, { page: 1 }, .9], [`/movie/${id}/recommendations`, { page: 2 }, .9], [`/movie/${id}/similar`, { page: 1 }, .3]);
    const P = { ...B, with_genres: liked.g.slice(0, 2).join('|') };
    zone = P;
    if (liked.g.length) { famous(P, [1, 2, 3]); good(P, [3, 4, 5]); good(P, [1], 'popularity.desc') }
  } else if (g.start === 'style') {
    const st = g.styles.map(k => STYLES.find(s => s.k === k)).filter(Boolean);
    const P = { ...B };
    if (st.some(s => s.lang)) { P.with_original_language = 'fr'; P['vote_count.gte'] = 60; minVc = 100 }
    if (st.some(s => s.before)) P['primary_release_date.lte'] = '1989-12-31';
    if (st.some(s => s.after)) { P['primary_release_date.gte'] = RECENT; P['vote_count.gte'] = 80; minVc = 100 }
    const gs = st.filter(s => s.g);
    if (gs.length === 1) P.with_genres = gs[0].g.join('|');
    if (gs.length === 2) {
      const or = gs.flatMap(s => s.g).join('|');
      const and = gs.every(s => s.g.length === 1) ? gs.map(s => s.g[0]).join(',') : '';
      P.with_genres = or;
      // Les films qui cochent les deux styles d'abord, quitte à descendre à 5/10
      if (and) { const first = await api('/discover/movie', { ...P, ...(g.nanar ? {} : { 'vote_average.gte': LOW }), with_genres: and, sort_by: 'vote_count.desc' }); if (first.total_results >= 12) P.with_genres = and }
    }
    zone = P;
    famous(P, g.nanar ? [1, 2, 3, 4, 5] : [1, 2, 3]);
    good(P, [1, 2, 3, 4]); good(P, [1, 2], 'popularity.desc');
  } else {
    famous(B, g.nanar ? [1, 2, 3, 4, 5, 6] : [1, 2, 3]);
    good(B, [2, 3, 4, 5, 6, 7]);
    good({ ...B, 'primary_release_date.gte': RECENT, 'vote_count.gte': 300 }, [1, 2], 'popularity.desc');
    good({ ...B, with_original_language: 'fr', 'vote_count.gte': 150 }, [1, 2]);
  }
  let done = 0;
  const res = await Promise.all(jobs.map(([path, params, b]) => api(path, params).then(r => { setProgress(++done / jobs.length); return [r, b] })));
  const goodCount = () => Object.values(g.films).filter(f => f.va >= GOOD && f.vc >= minVc).length;
  const take = (res, wide) => { for (const [r, b] of res) for (const x of r.results || []) {
    if (!usable(x) || (g.liked && x.id === g.liked.id)) continue;
    if ((x.vote_count || 0) < (b ? 100 : 60)) continue;
    if (g.kids && !kidsGenres({ g: x.genre_ids || [] })) continue;
    if (!g.films[x.id]) g.films[x.id] = Object.assign(mk(x), wide ? { wide: true } : {});
    if (b) bonus[x.id] = Math.max(bonus[x.id] || 0, b);
  } };
  take(res);
  if (!g.nanar && goodCount() < 20) {
    const more = [1, 2, 3].map(page => api('/discover/movie', { ...zone, 'vote_average.gte': LOW, sort_by: 'vote_count.desc', page }).then(r => [r, 0]).catch(() => [{ results: [] }, 0]));
    take(await Promise.all(more));
  }
  // Critères très étroits : des repères plus larges pour poser les questions (même genre, toutes époques),
  // le pronostic, lui, respecte tous les critères
  if (Object.keys(g.films).length < 40) {
    const W = { ...B, ...(zone.with_genres ? { with_genres: zone.with_genres } : {}) };
    const wide = [1, 2].map(page => api('/discover/movie', { ...W, ...(g.nanar ? {} : { 'vote_average.gte': 6 }), sort_by: 'vote_count.desc', page }).then(r => [r, 0]).catch(() => [{ results: [] }, 0]));
    take(await Promise.all(wide), true);
  }
  g.ids = Object.keys(g.films).map(Number);
  const all = g.ids.map(id => F(g, id));
  // Pronostics : bien notés (ou les ratés cultes), jamais déjà vus
  g.ans = all.filter(f => !f.wide && (g.nanar ? f.va <= NANAR : f.va >= GOOD && f.vc >= minVc)).map(f => f.id);
  const inAns = new Set(g.ans);
  g.low = g.nanar ? [] : all.filter(f => !f.wide && !inAns.has(f.id) && f.va > LOW && f.vc >= Math.min(minVc, 100)).map(f => f.id);
  // Repères : les plus connus de la réserve, pour qu'on les reconnaisse même sans les avoir vus
  const byFame = all.slice().sort((a, b) => b.vc - a.vc);
  g.probes = byFame.slice(0, Math.max(30, Math.round(byFame.length * .45))).map(f => f.id);
  // À partir d'un film aimé : d'abord les films que TMDB recommande à partir de lui
  if (liked) {
    const rec = byFame.filter(f => bonus[f.id] >= .9).slice(0, 30).map(f => f.id);
    if (rec.length >= 16) g.probes = [...rec, ...byFame.filter(f => !bonus[f.id]).slice(0, 12).map(f => f.id)];
  }
  const mean = Array.from({ length: D }, (_, i) => all.reduce((s, f) => s + f.x[i], 0) / (all.length || 1));
  for (const f of all) f.c = f.x.map((v, i) => v - mean[i]);
  g.mean = mean; g.minVc = minVc;
  if (liked) { const c = liked.x.map((v, i) => v - mean[i]); g.w = [c.map(v => 1.4 * v), c.map(v => 1.4 * v)] }
  g.bonus = bonus;
}

async function start() {
  if (busy) return;
  const nanar = prefs.night === 'nanar', st = nanar && prefs.start === 'film' ? 'surprise' : prefs.start;
  const g = { nanar, start: st, liked: st === 'film' ? prefs.liked : null, styles: st === 'style' ? prefs.styles.slice() : [], mode: prefs.mode, names: prefs.names.slice(), kids: prefs.kids, time: prefs.time, round: 0, w: [Array(D).fill(0), Array(D).fill(0)], bonus: {}, shown: [], bad: [], picks: [], films: {}, ids: [], ans: [], low: [], probes: [], screen: 'duel' };
  if (g.start === 'film' && !g.liked) { toast('Cherchez d’abord un film que vous avez aimé.'); app.querySelector('#q')?.focus(); return }
  if (g.start === 'style' && !g.styles.length) { toast('Choisissez au moins un style.'); return }
  busy = true; S = null; view = 'loading'; progress = 0; render();
  try {
    await buildPool(g);
    if (g.ans.length + g.low.length < 3 || g.probes.length < 12) { view = null; render(); toast('Pas assez de films pour ces critères. Essayez un autre style ou une autre durée.'); return }
    if (!(await setDuel(g))) { view = null; render(); toast('Pas assez de films pour ces critères. Essayez sans filtre ou un autre point de départ.'); return }
    hist.length = 0; view = null; S = g; render();
  } catch (e) { view = null; render(); fail(e, start) }
  finally { busy = false }
}
function fail(e, retry) {
  if (e instanceof KeyError) { S = null; view = 'key'; keyMsg = 'TMDB a refusé la clé. Vérifiez-la ou collez-en une autre.'; render(); return }
  if (e instanceof NoFilm) { toast('Plus aucun film à deviner pour ces critères. Rejouez avec un autre style ou sans filtre.'); return }
  console.error(e);
  toast('TMDB ne répond pas. Vérifiez la connexion et réessayez.', retry ? 'Réessayer' : '', retry);
}

// Écrans
const app = document.getElementById('app');
let demo = null, sugg = [], qSeq = 0, qTimer;
async function loadDemo() {
  try {
    const list = (await api('/trending/movie/week')).results.filter(usable).map(mk);
    if (list.length < 2) return;
    const a = list[Math.floor(Math.random() * Math.min(12, list.length))];
    demo = [a, opponent(a, list.slice(0, 20))];
    const st = app.querySelector('.stage');
    if (st) { st.innerHTML = stage(); fit() }
  } catch (e) { if (e instanceof KeyError) fail(e) }
}
const stage = () => demo ? `${poster(demo[0], 'w342')}<span class="vs">VS</span>${poster(demo[1], 'w342')}` : `${blank()}<span class="vs">VS</span>${blank()}`;
const radio = (nm, v, label, sub) => `<label><input type="radio" name="${nm}" value="${v}"${String(nm === 'start' && prefs.night === 'nanar' && prefs.start === 'film' ? 'surprise' : prefs[nm]) === String(v) ? ' checked' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></label>`;

function filmPanel() {
  const l = prefs.liked;
  if (l) return `<div class="liked">${l.poster ? `<img src="${IMG}w92${esc(l.poster)}" alt="">` : '<span></span>'}<span><b>${esc(nice(l.t))}</b><small>${l.y || ''} · des films dans le même esprit</small></span><button type="button" class="ghost" data-act="unlike">Changer</button></div>`;
  return `<input id="q" class="field" type="search" placeholder="Titre d’un film que vous avez aimé" autocomplete="off" aria-label="Rechercher un film" aria-controls="sugg"><div id="sugg" class="sugg" aria-live="polite"></div>`;
}
function stylePanel() {
  const full = prefs.styles.length >= 2;
  return `<div class="chips">${STYLES.map(s => { const on = prefs.styles.includes(s.k); return `<button type="button" class="chipbtn" data-act="style" data-k="${s.k}" aria-pressed="${on}"${full && !on ? ' disabled' : ''}>${s.l}</button>` }).join('')}</div><p class="hint">Un ou deux styles. Avec deux, on cherche d’abord les films qui cochent les deux.</p>`;
}
function home() {
  const inGame = S && S.screen === 'home' && S.picks.length > 0;
  const nanar = prefs.night === 'nanar', start = nanar && prefs.start === 'film' ? 'surprise' : prefs.start;
  return `<section class="home">
  <div class="intro">
    <h1>Popcorn</h1>
    <p class="lede">Six duels d’affiches, pas pour choisir entre les deux : pour deviner. Chaque réponse cerne un peu plus votre envie, puis Popcorn vous révèle un film que vous n’avez pas vu passer.</p>
  </div>
  <div class="stage" aria-hidden="true">${stage()}</div>
  <form id="setup">
    <fieldset><legend>Ce soir, on veut…</legend><div class="seg">
      ${radio('night', 'good', 'Un bon film', 'Noté 7/10 ou plus')}
      ${radio('night', 'nanar', 'Un nanar', 'Les ratés cultes')}
    </div></fieldset>
    <fieldset><legend>Par où on commence ?</legend><div class="seg${nanar ? '' : ' seg3'}">
      ${nanar ? '' : radio('start', 'film', 'Un film qu’on a aimé', 'On cerne ce qui vous a plu')}
      ${radio('start', 'style', 'Un style', nanar ? 'Action, SF, horreur…' : 'Comédie, thriller, SF…')}
      ${radio('start', 'surprise', 'Surprends-nous', 'On part de zéro')}
    </div></fieldset>
    <div class="panel" id="p-film"${start === 'film' ? '' : ' hidden'}>${filmPanel()}</div>
    <div class="panel" id="p-style"${prefs.start === 'style' ? '' : ' hidden'}>${stylePanel()}</div>
    <fieldset><legend>Qui choisit ?</legend><div class="seg">
      ${radio('mode', 'solo', 'Ensemble', 'Un vote par duel')}
      ${radio('mode', 'duo', 'À deux', 'Votes secrets, puis compromis')}
    </div></fieldset>
    <div class="names"${prefs.mode === 'duo' ? '' : ' hidden'}>
      <input id="n0" class="field" type="text" maxlength="16" autocomplete="off" placeholder="Prénom 1" aria-label="Prénom du joueur 1" value="${esc(prefs.names[0])}">
      <input id="n1" class="field" type="text" maxlength="16" autocomplete="off" placeholder="Prénom 2" aria-label="Prénom du joueur 2" value="${esc(prefs.names[1])}">
    </div>
    <fieldset><legend>Combien de temps ?</legend><div class="seg">
      ${radio('time', 0, 'Peu importe')}${radio('time', 120, '2 h max')}${radio('time', 105, '1 h 45 max')}
    </div></fieldset>
    <label class="check"><input type="checkbox" id="kids"${prefs.kids ? ' checked' : ''}><span>Avec des enfants</span></label>
    <div class="start">
      <button class="go" type="submit">${nanar ? 'Que le navet commence' : 'Lever le rideau'}</button>
      ${inGame ? '<button class="ghost" type="button" data-act="resume">Reprendre la partie</button>' : ''}
    </div>
    <p class="note">${seen.size ? `${seen.size} film${seen.size > 1 ? 's' : ''} déjà vu${seen.size > 1 ? 's' : ''}, écarté${seen.size > 1 ? 's' : ''} · <button type="button" class="link" data-act="reset-seen">Tout remettre en jeu</button> · ` : ''}<button type="button" class="link" data-act="key">Clé TMDB</button></p>
    <p class="credit">Films et affiches : <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a>. Ce site utilise l’API TMDB sans être approuvé ni certifié par TMDB.</p>
  </form>
  <div class="seats" aria-hidden="true"></div>
</section>`;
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
const loading = () => `<section class="center"><h2>On prépare la séance</h2><p>${S === null && prefs.start === 'film' && prefs.liked ? `Recherche de films dans l’esprit ${esc(ofTitle(nice(prefs.liked.t)))}…` : (prefs.night === 'nanar' ? 'Exhumation des ratés les plus célèbres…' : 'Sélection des films repères et des pronostics…')}</p><div class="reel" role="progressbar" aria-label="Chargement" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(progress * 100)}"><i style="width:${Math.round(progress * 100)}%"></i></div></section>`;
function setProgress(v) {
  progress = v;
  const bar = app.querySelector('.reel');
  if (bar) { bar.firstChild.style.width = `${Math.round(v * 100)}%`; bar.setAttribute('aria-valuenow', Math.round(v * 100)) }
}

const SOLO_ASK = ['Pas besoin de les avoir vus. Ce soir, plutôt l’ambiance de celui-ci ou de celui-là ?', 'Et entre ces deux-là, lequel ressemble le plus à votre soirée ?', 'Plutôt celui-ci ou celui-là ?', 'On commence à vous cerner. Et ici ?', 'Avant-dernière question : lequel ?', 'Dernière question avant le pronostic.'];
const DUO_ASK = ['pas besoin de les avoir vus. Ce soir, plutôt l’ambiance de celui-ci ou de celui-là ?', 'et entre ces deux-là ?', 'plutôt celui-ci ou celui-là ?', 'et ici ?', 'avant-dernière question : lequel ?', 'dernière question avant le pronostic.'];
const NANAR_ASK = ['Ce soir, quel genre de naufrage : plutôt celui-ci ou celui-là ?', 'Lequel vous fait le plus envie, au second degré ?', 'Plutôt ce désastre-ci ou celui-là ?', 'On sent venir votre nanar idéal. Et ici ?', 'Avant-dernière question : lequel ?', 'Dernière question avant le verdict.'];
function askText(g) {
  const duo = g.mode === 'duo';
  let base;
  if (g.round === 0 && g.start === 'film') base = `${duo ? 'qu’est-ce' : 'Qu’est-ce'} qui ${duo ? 't’a' : 'vous a'} plu dans ${esc(nice(g.liked.t))} ? Ce soir, plutôt l’ambiance de celui-ci ou de celui-là ?`;
  else if (g.round === 0 && g.start === 'style') base = `${duo ? 'côté' : 'Côté'} ${esc(g.styles.map(k => STYLES.find(s => s.k === k)?.l.toLowerCase()).join(' et '))}, pas besoin de les avoir vus : plutôt l’ambiance de celui-ci ou de celui-là ?`;
  else if (g.nanar) { base = NANAR_ASK[g.round]; if (duo) base = base[0].toLowerCase() + base.slice(1) }
  else base = (duo ? DUO_ASK : SOLO_ASK)[g.round];
  return duo ? `<b class="p${g.turn}">${esc(name(g, g.turn))}</b>, ${base}` : base;
}
const metaLine = f => [f.y, f.r ? dur(f.r) : '', f.d].filter(Boolean).map(esc).join(' · ');
const genreLine = f => [...(f.gn || f.g.map(id => GN[id]).filter(Boolean)).slice(0, 3), f.va ? `★ ${f.va.toFixed(1).replace('.', ',')}` : ''].filter(Boolean).map(esc).join(' · ');

function card(f, i, g) {
  return `<article class="card" data-p="${g.turn}">
    <button class="pick" type="button" data-act="pick" data-i="${i}" aria-label="Plutôt ${esc(nice(f.t))}">${poster(f)}<span class="info"><span class="t">${esc(nice(f.t))}</span><span class="meta">${metaLine(f)}</span><span class="meta">${genreLine(f)}</span><span class="pitch">${esc(nice(f.p))}</span></span></button>
  </article>`;
}
function duel(g) {
  const duo = g.mode === 'duo';
  const [a, b] = g.duel.map(id => F(g, id));
  const pips = Array.from({ length: TOTAL }, (_, i) => `<i class="${i < g.round ? 'done' : i === g.round ? 'now' : ''}"></i>`).join('');
  const canBack = hist.length > 0 || (duo && g.turn === 1);
  return `<section class="duel">
  <header class="bar">
    <button class="ghost" type="button" data-act="back"${canBack ? '' : ' disabled'}>Retour</button>
    <div class="round"><strong>Duel ${g.round + 1} sur ${TOTAL}</strong><div class="pips" aria-hidden="true">${pips}</div></div>
    <button class="ghost" type="button" data-act="quit">Quitter</button>
  </header>
  <p class="ask" tabindex="-1">${askText(g)}</p>
  <div class="arena">${card(a, 0, g)}<span class="vs" aria-hidden="true">VS</span>${card(b, 1, g)}</div>
  <div class="foot"><button class="ghost" type="button" data-act="pick" data-i="-1">Ni l’un ni l’autre</button><p class="hint">Au clavier : ← et →, ↓ pour aucun</p></div>
</section>`;
}
function handoff(g) {
  return `<section class="center handoff">
  <p>Vote de <b class="p0">${esc(name(g, 0))}</b> enregistré.</p>
  <h2>Passe le téléphone à <span class="p1">${esc(name(g, 1))}</span></h2>
  <p>${esc(name(g, 0))}, pas de coup d’œil.</p>
  <div class="btns"><button class="go" type="button" data-act="turn">C’est moi, ${esc(name(g, 1))}</button><button class="ghost" type="button" data-act="back">Revenir</button></div>
</section>`;
}
function verdict(g) {
  const { duel: d, c } = g.picks[g.picks.length - 1];
  const same = c[0] === c[1];
  const who = i => [0, 1].filter(p => c[p] === i).map(p => `<span class="p${p}">${esc(name(g, p))}</span>`).join(' et ');
  const fig = i => `<figure class="${c.includes(i) ? '' : 'no'}">${poster(F(g, d[i]), 'w342')}<figcaption>${who(i)}</figcaption></figure>`;
  const vetos = who(-1);
  const [title, sub] = same ? (c[0] < 0 ? ['Veto commun', 'Ni l’un ni l’autre, pour personne. C’est une réponse aussi.'] : ['D’accord !', 'Même envie, le pronostic se précise.']) : ['Désaccord', 'Chacun ses envies. Le pronostic cherchera un terrain d’entente.'];
  return `<section class="center">
  <h2>${title}</h2><p>${sub}</p>
  <div class="pair">${fig(0)}${fig(1)}</div>
  ${vetos && !same ? `<p>Ni l’un ni l’autre pour ${vetos}.</p>` : ''}
  <div class="btns"><button class="go" type="button" data-act="next">Duel suivant</button><button class="ghost" type="button" data-act="back">Revenir sur ce duel</button></div>
</section>`;
}

const MOOD1 = ['Fou rire obligatoire', 'Les nerfs à vif', 'Pied au plancher', 'Mouchoirs à portée de main', 'Neurones en éveil', 'Billet pour ailleurs'];
const MOOD2 = { '01': 'Rire jaune, sueurs froides', '02': 'Popcorn et cascades', '03': 'Feel-good assumé', '04': 'Humour grinçant', '05': 'Grande aventure, petits rires', '12': 'Montée d’adrénaline', '13': 'Le cœur qui bat', '14': 'Thriller à tiroirs', '15': 'Cauchemar en terre inconnue', '23': 'Épopée qui prend aux tripes', '24': 'Blockbuster qui fait réfléchir', '25': 'Grand spectacle', '34': 'Cinéma d’auteur, cœur ouvert', '35': 'Rêveur sentimental', '45': 'Voyage mental' };
function mood(w) {
  const pos = [0, 1, 2, 3, 4, 5].filter(i => w[i] > .3).sort((a, b) => w[b] - w[a]);
  if (!pos.length) return 'Humeur imprévisible';
  if (pos.length === 1 || w[pos[1]] < w[pos[0]] * .45) return MOOD1[pos[0]];
  return MOOD2[pos.slice(0, 2).sort().join('')];
}
const CHIPS = [[6, 'Plutôt récent', 'Plutôt classique'], [7, 'Plutôt français', 'Plutôt VO'], [8, 'Animation bienvenue', ''], [9, 'Valeurs sûres', '']];
const pct = v => Math.round(50 + 50 * Math.tanh(v / 2.5));
// « préféré X à Le Père Noël » devient « préféré X au Père Noël »
const toTitle = t => /^Les /.test(t) ? `aux ${t.slice(4)}` : /^Le /.test(t) ? `au ${t.slice(3)}` : `à ${t}`;
// « l’esprit de Intouchables » devient « l’esprit d’Intouchables », « de Le Prénom » devient « du Prénom »
const ofTitle = t => /^Les /.test(t) ? `des ${t.slice(4)}` : /^Le /.test(t) ? `du ${t.slice(3)}` : /^[AEIOUYÀÂÉÈÊÎÔÛ]/i.test(t) ? `d’${t}` : `de ${t}`;
function why(g, f) {
  const duo = g.mode === 'duo';
  const intro = g.liked ? `Point de départ : ${esc(nice(g.liked.t))}. ` : '';
  const ps = g.picks.filter(p => p.c[0] >= 0 && (!duo || p.c[0] === p.c[1]));
  if (!ps.length) return `<p class="why">${intro}${duo ? 'Vous n’avez été d’accord sur presque rien, mais ce film coche des cases pour vous deux.' : 'Vous avez tout refusé, alors on a pris le contre-pied de tout ce qu’on vous a montré.'}</p>`;
  const best = ps.sort((a, b) => dist(F(g, a.duel[a.c[0]]), f) - dist(F(g, b.duel[b.c[0]]), f)).slice(0, 2);
  const s = best.map(p => `<b>${esc(nice(F(g, p.duel[p.c[0]]).t))}</b> ${esc(toTitle(nice(F(g, p.duel[1 - p.c[0]]).t)))}`).join(', et ');
  return `<p class="why">${intro}${duo ? 'Deviné parce que vous avez tous les deux préféré' : 'Deviné parce que vous avez préféré'} ${s}${/[.!?…]$/.test(s.replace(/<[^>]+>/g, '')) ? '' : '.'}</p>`;
}

// Où le voir en France, et bande-annonce
const wp = new Map(), wpAsked = new Set();
async function watchFor(id) {
  if (wp.has(id)) return fillWatch(id);
  if (wpAsked.has(id)) return;
  wpAsked.add(id);
  try {
    const d = await api(`/movie/${id}`, { append_to_response: 'videos,watch/providers', include_video_language: 'fr,en' });
    const vids = (d.videos?.results || []).filter(v => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'));
    vids.sort((a, b) => (b.iso_639_1 === 'fr') - (a.iso_639_1 === 'fr') || (b.type === 'Trailer') - (a.type === 'Trailer') || (b.official === true) - (a.official === true));
    wp.set(id, { fr: d['watch/providers']?.results?.FR || null, trailer: vids[0]?.key || '' });
  } catch (e) { wp.set(id, { error: true }) }
  fillWatch(id);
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
function fillWatch(id) {
  const el = app.querySelector('#watch');
  if (el && S && S.screen === 'reveal' && S.cur === id) el.innerHTML = watchHTML(F(S, id));
}

function reveal(g) {
  const f = F(g, g.cur), duo = g.mode === 'duo', n = players(g);
  const kicker = g.cur !== g.order[0] ? (g.nanar ? 'Autre nanar :' : 'Autre pronostic :') : g.nanar ? `Votre nanar du soir${duo ? ', à tous les deux' : ''}` : duo ? 'Notre pronostic pour vous deux' : 'Notre pronostic pour ce soir';
  const watched = g.watched === g.cur;
  const avgW = g.w[0].map((v, i) => n === 2 ? (v + g.w[1][i]) / 2 : v);
  const chips = CHIPS.map(([i, hi, lo]) => avgW[i] > .5 ? hi : avgW[i] < -.5 ? lo : '').filter(Boolean);
  const bars = AX.map((lab, i) => `<div class="row"><span>${lab}</span><div class="tracks">${Array.from({ length: n }, (_, p) => `<div class="track"><i class="p${p}" style="width:${pct(g.w[p][i])}%"></i></div>`).join('')}</div></div>`).join('');
  const agree = g.picks.filter(p => p.c[0] === p.c[1]).length;
  const alts = g.order.filter(id => id !== g.cur && !g.tried.includes(id)).slice(0, 2).map(id => F(g, id));
  return `<section class="reveal${g.countdown ? '' : ' lit'}">
  <div class="hero">
    ${poster(f)}
    <div class="txt">
      <p class="kicker">${kicker}</p>
      <h2 tabindex="-1">${esc(nice(f.t))}</h2>
      <p class="meta">${metaLine(f)}</p>
      <p class="meta">${genreLine(f)}</p>
      ${!g.nanar && f.va < GOOD ? '<p class="small">Peu de films notés 7/10 ou plus pour ces critères : celui-ci est le mieux placé parmi ceux notés plus de 5.</p>' : ''}
      <p class="pitch">${esc(nice(f.p))}</p>
      ${why(g, f)}
      <div class="acts">
        <button class="go" type="button" data-act="${watched ? 'unwatch' : 'watch'}">${watched ? 'Bonne séance !' : 'On le regarde'}</button>
        ${watched ? '' : '<button class="ghost" type="button" data-act="seen">Déjà vu</button><button class="ghost" type="button" data-act="nope">Pas convaincus</button>'}
      </div>
      <p class="small">${watched ? 'Noté, il ne vous sera plus proposé. <button type="button" class="link" data-act="unwatch">Annuler</button>' : '<button type="button" class="link" data-act="back">Revenir à la dernière question</button> · <button type="button" class="link" data-act="replay">Rejouer</button>'}</p>
      <div class="watch" id="watch">${watchHTML(f)}</div>
    </div>
  </div>
  <div class="lower">
    <div>
      <p class="lab">${duo ? 'Vos humeurs du soir' : 'Votre humeur du soir'}</p>
      <div class="moods">${Array.from({ length: n }, (_, p) => `<h3${duo ? ` class="p${p}"` : ''}>${duo ? `${esc(name(g, p))} : ` : ''}${mood(g.w[p])}</h3>`).join('')}</div>
      <div class="bars">${bars}</div>
      ${chips.length ? `<div class="chips">${chips.map(c => `<span class="chip">${c}</span>`).join('')}</div>` : ''}
      ${duo ? `<p class="stat">D’accord sur <b>${agree} duel${agree > 1 ? 's' : ''} sur ${g.picks.length}</b>. ${agree / g.picks.length >= .8 ? 'Âmes sœurs cinéphiles.' : agree / g.picks.length >= .5 ? 'Belle entente.' : 'Des goûts… complémentaires.'}</p>` : ''}
    </div>
    <div>
      <h3>${alts.length ? 'Sinon, on a aussi deviné' : 'Plus d’autre pronostic'}</h3>
      ${alts.length ? '' : '<p class="small">Rejouez pour affiner.</p>'}
      <div class="planb">${alts.map(a => `<button class="mini" type="button" data-act="swap" data-id="${a.id}" aria-label="Choisir plutôt ${esc(nice(a.t))}">${poster(a, 'w185')}<span><span class="t">${esc(nice(a.t))}</span><span class="meta">${metaLine(a)}</span></span></button>`).join('')}</div>
    </div>
  </div>
  <p class="credit">Films et affiches : <a href="https://www.themoviedb.org/movie/${f.id}" target="_blank" rel="noopener noreferrer">TMDB</a>. Ce site utilise l’API TMDB sans être approuvé ni certifié par TMDB.</p>
</section>`;
}

let lastScreen = '';
function render() {
  const g = S;
  const scr = !apiKey || view === 'key' ? 'key' : view === 'loading' ? 'loading' : !g ? 'home' : g.screen;
  app.innerHTML = scr === 'key' ? keyScreen() : scr === 'loading' ? loading() : scr === 'home' ? home() : scr === 'handoff' ? handoff(g) : scr === 'verdict' ? verdict(g) : scr === 'reveal' ? reveal(g) : duel(g);
  const k = g && !['key', 'loading', 'home'].includes(scr) ? `${scr}-${g.round}-${g.turn}` : scr;
  if (k !== lastScreen) {
    window.scrollTo(0, 0);
    if (scr === 'key') app.querySelector('#key')?.focus();
    else if (scr !== 'home') app.querySelector('.ask, h2')?.focus({ preventScroll: true });
    lastScreen = k;
  }
  fit();
  if (scr === 'reveal') { if (g.countdown && !cd) countdown(); watchFor(g.cur) }
}

function pick(i) {
  const g = S;
  if (busy || !g || g.screen !== 'duel') return;
  busy = true;
  let anim = Promise.resolve();
  if (i >= 0 && !reduced()) { app.querySelectorAll('.card').forEach((c, k) => c.classList.add(k === i ? 'win' : 'lose')); anim = wait(420) }
  const slow = setTimeout(() => app.querySelector('.duel')?.classList.add('wait'), 700);
  const work = g.mode === 'duo' && g.turn === 0 ? Promise.resolve().then(() => { g.pending = i; g.screen = 'handoff' }) : resolve(g, g.mode === 'duo' ? [g.pending, i] : [i]);
  Promise.all([anim, work])
    .then(render, e => { if (S === g && hist.length) S = JSON.parse(hist.pop()); render(); fail(e) })
    .finally(() => { clearTimeout(slow); busy = false });
}

// Pronostic suivant : « Déjà vu » l'écarte pour de bon, « Pas convaincus » seulement pour cette fois
function nextGuess(mark) {
  const g = S;
  if (!g || g.screen !== 'reveal') return;
  const old = g.cur, next = g.order.find(id => id !== old && !g.tried.includes(id) && !seen.has(id));
  if (mark) { seen.add(old); saveSeen() }
  if (!next) { toast(mark ? 'Noté. Plus d’autre pronostic : rejouez pour affiner.' : 'Plus d’autre pronostic : rejouez pour affiner.'); if (mark) render(); return }
  g.tried.push(old); g.cur = next; g.watched = null;
  render(); watchFor(next);
  toast(mark ? `« ${nice(F(g, old).t)} » écarté, il ne reviendra plus.` : 'Voici notre pronostic suivant.', 'Annuler', () => {
    if (mark) { seen.delete(old); saveSeen() }
    if (S === g && g.cur === next) { g.tried = g.tried.filter(id => id !== old); g.cur = old; render() }
  });
}

function back() {
  const g = S;
  if (!g || busy) return;
  if (g.screen === 'handoff' || (g.screen === 'duel' && g.mode === 'duo' && g.turn === 1)) { g.turn = 0; g.pending = null; g.screen = 'duel'; return render() }
  if (!hist.length) return;
  endCountdown();
  S = JSON.parse(hist.pop());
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
  quit: () => { if (S.screen === 'reveal') S = null; else S.screen = 'home'; render() },
  resume: () => { S.screen = 'duel'; S.turn = 0; S.pending = null; render() },
  turn: () => { S.turn = 1; S.screen = 'duel'; render() },
  next: () => { S.screen = 'duel'; render() },
  watch: () => { seen.add(S.cur); saveSeen(); S.watched = S.cur; render() },
  unwatch: () => { seen.delete(S.cur); saveSeen(); S.watched = null; render() },
  replay: () => { S = null; start() },
  swap: b => { S.cur = +b.dataset.id; render() },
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
  else if (t.name === 'mode') { prefs.mode = t.value; app.querySelector('.names').hidden = t.value !== 'duo' }
  else if (t.name === 'time') prefs.time = +t.value;
  else if (t.id === 'kids') prefs.kids = t.checked;
  else return;
  savePrefs();
});
app.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'n0' || t.id === 'n1') { prefs.names[+t.id[1]] = t.value; savePrefs() }
  else if (t.id === 'q') search(t.value);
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
if (apiKey) loadDemo();
