// 169 gains en centièmes de bb, deux caractères chacun : 3 fois moins lourd que des nombres écrits.
const A = [...Array(94).keys()].map(i => String.fromCharCode(33 + i)).filter(c => c !== '"' && c !== '\\' && c !== '<'), Z = 4140, AT = Object.fromEntries(A.map((c, i) => [c, i]));
export const pack = xs => xs.map(x => { const v = Math.max(0, Math.min(8280, Math.round(x) + Z)); return A[Math.floor(v / 91)] + A[v % 91]; }).join('');
export const unpack = s => Array.from({ length: s.length / 2 }, (_, i) => AT[s[2 * i]] * 91 + AT[s[2 * i + 1]] - Z);
