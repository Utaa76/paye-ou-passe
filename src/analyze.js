// Mains -> décisions jugées -> une erreur à travailler.
import { equity } from './equity.js';
import { CHARTS, DEPTHS, LIMP_DEPTHS, MTT_DEPTHS, PLACES, divides, gain, grade, handClass, scene } from './ranges.js';

// `chart` : la table de repères utilisée. `places` : les situations proposées à l'entraînement.
export const LEAKS = {
  openLoose: { chart: 'open' }, openTight: { chart: 'open' }, limp: { chart: 'open', places: /^(UTG|HJ|CO|BTN)$/ },
  coldLoose: { chart: 'vs' }, bbFold: { chart: 'vs', places: />BB$/ },
  threebetFold: { chart: 'three' }, threebetLoose: { chart: 'three' },
  // Expresso en tête-à-tête, puis à trois (suffixe 3).
  shortFold: { chart: 'jam', more: [['raise', /HU$/]] }, jamLoose: { chart: 'jam' }, callTight: { chart: 'call' }, callLoose: { chart: 'call' }, defTight: { chart: 'defend', places: /HU$/ },
  shortFold3: { chart: 'jam3', more: [['jam', /./], ['raise', /(BTN|SB)$/]] }, jamLoose3: { chart: 'jam3', more: [['jam', /./], ['raise', /(BTN|SB)$/]] },
  callTight3: { chart: 'call3', more: [['call', /./]] }, callLoose3: { chart: 'call3', more: [['call', /./]] },
  isoTight: { chart: 'limped', places: /HU$/ }, isoLoose: { chart: 'limped', places: /HU$/ }, isoTight3: { chart: 'limped', places: />(SB|BB)$/ }, isoLoose3: { chart: 'limped', places: /^(12|15|20|25) BTN>/ },
  defTight3: { chart: 'defend', places: />(SB|BB)$/ }, defLoose3: { chart: 'defend', places: />SB$/ },
  // Tournois, puis tournois à prime (ko) : là, seules les occasions manquées se jugent.
  mttFold: { chart: 'mjam', more: [['mraise', /./]] }, mttLoose: { chart: 'mjam', more: [['mraise', /./]] }, mttCallTight: { chart: 'mcall' }, mttCallLoose: { chart: 'mcall' },
  mttDefTight: { chart: 'mdefend' }, mttDefLoose: { chart: 'mdefend', places: />SB$/ },
  koFold: { chart: 'kjam', more: [['mraise', /./]] }, koCallTight: { chart: 'kcall' }, koDefTight: { chart: 'mdefend' },
  riverCall: {}, allinCall: {}, // cote exacte du pot, jugée sur la série
};
export const FAMILIES = {
  cash: ['openLoose', 'openTight', 'limp', 'coldLoose', 'bbFold', 'threebetFold', 'threebetLoose', 'riverCall', 'allinCall'],
  expresso: ['shortFold3', 'jamLoose3', 'callTight3', 'callLoose3', 'defTight3', 'defLoose3', 'isoTight3', 'isoLoose3', 'shortFold', 'jamLoose', 'callTight', 'callLoose', 'defTight', 'isoTight', 'isoLoose', 'riverCall', 'allinCall'],
  mtt: ['mttFold', 'mttLoose', 'mttCallTight', 'mttCallLoose', 'mttDefTight', 'mttDefLoose', 'riverCall', 'allinCall'],
  ko: ['koFold', 'koCallTight', 'koDefTight', 'riverCall'],
};
/** Paiements jugés sur la série, au prix du pot : pas de fourchette, donc ouverts à tous. */
export const PRICED = ['riverCall', 'allinCall'];
/** Cette erreur peut-elle être jugée avec les tables reçues ? */
export const isOpen = key => PRICED.includes(key) || Object.keys(CHARTS[LEAKS[key].chart]).length > 0;
export const TOLERANCE = 0.08; // en dessous, on n'en parle pas
export const MIN_CASES = 20, MIN_RIVER = 15;
const MIN_ERRORS = 6, Z = 1.645, PROOF = 2;

/** Décisions d'une main. Une décision peut compter pour plusieurs familles (`fams`), mais n'a qu'une erreur (`leak`). */
export function decisions(h) {
  const format = h.format || 'cash', hand = handClass(h.cards), base = { id: h.id, ts: h.ts, hand, pos: h.pos };
  const pre = h.actions.filter(a => a.st === 0);
  const out = format === 'cash' ? cashPreflop(h, pre, base) : format === 'expresso' ? shortStack(h, pre, base) : tourney(h, pre, base);
  const last = h.actions.filter(a => a.st > 0 && a.p === h.pos).at(-1), river = last?.st === 3;
  // Avec une prime, payer un tapis peut rapporter plus que le pot : la cote seule ne suffit pas.
  const bountyIn = format === 'ko' && h.actions.some(a => a.allin);
  if (last?.a === 'call' && (river || closes(h, last)) && !(format === 'cash' && h.n < 3) && !bountyIn && !h.sat) {
    // Ce que les autres ont misé au-delà du tapis du joueur ne se dispute pas avec lui : hors du prix.
    const bets = {}; for (const a of h.actions.slice(0, h.actions.indexOf(last) + 1)) if (a.st === last.st && a.amt) bets[a.p] = (bets[a.p] || 0) + a.amt;
    const extra = Object.values(bets).reduce((s, x) => s + Math.max(0, x - bets[h.pos]), 0), over = extra > h.bb / 100, pot = last.pot - (over ? extra : 0);
    // Mains importées avant `share` : dans ce cas précis, leur résultat est faux.
    if (over && h.share === undefined) return out;
    // `rake` absent : main de cash game importée avant qu'on le lise.
    const rake = h.rake ?? 0, price = last.amt / ((pot + last.amt) * (1 - rake)), foe = !river && foeOf(h, last);
    // Cartes montrées : les chances exactes au moment de payer remplacent le résultat, donc moins de hasard dans la série.
    const sure = foe && h.shown[foe]?.length === 2 ? equity(h.cards, h.shown[foe], h.board.slice(0, last.st + 2)) : null;
    const won = sure ?? h.share ?? (h.split ? 0.5 : h.won ? 1 : 0);
    // Perdre un paiement n'est pas une erreur en soi : seule la série se juge.
    out.push({ ...base, spot: river ? 'river' : 'allin', st: last.st, act: 'call', ...(sure !== null && { sure: true }), price, won, potBB: pot / h.bb, callBB: last.amt / h.bb, rake, ...(format === 'cash' && h.rake === undefined && { rakeless: true }), fams: [river ? 'riverCall' : 'allinCall'], leak: null });
  }
  return out;
}
/** Le seul adversaire encore en jeu au moment de payer, ou undefined s'il en reste plusieurs. */
function foeOf(h, call) {
  const gone = new Set(h.actions.slice(0, h.actions.indexOf(call)).filter(a => a.a === 'fold').map(a => a.p)), left = Object.keys(h.stacks).filter(p => p !== h.pos && !gone.has(p));
  return left.length === 1 ? left[0] : undefined;
}
/** Payer au flop ou au turn se juge au prix du pot seulement si plus personne ne peut miser ensuite : un tapis, à deux. */
const closes = (h, call) => !!foeOf(h, call) && (call.allin || h.actions.slice(0, h.actions.indexOf(call)).some(a => a.allin && a.p === foeOf(h, call)));

/** Une décision jugée : l'erreur coûte le gain central que la bonne action aurait donné. */
const judged = (base, spot, chartPos, act, fams, leak, extra) => {
  const g = grade(CHARTS[spot][chartPos], base.hand);
  return { ...base, spot, chartPos, act, g, fams, leak, cost: leak ? Math.max(0.05, Math.abs(gain(spot, chartPos, base.hand).mid)) : 0, ...extra };
};
/** Première parole, tout le monde ayant passé : la place, ou null. */
export function openSpot(h) {
  const pre = h.actions.filter(a => a.st === 0), i = pre.findIndex(a => a.p === h.pos), place = h.pos.startsWith('UTG') ? 'UTG' : h.pos;
  if ((h.format || 'cash') !== 'cash' || h.n < 3 || i < 0 || h.stacks[h.pos] < 50 * h.bb || !CHARTS.open[place] || pre.slice(0, i).some(a => a.a !== 'fold')) return null;
  return { place, act: pre[i].a, early: place !== h.pos };
}

function cashPreflop(h, pre, base) {
  const out = [], hand = base.hand, i = pre.findIndex(a => a.p === h.pos);
  if (h.n < 3 || i < 0 || h.stacks[h.pos] < 50 * h.bb) return out;
  const before = pre.slice(0, i), act = pre[i].a, raises = before.filter(a => a.a === 'raise'), entered = before.filter(a => a.a !== 'fold'), first = openSpot(h);
  const seat = p => p.startsWith('UTG') ? 'UTG' : p;
  if (first) {
    // Table de plus de 6 joueurs : avant UTG, « à passer » reste vrai, « à jouer » ne l'est plus forcément.
    const { place, early } = first, g = grade(CHARTS.open[place], hand), must = g === 'must' && !early;
    if (act === 'raise') out.push(judged(base, 'open', place, act, ['openLoose', 'limp', ...(must ? ['openTight'] : [])], g === 'out' ? 'openLoose' : null));
    // Le modèle compare relancer et passer, jamais le simple call : l'erreur se compte, son coût reste inconnu.
    else if (act === 'call' && h.pos !== 'SB') out.push(judged(base, 'open', place, act, ['limp'], 'limp', { cost: 0 }));
    else if (act === 'fold' && must) out.push(judged(base, 'open', place, act, ['openTight'], 'openTight'));
  } else if (raises.length === 1 && entered.length === 1) {
    const opener = seat(raises[0].p), key = opener + '>' + h.pos, size = raises[0].to / h.bb;
    if (CHARTS.vs[key] && opener === raises[0].p && size >= 2) {
      const g = grade(CHARTS.vs[key], hand), fair = size <= (opener === 'SB' ? 3.1 : 2.6), entry = act !== 'fold';
      // Calcul fait à 2,5 bb (3 en petite blinde) : face à une relance plus petite, entrer avec plus de mains est normal, donc pas reproché.
      const near = size >= (opener === 'SB' ? 2.9 : 2.4), fams = [...(entry && near ? ['coldLoose'] : []), ...(h.pos === 'BB' && fair && g === 'must' ? ['bbFold'] : [])];
      if (fams.length) out.push(judged(base, 'vs', key, act, fams, entry && near && g === 'out' ? 'coldLoose' : !entry ? 'bbFold' : null, { vs: opener }));
    }
  }
  const j = pre.findIndex((a, k) => k > i && a.p === h.pos);
  if (first && act === 'raise' && j > 0) {
    const between = pre.slice(i + 1, j), three = between.filter(a => a.a === 'raise'), key = first.place + '>' + three[0]?.p;
    if (three.length === 1 && between.every(a => a.a !== 'call') && CHARTS.three[key] && three[0].to <= 4.2 * pre[i].to && three[0].to >= 2.5 * pre[i].to) {
      const g = grade(CHARTS.three[key], hand), fold = pre[j].a === 'fold', fams = [...(g === 'must' ? ['threebetFold'] : []), ...(fold ? [] : ['threebetLoose'])];
      if (fams.length) out.push(judged(base, 'three', key, pre[j].a, fams, g === 'must' && fold ? 'threebetFold' : g === 'out' && !fold ? 'threebetLoose' : null, { vs: three[0].p }));
    }
  }
  return out;
}

/** Façon de jouer le joueur, là où le calcul ne tranche pas. */
export function styleOf(hands, format = 'cash') {
  if (format === 'ko') return { by: {}, n: 0, opened: 0, key: null }; // la valeur de la prime y pèse plus que le style
  const by = Object.fromEntries(PLACES.map(p => [p, { n: 0, opened: 0 }])); let n = 0, opened = 0, fair = 0;
  const count = (spot, place, hand, yes) => { const mid = divides(spot, place, hand); if (mid === null) return; n++; opened += yes; fair += mid; };
  for (const h of hands) {
    const hand = handClass(h.cards);
    if (format !== 'cash') { const r = (format === 'expresso' ? shortStack : tourney)(h, h.actions.filter(a => a.st === 0), { hand }, true); if (r?.g === 'edge') count(r.spot, r.chartPos, hand, r.went); continue; }
    const s = openSpot(h); if (!s || s.early) continue;
    const yes = s.act === 'raise', b = by[s.place]; b.n++; b.opened += yes; count('open', s.place, hand, yes);
  }
  // Sur ces mains, le prudent n'en joue aucune, l'offensif toutes, l'équilibré une part connue. Le style est celui dont le joueur est le plus proche.
  const [lo, hi] = wilson(opened, n), e = fair / n;
  // On ne le nomme, même « équilibré », que si l'intervalle entier y tombe.
  return { by, n, opened, key: n < 30 ? null : lo > (1 + e) / 2 ? 'offensif' : hi < e / 2 ? 'prudent' : lo > e / 2 && hi < (1 + e) / 2 ? 'equilibre' : null };
}

/** Repères des profondeurs qui encadrent un tapis, et la plus proche. null hors des calculs. */
function around(e, depths) {
  if (e < 1.5 || e > 27.5) return null;
  const lo = depths.findLast(d => d <= e) ?? depths[0], hi = depths.find(d => d >= e) ?? depths.at(-1);
  return { all: [lo, hi], near: e - lo <= hi - e ? lo : hi };
}
/** Une main n'est « à jouer » ou « à passer » que si toutes les profondeurs qui encadrent la situation le disent. */
function robust(effs, depths, table, hand) {
  const xs = effs.map(e => around(e, depths)); if (xs.some(x => !x)) return null;
  if (xs.flatMap(x => [...x.all, x.near]).some(d => { const [spot, place] = table(d); return !CHARTS[spot][place]; })) return null; // table absente : offre gratuite
  const gs = new Set(xs.flatMap(x => x.all).map(d => { const [spot, place] = table(d); return grade(CHARTS[spot][place], hand); })), [spot, chartPos] = table(xs[0].near);
  return { spot, chartPos: String(chartPos), g: gs.size === 1 ? [...gs][0] : 'edge' };
}
/** Expresso avant le flop, à trois ou en tête-à-tête : premier à entrer, ou face à un tapis ou une relance. */
/** `probe` : au lieu de juger, dit si le joueur a attaqué en premier, et ce qu'en pense le calcul. Sert à reconnaître son style. */
function shortStack(h, pre, base, probe) {
  if (h.n > 3 || !h.stacks.SB || !h.stacks.BB) return probe ? null : [];
  const three = h.n === 3, k = three ? '3' : '', me = h.stacks[h.pos], hand = base.hand, i = pre.findIndex(a => a.p === h.pos); if (i < 0) return probe ? null : [];
  const act = pre[i], entered = pre.slice(0, i).filter(a => a.a !== 'fold'), eff = p => Math.min(me, h.stacks[p]) / h.bb;
  const out = (r, fams, leak, extra) => fams.length ? [{ ...base, ...r, three, act: act.a, fams, leak, cost: leak ? Math.max(0.05, Math.abs(gain(r.spot, r.chartPos, hand).mid)) : 0, ...extra }] : [];
  if (!entered.length) {
    if (h.pos === 'BB' || act.a === 'call') return probe ? null : []; // entrer par un simple call n'est pas calculé
    const behind = (h.pos === 'BTN' ? ['BB', 'SB'] : ['BB']).filter(p => h.stacks[p]), effs = behind.map(eff), who = !three ? 'HU' : h.pos;
    const r = robust(effs, DEPTHS, d => d > 12 ? ['raise', `${d} ${who}`] : [h.pos === 'BTN' ? 'jam3' : 'jam', d], hand); if (probe) return r && { ...r, went: act.a === 'raise' }; if (!r) return [];
    // Sous 13 bb, seul le tapis est calculé : une petite relance ou un simple call ne se jugent pas.
    const jammed = act.a === 'raise' && act.to >= Math.max(...effs) * h.bb * 0.98, judged = jammed || act.a === 'raise' && effs.every(e => e >= 12.5);
    const fams = [...(r.g === 'must' ? ['shortFold' + k] : []), ...(judged ? ['jamLoose' + k] : [])];
    return out(r, fams, r.g === 'must' && act.a === 'fold' ? 'shortFold' + k : r.g === 'out' && judged ? 'jamLoose' + k : null);
  }
  if (probe) return null;
  if (entered.length > 1) return [];
  if (entered[0].a === 'call') {
    const foe = entered[0].p, e = eff(foe); if (e < 4.5) return [];
    const r = robust([e], LIMP_DEPTHS, d => ['limped', `${d} ${foe}>${h.pos}${three ? '' : ' HU'}`], hand); if (!r) return [];
    // En petite blinde, compléter n'est pas calculé : seuls « passer » et « attaquer » se jugent.
    const attack = act.a === 'raise', must = r.g === 'must' && (h.pos === 'BB' || act.a !== 'call');
    return out(r, [...(must ? ['isoTight' + k] : []), ...(attack ? ['isoLoose' + k] : [])], must && !attack ? 'isoTight' + k : attack && r.g === 'out' ? 'isoLoose' + k : null, { vs: foe });
  }
  if (entered[0].a !== 'raise') return [];
  const foe = entered[0].p, e = eff(foe), size = entered[0].to / h.bb, went = act.a !== 'fold';
  if (size >= e * 0.98) {
    const r = robust([e], DEPTHS, d => foe === 'SB' ? ['call', d] : ['call3', `${d} ${h.pos}`], hand); if (!r) return [];
    return out(r, [...(r.g === 'must' ? ['callTight' + k] : []), ...(went ? ['callLoose' + k] : [])], r.g === 'must' && !went ? 'callTight' + k : r.g === 'out' && went ? 'callLoose' + k : null, { vs: foe });
  }
  if (e < 12.5 || size > e * 0.4) return [];
  const table = d => ['defend', `${d} ${foe}>${h.pos}${three ? '' : ' HU'}`], r = robust([e], [15, 20, 25], table, hand); if (!r) return [];
  // Une relance plus grosse que celle du modèle rend la main moins bonne à jouer, une plus petite la rend meilleure.
  const model = scene('defend', r.chartPos).size, must = r.g === 'must' && size <= model + 0.1, loose = three && h.pos === 'SB' && went && size >= model - 0.1;
  return out(r, [...(must ? ['defTight' + k] : []), ...(loose ? ['defLoose3'] : [])], must && !went ? 'defTight' + k : loose && r.g === 'out' ? 'defLoose3' : null, { vs: foe });
}

const bracket = (x, xs) => [...new Set([xs.findLast(d => d <= x) ?? xs[0], xs.find(d => d >= x) ?? xs.at(-1)])];
const closest = (x, xs) => xs.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a);
const BEHIND = { SB: 1, BTN: 2, CO: 3, HJ: 4, UTG: 5, 'UTG-1': 6, 'UTG-2': 7, 'UTG-3': 8 };
/** Tournois avant le flop. Un verdict demande l'accord de toutes les profondeurs, places et antes qui encadrent la situation. */
function tourney(h, pre, base, probe) {
  const i = pre.findIndex(a => a.p === h.pos); if (!isOpen('mttFold') || h.sat || i < 0 || !h.stacks.SB || !h.stacks.BB || h.n > 9) return probe ? null : [];
  const ko = h.format === 'ko', p = ko ? 'ko' : 'mtt', x = ko ? 'k' : 'm', hand = base.hand, act = pre[i], went = act.a !== 'fold';
  // Ce qui est au milieu avant la première parole, blindes déduites : les antes.
  const ante = Math.max(0, (pre[0].pot - h.sb - h.bb) / h.bb), antes = bracket(Math.min(1, ante), [0.4, 1]), entered = pre.slice(0, i).filter(a => a.a !== 'fold');
  const eff = q => Math.min(h.stacks[h.pos], h.stacks[q]) / h.bb - ante / h.n;
  /** `pushy` : coup de tapis, où les antes comptent beaucoup. */
  const judge = (effs, k, depths, me, pushy) => {
    const ks = bracket(k, [1, 2, 3, 4, 5, 8]), rs = ks.includes(4) ? [3, 5] : ks, near = closest(k, [1, 2, 3, 4, 5, 8]), at = closest(effs[0], depths), tail = me ? '>' + me : '';
    const one = d => pushy(d) ? ks.flatMap(q => antes.map(a => [me ? x + 'call' : x + 'jam', `${d} ${q}${tail} ${a}`])) : rs.map(q => [me ? 'mdefend' : 'mraise', `${d} ${q}${tail}`]);
    const ds = [...new Set(effs.flatMap(e => bracket(e, depths)))]; if (ds.some(pushy) && ante < 0.25) return null; // sans ante : pas calculé
    const gs = new Set(ds.flatMap(one).map(([s, c]) => grade(CHARTS[s][c], hand)));
    const [spot, chartPos] = pushy(at) ? [me ? x + 'call' : x + 'jam', `${at} ${near}${tail} ${closest(ante, [0.4, 1])}`] : [me ? 'mdefend' : 'mraise', `${at} ${closest(k, [1, 2, 3, 5, 8])}${tail}`];
    return { spot, chartPos, g: gs.size === 1 ? [...gs][0] : 'edge' };
  };
  const out = (r, tight, loose, extra) => {
    const fams = [...(tight && r.g === 'must' ? [tight] : []), ...(loose && !ko ? [loose] : [])], leak = tight && r.g === 'must' && !went ? tight : loose && !ko && r.g === 'out' ? loose : null;
    return fams.length ? [{ ...base, ...r, act: act.a, fams, leak, cost: leak ? Math.max(0.05, Math.abs(gain(r.spot, r.chartPos, hand).mid)) : 0, ...extra }] : [];
  };
  if (!entered.length) {
    const k = BEHIND[h.pos]; if (!k || act.a === 'call') return probe ? null : []; // entrer par un simple call n'est pas calculé
    // Un joueur presque sans jetons derrière ne change pas la décision, sauf s'il est seul.
    const effs = Object.keys(h.stacks).filter(q => q !== h.pos && !pre.slice(0, i).some(a => a.p === q)).map(eff).filter(e => e >= 3.5).sort((a, b) => b - a); if (!effs.length || effs[0] > 110) return probe ? null : [];
    const r = judge([effs[0], effs.at(-1)], k, MTT_DEPTHS.open, null, d => d <= 12); if (probe) return r && { ...r, went: act.a === 'raise' };
    const jammed = act.a === 'raise' && act.to >= (effs[0] * 0.95) * h.bb;
    return r ? out(r, p + 'Fold', act.a === 'raise' && (jammed || effs.at(-1) >= 12.5) ? p + 'Loose' : null) : [];
  }
  if (probe) return null;
  const foe = entered[0].p, k = BEHIND[foe]; if (entered.length > 1 || entered[0].a !== 'raise' || !k || !/^(SB|BB)$/.test(h.pos)) return [];
  const e = eff(foe), size = entered[0].to / h.bb; if (e < 3.5) return [];
  if (size >= e * 0.95) {
    const r = e <= 27.5 && judge([e], k, MTT_DEPTHS.call, h.pos, () => true); return r ? out(r, p + 'CallTight', went ? p + 'CallLoose' : null, { vs: foe }) : [];
  }
  if (e < 12.5 || e > 110 || size > e * 0.4) return [];
  const r = judge([e], k, MTT_DEPTHS.raise, h.pos, () => false), model = scene('mdefend', r.chartPos).size;
  return out(r, size <= model + 0.1 ? p + 'DefTight' : null, h.pos === 'SB' && went && size >= model - 0.15 ? p + 'DefLoose' : null, { vs: foe });
}

export const analyzeAll = hands => [...hands].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)).flatMap(decisions);

/** Intervalle de Wilson à 90 %. */
export function wilson(k, n, z = Z) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - r) / d, (c + r) / d];
}

export function measure(ds, key) {
  const mine = ds.filter(d => d.fams.includes(key)), n = mine.length;
  if (PRICED.includes(key)) {
    const need = mine.reduce((s, d) => s + d.price, 0), won = mine.reduce((s, d) => s + d.won, 0);
    const sd = Math.sqrt(mine.reduce((s, d) => s + d.price * (1 - d.price), 0)) || 1;
    const lost = mine.reduce((s, d) => s + d.callBB - d.won * (d.potBB + d.callBB) * (1 - d.rake), 0), z = (won - need) / sd;
    return { key, n, errors: n - won, need: need / (n || 1), rate: won / (n || 1), cost: Math.max(0, lost), spread: sd / (n || 1),
      sure: mine.filter(d => d.sure).length, raked: mine.some(d => d.rake > 0), rakeless: mine.filter(d => d.rakeless).length,
      // Même exigence dans les deux sens : ni reproche ni félicitation si le hasard suffit à l'expliquer.
      status: n < MIN_RIVER ? 'early' : z > Z && lost < 0 ? 'fine' : z < -Z && lost > 0 ? 'leak' : 'early' };
  }
  const errors = mine.filter(d => d.leak === key).length, [lo, hi] = wilson(errors, n);
  return { key, n, errors, rate: errors / (n || 1), cost: mine.reduce((s, d) => s + (d.leak === key ? d.cost : 0), 0),
    status: errors >= MIN_ERRORS && lo > TOLERANCE ? 'leak' : hi < TOLERANCE * 2 && n >= MIN_CASES ? 'fine' : 'early' };
}

/** `since` : { famille: date } pour les erreurs déjà travaillées, jugées seulement sur les mains suivantes. */
export function diagnose(ds, since = {}, format = 'cash') {
  const all = FAMILIES[format].filter(isOpen).map(k => measure(since[k] ? ds.filter(d => d.ts > since[k]) : ds, k));
  return {
    leaks: all.filter(m => m.status === 'leak').sort((a, b) => b.cost - a.cost),
    fine: all.filter(m => m.status === 'fine'),
    early: all.filter(m => m.status === 'early'),
    // Des coups ratés, trop peu nombreux pour parler d'une habitude. Un paiement perdu n'en est pas un.
    hints: all.filter(m => m.status === 'early' && m.errors > 0 && !PRICED.includes(m.key)).sort((a, b) => b.errors - a.errors || b.cost - a.cost),
  };
}

/** L'entraînement se voit-il à la table ? `since` : date de la dernière main connue au début du travail. */
export function transfer(ds, key, since) {
  const before = measure(ds.filter(d => d.ts <= since), key), after = measure(ds.filter(d => d.ts > since), key);
  // L'erreur a été repérée sur une mauvaise série : un simple retour à la normale ressemble à un progrès.
  // On compare donc à ce que cette série avait de plus favorable, et un recul à ce qu'elle avait de pire.
  // PROOF : assez pour rester fiable après plusieurs imports. 'maybe' et 'worse' : à confirmer.
  let verdict = 'early';
  if (PRICED.includes(key)) {
    const was = before.rate - before.need, now = after.rate - after.need, best = was + Z * before.spread, worst = was - Z * before.spread;
    if (after.n >= MIN_RIVER) verdict = now - PROOF * after.spread > best && now >= 0 && after.cost === 0 ? 'down'
      : now + PROOF * after.spread < worst ? 'up' : now > best ? 'maybe' : now < worst ? 'worse' : 'same';
  } else if (after.n >= MIN_CASES) {
    const [best, worst] = wilson(before.errors, before.n), [lo, hi] = wilson(after.errors, after.n, PROOF);
    verdict = hi < best ? 'down' : lo > worst ? 'up' : after.rate < best ? 'maybe' : after.rate > worst ? 'worse' : 'same';
    // Parti de quelques coups : trop peu pour mesurer un progrès ou un recul. On ne juge alors que les mains d'après.
    if (before.status !== 'leak') {
      if (before.n < MIN_CASES) verdict = { down: 'maybe', up: 'worse' }[verdict] || verdict;
      if (verdict !== 'down' && after.status === 'fine') verdict = 'holds';
    }
  }
  return { before, after, verdict };
}
