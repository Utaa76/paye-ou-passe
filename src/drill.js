// Séries de 10 coups sur une seule erreur. Ça commence par des cas nets et se resserre si ça va.
import { CHARTS, HANDS, clarity, grade } from './ranges.js';
import { LEAKS, PRICED } from './analyze.js';

export const SERIES = 10;
const pick = (xs, rnd) => xs[Math.floor(rnd() * xs.length)];
const POOL = HANDS;

/** level 1 = cas nets, 2 = intermédiaire, 3 = cas limites. Deux ratés de suite font redescendre. */
export function nextLevel(history) {
  let level = 1, good = 0, bad = 0;
  for (const ok of history) {
    if (ok) { bad = 0; if (++good === 2) { level = Math.min(3, level + 1); good = 0; } }
    else { good = 0; if (++bad === 2) { level = Math.max(1, level - 1); bad = 0; } }
  }
  return level;
}

/** Question posée près de la frontière : moins de trois cases, ou trois prix proches. */
export const isTight = (s, history) => s.kind === 'price' ? nextLevel(history) > 1 : clarity(CHARTS[s.spot][s.chartPos], s.hand) <= 2;
/** Question de prix à la river, sur un vrai paiement (`real`) ou un pot inventé. */
export function priceSpot(key, real, history, rnd) {
  const pot = Math.max(1, real ? Math.round(real.potBB - real.callBB) : pick([6, 10, 14, 20, 30, 40], rnd));
  const bet = Math.max(1, Math.round(real ? real.callBB : pot * pick([0.33, 0.5, 0.75, 1, 1.5], rnd)));
  const answer = Math.round(100 * bet / (pot + 2 * bet));
  const gap = [0, 14, 10, 7][nextLevel(history)], low = answer - 2 * gap > 0 ? pick([0, 1, 2], rnd) : 0;
  return { key, kind: 'price', id: real?.id, real, pot, bet, answer, options: [0, 1, 2].map(i => answer + (i - low) * gap) };
}

/** Coup d'entraînement tiré d'une vraie décision. */
export const spotFrom = d => ({ key: d.leak, kind: 'range', spot: d.spot, chartPos: d.chartPos, vs: d.vs, hand: d.hand, id: d.id, real: d, answer: d.g === 'must' ? 'play' : 'fold' });

/** `said` : bonnes réponses déjà tombées dans la série, pour que répondre toujours pareil ne suffise pas. */
export function makeSpot(key, ds, history, asked, rnd = Math.random, said = { play: 0, fold: 0 }) {
  const step = history.length;
  if (PRICED.includes(key)) {
    const mine = ds.filter(d => d.fams.includes(key) && !asked.has(d.id));
    return priceSpot(key, mine.length && step % 2 ? pick(mine, rnd) : null, history, rnd);
  }
  const { chart: main, places, more = [] } = LEAKS[key], errors = ds.filter(d => d.leak === key);
  // Un coup sur trois est une main réellement jouée de travers.
  const past = step % 3 === 1 ? errors.filter(d => !asked.has(d.id) && d.g !== 'edge') : [];
  if (past.length) return spotFrom(pick(past, rnd));
  // À 2 ou 3 bb, presque tout se joue : sans intérêt à travailler au hasard.
  const all = [[main, places || /./], ...more].map(([spot, ok]) => Object.keys(CHARTS[spot]).filter(p => !(parseInt(p) < 5) && ok.test(p)).map(p => [spot, p]));
  // En tournoi, une série doit mêler les deux réponses : on écarte les situations où tout se joue.
  const has = want => ([spot, place]) => want === 'must' ? CHARTS[spot][place].must.size > 0 : CHARTS[spot][place].ok.size < HANDS.length, mixed = p => has('must')(p) && has('out')(p);
  if (/^(mtt|ko)/.test(key)) all.forEach((xs, i) => { const both = xs.filter(mixed); if (both.length) all[i] = both; });
  // On choisit d'abord la réponse, puis une situation où elle existe. `single` : l'exercice n'en a qu'une (tête-à-tête profond, tout se joue).
  const can = want => all.map(xs => xs.filter(has(want))).filter(xs => xs.length);
  let want = rnd() < 0.5 + 0.15 * (said.fold - said.play) ? 'must' : 'out'; const other = want === 'must' ? 'out' : 'must', single = !can(want).length || !can(other).length;
  if (!can(want).length) want = other;
  const where = errors.map(d => [d.spot, d.chartPos]).filter(has(want)), [spot, chartPos] = where.length && rnd() < 0.7 ? pick(where, rnd) : pick(pick(can(want), rnd), rnd);
  const chart = CHARTS[spot][chartPos], level = nextLevel(history), of = want => POOL.filter(h => grade(chart, h) === want && !asked.has(spot + chartPos + h));
  if (!of(want).length) want = other; // toutes déjà posées
  const pool = of(want).map(h => [h, clarity(chart, h)]);
  const near = { 1: c => c >= 3, 2: c => c === 2 || c === 3, 3: c => c <= 2 }[level];
  // Les mains injouables (72o) n'apprennent rien : on s'arrête à 5 cases de la frontière.
  const fit = pool.filter(([, c]) => near(c) && c <= 5);
  if (!pool.length) return makeSpot(key, ds, history, new Set(), rnd, said);
  const [hand] = pick(fit.length ? fit : pool, rnd);
  return { key, kind: 'range', spot, chartPos, hand, id: spot + chartPos + hand, answer: want === 'must' ? 'play' : 'fold', ...(single && { single }) };
}

/** « Acquis » : au moins 8 sur 10, et (sauf exercice à réponse unique, sans `said`) assez de chaque réponse pour qu'on ne puisse pas y arriver en répondant toujours pareil. */
export const mastered = (good, said) => good >= 8 && (!said || Math.min(said.play, said.fold) >= 3);

/** Deux cartes concrètes pour une classe de mains. */
export function dealClass(hand, rnd = Math.random) {
  const suits = [...'shdc'].sort(() => rnd() - 0.5);
  return [hand[0] + suits[0], hand[1] + (hand[2] === 's' ? suits[0] : suits[1])];
}
