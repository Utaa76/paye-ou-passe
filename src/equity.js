// Chances exactes d'une main contre une autre quand il reste une ou deux cartes à venir (au plus 990 tableaux).
const R = '23456789TJQKA', S = 'shdc', id = c => R.indexOf(c[0]) * 4 + S.indexOf(c[1]);
const straight = m => { m = (m << 1) | (m >> 12 & 1); for (let t = 13; t >= 4; t--) if ((m >> (t - 4) & 31) === 31) return t; return 0; };
const best = (m, n) => { let v = 0; for (let r = 12; r >= 0 && n; r--) if (m >> r & 1) { v = v * 16 + r + 1; n--; } return v * 16 ** n; };
const T = 2 ** 20;
/** Force d'une main de sept cartes (0 à 51) : le plus grand gagne, égal = partage. */
export function score(cs) {
  const n = new Int8Array(13), suit = [0, 0, 0, 0], many = [0, 0, 0, 0]; let all = 0, flush = -1;
  for (const c of cs) { const r = c >> 2, s = c & 3; n[r]++; suit[s] |= 1 << r; many[s]++; all |= 1 << r; }
  for (let s = 0; s < 4; s++) if (many[s] > 4) flush = s;
  if (flush >= 0) { const x = straight(suit[flush]); if (x) return 8 * T + x; }
  const of = k => { const xs = []; for (let r = 12; r >= 0; r--) if (n[r] === k) xs.push(r); return xs; }, [four] = of(4), trips = of(3), pairs = of(2);
  if (four !== undefined) return 7 * T + (four + 1) * 16 + best(all & ~(1 << four), 1);
  if (trips.length > 1 || trips.length && pairs.length) return 6 * T + (trips[0] + 1) * 16 + Math.max(trips[1] ?? -1, pairs[0] ?? -1) + 1;
  if (flush >= 0) return 5 * T + best(suit[flush], 5);
  const x = straight(all); if (x) return 4 * T + x;
  if (trips.length) return 3 * T + (trips[0] + 1) * 256 + best(all & ~(1 << trips[0]), 2);
  if (pairs.length > 1) return 2 * T + (pairs[0] + 1) * 256 + (pairs[1] + 1) * 16 + best(all & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1);
  if (pairs.length) return T + (pairs[0] + 1) * 4096 + best(all & ~(1 << pairs[0]), 3);
  return best(all, 5);
}
export const cardId = id;
/** Part du pot que `mine` gagne en moyenne contre `foe`, sur toutes les fins possibles du tableau (3 ou 4 cartes connues). */
export function equity(mine, foe, board) {
  const a = mine.map(id), b = foe.map(id), bd = board.map(id), used = new Set([...a, ...b, ...bd]);
  if (used.size !== 4 + bd.length || [...used].some(c => c < 0) || bd.length < 3) return null;
  const left = Array.from({ length: 52 }, (_, i) => i).filter(c => !used.has(c)); let won = 0, n = 0;
  const see = end => { const x = score([...a, ...end]), y = score([...b, ...end]); won += x > y ? 1 : x === y ? 0.5 : 0; n++; };
  if (bd.length === 5) see(bd);
  else if (bd.length === 4) for (const c of left) see([...bd, c]);
  else for (let i = 0; i < left.length; i++) for (let j = i + 1; j < left.length; j++) see([...bd, left[i], left[j]]);
  return won / n;
}
