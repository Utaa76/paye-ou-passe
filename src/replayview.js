// Écrans du rejeu d'une main : la liste des mains, une décision, puis le bilan. Les calculs sont dans replay.js, les textes dans words.js.
import { chances, judge, rangeShare, real, steps } from './replay.js';
import { CHARTS, HANDS, gain, grade, share } from './ranges.js';
import { STREET, VERDICTS, because, nf, passing, pct, price, rangeText, seatName } from './words.js';

const ORDER = ['UTG-5', 'UTG-4', 'UTG-3', 'UTG-2', 'UTG-1', 'UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], cap = s => s[0].toUpperCase() + s.slice(1);
const JAM = /^(jam3?|[mk]jam)$/, DONE = { fold: 'passer', check: 'checker', call: 'payer', bet: 'miser', raise: 'relancer' }, PAST = { fold: 'passé', check: 'checké', call: 'payé', bet: 'misé', raise: 'relancé' };
const bb = (h, x) => { const v = nf(x / h.bb); return `${v} blinde${x / h.bb >= 2 ? 's' : ''}`; };
const amount = (h, a) => a.a === 'fold' || a.a === 'check' ? '' : a.a === 'raise' ? ` à ${bb(h, a.to)}` : ` ${bb(h, a.amt)}`;
/** Tant que personne n'a relancé, on choisit d'entrer ou non : la cote du pot n'y décide rien. */
const priced = s => s.price && (s.st || s.h.actions.slice(0, s.i).some(a => a.a === 'raise'));
const span = ([a, b]) => pct(a) === pct(b) ? pct(a) : `${pct(a)} à ${pct(b)}`;
const tag = (v, n = '') => `<span class="mark ${v}">${n}${VERDICTS[v]}</span>`;

export function startReplay(h) { return { id: h.id, h, list: steps(h), at: 0, picks: [], known: [] }; }
/** Chances et verdict de la décision `k`, calculés une seule fois. */
function facts(p, k) { return p.known[k] ||= (() => { const s = p.list[k], c = chances(s); return { c, real: real(s), table: judge(s, s.act, c), of: x => judge(s, x, c) }; })(); }
export const pickMove = (p, act) => { if (!p.picks[p.at]) p.picks[p.at] = act; };
export const nextMove = p => { p.at++; };

const intro = (p, day) => { const h = p.h, eff = h.stacks[h.pos]; return `Main du ${day(h.ts)}, à ${h.n} joueurs. Tu es ${{ BTN: 'au bouton', SB: 'de petite blinde', BB: 'de grosse blinde', CO: 'au cutoff', HJ: 'au hijack' }[h.pos] || `en ${h.pos}`} avec ${bb(h, eff)}.`; };
/** Ce qui s'est passé depuis la décision précédente. */
function story(p, k) {
  const s = p.list[k], h = p.h, said = []; let st = k ? p.list[k - 1].st : 0;
  const acts = h.actions.slice(s.from, s.i), folds = acts.filter(a => a.a === 'fold' && a.st === 0).length;
  for (const a of acts) {
    if (a.st !== st) { st = a.st; said.push(`${STREET[st]} :`); }
    if (a.a === 'fold' && a.st === 0) continue;
    said.push(`${cap(seatName(a.p))} ${{ fold: 'passe', check: 'checke', call: 'paie', bet: 'mise', raise: 'relance' }[a.a]}${amount(h, a)}${a.allin ? ', à tapis' : ''}.`);
  }
  if (s.st !== st) said.push(`${STREET[s.st]} :`);
  const quiet = !acts.some(a => a.a !== 'fold');
  if (!s.st && folds) said.unshift(quiet && !k ? 'Tout le monde a passé jusqu\'à toi.' : `${folds} joueur${folds > 1 ? 's ont' : ' a'} passé.`);
  if (said.at(-1)?.endsWith(':')) said[said.length - 1] = said.at(-1).slice(0, -2) + '.';
  return `${said.join(' ')} ${s.toCall ? `Le pot fait ${bb(h, s.pot)}, il faut en ajouter ${nf(s.toCall / h.bb)} pour continuer.` : `Le pot fait ${bb(h, s.pot)}. À toi.`}`;
}
function seats(s) {
  const h = s.h;
  return `<div class="seats">${ORDER.filter(p => h.stacks[p] !== undefined).map(p => { const me = p === h.pos, a = s.last[p], out = s.gone.has(p);
    return `<div class="${me ? 'me' : out ? 'out' : ''}"><b>${me ? 'Toi, ' + p : p}</b><br>${out ? 'a passé' : `${nf(s.stacks[p] / h.bb)} bb`}${out || me ? '' : a ? `, ${{ check: 'checke', call: 'paie', bet: 'mise ' + nf(a.to / h.bb), raise: 'relance à ' + nf(a.to / h.bb) }[a.a]}` : ''}${me ? ', à toi' : ''}</div>`; }).join('')}</div>`;
}
/** Les décisions déjà vues seulement : montrer la suite dirait jusqu'où va la main. */
const path = (p, end) => `<ol class="path" aria-label="Tes décisions dans cette main">${p.list.slice(0, end ? undefined : p.at + 1).map((s, k) => { const seen = k < p.at || end || p.picks[k]; return `<li class="${seen ? facts(p, k).table.v : 'todo'}" ${k === p.at && !end ? 'aria-current="step"' : ''}>${STREET[s.st]}${seen ? ` : ${VERDICTS[facts(p, k).table.v].toLowerCase()}` : ''}</li>`; }).join('')}</ol>`;
const label = (s, x, spot) => x === 'fold' ? 'Passer' : x === 'check' ? 'Checker' : x === 'call' ? (s.toCall >= s.left ? 'Payer à tapis' : `Payer ${nf(s.toCall / s.h.bb)}`) : x === 'bet' ? 'Miser' : JAM.test(spot || '') ? 'Faire tapis' : 'Relancer';

function numbers(p, k) {
  const s = p.list[k], h = p.h, { c, table } = facts(p, k), rows = [['Pot avant ta décision', bb(h, s.pot)]], add = (a, b) => rows.push([a, b]);
  if (s.toCall) { add('À payer', bb(h, s.toCall)); if (priced(s)) add(s.closes || !s.st ? 'Il faut gagner' : 'Il faut gagner, au prix du moment', pct(s.price)); }
  if (c) {
    add('Tes chances, estimées', span([c.lo, c.hi]));
    if (!s.toCall) { add('Contre la moitié qui paierait une mise, estimées', span(c.payers)); if (c.paying < 0.5) add(`Contre les ${pct(c.paying)} qui paieraient la tienne, estimées`, span(c.paid)); }
  }
  if (s.st && (s.act.a === 'bet')) add(`Ta mise de ${nf(s.act.amt / h.bb)} : il doit passer, si tu bluffes`, `plus de ${pct(s.act.amt / (s.pot + s.act.amt))}`);
  if (table.spot) { const g = gain(table.spot, table.place, table.hand), sign = x => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x)); const ch = CHARTS[table.spot][table.place], a = pct(share(ch.must)), b = pct(share(ch.ok));
    add(`Jouer ${table.hand} plutôt que ${passing(table.spot, table.place)}`, nf(g.lo) === nf(g.hi) ? `${sign(g.mid)} blinde` : `${sign(g.lo)} à ${sign(g.hi)} blinde`); add('Mains à jouer ici', a === b ? a : `${a} à ${b}`); }
  return `<dl>${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
}
/** `real` : on explique le choix fait à la table, avec sa vraie taille de mise. */
function reason(s, j, c, real) {
  if (j.code !== 'table') return because(j.code, s, c, real);
  return j.g === 'edge' ? `${j.hand} est une main limite ici : selon les hypothèses, la jouer gagne ou perd un peu. Les deux choix se défendent.` : price(j.spot, j.place, j.hand);
}
const source = (s, c, j) => !s.st ? (j.spot ? 'Le gain vient de la situation calculée la plus proche, comme dans « Mes ranges ».' : priced(s) ? 'Le prix est exact.' : '') : !c ? 'Le prix est exact.' :
  `Le prix est exact${s.h.format && s.h.format !== 'cash' ? ', en jetons' : ''}. Les chances sont une estimation : on suppose que ${seatName(s.foe)} a ${rangeText(c.range, rangeShare(c.range.set))}${s.toCall ? `, et on compte trois cas : il mise avec tout, avec la meilleure moitié, ou seulement avec les ${pct(c.part)} meilleures` : ''}.${c.put ? ` Il a déjà misé ou payé ${c.put > 1 ? c.put + ' fois' : 'une fois'} depuis le flop : on compte aussi le cas où il n'a gardé que ses meilleures mains à chaque fois. La moitié s'il a payé jusqu'à la taille du pot, 15 % s'il a misé, 5 % s'il a relancé ou misé plus que le pot. S'il a payé plus que le pot, 15 %, ou 5 % au-delà de trois pots.` : ''}${c.checked ? ' Il a checké : on compte aussi le cas où il n\'a plus ses 15 % meilleures mains à chaque check.' : ''} Ces parts sont choisies, pas mesurées.${/^(mtt|ko)$/.test(s.h.format) ? ' Les places payées ne sont pas comptées : près de l\'argent, un jeton perdu pèse plus lourd.' : ''}`;

export function replayView(p, ui) {
  if (p.at >= p.list.length) return summary(p, ui);
  const s = p.list[p.at], h = p.h, pick = p.picks[p.at], f = pick && facts(p, p.at), spot = s.st ? null : (f || facts(p, p.at)).table.spot || facts(p, p.at).of(s.toCall ? 'raise' : 'check').spot;
  const same = pick === s.act.a, mine = f && (same ? f.table : f.of(pick)), j = f?.table, last = p.at === p.list.length - 1;
  const grid = j?.spot ? `<div class="grid" aria-hidden="true">${HANDS.map(x => `<span class="${grade(CHARTS[j.spot][j.place], x)}${x === j.hand ? ' here' : ''}">${x}</span>`).join('')}</div>` : '';
  return `<div class="wrap">${path(p)}${seats(s)}</div>
    <div class="wrap hero drill"><section>
      <h1 class="small">${f ? VERDICTS[mine.v] : STREET[s.st]}</h1>
      <p class="lead" aria-live="polite">${f ? `${same ? `À la table aussi, tu as ${PAST[s.act.a]}${amount(h, s.act)}.` : `Tu choisis ici de ${DONE[pick]}. À la table, tu as ${PAST[s.act.a]}${amount(h, s.act)} : ${VERDICTS[j.v].toLowerCase()}.`} ${reason(s, same ? j : mine, f.c, same)}` : `${p.at ? '' : intro(p, ui.day) + ' '}${story(p, p.at)}`}</p>
      ${f ? `<div class="acts"><button class="main" id="forward">${last ? 'Voir le bilan' : 'Suite de la main'}</button></div>` : `<div class="answers">${s.choices.map(x => `<button data-act="${x}">${label(s, x, spot)}</button>`).join('')}</div>`}
    </section><div class="table"><div class="held">${h.cards.map(c => `<div class="solid">${ui.face(c)}</div>`).join('')}</div>${s.board.length ? `<div class="flop" role="group" aria-label="Tableau">${s.board.map(ui.face).join('')}</div>` : ''}</div></div>
    ${f ? `<div class="wrap"><div class="panels ${grid ? '' : 'one'}"><section class="panel"><h2>Les chiffres</h2>${numbers(p, p.at)}<p class="quiet">${source(s, f.c, j)}</p></section>${grid ? `<section class="panel dark"><h2>Les mains à jouer ici</h2>${grid}<p>En blanc, à jouer. En vert clair, limite. En foncé, à ${passing(j.spot, j.place)}.</p></section>` : ''}</div></div>` : ''}`;
}
function summary(p, ui) {
  const h = p.h, all = p.list.map((_, k) => facts(p, k)), n = v => all.filter(f => f.table.v === v).length, some = all.some(f => f.real !== null);
  const parts = [[n('good'), 'bonne décision', 'bonnes décisions'], [n('bad'), 'à revoir', 'à revoir'], [n('edge'), 'qui se discute', 'qui se discutent'], [n('none'), 'pas jugée', 'pas jugées']].filter(([k]) => k).map(([k, a, b]) => `${k} ${k > 1 ? b : a}`);
  const shown = Object.entries(h.shown).filter(([q]) => q !== h.pos), won = h.net > 0;
  const luck = n('bad') && won ? ' Gagner le coup ne rend pas la décision bonne.' : !n('bad') && n('good') && h.net < 0 ? ' Perdre le coup ne rend pas ces décisions mauvaises.' : '';
  return `<div class="wrap">${path(p, true)}<h1 class="small">${h.net === 0 ? 'Coup nul' : `${won ? 'Tu gagnes' : 'Tu laisses'} ${bb(h, Math.abs(h.net))}`}</h1>
    <p class="lead">${p.list.length} décision${p.list.length > 1 ? 's' : ''} dans cette main : ${parts.join(', ')}.${luck}</p>
    <ol class="panel recap">${p.list.map((s, k) => { const f = all[k], x = p.picks[k]; return `<li><div><b>${STREET[s.st]}</b> ${s.board.length ? ui.cards(s.board) : ''}</div><div>Tu as ${PAST[s.act.a]}${amount(h, s.act)}.${x && x !== s.act.a ? ` En rejouant : ${DONE[x]}.` : ''}<br><span class="quiet">${[priced(s) && `il fallait gagner ${pct(s.price)}`, f.c && `chances estimées ${span([f.c.lo, f.c.hi])}`, f.real !== null && `${pct(f.real)} contre ses vraies cartes`].filter(Boolean).join(', ')}</span></div>${tag(f.table.v)}</li>`; }).join('')}</ol>
    ${shown.length ? `<p>${shown.map(([q, c]) => `${cap(seatName(q))} montre ${ui.cards(c)}`).join('. ')}.${some ? ' Tu ne voyais pas ces cartes : elles ne changent aucun avis.' : ''}</p>` : ''}
    <div class="acts">${ui.next ? `<a class="btn main" href="#/main/${ui.next}">Main suivante</a>` : ''}<button id="restart">Rejouer celle-ci</button><button data-hand="${h.id}">Voir tout le déroulé</button><a class="btn" href="#/coups">Choisir une main</a></div></div>`;
}

export const HAND_FILTERS = { flop: 'Jouées après le flop', played: 'Toutes celles que tu as jouées', all: 'Toutes' };
const played = h => h.actions.some(a => a.p === h.pos && a.a !== 'fold'), post = h => h.actions.some(a => a.p === h.pos && a.st > 0);
export const filterHands = (hands, f) => hands.filter(h => h.actions.some(a => a.p === h.pos) && (f === 'flop' ? post(h) : f === 'played' ? played(h) : true)).sort((a, b) => b.ts - a.ts || (a.id < b.id ? 1 : -1));
