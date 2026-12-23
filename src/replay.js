// Rejouer une main entière : à chaque décision du joueur, les chiffres connus à ce moment-là et ce qu'ils permettent de dire.
//  - Avant le flop : les mêmes tables et les mêmes règles que l'analyse (`decisions`). Aucun second jeu de verdicts.
//  - Après le flop : le prix est exact, les chances sont une estimation contre les mains probables de l'adversaire.
//    Face à une mise, trois cas : il mise avec toutes ses mains, avec la meilleure moitié, ou seulement avec les toutes meilleures.
//    On ne tranche que si les trois donnent la même réponse, et jamais à plusieurs.
// Les cartes montrées à la fin ne changent aucun verdict : le joueur ne les voyait pas.
import { decisions } from './analyze.js';
import { CHARTS, FULL, HANDS, DEPTHS, MTT_DEPTHS, combos } from './ranges.js';
import { cardId, equity, score } from './equity.js';

/** Hypothèses après le flop. Choisies, pas mesurées : l'écran les annonce. */
export const ASSUME = {
  // Part de ses mains avec laquelle l'adversaire prudent mise. `heavy` : il a déjà misé, il relance, ou il mise plus que le pot.
  strong: heavy => heavy ? 0.05 : 0.15,
  // Part de ses mains qui paie une mise du joueur, selon la taille de la mise en pots.
  payers: size => size <= 1 ? 0.5 : size <= 3 ? 0.15 : 0.05,
  kept: 0.7, // part de ses chances que le joueur touche vraiment quand il reste des mises à venir
};
const ALL = new Set(HANDS), SUITS = 'shdc';
const closest = (x, xs) => xs.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a);
const BEHIND = { SB: 1, BTN: 2, CO: 3, HJ: 4, UTG: 5, 'UTG-1': 5, 'UTG-2': 8, 'UTG-3': 8 };
const seat = p => p.startsWith('UTG') ? 'UTG' : p;

/** Les paires de cartes d'une fourchette que les cartes visibles laissent possibles. */
function pairsOf(set, dead) {
  const out = [], gone = new Set(dead);
  for (const h of set) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    if (h.length === 2 ? i >= j : h[2] === 's' ? i !== j : i === j) continue;
    const a = h[0] + SUITS[i], b = h[1] + SUITS[j]; if (!gone.has(a) && !gone.has(b)) out.push([a, b]);
  }
  return out;
}
/** Chances exactes contre chaque main possible de l'adversaire, de sa plus forte à sa plus faible au moment présent. */
export function against(cards, board, set) {
  const me = cards.map(cardId), bd = board.map(cardId), foes = pairsOf(set, [...cards, ...board]).map(p => p.map(cardId)), rows = foes.map(c => ({ c, now: score([...c, ...bd]), won: 0, n: 0 }));
  const seen = new Set([...me, ...bd]), left = Array.from({ length: 52 }, (_, i) => i).filter(c => !seen.has(c)), need = 5 - bd.length;
  const see = more => { const end = [...bd, ...more], mine = score([...me, ...end]); for (const r of rows) { if (more.includes(r.c[0]) || more.includes(r.c[1])) continue; const x = score([...r.c, ...end]); r.won += mine > x ? 1 : mine === x ? 0.5 : 0; r.n++; } };
  if (!need) see([]); else if (need === 1) for (const c of left) see([c]); else for (let i = 0; i < left.length; i++) for (let j = i + 1; j < left.length; j++) see([left[i], left[j]]);
  return rows.map(r => ({ c: r.c, now: r.now, eq: r.won / r.n })).sort((a, b) => b.now - a.now || a.eq - b.eq);
}
const top = (rows, part) => { const xs = rows.slice(0, Math.max(1, Math.ceil(rows.length * part))); return xs.reduce((s, r) => s + r.eq, 0) / xs.length; };

/** Mains probables d'un adversaire d'après ce qu'il a fait avant le flop. `unsure` : pas de table pour ça, donc aucun verdict ensuite. */
export function foeRange(h, foe) {
  const fmt = h.format || 'cash', pre = h.actions.filter(a => a.st === 0), i = pre.findIndex(a => a.p === foe), any = (how, unsure = true) => ({ set: ALL, how, unsure });
  const mine = pre.filter(a => a.p === foe), before = pre.slice(0, i).filter(a => a.a !== 'fold'), a = mine[0], raises = before.filter(x => x.a === 'raise');
  if (!a) return any('any');
  const eff = Math.min(h.stacks[foe], h.stacks[h.pos]) / h.bb, of = (spot, place, how, who) => CHARTS[spot][place] ? { set: CHARTS[spot][place].ok, how, who, unsure: false } : any(FULL ? 'any' : 'locked');
  const more = mine.length > 1 && mine.at(-1).a !== 'fold';
  if (fmt === 'cash' && (h.n < 3 || h.stacks[foe] < 50 * h.bb)) return any('any');
  // Les tables supposent des relances de 2 à 3 blindes : bien plus gros, les mains ne sont plus les mêmes.
  if (before.concat(a).some(x => x.a === 'raise' && x === (raises[0] || a) && x.to > 4 * h.bb)) return any('any');
  // À 12 blindes et moins, seul le tapis est calculé : une petite relance n'a pas de table.
  if (!before.length && a.a === 'raise') {
    if (more) { const by = pre.slice(i + 1).find(x => x.a === 'raise'); return fmt === 'cash' && by && mine.length === 2 && mine[1].a === 'call' ? of('three', `${seat(foe)}>${by.p}`, 'kept', by.p) : any('any'); }
    if (fmt === 'cash') return of('open', seat(foe), 'open');
    if (fmt === 'expresso') { const d = closest(eff, DEPTHS); return h.n > 3 || d <= 12 ? any('any') : of('raise', `${d} ${h.n === 2 ? 'HU' : foe}`, 'open'); }
    const k = BEHIND[foe]; if (!k || eff > 110 || h.sat) return any('any');
    const d = closest(eff, MTT_DEPTHS.open); return d > 12 ? of('mraise', `${d} ${closest(k, [1, 2, 3, 5, 8])}`, 'open') : any('any');
  }
  if (raises.length === 1 && before.length === 1 && a.a === 'call' && !more) {
    const by = raises[0].p, jam = raises[0].to >= Math.min(h.stacks[by], h.stacks[foe]) * 0.95;
    if (jam) return any('any');
    if (fmt === 'cash') return of('vs', `${seat(by)}>${foe}`, 'entered', by);
    if (fmt === 'expresso' && h.n <= 3 && eff >= 12.5) return of('defend', `${closest(eff, [15, 20, 25])} ${by}>${foe}${h.n === 2 ? ' HU' : ''}`, 'entered', by);
    if (fmt !== 'expresso' && !h.sat && /^(SB|BB)$/.test(foe) && BEHIND[by] && eff >= 12.5 && eff <= 110) return of('mdefend', `${closest(eff, MTT_DEPTHS.raise)} ${closest(BEHIND[by], [1, 2, 3, 5, 8])}>${foe}`, 'entered', by);
    return any('any');
  }
  // La grosse blinde qui checke n'a rien choisi : toutes ses mains restent possibles, sans hypothèse.
  if (foe === 'BB' && a.a === 'check' && mine.length === 1) return any('free', false);
  return any('any');
}

/** Une entrée par décision du joueur, avec tout ce qu'il pouvait savoir. */
export function steps(h) {
  const blind = { SB: Math.min(h.sb, h.stacks.SB ?? 0), BB: Math.min(h.bb, h.stacks.BB ?? 0) }, start = h.actions[0]?.pot ?? 0;
  const ante = Math.max(0, (start - (h.stacks.SB === undefined ? 0 : h.sb) - h.bb) / h.n), left = Object.fromEntries(Object.entries(h.stacks).map(([p, x]) => [p, Math.max(0, x - (h.format && h.format !== 'cash' ? ante : 0) - (blind[p] || 0))]));
  let st = 0, bets = { ...blind }; const gone = new Set(), hits = {}, last = {}, out = []; let from = 0;
  h.actions.forEach((a, i) => {
    if (a.st !== st) { st = a.st; bets = {}; for (const p in last) delete last[p]; }
    if (a.p === h.pos) {
      const others = Object.keys(h.stacks).filter(p => p !== h.pos && !gone.has(p)), toCall = Math.max(0, a.toCall ?? Math.max(0, ...Object.values(bets)) - (bets[h.pos] || 0)), call = Math.min(toCall, left[h.pos]);
      // Ce qui dépasse le tapis du joueur ne se dispute pas avec lui.
      const extra = others.reduce((s, p) => s + Math.max(0, (bets[p] || 0) - (bets[h.pos] || 0) - call), 0), pot = a.pot - (extra > h.bb / 100 ? extra : 0), foe = others.length === 1 ? others[0] : null;
      const live = others.some(p => left[p] > h.bb / 100), canRaise = live && left[h.pos] > toCall + h.bb / 100;
      out.push({ h, i, st, act: a, from, pot, toCall: call, left: left[h.pos], foe, others, gone: new Set(gone), last: { ...last }, stacks: { ...left }, board: h.board.slice(0, st ? st + 2 : 0),
        price: call ? call / ((pot + call) * (1 - (h.rake ?? 0))) : null, hits: foe ? hits[foe] || 0 : 0,
        // Payer ferme le coup : dernière carte sortie, ou plus un jeton à miser d'un des deux côtés.
        closes: !!foe && (st === 3 || call >= left[h.pos] - h.bb / 100 || !live), last2act: st > 0 && !!foe && !!last[foe],
        choices: call ? ['fold', 'call', ...(canRaise ? ['raise'] : [])] : ['check', ...(canRaise ? [st ? 'bet' : 'raise'] : [])] });
      from = i + 1;
    }
    if (a.a === 'fold') gone.add(a.p);
    if (a.amt) { left[a.p] = Math.max(0, left[a.p] - a.amt); bets[a.p] = a.to ?? (bets[a.p] || 0) + a.amt; }
    if (st && (a.a === 'bet' || a.a === 'raise')) hits[a.p] = (hits[a.p] || 0) + 1;
    last[a.p] = a;
  });
  return out;
}

/** Part de ses mains que l'adversaire garde après une action, qu'elle soit passée ou en cours : la même règle partout. */
export const partOf = a => a.a === 'call' ? ASSUME.payers(a.amt / Math.max(a.pot - a.amt, 0.01)) : ASSUME.strong(a.a === 'raise' || a.amt > a.pot);
/** Chances du joueur à une étape, contre un seul adversaire, du pire au meilleur des cas supposés ; null avant le flop ou à plusieurs. */
export function chances(s) {
  if (!s.st || !s.foe) return null;
  const range = foeRange(s.h, s.foe), rows = against(s.h.cards, s.board, range.set); if (!rows.length) return null;
  // Ce qu'il a fait depuis le flop resserre ses mains, mais on ne sait pas de combien : chaque lecture est un cas de plus, et un avis doit tenir dans tous.
  const past = s.h.actions.slice(0, s.i).filter(a => a.p === s.foe && a.st > 0), hit = s.last[s.foe], facing = s.toCall ? past.at(-1) : null;
  const strength = (xs, st) => { const bd = s.h.board.slice(0, st + 2).map(cardId); return xs.map(r => [score([...r.c, ...bd]), r]).sort((x, y) => y[0] - x[0]).map(x => x[1]); };
  const cut = (xs, a, from, to) => { const ys = strength(xs, a.st), n = f => Math.ceil(ys.length * f), keep = new Set(ys.slice(n(from), Math.max(n(from) + 1, n(to)))); return xs.filter(r => keep.has(r)); };
  // Mises déjà payées ou faites : il n'aurait gardé que ses meilleures mains à chaque fois. Checks : il aurait déjà misé les toutes meilleures.
  const put = past.filter(a => a !== facing && a.a !== 'check' && a.a !== 'fold'), checked = past.filter(a => a.a === 'check'), sets = [rows];
  if (put.length) sets.push(put.reduce((xs, a) => cut(xs, a, 0, partOf(a)), rows));
  if (checked.length) sets.push(checked.reduce((xs, a) => cut(xs, a, ASSUME.strong(false), 1), rows));
  const over = part => sets.map(xs => top(xs, part)), low = part => Math.min(...over(part)), high = part => Math.max(...over(part));
  const part = !s.toCall ? 1 : s.hits > 1 ? ASSUME.strong(true) : partOf(hit), parts = s.toCall ? [1, 0.5, part] : [1];
  const size = s.act.a === 'bet' ? s.act.amt / s.pot : 1, paying = ASSUME.payers(size);
  // `payers` : contre celles qui paient une mise jusqu'à la taille du pot. `paid` : contre celles qui paient la mise vraiment jouée. Toujours [pire cas, meilleur cas].
  return { lo: Math.min(...parts.map(low)), hi: Math.max(...parts.map(high)), part, payers: [low(0.5), high(0.5)], paid: [low(paying), high(paying)], paying, best: low(ASSUME.strong(true)), put: put.length, checked: checked.length, range };
}
/** Après coup : chances exactes contre les cartes montrées, si un seul adversaire restait. */
export const real = s => s.st && s.foe && s.h.shown[s.foe]?.length === 2 ? equity(s.h.cards, s.h.shown[s.foe], s.board) : null;

const passive = a => a === 'fold' || a === 'check';
/** Verdict d'avant le flop : on rejoue la décision dans l'analyse, telle quelle puis à l'opposé. */
function before(s, act) {
  const { h, i } = s, n = h.actions.slice(0, i).filter(a => a.p === h.pos).length, raised = h.actions.slice(0, i).some(a => a.a === 'raise' && a.p !== h.pos);
  const make = a => ({ p: h.pos, a, st: 0, pot: s.act.pot, toCall: s.act.toCall, ...(a === 'call' && { amt: s.toCall }), ...(a === 'raise' && { amt: s.left, to: h.stacks[h.pos], allin: true }) });
  const judge = a => decisions({ ...h, actions: [...h.actions.slice(0, i), a] }).find(d => CHARTS[d.spot] && (n ? n === 1 && d.spot === 'three' : d.spot !== 'three'));
  const x = typeof act === 'string' ? make(act) : act, rest = s.toCall ? 'fold' : 'check';
  const mine = judge(x), other = judge(make(passive(x.a) ? (raised ? 'call' : 'raise') : rest)), d = mine || other;
  if (!d) return { v: 'none', code: FULL ? 'noTable' : 'locked' };
  const info = { spot: d.spot, place: d.chartPos, hand: d.hand, g: d.g };
  if (mine?.leak) return { v: 'bad', code: mine.leak === 'limp' ? 'limp' : 'table', ...info };
  if (!mine && !passive(x.a)) return { v: 'none', code: 'notJudged', ...info };
  if (other?.leak) return { v: 'good', code: 'table', ...info };
  return d.g === 'edge' ? { v: 'edge', code: 'table', ...info } : { v: 'none', code: 'notJudged', ...info };
}
/** Verdict d'une action : good, bad, edge (ça se discute) ou none (pas jugé), et `code`, la raison. `act` : l'action jouée, ou le nom d'un autre choix. */
export function judge(s, act, c = chances(s)) {
  if (!s.st) return before(s, act);
  if (!c) return { v: 'none', code: 'many' };
  if (c.range.unsure) return { v: 'none', code: c.range.how === 'locked' ? 'unknownLocked' : 'unknown' };
  // Avec une prime, payer un tapis peut rapporter plus que le pot.
  if (s.h.format === 'ko' && s.toCall && (s.toCall >= s.left || s.h.actions.slice(0, s.i).some(a => a.allin))) return { v: 'none', code: 'bounty' };
  if (s.h.sat) return { v: 'none', code: 'ticket' };
  const a = typeof act === 'string' ? act : act.a;
  if (s.toCall) {
    const pays = c.lo * (s.closes ? 1 : ASSUME.kept) >= s.price, loses = c.hi < (s.closes ? s.price : s.price / 2);
    // Une relance plus grosse que le pot n'est suivie que par les toutes meilleures mains.
    if (a === 'raise') return c.lo > 0.5 && (typeof act === 'string' || act.amt <= s.pot + 2 * s.toCall || c.best > 0.5) ? { v: 'good', code: 'raiseValue' } : { v: 'edge', code: 'raiseOpen' };
    if (pays) return { v: a === 'call' ? 'good' : 'bad', code: 'pays' };
    if (loses) return { v: a === 'call' ? 'bad' : 'good', code: s.closes ? 'loses' : 'losesDeep' };
    return { v: 'edge', code: s.closes ? 'between' : 'betweenDeep' };
  }
  // Un autre choix que celui de la table est une mise jusqu'à la taille du pot.
  if (a === 'bet') return (typeof act === 'string' ? c.payers : c.paid)[0] > 0.5 ? { v: 'good', code: 'betValue' } : { v: 'edge', code: 'betBluff' };
  if (s.st === 3 && s.last2act && c.payers[0] >= 0.6) return { v: 'bad', code: 'missedBet' };
  if (s.st === 3 && c.payers[1] < 0.4 && c.lo >= 0.5) return { v: 'good', code: 'checkMiddle' };
  return { v: 'edge', code: c.payers[0] > 0.5 ? 'checkStrong' : 'checkWeak' };
}
export const rangeShare = set => [...set].reduce((n, x) => n + combos(x), 0) / 1326;
