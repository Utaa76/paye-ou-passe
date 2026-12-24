// Sauvegarde : un seul format, pour le fichier téléchargé et pour le compte. Rien n'entre sans être vérifié.
const POS = /^(UTG(-[1-5])?|HJ|CO|BTN|SB|BB)$/, CARD = /^[2-9TJQKA][shdc]$/, ACT = /^(fold|check|call|bet|raise)$/, FMT = /^(cash|expresso|mtt|ko)$/;
const ok = Number.isFinite, all = (xs, f) => Array.isArray(xs) && xs.every(f), obj = x => x && typeof x === 'object' && !Array.isArray(x);
const isCard = c => typeof c === 'string' && CARD.test(c), isPos = p => typeof p === 'string' && POS.test(p), maybe = x => x === undefined || ok(x), flag = x => x === undefined || typeof x === 'boolean';
export const DEMO = /^W7700(11|12|1[345]\d+)-/;
export const isHand = h => obj(h) && /^[WU][\w-]{1,80}$/.test(h.id) && /^(Winamax|Unibet)$/.test(h.site) && (h.format === undefined || FMT.test(h.format)) && all([h.sb, h.bb, h.ts, h.n, h.net], ok) && h.bb > 0
  && all([h.share, h.rake], maybe) && all([h.sat, h.won, h.split], flag) && all(h.cards, isCard) && h.cards.length === 2 && all(h.board, isCard) && h.board.length < 6 && isPos(h.pos) && obj(h.stacks) && ok(h.stacks[h.pos])
  && Object.entries(h.stacks).every(([p, x]) => isPos(p) && ok(x)) && obj(h.shown) && Object.entries(h.shown).every(([p, c]) => isPos(p) && all(c, isCard))
  && all(h.actions, a => obj(a) && isPos(a.p) && ACT.test(a.a) && [0, 1, 2, 3].includes(a.st) && all([a.amt, a.to, a.pot, a.toCall], maybe) && flag(a.allin));
/** Le suivi, réduit à ce que l'app connaît. `keys` : les erreurs qui existent. */
export function cleanState(s, keys) {
  if (!obj(s) || !obj(s.by)) return null;
  const top = ok(s.at) ? s.at : 0, style = x => ['prudent', 'equilibre', 'offensif'].includes(x) ? x : null, by = {};
  for (const [f, b] of Object.entries(s.by)) if (FMT.test(f) && obj(b)) by[f] = {
    at: ok(b.at) ? b.at : top,
    style: style(b.style) || (f === 'cash' ? style(s.style) : null), // avant la 0.2.0, un seul style pour tous les formats
    focus: obj(b.focus) && keys.includes(b.focus.key) && ok(b.focus.since) && ok(b.focus.at) ? { key: b.focus.key, since: b.focus.since, at: b.focus.at, ...(b.focus.proven === true && { proven: true }) } : null,
    done: Object.fromEntries(Object.entries(obj(b.done) ? b.done : {}).filter(([k, t]) => keys.includes(k) && ok(t))),
    series: (Array.isArray(b.series) ? b.series : []).filter(x => obj(x) && keys.includes(x.key) && ok(x.at) && ok(x.good)).map(({ key, at, good }) => ({ key, at, good })) };
  return { at: top, fmt: FMT.test(s.fmt) ? s.fmt : 'cash', by };
}
export const dump = (hands, state) => JSON.stringify({ app: 'poker-suivi', v: 1, hands: hands.filter(h => !DEMO.test(h.id)), state });
export function read(text, keys) {
  let x; try { x = JSON.parse(text); } catch { throw new Error('ce fichier n\'est pas une sauvegarde'); }
  if (x?.app !== 'poker-suivi' || x.v !== 1 || !Array.isArray(x.hands)) throw new Error('ce fichier n\'est pas une sauvegarde');
  const hands = x.hands.filter(isHand); return { hands, bad: x.hands.length - hands.length, state: cleanState(x.state, keys) };
}
/** Deux suivis réunis, format par format : le dernier modifié décide de l'erreur en cours, aucune série n'est perdue. */
export function merge(a, b) {
  if (!a || !b) return a || b;
  const last = (a.at || 0) > (b.at || 0) ? a : b, by = {}, none = { at: -1, done: {}, series: [] };
  for (const f of new Set([...Object.keys(a.by), ...Object.keys(b.by)])) {
    const x = a.by[f] || none, y = b.by[f] || none, [o, l] = x.at > y.at ? [y, x] : [x, y];
    by[f] = { ...l, done: { ...o.done, ...l.done }, series: [...new Map([...o.series, ...l.series].map(s => [s.key + s.at, s])).values()].sort((x, y) => x.at - y.at) };
  }
  return { ...last, by };
}
