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
const prefs = Object.assign({ night: 'good', start: 'surprise', liked: null, styles: [], time: 0, kids: false }, load('prefs', {}));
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
// Pas de téléfilm, pas de film sans affiche ni résumé, rien qui ne soit pas encore sorti
const usable = r => r && r.poster_path && r.overview && r.release_date && r.release_date <= TODAY && !r.adult && !(r.genre_ids || []).includes(10770);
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

// Le moteur : de film en film. Chaque duel propose deux films que TMDB recommande à partir du
// dernier film choisi, dans deux directions différentes. Le pronostic est le film le plus recommandé
// à partir de tout le parcours, en écartant ce qui ressemble aux films perdants.
let S = null, busy = false, cd = null, view = null, keyMsg = '', progress = 0;
const hist = [];
const FILMS = new Map();
const F = (g, id) => FILMS.get(id);
const keep = f => { if (!FILMS.has(f.id)) FILMS.set(f.id, f); return FILMS.get(f.id) };
const GOOD = 7, LOW = 5, NANAR = 5.5;
// À recommandation égale, un film moins vu passe devant un énorme succès ; pour un nanar, c'est l'inverse
let NANAR_GAME = false;
const fame = f => NANAR_GAME ? -.25 * Math.max(0, Math.log10(f.vc || 1) - 2.5) : .35 * Math.max(0, Math.log10(f.vc || 1) - 3.3);
const qual = (g, f) => g.nanar ? .2 * (NANAR - f.va) : .2 * (f.va - GOOD);

// Recommandations TMDB d'un film, et films similaires (moins fiables), mises en cache
const REC = new Map(), RD = new Map();
function loadRecs(id) {
  if (!REC.has(id)) {
    const get = (path, page) => api(path, { page }).catch(e => { if (e instanceof KeyError) throw e; return { results: [] } });
    const pr = Promise.all([get(`/movie/${id}/recommendations`, 1), get(`/movie/${id}/recommendations`, 2), get(`/movie/${id}/similar`, 1)]).then(([a, b, c]) => {
      const m = new Map();
      [[a, 1, 0], [b, .8, 20], [c, .35, 0]].forEach(([r, w, off]) => (r.results || []).forEach((x, k) => {
        if (!usable(x)) return;
        keep(mk(x));
        m.set(x.id, Math.max(m.get(x.id) || 0, w * (1 - (k + off) / 50)));
      }));
      RD.set(id, m);
      return m;
    });
    pr.catch(() => REC.delete(id));
    REC.set(id, pr);
  }
  return REC.get(id);
}
const lastPick = g => [...g.src].reverse().find(s => s.kind === 'pick' || s.kind === 'liked');
// Le poids de chaque film croisé : pour les duels, le dernier choix compte le plus ; pour le pronostic, tout le parcours
function scores(g, final) {
  const sc = new Map(), from = new Map();
  for (const s of g.src) {
    const base = s.kind === 'pick' || s.kind === 'liked' ? 1 : s.kind === 'lose' ? -.35 : -.6;
    const w = final ? base : base * .45 ** Math.max(0, g.round - 1 - s.round);
    for (const [id, v] of RD.get(s.id) || []) {
      sc.set(id, (sc.get(id) || 0) + w * v);
      if (w > 0) { if (!from.has(id)) from.set(id, []); from.get(id).push(s.id) }
    }
  }
  return { sc, from };
}
const used = g => new Set([...g.src.map(s => s.id), ...g.shown, ...g.bad]);
// Les films qu'on peut mettre en duel maintenant, du plus pertinent au moins pertinent
function candidates(g) {
  const u = used(g);
  const ok = f => f && !u.has(f.id) && !seen.has(f.id) && (g.nanar ? f.va <= 6 : f.va >= 6.5 && f.vc >= 100) && (!g.kids || kidsGenres(f));
  const list = lastPick(g)
    ? [...scores(g, false).sc].filter(([, v]) => v > 0).map(([id, v]) => [F(g, id), v])
    : g.seed.map(id => [F(g, id), .5]);
  return list.filter(([f]) => ok(f)).map(([f, v]) => [f, v + .5 * qual(g, f) - fame(f) + Math.random() * .08]).sort((a, b) => b[1] - a[1]);
}
// Deux films proches de votre parcours, mais qui partent dans deux directions (genres, époque)
const gdist = (a, b) => {
  const inter = a.g.filter(x => b.g.includes(x)).length, uni = new Set([...a.g, ...b.g]).size || 1;
  return 1 - inter / uni + .5 * Math.min(1, Math.abs(a.y - b.y) / 30);
};
function nextDuel(g) {
  const top = candidates(g).slice(0, 20);
  if (top.length < 2) return null;
  const a = top[Math.floor(Math.random() ** 2 * Math.min(4, top.length))][0];
  let b = null, bs = -1;
  top.forEach(([f], k) => { if (f !== a) { const s = (.15 + gdist(a, f)) * (1 - .6 * k / top.length) * (.85 + Math.random() * .3); if (s > bs) { bs = s; b = f } } });
  return Math.random() < .5 ? [a.id, b.id] : [b.id, a.id];
}
// Plus assez de recommandations : on complète avec des films du même genre que le dernier choix
async function widen(g, id = lastPick(g)?.id) {
  if (!id) return;
  const f = F(g, id), m = RD.get(id) || new Map();
  const P = { ...baseParams(g), with_genres: f.g.slice(0, 2).join(','), sort_by: 'vote_count.desc', ...(g.nanar ? {} : { 'vote_average.gte': 6.5 }) };
  const res = await Promise.all([1, 2].map(page => api('/discover/movie', { ...P, page })));
  res.forEach(r => (r.results || []).forEach(x => { if (usable(x) && !m.has(x.id)) { keep(mk(x)); m.set(x.id, .3) } }));
  RD.set(id, m);
}
// Détails TMDB (durée, public) vérifiés d'un coup pour les films susceptibles de sortir
async function screen(g, list, probe) {
  if (!g.kids && !(g.time && !probe)) return;
  await Promise.all(list.filter(f => !f.gn).slice(0, 16).map(f => enrich(f).catch(() => null)));
  for (const f of list) if (f.gn && !valid(g, f, probe) && !g.bad.includes(f.id)) g.bad.push(f.id);
}
// Prépare le prochain duel, vérifie le public avec les détails TMDB, précharge les affiches
async function setDuel(g) {
  await Promise.all(g.src.map(s => loadRecs(s.id)));
  for (let tries = 0; tries < 30; tries++) {
    await screen(g, candidates(g).slice(0, 16).map(([f]) => f), true);
    let duel = nextDuel(g);
    if (!duel && !g.widened) { g.widened = true; await widen(g); duel = nextDuel(g) }
    if (!duel) return false;
    const fs = duel.map(id => F(g, id));
    await Promise.all(fs.map(enrich));
    const bad = fs.filter(f => !valid(g, f, true));
    bad.forEach(f => g.bad.push(f.id));
    if (bad.length) continue;
    await Promise.all(duel.map(id => preload(F(g, id))));
    g.duel = duel; g.shown.push(...duel);
    return true;
  }
  return false;
}
function vote(g, i) {
  const [a, b] = g.duel;
  if (i < 0) g.src.push({ id: a, kind: 'veto', round: g.round }, { id: b, kind: 'veto', round: g.round });
  else g.src.push({ id: g.duel[i], kind: 'pick', round: g.round }, { id: g.duel[1 - i], kind: 'lose', round: g.round });
}
// Le pronostic : le plus recommandé à partir de tout le parcours, bien noté, pas déjà montré
async function finish(g) {
  await Promise.all(g.src.map(s => loadRecs(s.id)));
  let { sc, from } = scores(g, true);
  const u = used(g);
  // Trop peu de candidats dans les recommandations (fréquent pour les nanars) : on complète avec le même genre
  const pool = [...sc].filter(([id, v]) => v > 0 && !u.has(id) && (g.nanar ? F(g, id).va <= NANAR : F(g, id).va >= GOOD)).length;
  if (pool < 10) {
    await Promise.all(g.src.filter(s => s.kind === 'pick' || s.kind === 'liked').slice(-3).map(s => widen(g, s.id).catch(() => null)));
    ({ sc, from } = scores(g, true));
  }
  const tiers = g.nanar ? [f => f.va <= NANAR && f.vc >= 300, f => f.va <= 6.3] : [f => f.va >= GOOD && f.vc >= 150, f => f.va > LOW];
  const order = [];
  for (const tier of tiers) {
    const rank = [...sc].filter(([id, v]) => v > 0 && !u.has(id) && !seen.has(id) && !order.includes(id) && tier(F(g, id)))
      .map(([id, v]) => [F(g, id), v + qual(g, F(g, id)) - fame(F(g, id))]).sort((a, b) => b[1] - a[1]).map(o => o[0]).slice(0, 30);
    for (let k = 0; k < rank.length && order.length < 6; k += 8) {
      const batch = rank.slice(k, k + 8);
      await Promise.all(batch.map(f => enrich(f).catch(() => null)));
      for (const f of batch) { if (order.length < 6 && f.gn && valid(g, f)) order.push(f.id); else if (!(f.gn && valid(g, f))) g.bad.push(f.id) }
    }
    if (order.length >= 3) break;
  }
  if (!order.length) throw new NoFilm();
  await preload(F(g, order[0]));
  g.order = order; g.tried = []; g.why = Object.fromEntries(order.map(id => [id, from.get(id) || []]));
  g.cur = order[0]; g.watched = null; g.screen = 'reveal'; g.countdown = true;
  watchFor(g.cur);
}
async function resolve(g, i) {
  hist.push(JSON.stringify({ ...g, screen: 'duel' }));
  vote(g, i);
  g.picks.push({ duel: g.duel.slice(), c: i });
  if (g.round === TOTAL - 1) return finish(g);
  g.round++; g.widened = false;
  if (!(await setDuel(g))) return finish(g);
}

// Point de départ sans film aimé : quelques films bien notés du style choisi, ou de tous styles,
// en évitant les énormes succès que tout le monde a vus
function baseParams(g) {
  const p = { include_adult: false, include_video: false, 'primary_release_date.lte': TODAY, 'with_runtime.gte': 60, 'vote_count.gte': 150 };
  if (g.time) p['with_runtime.lte'] = g.time;
  if (g.kids) { p.certification_country = 'US'; p['certification.lte'] = 'PG'; p.without_genres = NOKIDS.join(',') }
  if (g.nanar) { p['vote_average.lte'] = NANAR; p['vote_count.gte'] = 250 }
  return p;
}
async function buildSeed(g) {
  const P = { ...baseParams(g), ...(g.nanar ? {} : { 'vote_average.gte': 6.8, 'vote_count.gte': 800, 'vote_count.lte': 9000 }) };
  if (g.start === 'style') {
    const st = g.styles.map(k => STYLES.find(s => s.k === k)).filter(Boolean);
    if (st.some(s => s.lang)) { P.with_original_language = 'fr'; P['vote_count.gte'] = 60 }
    if (st.some(s => s.before)) P['primary_release_date.lte'] = '1989-12-31';
    if (st.some(s => s.after)) { P['primary_release_date.gte'] = RECENT; P['vote_count.gte'] = 80 }
    const gs = st.filter(s => s.g);
    if (gs.length === 1) P.with_genres = gs[0].g.join('|');
    if (gs.length === 2) {
      const and = gs.every(s => s.g.length === 1) ? gs.map(s => s.g[0]).join(',') : '';
      P.with_genres = gs.flatMap(s => s.g).join('|');
      if (and) { const first = await api('/discover/movie', { ...P, with_genres: and, sort_by: 'vote_count.desc' }); if (first.total_results >= 12) P.with_genres = and }
    }
  }
  const jobs = [['vote_count.desc', 1], ['vote_count.desc', 2], ['popularity.desc', 1]];
  let done = 0;
  const res = await Promise.all(jobs.map(([sort_by, page]) => api('/discover/movie', { ...P, sort_by, page }).then(r => { setProgress(++done / jobs.length); return r })));
  const ids = new Set();
  res.forEach(r => (r.results || []).forEach(x => { if (usable(x) && (!g.kids || kidsGenres({ g: x.genre_ids || [] }))) { keep(mk(x)); ids.add(x.id) } }));
  g.seed = [...ids];
}

async function start() {
  if (busy) return;
  const nanar = prefs.night === 'nanar', st = nanar && prefs.start === 'film' ? 'surprise' : prefs.start;
  const g = { nanar, start: st, liked: st === 'film' ? prefs.liked : null, styles: st === 'style' ? prefs.styles.slice() : [], kids: prefs.kids, time: prefs.time, round: 0, src: [], seed: [], shown: [], bad: [], picks: [], screen: 'duel' };
  if (g.start === 'film' && !g.liked) { toast('Cherchez d’abord un film que vous avez aimé.'); app.querySelector('#q')?.focus(); return }
  if (g.start === 'style' && !g.styles.length) { toast('Choisissez au moins un style.'); return }
  busy = true; S = null; view = 'loading'; progress = 0; render();
  NANAR_GAME = g.nanar;
  try {
    if (g.liked) {
      const lf = keep(mk(await api(`/movie/${g.liked.id}`)));
      g.src.push({ id: lf.id, kind: 'liked', round: -1 });
      setProgress(.5);
    } else {
      await buildSeed(g);
      if (g.seed.length < 6) { view = null; render(); toast('Pas assez de films pour ces critères. Essayez un autre style ou une autre durée.'); return }
    }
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
    <p class="lede">Six duels d’affiches, de film en film : après chaque choix, Popcorn propose deux films dans sa lignée. À la fin, il devine le film de ce soir à partir de tout votre parcours.</p>
  </div>
  <div class="stage" aria-hidden="true">${stage()}</div>
  <form id="setup">
    <fieldset><legend>Ce soir, on veut…</legend><div class="seg">
      ${radio('night', 'good', 'Un bon film', 'Noté 7/10 ou plus')}
      ${radio('night', 'nanar', 'Un nanar', 'Les ratés cultes')}
    </div></fieldset>
    <fieldset><legend>Par où on commence ?</legend><div class="seg${nanar ? '' : ' seg3'}">
      ${nanar ? '' : radio('start', 'film', 'Un film qu’on a aimé', 'On part de lui')}
      ${radio('start', 'style', 'Un style', nanar ? 'Action, SF, horreur…' : 'Comédie, thriller, SF…')}
      ${radio('start', 'surprise', 'Surprends-nous', 'Des films bien notés de tous styles')}
    </div></fieldset>
    <div class="panel" id="p-film"${start === 'film' ? '' : ' hidden'}>${filmPanel()}</div>
    <div class="panel" id="p-style"${prefs.start === 'style' ? '' : ' hidden'}>${stylePanel()}</div>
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
const loading = () => `<section class="center"><h2>On prépare la séance</h2><p>${S === null && prefs.start === 'film' && prefs.liked ? `Recherche de films dans la lignée ${esc(ofTitle(nice(prefs.liked.t)))}…` : (prefs.night === 'nanar' ? 'Exhumation des ratés les plus célèbres…' : 'Sélection des premiers films…')}</p><div class="reel" role="progressbar" aria-label="Chargement" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(progress * 100)}"><i style="width:${Math.round(progress * 100)}%"></i></div></section>`;
function setProgress(v) {
  progress = v;
  const bar = app.querySelector('.reel');
  if (bar) { bar.firstChild.style.width = `${Math.round(v * 100)}%`; bar.setAttribute('aria-valuenow', Math.round(v * 100)) }
}

function askText(g) {
  const last = lastPick(g);
  const veto = g.picks.length && g.picks[g.picks.length - 1].c < 0;
  const end = g.round === TOTAL - 1 ? ' Dernier choix avant le pronostic.' : '';
  if (!last) return (g.start === 'style'
    ? `Côté ${esc(g.styles.map(k => STYLES.find(s => s.k === k)?.l.toLowerCase()).join(' et '))} : lequel vous tente le plus ?`
    : g.nanar ? 'Pour commencer : quel naufrage vous tente le plus ?' : 'Pour commencer : lequel vous tente le plus ?') + end;
  if (veto) return `Ni l’un ni l’autre. Autre chose dans la lignée ${ofBold(nice(F(g, last.id).t))} ?${end}`;
  if (last.kind === 'liked') return `Dans la lignée ${ofBold(nice(F(g, last.id).t))} : lequel vous tente le plus ?${end}`;
  const lt = nice(F(g, last.id).t);
  return `Vous avez choisi <b>${esc(lt)}</b>${/[.!?…]$/.test(lt) ? '' : '.'} Dans sa lignée, lequel maintenant ?${end}`;
}
const metaLine = f => [f.y, f.r ? dur(f.r) : '', f.d].filter(Boolean).map(esc).join(' · ');
const genreLine = f => [...(f.gn || f.g.map(id => GN[id]).filter(Boolean)).slice(0, 3), f.va ? `★ ${f.va.toFixed(1).replace('.', ',')}` : ''].filter(Boolean).map(esc).join(' · ');

function card(f, i, g) {
  return `<article class="card">
    <button class="pick" type="button" data-act="pick" data-i="${i}" aria-label="Plutôt ${esc(nice(f.t))}">${poster(f)}<span class="info"><span class="t">${esc(nice(f.t))}</span><span class="meta">${metaLine(f)}</span><span class="meta">${genreLine(f)}</span><span class="pitch">${esc(nice(f.p))}</span></span></button>
  </article>`;
}
function duel(g) {
  const [a, b] = g.duel.map(id => F(g, id));
  const pips = Array.from({ length: TOTAL }, (_, i) => `<i class="${i < g.round ? 'done' : i === g.round ? 'now' : ''}"></i>`).join('');
  const canBack = hist.length > 0;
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
// « l’esprit de Intouchables » devient « l’esprit d’Intouchables », « de Le Prénom » devient « du Prénom »
const ofTitle = t => /^Les /.test(t) ? `des ${t.slice(4)}` : /^Le /.test(t) ? `du ${t.slice(3)}` : /^[AEIOUYÀÂÉÈÊÎÔÛ]/i.test(t) ? `d’${t}` : `de ${t}`;
// « Recommandé à partir de A, B et C » : les films du parcours d'où vient le pronostic
const andList = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} et ${a[a.length - 1]}`;
const ofBold = t => { const o = ofTitle(t), k = o.length - (/^(des|du) /.test(o) ? o.length - o.indexOf(' ') - 1 : t.length); return `${esc(o.slice(0, k))}<b>${esc(o.slice(k))}</b>` };
function why(g, f) {
  const src = (g.why?.[f.id] || []).filter((id, k, a) => a.indexOf(id) === k);
  const picks = src.filter(id => g.src.some(s => s.id === id && s.kind === 'pick')).map(id => nice(F(g, id).t));
  const liked = g.liked && src.includes(g.liked.id) ? nice(g.liked.t) : '';
  if (!picks.length && !liked) return '<p class="why">Vous avez écarté tout ce qu’on vous a montré : voici un film dans une autre direction.</p>';
  if (!picks.length) return `<p class="why">Recommandé à partir ${ofBold(liked)}, votre point de départ.</p>`;
  const list = `${ofBold(picks[0])}${picks.length > 1 ? `${picks.length > 2 ? ', ' : ' et '}${andList(picks.slice(1).map(t => `<b>${esc(t)}</b>`))}` : ''}`;
  return `<p class="why">Recommandé à partir ${list}, que vous avez ${picks.length > 1 ? 'choisis' : 'choisi'}${liked ? ` (point de départ : <b>${esc(liked)}</b>)` : ''}.</p>`;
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
  const f = F(g, g.cur);
  const kicker = g.cur !== g.order[0] ? (g.nanar ? 'Autre nanar :' : 'Autre pronostic :') : g.nanar ? 'Votre nanar du soir' : 'Notre pronostic pour ce soir';
  const watched = g.watched === g.cur;
  const from = new Set(g.why?.[f.id] || []);
  const path = g.src.filter(s => s.kind === 'pick' || s.kind === 'liked').map(s => F(g, s.id));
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
      <h3>Votre parcours</h3>
      <ol class="path">${path.map((p, k) => `<li class="${from.has(p.id) ? 'hit' : ''}">${poster(p, 'w185')}<span><span class="t">${esc(nice(p.t))}</span><span class="meta">${k === 0 && g.liked ? 'Point de départ' : `Duel ${g.src.find(s => s.id === p.id).round + 1}`}${from.has(p.id) ? ' · mène au pronostic' : ''}</span></span></li>`).join('')}</ol>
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
  app.innerHTML = scr === 'key' ? keyScreen() : scr === 'loading' ? loading() : scr === 'home' ? home() : scr === 'reveal' ? reveal(g) : duel(g);
  const k = g && !['key', 'loading', 'home'].includes(scr) ? `${scr}-${g.round}` : scr;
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
  Promise.all([anim, resolve(g, i)])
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
  resume: () => { S.screen = 'duel'; render() },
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
  else if (t.name === 'time') prefs.time = +t.value;
  else if (t.id === 'kids') prefs.kids = t.checked;
  else return;
  savePrefs();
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
if (apiKey) loadDemo();
