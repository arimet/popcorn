// Le moteur de Popcorn : une « carte des goûts » apprise sur des millions de notes MovieLens.
// Chaque film y est un point ; deux films proches plaisent aux mêmes spectateurs.
// Chaque duel oppose deux films de votre zone qui diffèrent sur un trait d'ambiance (sombre ou drôle,
// tendu ou contemplatif…). Votre choix vous déplace sur la carte, la zone se resserre, et le pronostic
// est le film le plus proche de vous, jamais montré pendant la partie.
// Méthode : élicitation de préférences par choix (Loepp et al., CHI 2014 ; Graus et Willemsen, RecSys 2015).

export const TOTAL = 6;
const sig = v => 1 / (1 + Math.exp(-v));

// Genres MovieLens (masque de bits) utiles aux filtres
const G = name => 1 << ['Action', 'Adventure', 'Animation', 'Children', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Fantasy', 'Film-Noir', 'Horror', 'Musical', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller', 'War', 'Western'].indexOf(name);
export const STYLE_RULES = {
  comedie: { g: G('Comedy') }, action: { g: G('Action') }, aventure: { g: G('Adventure') }, animation: { g: G('Animation') },
  policier: { g: G('Crime') | G('Film-Noir') }, thriller: { g: G('Thriller') }, horreur: { g: G('Horror') }, sf: { g: G('Sci-Fi') },
  fantastique: { g: G('Fantasy') }, romance: { g: G('Romance') }, drame: { g: G('Drama') }, histoire: { g: G('War') },
  musical: { g: G('Musical') }, western: { g: G('Western') }, docu: { g: G('Documentary') },
  francais: { lang: 'fr' }, classique: { before: 1990 }, recent: { after: 2015 }
};
const KIDS_NO = G('Horror') | G('Crime') | G('Thriller') | G('War') | G('Film-Noir');
// Étiquettes d'ambiance (sombre, drôle, tendu…) : elles décrivent mieux un duel que les thèmes (prison, espace…)
const MOOD = new Set([...Array(38).keys(), 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 78, 79, 97]);
const NOLABEL = new Set([16, 32, 37, 52, 98]); // culte, nanar culte, grande BO, « family » (ambigu), indé : pas des envies

export function loadData(j) {
  const n = j.tmdb.length, k = j.k, T = j.tags.length;
  const raw = Uint8Array.from(atob(j.vec), c => c.charCodeAt(0));
  const vec = new Float32Array(n * k);
  for (let i = 0; i < n * k; i++) vec[i] = (raw[i] > 127 ? raw[i] - 256 : raw[i]) / 127;
  const packed = Uint8Array.from(atob(j.tag), c => c.charCodeAt(0)), half = Math.ceil(T / 2);
  const tag = new Uint8Array(n * T);
  for (let i = 0; i < n; i++) for (let t = 0; t < T; t++) {
    const b = packed[i * half + (t >> 1)];
    tag[i * T + t] = t & 1 ? b & 15 : b >> 4;
  }
  const byTmdb = new Map(j.tmdb.map((id, i) => [id, i]));
  const lang = (j.lang || []).map(x => j.langs[x]);
  return { n, k, T, guessed: new Set(j.nog || []), est: new Set(j.est || []), lang, runtime: j.runtime || [], vec, tag, tagNames: j.tags, tmdb: j.tmdb, title: j.title, year: j.year, genre: j.genre, note: j.note, votes: j.votes, byTmdb };
}

const dotv = (D, i, u) => { let s = 0; const o = i * D.k; for (let d = 0; d < D.k; d++) s += D.vec[o + d] * u[d]; return s };
const diff = (D, a, b) => { const d = new Float32Array(D.k); for (let x = 0; x < D.k; x++) d[x] = D.vec[a * D.k + x] - D.vec[b * D.k + x]; return d };
const tg = (D, i, t) => D.tag[i * D.T + t];
export const cosine = (D, i, j) => { let s = 0; for (let d = 0; d < D.k; d++) s += D.vec[i * D.k + d] * D.vec[j * D.k + d]; return s };

// Les films en jeu selon les réglages : bon film ou nanar, style, enfants
export function newGame(D, opts) {
  const { nanar = false, styles = [], kids = false, liked = -1, time = 0, era = 0, french = false } = opts;
  const okStyle = (i, s) => {
    const r = STYLE_RULES[s];
    if (!r) return true;
    if (r.g) return (D.genre[i] & r.g) !== 0;
    if (r.lang) return D.lang[i] === r.lang;
    if (r.before) return D.year[i] < r.before;
    if (r.after) return D.year[i] >= r.after;
    return true;
  };
  const base = [];
  for (let i = 0; i < D.n; i++) {
    if (i === liked || (D.lang.length && !D.lang[i] && !D.runtime[i])) continue; // fiche TMDB disparue
    // Pas de courts ni moyens métrages, pas de documentaires sauf si on les demande
    if ((D.runtime[i] && D.runtime[i] < 60) || ((D.genre[i] & G('Documentary')) && !styles.includes('docu'))) continue;
    if (kids && !kidsFit(D, i)) continue;
    if ((era && D.year[i] < era) || (french && D.lang[i] !== 'fr')) continue;
    // Un genre choisi (comédie, aventure…) sans enfants : pas de dessins animés pour petits, sauf si on demande l'animation
    if (styles.length && !kids && !styles.includes('animation') && (D.genre[i] & G('Children'))) continue;
    base.push(i);
  }
  let pool = base;
  if (styles.length) {
    const and = base.filter(i => styles.every(s => okStyle(i, s)));
    pool = and.length >= 25 || styles.length === 1 ? and : base.filter(i => styles.some(s => okStyle(i, s)));
  }
  // Pronostics : notés 7/10 ou plus (ou les ratés célèbres) ; repli à 6,4 s'il en manque
  const good = i => nanar ? D.note[i] <= 5.6 && D.votes[i] >= 600 : D.note[i] >= 7;
  const fair = i => nanar ? D.note[i] <= 6.2 && D.votes[i] >= 400 : D.note[i] >= 6.4;
  const fits = i => !time || !D.runtime[i] || D.runtime[i] <= time;
  const short = pool.filter(fits);
  let ans = short.filter(good);
  if (ans.length < 40) ans = short.filter(fair);
  if (ans.length < 40 && !nanar) ans = short.filter(i => D.note[i] > 5);
  // Duels : des films de la même famille, plutôt bien notés, sans forcément être des pépites
  const duelPool = pool.filter(i => nanar ? D.note[i] <= 6.4 : D.note[i] >= 6.2);
  const u = new Float32Array(D.k);
  if (liked >= 0) for (let d = 0; d < D.k; d++) u[d] = 2.2 * D.vec[liked * D.k + d];
  return { nanar, liked, pool, ans, duelPool, u, round: 0, shown: new Set(), bad: new Set(), picks: [], dna: [] };
}

// Ce qu'on sait d'avance d'un film : sa note, et un léger malus pour les énormes succès (déjà vus par tout le monde)
// Pour un bon film, léger avantage aux films récents (on cherche le film de ce soir, pas seulement un classique)
const fresh = (D, i) => Math.min(1, Math.max(0, (D.year[i] - 1990) / 30));
const RECENCY = .25;
const prior = (D, g, i, final) => (g.nanar ? .35 * (5.6 - D.note[i]) : .35 * (D.note[i] - 7)) + (final && !g.nanar ? RECENCY * fresh(D, i) - .22 * Math.max(0, Math.log10(D.votes[i]) - 3.9) : 0);
export const score = (D, g, i, final) => dotv(D, i, g.u) + prior(D, g, i, final);

// Combien de films restent vraiment en course (nombre effectif, à la manière d'Akinator)
export function inRace(D, g, seen = new Set()) {
  const s = g.ans.filter(i => !g.shown.has(i) && !seen.has(i)).map(i => score(D, g, i, true));
  if (!s.length) return 0;
  const mx = Math.max(...s), beta = 4;
  let z = 0, h = 0;
  for (const v of s) z += Math.exp(beta * (v - mx));
  for (const v of s) { const p = Math.exp(beta * (v - mx)) / z; if (p > 0) h -= p * Math.log(p) }
  return Math.max(1, Math.round(Math.exp(h)));
}

// Avec des enfants : films pour enfants, ou animation familiale, sans violence ni frayeur
function kidsFit(D, i) {
  const g = D.genre[i];
  if (g & KIDS_NO) return false;
  if (tg(D, i, 2) >= 8 || tg(D, i, 62) >= 8 || tg(D, i, 27) >= 6 || tg(D, i, 26) >= 8) return false;
  return (g & G('Children')) !== 0 || ((g & G('Animation')) !== 0 && tg(D, i, 52) >= 5);
}

// Les traits qui distinguent a de b (au moins 4 crans sur 15 d'écart). Les ambiances passent avant les thèmes ;
// pour les films récents, dont les étiquettes sont estimées d'après leurs voisins, on s'en tient aux ambiances.
export function contrast(D, a, b, n = 2) {
  const out = [], guess = D.guessed.has(a) || D.guessed.has(b);
  for (let t = 0; t < D.T; t++) {
    if (NOLABEL.has(t) || (guess && !MOOD.has(t))) continue;
    const v = tg(D, a, t) - tg(D, b, t);
    if (v >= 4) out.push([t, v + tg(D, a, t) * .3 + (MOOD.has(t) ? 2 : 0)]);
  }
  return out.sort((x, y) => y[1] - x[1]).slice(0, n).map(x => x[0]);
}

const ZONE = [0, 260, 140, 80, 45, 28];
// Le prochain duel : deux films de votre zone, assez différents pour que le choix dise quelque chose,
// et dont on ne devine pas d'avance lequel vous préférerez
export function nextDuel(D, g, seen = new Set(), rnd = Math.random) {
  const free = g.duelPool.filter(i => !g.shown.has(i) && !g.bad.has(i) && !seen.has(i));
  if (free.length < 2) return null;
  let zone = free;
  const zn = ZONE[g.round] || 28;
  if (zn) zone = free.map(i => [i, score(D, g, i, false)]).sort((x, y) => y[1] - x[1]).slice(0, Math.max(zn, 12)).map(x => x[0]);
  // Pour mesurer l'utilité d'un duel : les pronostics encore en course
  const top = g.ans.filter(i => !g.shown.has(i)).map(i => [i, score(D, g, i, true)]).sort((x, y) => y[1] - x[1]).slice(0, Math.max(40, zn * 2 || 400)).map(x => x[0]);
  // Repères reconnaissables : on préfère des films assez connus pour les duels
  const fameW = i => Math.min(1, Math.log10(D.votes[i]) / 4.2);
  let best = null, bs = -1;
  for (let t = 0; t < 500; t++) {
    const a = zone[Math.floor(rnd() * zone.length)], b = zone[Math.floor(rnd() * zone.length)];
    if (a === b) continue;
    const d = diff(D, a, b);
    let nd = 0; for (const x of d) nd += x * x; nd = Math.sqrt(nd);
    if (nd < .5) continue;
    const ca = contrast(D, a, b, 1), cb = contrast(D, b, a, 1);
    if (!ca.length || !cb.length) continue;
    let m = 0, m2 = 0;
    for (const i of top) { const p = dotv(D, i, d) / nd; m += p; m2 += p * p }
    m /= top.length; const split = Math.sqrt(Math.max(0, m2 / top.length - m * m));
    let ud = 0; for (let x = 0; x < D.k; x++) ud += g.u[x] * d[x];
    const q = sig(1.5 * ud);
    const unsure = 4 * q * (1 - q);
    const s = split * (.35 + unsure) * Math.min(1, nd / 1.1) * fameW(a) * fameW(b) * (.85 + rnd() * .3);
    if (s > bs) { bs = s; best = [a, b] }
  }
  return best;
}

// Votre choix vous déplace sur la carte ; « ni l'un ni l'autre » vous éloigne des deux
export function choose(D, g, duel, i) {
  const [a, b] = duel;
  if (i < 0) {
    for (let d = 0; d < D.k; d++) g.u[d] -= .6 * (D.vec[a * D.k + d] + D.vec[b * D.k + d]);
  } else {
    const w = i ? b : a, l = i ? a : b, d = diff(D, w, l);
    let s = 0; for (let x = 0; x < D.k; x++) s += g.u[x] * d[x];
    const gr = 2.2 * (1 - sig(1.5 * s));
    for (let x = 0; x < D.k; x++) g.u[x] += gr * d[x];
    g.dna.push(...contrast(D, w, l, 2));
  }
  g.picks.push({ duel: duel.slice(), c: i });
  g.round++;
}

// Le classement final : les plus proches de vous, jamais montrés, pas déjà vus
export function ranking(D, g, seen = new Set(), limit = 30) {
  return g.ans.filter(i => !g.shown.has(i) && !g.bad.has(i) && !seen.has(i) && i !== g.liked)
    .map(i => [i, score(D, g, i, true)]).sort((x, y) => y[1] - x[1]).slice(0, limit).map(x => x[0]);
}

// Compatibilité affichée (en %), et ce qui rapproche le pronostic de vos choix
export function match(D, g, i) {
  let nu = 0; for (const x of g.u) nu += x * x; nu = Math.sqrt(nu) || 1;
  const c = score(D, g, i, true) / nu;
  return Math.round(Math.max(55, Math.min(99, 70 + 30 * c)));
}
export function dnaTags(D, g, n = 4) {
  const count = new Map();
  for (const t of g.dna) count.set(t, (count.get(t) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
}
export function closestPick(D, g, i) {
  const picks = g.picks.filter(p => p.c >= 0).map(p => p.duel[p.c]);
  if (g.liked >= 0) picks.push(g.liked);
  return picks.sort((a, b) => cosine(D, b, i) - cosine(D, a, i))[0] ?? -1;
}
export function sharedTags(D, g, i, n = 3) {
  const dna = dnaTags(D, g, 8);
  const own = Array.from({ length: D.T }, (_, t) => t).filter(t => !NOLABEL.has(t) && (MOOD.has(t) || !D.guessed.has(i)) && tg(D, i, t) >= 8).sort((a, b) => tg(D, i, b) - tg(D, i, a));
  const inDna = own.filter(t => dna.includes(t));
  return [...inDna, ...own.filter(t => !inDna.includes(t))].slice(0, n);
}

// Suggestions directes, sans duels : les films les mieux placés, en variant les ambiances
// (un film très proche d'un film déjà retenu recule dans la liste)
// w règle le poids de la note face à la proximité (à partir d'un film, la proximité doit primer)
export function suggest(D, g, seen = new Set(), n = 80, w = 1) {
  const cand = ranking(D, g, seen, 400), sc = cand.map(i => { const d = dotv(D, i, g.u); return d + w * (score(D, g, i, true) - d) });
  const out = [], used = new Array(cand.length).fill(false), near = new Float32Array(cand.length);
  while (out.length < n && out.length < cand.length) {
    let best = -1, bs = -Infinity;
    for (let k = 0; k < cand.length; k++) {
      if (used[k]) continue;
      const s = sc[k] - .9 * Math.max(0, near[k] - .55);
      if (s > bs) { bs = s; best = k }
    }
    used[best] = true; out.push(cand[best]);
    for (let k = 0; k < cand.length; k++) if (!used[k]) near[k] = Math.max(near[k], cosine(D, cand[k], cand[best]));
  }
  return out;
}
// Traits forts communs à deux films
export function commonTags(D, a, b, n = 3) {
  const out = [];
  for (let t = 0; t < D.T; t++) { const x = tg(D, a, t), y = tg(D, b, t); if (x >= 7 && y >= 7 && !NOLABEL.has(t) && (MOOD.has(t) || (!D.guessed.has(a) && !D.guessed.has(b)))) out.push([t, Math.min(x, y)]) }
  return out.sort((p, q) => q[1] - p[1]).slice(0, n).map(p => p[0]);
}
