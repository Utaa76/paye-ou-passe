// Repères de jeu. Rien n'est écrit à la main : tout vient des deux calculs de tools/.
//  - shortstack.js : tapis ou passe, équilibre vérifié (moins de 0,001 bb d'écart par coup).
//  - threeway.js   : la même chose à trois, quand le bouton pousse.
//  - raisemodel.js : Expresso de 13 à 25 bb, relances et défenses, modèle résolu sous plusieurs hypothèses.
//  - limpmodel.js  : Expresso, quand l'adversaire entre par un simple call. Même méthode.
//  - mttmodel.js   : tournois avec ou sans prime, de 4 à 75 bb. Même méthode, antes comprises.
//  - cashmodel.js  : cash 6-max à 100 bb, modèle résolu sous plusieurs hypothèses.
import { CALL, CALL_RARE, JAM } from './shortstack.js';
import { PAID } from './paid/index.js';
import { unpack } from './packed.js';
/** L'offre complète est-elle ouverte ? Sinon ses tables sont vides, et rien n'y est jugé. */
export const FULL = !!PAID;
const none = {}, { MODEL = { open: {}, vs: {}, three: {} }, BB3 = none, BB3_RARE = none, JAM3 = none, SB3 = none, SB3_RARE = none, LIMP = none, DEFEND = none, RAISE = none,
  MTT = { jam: {}, kjam: {}, call: {}, kcall: {}, raise: {}, defend: {} } } = PAID || {};
export const RANKS = 'AKQJT98765432';
export const PLACES = ['UTG', 'HJ', 'CO', 'BTN', 'SB'];

/** Case de la grille 13x13 : assorties au-dessus de la diagonale. */
export function cellClass(r, c) {
  return r === c ? RANKS[r] + RANKS[r] : r < c ? RANKS[r] + RANKS[c] + 's' : RANKS[c] + RANKS[r] + 'o';
}
export const HANDS = Array.from({ length: 169 }, (_, i) => cellClass(Math.floor(i / 13), i % 13));
export const CLASS_INDEX = Object.fromEntries(HANDS.map((h, i) => [h, i]));
export const combos = h => h.length === 2 ? 6 : h[2] === 's' ? 4 : 12;

/** ['Kd','9s'] -> 'K9o' */
export function handClass([x, y]) {
  if (RANKS.indexOf(x[0]) > RANKS.indexOf(y[0])) [x, y] = [y, x];
  return x[0] + y[0] + (x[0] === y[0] ? '' : x[1] === y[1] ? 's' : 'o');
}

// Payer un tapis dépend de qui pousse. Deux adversaires : l'équilibre, et un joueur qui pousse rarement.
// La valeur centrale est la plus proche de zéro : une erreur n'est jamais chiffrée au-dessus de ce qui est sûr.
const spread = (a, b) => [a.map((x, i) => Math.min(x, b[i])), a.map((x, i) => x * b[i] <= 0 ? 0 : Math.abs(x) < Math.abs(b[i]) ? x : b[i]), a.map((x, i) => Math.max(x, b[i]))];
const seat3 = (pos, fair, rare) => Object.entries(fair).map(([s, g]) => [`${s} ${pos}`, spread(g, rare[s])]);
// Tournois : clés « blindes joueursDerrière ante ». k... : tournois à prime.
const mtt = (t, near) => Object.fromEntries(Object.entries(t).map(([k, x]) => { const [lo, mid, hi] = x.map(unpack); return [k, [lo, near ? lo.map((v, i) => v > 0 ? v : Math.min(0, hi[i])) : mid, hi]]; }));
const TABLES = { mjam: mtt(MTT.jam), kjam: mtt(MTT.kjam, true), mcall: mtt(MTT.call, true), kcall: mtt(MTT.kcall, true), mraise: mtt(MTT.raise), mdefend: mtt(MTT.defend),
  open: MODEL.open, vs: MODEL.vs, three: MODEL.three, raise: RAISE, defend: DEFEND, limped: LIMP,
  jam3: Object.fromEntries(Object.entries(JAM3).map(([s, g]) => [s, [g, g, g]])), call3: Object.fromEntries([...seat3('SB', SB3, SB3_RARE), ...seat3('BB', BB3, BB3_RARE)]),
  jam: Object.fromEntries(Object.entries(JAM).map(([s, g]) => [s, [g, g, g]])), call: Object.fromEntries(Object.entries(CALL).map(([s, g]) => [s, spread(g, CALL_RARE[s])])) };
const MARGIN = { play: 10, fold: { jam: -10, call: -10, jam3: -10, call3: -10, mjam: -10, kjam: -10, mcall: -10, kcall: -10 } };

// Verdicts « à jouer » du modèle que deux calculs publics donnent « à passer » (commercialisation/justesse.md) : on s'abstient, sans prendre parti.
const CONTESTED = { vs: { 'UTG>HJ': ['66'], 'CO>BTN': ['33'], 'BTN>SB': ['K8s', '22'] } };
export const contested = (spot, place, hand) => !!CONTESTED[spot]?.[place]?.includes(hand);
// must : jouer rapporte plus de 0,1 bb dans TOUS les scénarios. ok : pas perdant dans au moins un. Le reste : à passer.
export const CHARTS = Object.fromEntries(Object.entries(TABLES).map(([spot, t]) => [spot, Object.fromEntries(Object.entries(t).map(([place, [lo, , hi]]) => [place, {
  must: new Set(HANDS.filter((h, i) => lo[i] > MARGIN.play && !contested(spot, place, h))),
  ok: new Set(HANDS.filter((_, i) => hi[i] >= (MARGIN.fold[spot] ?? -5))),
}]))]));

/** Gain moyen de jouer plutôt que passer, en bb : { lo, mid, hi }. */
export function gain(spot, place, hand) {
  const [lo, mid, hi] = TABLES[spot][place].map(t => t[CLASS_INDEX[hand]] / 100);
  return { lo, mid, hi };
}
/** Payer un tapis : gain contre l'équilibre, et contre un joueur qui pousse rarement. */
export function callGain(place, hand) {
  const [s, pos] = String(place).split(' '), [fair, rare] = pos === 'SB' ? [SB3, SB3_RARE] : pos ? [BB3, BB3_RARE] : [CALL, CALL_RARE];
  return { fair: fair[s][CLASS_INDEX[hand]] / 100, rare: rare[s][CLASS_INDEX[hand]] / 100 };
}
/** Expresso : qui parle, face à qui, avec combien de blindes. `foe` null : personne n'est entré. */
export function scene(spot, place) {
  const [s, who, hu] = String(place).split(' '), depth = +s;
  if (spot === 'jam') return { depth, me: 'SB', foe: null }; if (spot === 'jam3') return { depth, me: 'BTN', foe: null };
  if (spot === 'call') return { depth, me: 'BB', foe: 'SB' }; if (spot === 'call3') return { depth, me: who, foe: 'BTN' };
  if (spot === 'raise') return { depth, me: who === 'HU' ? 'SB' : who, foe: null };
  if (spot === 'defend') { const [foe, me] = who.split('>'); return { depth, me, foe, size: foe === 'SB' && !hu ? 2.5 : 2 }; }
  if (spot === 'limped') { const [foe, me] = who.split('>'); return { depth, me, foe, limp: true }; }
  if (MTT_SPOT.test(spot)) {
    const [k, me] = who.split('>'), foe = me && MTT_SEAT[k];
    return { depth, mtt: true, k: +k, me: me || MTT_SEAT[k], foe: foe || null, ...(spot === 'mdefend' && { size: +k === 1 ? (depth > 25 ? 2.7 : 2.5) : depth > 25 ? 2.2 : 2.1 }) };
  }
  return null;
}
const MTT_SPOT = /^(mjam|kjam|mcall|kcall|mraise|mdefend)$/;
/** Place d'après le nombre de joueurs derrière. 8 : le premier à parler à neuf joueurs. */
export const MTT_SEAT = { 1: 'SB', 2: 'BTN', 3: 'CO', 4: 'HJ', 5: 'UTG', 8: 'UTG-3' };
export const MTT_DEPTHS = { jam: [4, 5, 6, 8, 10, 12], call: [4, 5, 6, 8, 10, 12, 15, 20, 25], raise: [15, 20, 25, 40, 75], open: [4, 5, 6, 8, 10, 12, 15, 20, 25, 40, 75] };
export const LIMP_DEPTHS = [5, 7, 9, 12, 15, 20, 25];
export const DEPTHS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 25];
export const grade = (chart, hand) => chart.must.has(hand) ? 'must' : chart.ok.has(hand) ? 'edge' : 'out';
export const share = set => [...set].reduce((s, h) => s + combos(h), 0) / 1326;

/** Distance (en cases) à la première main du verdict opposé : 1 = cas limite, 3 et plus = cas net. */
export function clarity(chart, hand) {
  const mine = grade(chart, hand), i = CLASS_INDEX[hand], r = Math.floor(i / 13), c = i % 13;
  let best = 99;
  HANDS.forEach((h, k) => { const g = grade(chart, h); if (g !== mine && g !== 'edge') best = Math.min(best, Math.max(Math.abs(r - Math.floor(k / 13)), Math.abs(c - k % 13))); });
  return best;
}

/* Le style ne joue que dans la zone « edge », où le calcul ne tranche pas. Seuil sur le gain central, en bb. */
export const STYLES = { prudent: 0.15, equilibre: 0.05, offensif: 0 };
/** Une main que l'offensif joue et que le prudent passe est la seule qui renseigne sur le style. L'équilibré la joue-t-il ? null : les trois font pareil. */
export const divides = (spot, place, hand) => { if (grade(CHARTS[spot][place], hand) !== 'edge') return null; const m = gain(spot, place, hand).mid; return m > STYLES.offensif && m <= STYLES.prudent ? m > STYLES.equilibre : null; };
/** Payer un tapis dépend de qui pousse, pas du style de celui qui paie : le style n'y change rien. */
export const styled = spot => !/^(call3?|[mk]call)$/.test(spot);
export const personal = (spot, place, style) => !styled(spot) ? CHARTS[spot][place].must : new Set(HANDS.filter(h => { const g = grade(CHARTS[spot][place], h); return g === 'must' || g === 'edge' && gain(spot, place, h).mid > STYLES[style]; }));
