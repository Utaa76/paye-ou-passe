import { parseFile } from './parse.js';
import { DECK_MAX, bindDeck, deckHTML } from './deck.js';
import { FAMILIES, MIN_CASES, MIN_RIVER, PRICED, analyzeAll, diagnose, isOpen, measure, openSpot, styleOf, transfer } from './analyze.js';
import { CHARTS, FULL, HANDS, PLACES, clarity, gain, grade, handClass, personal, scene, share, styled } from './ranges.js';
import { MODES, SEAT_NAME, modesOf, pickScene, shortSeat } from './scenarios.js';
import { HAND_FILTERS, filterHands, nextMove, pickMove, replayView, startReplay } from './replayview.js';
import { SERIES, dealClass, isTight, makeSpot, mastered, nextLevel, priceSpot, spotFrom } from './drill.js';
import { COPY, POS_NAME, explain, nf, passing, pct, price } from './words.js';
import * as store from './store.js';
import { DEMO, cleanState, dump, merge, read } from './backup.js';
import { accountView, actOn, initAccount, locked, me, pause, promise, saved, touch } from './account.js';

const app = document.querySelector('#app'), dlg = document.querySelector('#hand'), bar = document.querySelector('#formats');
const FORMATS = { expresso: 'Expresso', cash: 'Cash game', mtt: 'Tournoi', ko: 'Prime' }, fmtOf = h => h.format || 'cash';
const fresh = () => ({ at: 0, fmt: 'expresso', by: Object.fromEntries(Object.keys(FORMATS).map(f => [f, { at: 0, style: null, focus: null, done: {}, series: [] }])) });
let hands = [], ds = [], state = fresh(), cur = state.by[state.fmt], demo = false, run = null, view = null, play = null, listing = null;

const SUIT = { s: ['♠', 's', 'pique'], h: ['♥', 'h', 'cœur'], d: ['♦', 'd', 'carreau'], c: ['♣', 'k', 'trèfle'] };
const card = c => `<span class="c ${SUIT[c[1]][1]}" aria-label="${c[0]} de ${SUIT[c[1]][2]}">${c[0]}${SUIT[c[1]][0]}</span>`;
const cards = cs => `<span class="cards">${cs.map(card).join('')}</span>`;
const day = ts => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
// À la river : les paiements perdus. Pour un tapis payé plus tôt : ceux où les chances étaient sous le prix.
const priced = key => PRICED.includes(key), isDip = (d, key) => key === 'riverCall' ? d.spot === 'river' && d.won === 0 : key === 'allinCall' ? d.spot === 'allin' && d.won < d.price : d.leak === key;
const nb = html => html.replace(/ ([:?!%»÷])/g, '\u00a0$1'); // espaces insécables françaises
const say = html => { app.innerHTML = nb(html); };

async function refresh() {
  hands = await store.allHands(); pickFormat(state.fmt);
  demo = hands.some(h => DEMO.test(h.id));
}
function pickFormat(f) { if (f !== state.fmt) view = listing = null; state.fmt = f; cur = state.by[f]; ds = analyzeAll(hands.filter(h => fmtOf(h) === f)); paint(); }
const lastTs = () => hands.filter(h => fmtOf(h) === state.fmt).reduce((m, h) => Math.max(m, h.ts), 0);
/** `changed` : le suivi de ce format a changé. Changer d'onglet ou tout effacer ne doit pas l'emporter sur une copie plus riche. */
const save = async (changed = true) => { state.at = Date.now(); if (changed) cur.at = state.at; await store.saveState(state); touch(); };
function paint() {
  bar.innerHTML = hands.length ? Object.entries(FORMATS).map(([f, name]) => `<button data-fmt="${f}" aria-pressed="${f === state.fmt}">${name}</button>`).join('') : '';
}
function current() {
  const dg = diagnose(ds, cur.done, state.fmt);
  // Une erreur travaillée pendant l'essai se met en attente si ses tables ne sont plus ouvertes.
  // Sans erreur prouvée, on propose les coups ratés déjà vus, sans parler d'habitude.
  return { dg, key: cur.focus && isOpen(cur.focus.key) ? cur.focus.key : (dg.leaks[0] || dg.hints[0])?.key };
}
/** Tout ce qu'on sait dire de l'erreur en cours. */
function work() {
  const { dg, key } = current(); if (!key) return { dg };
  const f = cur.focus?.key === key ? cur.focus : null, t = f && transfer(ds, key, f.since), v = t && verdict(t, key), c = COPY[key];
  const m = measure(cur.done[key] ? ds.filter(d => d.ts > cur.done[key]) : ds, key);
  // `soft` : quelques coups ratés, pas une habitude prouvée. Pendant le travail, c'est l'état de départ qui compte.
  const base = t ? t.before : m, known = base.status === 'leak' || !!f?.proven, late = t && !known && !/down|holds/.test(t.verdict);
  // Partie de quelques coups, l'erreur est maintenant prouvée : elle reprend son titre, son compte et son coût.
  const proven = late ? [m, t.after].find(x => x.status === 'leak') : null, soft = !proven && !known && base.errors > 0 && !priced(key), name = soft ? few(m.errors ? m : base) : c.title;
  return { dg, key, c, m: proven || m, soft, name, proven, recent: !!proven && proven !== m, since: f?.since, down: /down|holds/.test(t?.verdict), title: v && !proven ? v[0] : name, text: proven ? `${proven === m ? '' : 'Depuis le début du travail : '}${c.count(proven)} Au départ, c'étaient quelques coups ; il y a maintenant assez de cas pour que ce soit net.` : v ? `${name}. ${v[1]}` : soft ? `${m.errors} sur ${m.n} cas jugés.${m.cost > 0 ? ` Prix estimé : ${nf(m.cost)} blinde${m.cost >= 2 ? 's' : ''}.` : ''} Ce n'est pas assez net pour parler d'une habitude, mais assez pour ${m.errors > 1 ? 'les' : 'le'} retravailler.` : c.count(m),
    series: f ? cur.series.filter(s => s.key === key && s.at >= f.at) : [], others: dg.leaks.filter(l => l.key !== key) };
}

const few = m => `${m.errors} coup${m.errors > 1 ? 's' : ''} à revoir : ${EARLY[m.key][0].toLowerCase()}${EARLY[m.key].slice(1)}`;
const need = key => priced(key) ? MIN_RIVER : MIN_CASES;
function verdict(t, key) {
  const a = t.after, b = t.before, val = m => pct(m.rate);
  if (!a.n || t.verdict === 'early') {
    const left = Math.max(1, need(key) - a.n);
    return ['Le travail est lancé', `Encore ${left} occasion${left > 1 ? 's' : ''} de ce type à la table et on ${b.status === 'leak' ? 'pourra dire si ça change' : 'aura une première indication'}. Joue normalement, puis réimporte.`];
  }
  const nums = key === 'allinCall' ? `${val(b)} de chances en moyenne avant, ${val(a)} depuis.` : key === 'riverCall' ? `${val(b)} de paiements gagnants avant, ${val(a)} depuis.` : `${val(b)} d'erreurs avant, ${val(a)} depuis.`;
  if (t.verdict === 'down') return ['Ça se voit à la table', nums];
  if (t.verdict === 'holds') return ['Ça tient à la table', `${a.n - a.errors} bonnes décisions sur ${a.n} depuis le début du travail. Les mains d'avant ne suffisent pas à mesurer un progrès.`];
  if (t.verdict === 'maybe') return ['Mieux pour l\'instant, à confirmer', `${nums} Ça peut encore être le hasard : il faut plus de mains pour en être sûr.`];
  if (t.verdict === 'up') return [priced(key) ? 'Ces paiements perdent plus souvent qu\'avant' : 'L\'erreur revient plus souvent qu\'avant', `${nums} Ça se rattrape : refais une série sur les cas nets avant ta prochaine session.`];
  if (t.verdict === 'worse') return ['Moins bien pour l\'instant, à confirmer', `${nums} Ça peut être le hasard : il faut plus de mains pour le savoir.`];
  return ['Pas encore de changement net à la table', `${nums} Une habitude met du temps à bouger. Refais une série sur les cas nets avant ta prochaine session.`];
}


/* ---------- Rejouer : un vrai coup raté, deux grandes cartes, une décision ---------- */
function replay() {
  if (!hands.length) return importView(true);
  const { key } = current(), pool = key ? ds.filter(d => isDip(d, key) && d.g !== 'edge').reverse() : [];
  if (!pool.length) {
    say(`<div class="wrap hero"><section><h1>${key ? 'Pas de coup à rejouer ici' : closed() ? 'Rien à signaler dans ce qui est ouvert' : 'Rien à corriger pour l\'instant'}</h1><p class="lead">${key ? 'La bonne réponse de ces coups n\'est pas assez tranchée pour en faire une question. Tu peux les relire un par un.' : ds.length ? 'Aucun coup raté parmi ceux que le calcul sait juger. ' + coverage() : 'Aucune main à juger dans ce format.'}</p><div class="acts">${key ? '<a class="btn main" href="#/coups">Revoir mes coups</a>' : ''}<a class="btn${key ? '' : ' main'}" href="#/import">Ajouter des parties</a><a class="btn" href="#/ranges">Voir mes ranges</a></div></section></div><div class="wrap">${lockedNote()}</div>`);
    return;
  }
  run = { key, solo: true, pool, at: 0 }; soloSpot();
}
function soloSpot() {
  const d = run.pool[run.at % run.pool.length], h = hands.find(x => x.id === d.id);
  run.spot = priced(d.fams[0]) ? priceSpot(run.key, d, [], Math.random) : { ...spotFrom(d), key: run.key };
  run.spot.cards = h.cards; run.spot.board = priced(d.fams[0]) ? h.board.slice(0, d.st === undefined ? 5 : d.st + 2) : null; run.answered = false; run.results = []; renderSolo();
}
function renderSolo(choice) {
  const s = run.spot, w = work(), done = run.answered, right = done && choice === s.answer;
  say(`<div class="wrap hero"><section>
      <h1>${done ? (right ? 'Cette fois, c\'est bon' : 'Celui-là résiste encore') : `Rejoue ton coup du ${day(s.real.ts)}`}</h1>
      <p class="lead" aria-live="polite">${done ? told(s) : situation(s)}</p>
      ${s.kind === 'price' ? '<p class="quiet">Montants en blindes arrondis.</p>' : done ? `<p class="quiet">${nearest(s)}</p>` : ''}
      ${done ? `<div class="acts"><a class="btn main" href="#/serie">M'entraîner, ${SERIES} coups</a><button id="other">Un autre de mes coups</button></div>` : buttons(s)}
    </section>${flip(s, done)}</div>
    <div class="wrap"><a class="panel strip" href="#/jeu"><span><b>${w.title}</b><br>${w.text}</span><span class="go">Voir mon jeu</span></a><a class="panel strip" href="#/main/${s.real.id}"><span><b>Rejouer la main entière</b><br>Du premier choix au dernier, avec les chiffres et un avis à chaque décision.</span><span class="go">Rejouer cette main</span></a>${demo ? demoNote() : ''}</div>`);
  turn();
}
const isThree = s => s.spot === 'jam3' || s.spot === 'call3' || (s.real ? s.real.three : /3$/.test(s.key));
const pair = p => p.split('>');
const tourneyText = (x, ko) => {
  const early = x.k === 8, me = x.foe ? `de ${POS_NAME[x.me]}` : early ? 'le premier à parler, à neuf joueurs,' : x.me === 'SB' ? 'de petite blinde' : x.me === 'UTG' ? 'le premier à parler, à six joueurs,' : `au ${POS_NAME[x.me]}`;
  const le = early ? 'Le premier à parler, à neuf joueurs,' : { SB: 'La petite blinde', BTN: 'Le bouton', CO: 'Le cutoff', HJ: 'Le hijack', UTG: 'Le premier à parler, à six joueurs,' }[x.foe];
  return `${ko ? 'Tournoi à prime' : 'En tournoi'}, tu es ${me} avec ${x.depth} blindes. ${!x.foe ? (x.k === 1 ? 'Tout le monde a passé, il reste la grosse blinde.' : `Personne n'est entré, il reste ${x.k} joueurs derrière toi.`) : x.size ? `${le} relance à ${nf(x.size)} blindes.` : `${le} fait tapis.`}${x.foe && x.k > (x.me === 'BB' ? 1 : 2) ? ' Les autres ont passé.' : ''}`;
};
// Les questions de prix portent sur le pot affiché : en cash game, la salle en garde une part.
const offRake = () => state.fmt === 'cash' ? ', hors rake' : '';
const told = s => explain(s) + (s.kind === 'price' && state.fmt === 'cash' ? ' Avec le rake, il faut gagner un peu plus souvent.' : '');
/* Un coup du joueur se raconte tel qu'il s'est joué. Le calcul, lui, vient de la situation la plus proche : `nearest` dit laquelle. */
function table(s) {
  const h = hands.find(x => x.id === s.real.id), pre = h.actions.filter(a => a.st === 0), first = pre.findIndex(a => a.p === h.pos);
  const at = s.spot === 'three' ? pre.findIndex((a, i) => i > first && a.p === h.pos) : first, before = pre.slice(0, at), bb = x => nf(x / h.bb);
  const foes = before.filter(a => a.a !== 'fold' && a.p !== h.pos), gone = new Set(before.filter(a => a.a === 'fold').map(a => a.p));
  const mine = h.stacks[h.pos], risk = Math.min(mine, Math.max(...(foes.length ? [foes.at(-1).p] : Object.keys(h.stacks).filter(p => p !== h.pos && !gone.has(p))).map(p => h.stacks[p])));
  return { h, before, foes, gone, bb, mine, risk, first: pre[0].p, shove: a => a.a === 'raise' && (a.allin || a.to >= h.stacks[a.p] * 0.98) };
}
const EARLY_SEAT = 'en début de parole';
function realText(s) {
  const { h, before, foes, bb, mine, risk, first, shove } = table(s), mineFirst = before.find(a => a.p === h.pos);
  const me = { BTN: 'au bouton', SB: 'de petite blinde', BB: 'de grosse blinde', CO: 'au cutoff', HJ: 'au hijack' }[h.pos] || (first === h.pos ? 'le premier à parler' : EARLY_SEAT);
  const who = p => ({ BTN: 'Le bouton', SB: 'La petite blinde', BB: 'La grosse blinde', CO: 'Le cutoff', HJ: 'Le hijack' })[p] || (p === first ? 'Le premier à parler' : 'Un joueur ' + EARLY_SEAT);
  const does = a => a.a === 'call' ? 'entre par un simple call' : shove(a) ? `fait tapis, ${bb(a.to)} blindes` : `${mineFirst ? 'te sur-relance' : 'relance'} à ${bb(a.to)} blindes`;
  return `${h.n === 2 ? 'En tête-à-tête' : `À ${h.n} joueurs`}, tu es ${me} avec ${bb(mine)} blindes${risk < mine * 0.95 ? `, dont ${bb(risk)} en jeu` : ''}. ${mineFirst ? `Tu as relancé à ${bb(mineFirst.to)} blindes. ` : ''}${foes.map(a => `${who(a.p)} ${does(a)}.`).join(' ') || 'Personne n\'est entré.'}`;
}
function nearest(s) {
  const x = scene(s.spot, s.chartPos), [a, b] = pair(s.chartPos), of = { BTN: 'du bouton', SB: 'de la petite blinde', CO: 'du cutoff', HJ: 'du hijack', UTG: 'du premier à parler, à six joueurs', 'UTG-3': 'du premier à parler, à neuf joueurs' };
  const what = !x ? [100, s.spot === 'open' ? (a === 'UTG' ? 'premier à parler, à six joueurs' : `place : ${POS_NAME[a]}`) : s.spot === 'vs' ? `relance à ${a === 'SB' ? 3 : '2,5'} ${of[a]}` : `sur-relance ${b === 'BB' ? 'de la grosse blinde' : of[b]}, taille moyenne`]
    : [x.depth, x.foe ? `${x.limp ? 'simple call' : x.size ? `relance à ${nf(x.size)}` : 'tapis'} ${of[x.foe]}` : x.k ? `${x.k} joueur${x.k > 1 ? 's' : ''} derrière toi` : ''];
  return `Calcul fait pour la situation la plus proche : ${what[0]} blindes${what[1] ? ', ' + what[1] : ''}.`;
}
const situation = s => {
  if (s.kind === 'range' && s.real) return realText(s);
  if (s.kind === 'price') return `Le pot fait ${s.pot} blindes, on te mise ${s.bet}. Il faut gagner combien de fois sur cent pour payer${offRake()} ?`;
  if (s.spot === 'open') return `Tout le monde a passé jusqu'à toi. Tu es ${POS_NAME[s.chartPos]}.`;
  const x = scene(s.spot, s.chartPos);
  if (x?.mtt) return tourneyText(x, state.fmt === 'ko');
  if (x) {
    const three = isThree(s), le = { BTN: 'Le bouton', SB: 'La petite blinde' }[x.foe], out = three && x.me !== 'BTN' && x.foe !== 'BTN' ? 'Le bouton a passé. ' : three && x.me === 'BB' && x.foe === 'BTN' ? 'La petite blinde a passé. ' : '';
    return `${three ? 'À trois' : 'En tête-à-tête'}, tu es ${x.me === 'BTN' ? 'au bouton' : `de ${POS_NAME[x.me]}`} avec ${x.depth} blindes. ${out}${!x.foe ? (x.me === 'BTN' || !three ? 'Tu parles le premier.' : 'À toi.') : x.limp ? `${le} entre par un simple call.` : x.size ? `${le} relance à ${nf(x.size)} blindes.` : `${le} fait tapis.`}`;
  }
  const [a, b] = pair(s.chartPos);
  return s.spot === 'vs' ? `Tu es ${POS_NAME[b]}. Une seule relance devant toi, à ${a === 'SB' ? 3 : '2,5'} blindes : ${POS_NAME[a]}.` : `Tu as ouvert (${POS_NAME[a]}). On te sur-relance : ${POS_NAME[b]}.`;
};

/* ---------- Cartes en volume ---------- */
const face = c => `<span class="face ${SUIT[c[1]][1]}" role="img" aria-label="${c[0]} de ${SUIT[c[1]][2]}"><em>${c[0]}<br>${SUIT[c[1]][0]}</em><strong>${SUIT[c[1]][0]}</strong><em>${c[0]}<br>${SUIT[c[1]][0]}</em></span>`;
const VERDICT = { mjam: 'Tapis', kjam: 'Tapis', mcall: 'Paie', kcall: 'Paie', mraise: 'Relance', mdefend: 'Joue', open: 'Relance', vs: 'Entre', three: 'Continue', jam: 'Tapis', jam3: 'Tapis', call: 'Paie', call3: 'Paie', raise: 'Relance', defend: 'Joue', limped: 'Attaque' };
const PLAY = { mjam: 'Faire tapis', kjam: 'Faire tapis', mcall: 'Payer', kcall: 'Payer', mraise: 'Relancer', mdefend: 'Jouer', open: 'Relancer', vs: 'Entrer', three: 'Continuer', jam: 'Faire tapis', jam3: 'Faire tapis', call: 'Payer', call3: 'Payer', raise: 'Relancer', defend: 'Jouer', limped: 'Attaquer' };
function flip(s, done) {
  const word = s.kind === 'price' ? s.answer + ' %' : s.answer === 'fold' ? (passing(s.spot, s.chartPos) === 'checker' ? 'Checke' : 'Passe') : VERDICT[s.spot];
  const back = [`<span class="verso"><b>${done ? word : ''}</b></span>`, `<span class="verso">${done ? (s.kind === 'price' ? `<b>${s.bet} ÷ ${s.pot + 2 * s.bet}</b>` : gridOf(s.spot, s.chartPos, s.hand)) : ''}</span>`];
  return `<div class="table"><div class="held ${done ? 'turning' : ''}">${s.cards.map((c, i) => `<div class="solid">${face(c)}${back[i]}</div>`).join('')}</div>${s.board ? `<p class="board">Tableau ${cards(s.board)}</p>` : ''}</div>`;
}
function turn() {
  const el = app.querySelector('.held'); if (!el) return;
  if (el.classList.contains('turning')) { el.offsetWidth; el.classList.add('turned'); }
  el.onpointermove = e => { const r = el.getBoundingClientRect(); el.style.setProperty('--ty', ((e.clientX - r.left) / r.width - 0.5) * 26 + 'deg'); el.style.setProperty('--tx', (0.5 - (e.clientY - r.top) / r.height) * 20 + 'deg'); };
  el.onpointerleave = () => { el.style.removeProperty('--ty'); el.style.removeProperty('--tx'); };
}
const gridOf = (spot, place, here) => `<div class="grid" aria-hidden="true">${HANDS.map(h => `<span class="${grade(CHARTS[spot][place], h)}${h === here ? ' here' : ''}">${h}</span>`).join('')}</div>`;
const buttons = (s, done) => `<div class="answers">${(s.kind === 'price' ? s.options.map(o => [o, o + ' %']) : [['fold', passing(s.spot, s.chartPos) === 'checker' ? 'Checker' : 'Passer'], ['play', PLAY[s.spot]]]).map(([v, t]) => `<button data-answer="${v}" ${done ? 'disabled' : ''} class="${done && v === s.answer ? 'right' : ''}">${t}</button>`).join('')}</div>`;

/* ---------- Mon jeu : où en est le travail ---------- */
/** Ce que l'offre gratuite ne juge pas dans le format affiché. */
const closed = () => FAMILIES[state.fmt].some(k => !isOpen(k));
const lockedNote = () => closed() ? `<div class="panels one">${locked(state.fmt === 'expresso' ? 'À trois et relances' : 'Avant le flop')}</div>` : '';
const coverage = () => { const n = hands.filter(h => fmtOf(h) === state.fmt).length; return `${nf(ds.length)} décision${ds.length > 1 ? 's' : ''} jugée${ds.length > 1 ? 's' : ''} sur tes ${nf(n)} mains de ce format. Les autres ne comptent pas : passer une mauvaise main ne prouve rien, et certains choix ne sont pas calculés.`; };
function gameView() {
  if (!hands.length) return importView(true);
  const w = work(), n = f => hands.filter(h => fmtOf(h) === f).length, sat = hands.filter(h => h.sat && fmtOf(h) === state.fmt).length;
  const good = `<section class="panel"><h2>Ce qui tient</h2><ul>${w.dg.fine.map(m => `<li>${COPY[m.key].ok(m)}</li>`).join('') || '<li>Tes mains n\'ont pas encore prouvé de point fort. Il s\'affichera ici dès que ce sera net.</li>'}</ul></section>`;
  const later = `<section class="panel"><h2>Plus tard</h2><ul>${(w.others || []).map(o => `<li>${COPY[o.key].title}. <button class="plain" data-focus="${o.key}">Commencer par celle-ci</button></li>`).join('')}${w.dg.early.filter(e => e.key !== w.key).map(e => { const hint = w.dg.hints.includes(e); return `<li class="quiet">${EARLY[e.key]} : ${hint ? `${e.errors} coup${e.errors > 1 ? 's' : ''} à revoir sur ${e.n} cas, pas assez net pour parler d'une habitude` : e.n < need(e.key) ? `${e.n} cas vu${e.n > 1 ? 's' : ''}, il en faut au moins ${need(e.key)}` : `rien de net sur ${e.n} cas, ni erreur ni point fort`}.${hint ? ` <button class="plain" data-focus="${e.key}">Travailler ${e.errors > 1 ? 'ces coups' : 'ce coup'}</button>` : ''}</li>`; }).join('') || (w.others?.length ? '' : '<li class="quiet">Rien en attente.</li>')}</ul></section>`;
  const modes = state.fmt !== 'expresso' || !FULL ? '' : `<div class="panels">${[[true, 'À trois'], [false, 'En tête-à-tête']].map(([t, name]) => { const xs = ds.filter(d => d.three === t), bad = xs.filter(d => d.leak), l = w.dg.leaks.find(l => l.key.endsWith('3') === t && !priced(l.key)); return `<section class="panel"><h2>${name}</h2><p>${nf(xs.length)} décisions jugées, ${bad.length} à revoir. Coût estimé : ${nf(bad.reduce((s, d) => s + d.cost, 0))} blindes.</p><p>${l ? `${COPY[l.key].title}.` : 'Aucune erreur assez fréquente pour être sûre.'}</p></section>`; }).join('')}</div>`;
  const foot = `${sat ? `<p class="quiet foot">${nf(sat)} mains de tournoi qualificatif ne sont pas jugées : seul un ticket s\'y gagne, les bons choix y sont différents.</p>` : ''}${demo ? demoNote() : ''}`, lock = lockedNote();
  if (!w.key) { say(`<div class="wrap"><h1>${closed() ? 'Rien à signaler dans ce qui est ouvert' : 'Rien à corriger pour l\'instant'}</h1><p class="lead">${coverage()}</p>${modes}<div class="panels">${good}${later}</div>${lock}${foot}</div>`); return; }
  const dips = d => isDip(d, w.key), top = hands.find(h => h.id === ds.at(-1).id).cards[0], last = ds.slice(-DECK_MAX);
  say(`<div class="wrap"><h1>${w.title}</h1><p class="lead">${w.text}</p>
    <div class="panels first"><figure class="panel">${deckHTML(ds, dips, w.since, face(top))}<figcaption><span id="over"></span><span id="rest">Tes ${last.length} dernières décisions. ${last.filter(dips).length} dépasse${last.filter(dips).length > 1 ? 'nt' : ''}${w.key === 'riverCall' ? ' : les paiements perdus' : w.key === 'allinCall' ? ' : les tapis payés plus cher que tes chances' : ''}.${w.since && ds.at(-1).ts > w.since ? ' La carte noire marque le début du travail.' : ''}</span></figcaption></figure>
      <div class="stack"><section class="panel dark"><h2>${w.down ? 'Et maintenant' : 'Pourquoi ça coûte'}</h2><p>${w.down ? 'Garde cette erreur encore un peu pour t\'assurer qu\'elle ne revient pas, ou passe à la suite. On continuera de la surveiller.' : w.c.why}</p>
        ${w.m.cost > 0 && (!w.since || w.proven) && !w.soft ? `<p>Coût estimé : <b>${nf(w.m.cost)} blindes</b> ${w.recent ? 'depuis le début du travail' : `sur tes ${nf(n(state.fmt))} mains`}.</p>` : ''}${w.series.length ? `<p>Séries faites : ${w.series.map(s => `${s.good} sur ${SERIES}`).join(', ')}.</p>` : ''}
        <div class="acts">${w.down ? '<button class="main" id="next">Passer à la suite</button><a class="btn" href="#/serie">Refaire une série</a>' : `<a class="btn main" href="#/serie">M'entraîner, ${SERIES} coups</a><a class="btn" href="#/coups">Revoir mes coups</a>`}</div></section>${good}</div></div>
    ${modes}<div class="panels one">${later}</div><p class="quiet foot">${coverage()}</p>${lock}${foot}</div>`);
  bindDeck(app, h => { app.querySelector('#over').textContent = h ? h + '. Clique pour revoir le coup.' : ''; app.querySelector('#rest').hidden = !!h; });
}
const EARLY = { openLoose: 'Tes ouvertures', openTight: 'Les mains à ouvrir', limp: 'Tes entrées de coup', ...Object.fromEntries(['mtt', 'ko'].flatMap(p => [[p + 'Fold', 'Les mains à attaquer'], [p + 'Loose', 'Tes attaques'], [p + 'CallTight', 'Les tapis à payer'], [p + 'CallLoose', 'Tes paiements de tapis'], [p + 'DefTight', 'La défense de tes blindes'], [p + 'DefLoose', 'Tes entrées en petite blinde']])), coldLoose: 'Tes entrées face à une relance', threebetLoose: 'Ce que tu gardes face à une sur-relance', bbFold: 'La défense de grosse blinde', threebetFold: 'Les sur-relances', riverCall: 'Les paiements à la river', allinCall: 'Les tapis payés au flop et au turn', ...Object.fromEntries([['', 'en tête-à-tête'], ['3', 'à trois']].flatMap(([k, w]) => [['shortFold', 'Les mains à attaquer'], ['jamLoose', 'Tes attaques'], ['callTight', 'Les tapis à payer'], ['callLoose', 'Tes paiements de tapis'], ['defTight', 'La défense face aux relances'], ['defLoose', 'Tes entrées en petite blinde'], ['isoTight', 'Les simples calls à attaquer'], ['isoLoose', 'Tes attaques contre un simple call']].map(([q, t]) => [q + k, `${t} ${w}`]))) };
const demoNote = () => `<p class="quiet foot">Tu regardes un joueur fictif. ${state.fmt !== 'cash' || hands.some(h => h.id.startsWith('W770012')) ? '' : '<button class="plain" data-demo="decembre">Ajouter ses parties de décembre</button> pour voir à quoi ressemble le suivi. Sa progression est inventée, elle aussi. '}<button class="plain" data-wipe>Effacer et repartir de zéro</button></p>`;

/* ---------- Mes ranges : la position, le scénario, puis la grille ---------- */
const seg = (label, attr, xs, on) => `<div class="seg" role="group" aria-label="${label}">${xs.map(([k, t]) => `<button data-${attr}="${k}" aria-pressed="${String(k) === String(on)}">${t}</button>`).join('')}</div>`;
const STYLE_NAME = { prudent: 'Prudent', equilibre: 'Équilibré', offensif: 'Offensif' };
const isMtt = () => state.fmt === 'mtt' || state.fmt === 'ko';
const signed = x => Math.abs(x) < 0.005 ? '0' : (x > 0 ? '+' : '−') + Math.abs(x).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
function chartsView() {
  const cash = state.fmt === 'cash', mine = hands.filter(h => fmtOf(h) === state.fmt), st = styleOf(mine, state.fmt);
  if (!FULL && state.fmt !== 'expresso') { say(`<div class="wrap"><h1>Mes ranges</h1><div class="panels one">${locked('Les ranges de ce format')}</div></div>`); return; }
  view = pickScene(state.fmt, view || (cash ? {} : isMtt() ? { pos: 'CO', depth: 10 } : { depth: 8 }));
  const { spot, place, hand } = view, chart = CHARTS[spot][place], chosen = cur.style, style = chosen || st.key || 'equilibre', plays = personal(spot, place, style), fits = styled(spot);
  const tour = isMtt(), calls = spot === 'call' || spot === 'call3', modeled = tour || ['raise', 'defend', 'limped'].includes(spot), limped = spot === 'limped', stay = passing(spot, place);
  const g = gain(spot, place, hand), v = grade(chart, hand), b = spot === 'open' && st.by[place];
  const seen = spot === 'open' ? mine.filter(h => { const o = openSpot(h); return o && !o.early && o.place === place && handClass(h.cards) === hand; }) : [];
  const ours = chosen || st.key ? 'ton style' : 'un jeu équilibré';
  const word = v === 'must' ? (limped ? 'À attaquer' : 'À jouer') : v === 'out' ? `À ${stay}` : calls ? 'Ça dépend de qui pousse' : `À ${plays.has(hand) ? (limped ? 'attaquer' : 'jouer') : stay}, dans ${ours}`;
  say(`<div class="wrap"><h1>Mes ranges</h1><p class="lead">Choisis ta position, puis ce qui s'est passé avant toi. Le calcul fixe les mains à jouer et à passer. ${calls ? 'Entre les deux, tout dépend de qui pousse : plus il est prudent, plus il faut passer.' : `Entre les deux, ${ours === 'ton style' ? 'ton style décide' : `le style décide ; le tien n'est pas ${state.fmt === 'ko' ? '' : 'encore '}reconnu, on suit un jeu équilibré`}.`}</p>
    ${modesOf(state.fmt).length > 1 ? `<div class="tabs">${seg('Nombre de joueurs', 'mode', modesOf(state.fmt).map(m => [m, MODES[m]]), view.mode)}</div>` : ''}
    <div class="places" role="group" aria-label="Ta position">${view.places.map(p => `<button data-pos="${p}" aria-pressed="${p === view.pos}">${SEAT_NAME[p]}</button>`).join('')}</div>
    <section class="panel spots" aria-label="Scénario"><div class="wide"><h3>${SEAT_NAME[view.pos]} : que s'est-il passé avant toi ?</h3>${seg('Scénario', 'sit', view.scenes, view.sit)}</div>
      ${view.foes.length ? `<div><h3>${{ jam: 'Qui fait tapis', raise: 'Qui relance', limp: 'Qui entre', three: 'Qui sur-relance' }[view.sit]}</h3>${seg('Adversaire', 'foe', view.foes.map(f => [f, cash || isMtt() ? shortSeat(f) : SEAT_NAME[f]]), view.foe)}</div>` : ''}
      ${view.depths.length > 1 ? `<div><h3>Tapis en blindes</h3>${seg('Tapis en blindes', 'depth', view.depths.map(d => [d, d]), view.depth)}</div>` : ''}</section>
    <div class="panels first chart"><section class="panel"><div class="grid pick">${HANDS.map(h => { const q = grade(chart, h); return `<button data-pick="${h}" class="${q}${q === 'edge' && fits && plays.has(h) ? ' mine' : ''}${h === hand ? ' here' : ''}" aria-pressed="${h === hand}">${h}</button>`; }).join('')}</div>
        <p class="key"><i class="must"></i>à ${limped ? 'attaquer' : 'jouer'} <i class="edge${fits ? ' mine' : ''}"></i>${fits ? `limite, ${ours} la joue` : 'dépend de qui pousse'} ${fits ? '<i class="edge"></i>limite, ' + ours + ' la passe ' : ''}<i class="out"></i>à ${stay}</p></section>
      <div class="stack"><section class="panel dark" aria-live="polite"><h2 class="hand">${hand}</h2><p><b>${word}</b></p><p>${v === 'edge' && (cash || modeled) ? `Selon les hypothèses, jouer va de ${signed(g.lo)} à ${signed(g.hi)} blinde. ${g.lo * g.hi > 0 ? 'L\'écart est trop faible pour trancher.' : 'Le calcul ne tranche pas.'}` : price(spot, place, hand)}${limped && stay === 'passer' && v !== 'out' ? ' Compléter la blinde peut aussi convenir : ce n\'est pas calculé.' : ''}</p>
          ${seen.length ? `<p>Ici, tu l'as eue ${seen.length} fois et relancée ${seen.filter(h => openSpot(h).act === 'raise').length} fois.</p>` : ''}</section>
        ${fits ? `<section class="panel"><h2>Ton style</h2><p>${state.fmt === 'ko' ? 'Avec une prime, jouer plus de mains peut venir de la prime, pas de ton style : on ne le nomme pas. Tu peux en choisir un.' : st.key ? `Sur ${st.n} mains que seul le style départage, tu en ${cash ? 'ouvres' : 'attaques'} ${st.opened}. C'est un jeu ${STYLE_NAME[st.key].toLowerCase()}.` : `${st.n < 30 ? `Encore ${30 - st.n} mains où le style compte pour reconnaître ton style.` : `Sur ${st.n} mains que seul le style départage, tu en ${cash ? 'ouvres' : 'attaques'} ${st.opened}. Ce n'est pas encore assez net pour nommer ton style.`}${chosen ? '' : ' En attendant, les ranges suivent un jeu équilibré. Tu peux en choisir un autre.'}`}${b?.n > 30 ? ` À cette place, tu ouvres ${pct(b.opened / b.n)} des mains. Le calcul va de ${pct(share(chart.must))} à ${pct(share(chart.ok))}.` : ''}</p>
          <div class="seg" role="group" aria-label="Style">${Object.entries(STYLE_NAME).map(([k, t]) => `<button data-style="${k}" aria-pressed="${k === style}">${t}</button>`).join('')}</div></section>` : ''}
      </div></div>
    <details class="panel"><summary>D'où viennent ces chiffres</summary>${cash
      ? '<p>Il n\'existe pas de solution exacte du cash game à six joueurs. Ici, les chances de chaque main sont simulées, puis un modèle cherche les meilleures réponses de chacun : ouverture, réponse, sur-relance, tapis, rake compris, à 100 blindes.</p><p>Il reste une part d\'hypothèse : ce qu\'une main récupère après le flop. On refait donc le calcul avec onze jeux d\'hypothèses. Une main n\'est « à jouer » ou « à passer » que si les onze sont d\'accord. Un seul adversaire suit à chaque fois : les coups à plusieurs ne sont pas modélisés.</p>'
      : tour ? `<p>Il n\'existe pas de solution exacte d\'un tournoi. Les ranges sont calculées pour des tapis égaux et une ante totale d\'environ une blinde. Tes coups, eux, sont jugés avec l\'ante réelle, et seulement si toutes les situations voisines donnent le même verdict.</p><p><b>Jusqu\'à 12 blindes, et pour payer un tapis</b> : équilibre « tapis ou passe », de deux à neuf joueurs, corrigé des coups où plusieurs paient. Pour payer, on ajoute un adversaire qui pousse bien plus rarement, calé sur 5 204 vraies mains Winamax à petites mises : entre 13 et 27 blindes, les tapis directs y sont rares. <b>Au-delà</b> : un modèle, refait sous onze hypothèses, qui suppose ce qu\'une main récupère après le flop.</p>${state.fmt === 'ko'
        ? '<p><b>La prime</b> : éliminer quelqu\'un rapporte tout de suite, mais seulement si tu as au moins autant de jetons que lui. Sa valeur en jetons ne se lit pas dans les fichiers. On compte donc une prime nulle, de 4 blindes ou de 10 blindes. Une main n\'est « à jouer » que si elle l\'est dans tous les cas, même si toi tu ne peux pas gagner de prime. Tes attaques et tes paiements trop larges ne sont pas jugés : une grosse prime peut les justifier.</p>'
        : '<p><b>Les places payées</b> : les fichiers ne disent pas combien de joueurs restent ni ce que paie chaque place. On suppose qu\'un jeton perdu pèse 1, 1,15 ou 1,3 fois un jeton gagné. Juste avant les places payées ou en table finale, ça peut être bien plus : passer une main « à jouer » peut alors être le bon choix.</p>'}`
      : '<p><b>Jusqu\'à 12 blindes, et pour payer un tapis</b> : équilibre « tapis ou passe », calculé en jetons, à deux et à trois joueurs, avec les chances réelles de chaque main. À trois, on suppose des tapis égaux ; quand ils ne le sont pas, un coup n\'est jugé que si toutes les profondeurs voisines donnent le même verdict.</p><p><b>De 13 à 25 blindes, pour relancer ou se défendre</b> : un modèle, pas une solution exacte. Il suppose ce qu\'une main récupère après le flop. On le refait sous dix hypothèses, dont un adversaire très prudent et un autre qui passe beaucoup. Une main n\'est jugée que si toutes sont d\'accord. </p><p><b>Quand un adversaire entre par un simple call</b> : même méthode, sous douze hypothèses. Ses mains probables viennent de 403 vraies entrées, à petites mises, dont 143 mains montrées : la petite blinde entre surtout avec des mains moyennes ou faibles, le bouton avec de meilleures mains. Ta propre entrée par un simple call, et compléter en petite blinde, ne sont pas calculés.</p><p>Tout suppose que le vainqueur prend tout. Avec les gros multiplicateurs, où le deuxième et le troisième touchent aussi un prix, il faudrait jouer un peu plus serré.</p><p>Pour payer un tapis, on ajoute un second adversaire, qui pousse rarement : 43 % des mains à 4 blindes, 25 % à 8, 15 % à 12 pour une petite blinde. Au-delà, et pour le bouton, c\'est un prolongement supposé. Ces chiffres viennent de 249 petites blindes jouées sur Winamax à petites mises : c\'est peu, et un autre niveau de jeu peut différer. Une main n\'est « à payer » que si elle gagne contre les deux.</p>'}</details></div>`);
}

/* ---------- Mes coups ---------- */
function handsView() {
  if (!hands.length) return importView(true);
  const { key } = current(), mine = hands.filter(h => fmtOf(h) === state.fmt), has = f => filterHands(mine, f).length > 0;
  if (!mine.length) { say('<div class="wrap"><h1>Mes coups</h1><p class="lead">Aucune main dans ce format.</p><div class="acts"><a class="btn main" href="#/import">Ajouter des parties</a></div></div>'); return; }
  const kinds = [...(key ? [['leak', work().soft ? 'Mes coups à revoir' : 'Mon erreur en cours']] : []), ...Object.entries(HAND_FILTERS).filter(([f]) => has(f))];
  if (!kinds.some(([f]) => f === listing)) listing = kinds[0]?.[0] || 'all';
  const tabs = `<div class="tabs">${seg('Mains affichées', 'list', kinds, listing)}</div>`;
  if (listing !== 'leak') {
    const xs = filterHands(mine, listing), max = 60;
    say(`<div class="wrap"><h1>Rejouer une main entière</h1><p class="lead">Choisis une main. Tu reprends chaque décision, puis tu vois les chiffres et ce qu'on peut en dire.</p>${tabs}
      <ul class="panel rows">${xs.slice(0, max).map(h => `<li><a href="#/main/${h.id}"><span>${cards(h.cards)}</span><span>${POS_NAME[h.pos] || h.pos}, à ${h.n} joueurs${h.board.length ? ` ${cards(h.board)}` : ''}</span><span>${h.net > 0 ? '+' : h.net < 0 ? '−' : ''}${nf(Math.abs(h.net / h.bb))} bb, ${day(h.ts)}</span></a></li>`).join('')}</ul>
      ${xs.length > max ? `<p class="quiet" style="margin-top:1rem">Les ${max} plus récentes sur ${nf(xs.length)} sont affichées.</p>` : ''}</div>`);
    return;
  }
  const list = ds.filter(d => isDip(d, key)).reverse(), max = 60;
  say(`<div class="wrap"><h1>${work().name}</h1><p class="lead">${list.length > 1 ? `${list.length} coups, du plus récent au plus ancien.` : 'Un seul coup.'}${key === 'allinCall' ? ' Tu y as payé plus cher que tes chances. Tu ne voyais pas les cartes de l\'autre : un seul coup ne veut pas dire que tu as mal joué.' : key === 'riverCall' ? ` Perdre l'un d'eux ne veut pas dire que tu as mal joué.${list.some(d => d.rake) && !list.some(d => d.rakeless) ? ' Le prix à payer tient compte du rake.' : ''}` : ''}</p>${tabs}
    <ul class="panel rows">${list.slice(0, max).map(d => { const h = hands.find(x => x.id === d.id); return `<li><button data-hand="${d.id}"><span>${cards(h.cards)}</span><span>${POS_NAME[d.pos] || d.pos}${d.three === undefined ? '' : d.three ? ', à trois' : ', en tête-à-tête'}${d.chartPos && (d.three !== undefined || isMtt()) ? ` à ${parseInt(d.chartPos)} blindes` : ''}${d.vs ? `, face à ${d.vs}` : ''}${d.cost ? `, coût estimé : ${nf(d.cost)} blinde${d.cost >= 2 ? 's' : ''} en moyenne` : ''}${d.price ? `, il fallait gagner ${pct(d.price)} du temps${d.sure ? `, tu avais ${pct(d.won)} de chances` : ''}` : ''}</span><span>${day(d.ts)}</span></button></li>`; }).join('')}</ul>
    ${list.length > max ? `<p class="quiet" style="margin-top:1rem">Les ${max} plus récents sont affichés.</p>` : ''}</div>`);
}
const VERB = { fold: 'passe', check: 'checke', call: 'paie', bet: 'mise', raise: 'relance à' };
function showHand(id) {
  const h = hands.find(x => x.id === id), d = ds.filter(x => x.id === id);
  if (!h) return;
  const bb = x => nf(x / h.bb) + ' bb', names = ['Avant le flop', 'Flop', 'Turn', 'River'], ends = [0, 3, 4, 5];
  const streets = names.map((n, st) => {
    const acts = h.actions.filter(a => a.st === st); if (!acts.length) return '';
    const folds = acts.filter(a => a.a === 'fold' && a.p !== h.pos).map(a => a.p);
    return `<h3>${n} ${st ? cards(h.board.slice(0, ends[st])) : ''}</h3><p>${acts.filter(a => a.a !== 'fold' || a.p === h.pos).map(a => `${a.p === h.pos ? '<b>Toi</b>' : a.p} ${VERB[a.a]}${a.a === 'fold' || a.a === 'check' ? '' : ' ' + bb(a.to || a.amt)}`).join(', ')}${folds.length ? `<span class="quiet">${acts.length > folds.length ? '. ' : ''}Passent : ${folds.join(', ')}</span>` : ''}.</p>`;
  }).join('');
  const bad = d.find(x => x.leak);
  dlg.innerHTML = nb(`<p>${cards(h.cards)} &nbsp;${POS_NAME[h.pos] || h.pos}, ${day(h.ts)}, ${h.site}</p>${streets}
    ${Object.entries(h.shown).filter(([p]) => p !== h.pos).map(([p, c]) => `<p>${p} montre ${cards(c)}</p>`).join('')}
    <h3>Résultat</h3><p>${h.net > 0 ? 'Tu gagnes' : 'Tu laisses'} ${bb(Math.abs(h.net))}.${bad && h.net > 0 ? ` Le coup a payé cette fois. ${bad.cost ? 'Sur la durée, il coûte, d\'après le calcul.' : 'Ça ne dit rien de la durée.'}` : ''}${d.some(x => x.price) && h.net < 0 ? ' Seul, ce paiement ne prouve rien : c\'est la série qui compte.' : !bad && h.net < 0 ? ' Rien à te reprocher parmi ce que l\'outil sait juger.' : ''}</p>
    <div class="acts"><button autofocus>Fermer</button>${location.hash === '#/main/' + h.id ? '' : `<a class="btn" href="#/main/${h.id}">Rejouer cette main</a>`}</div>`);
  dlg.querySelector('button').onclick = () => dlg.close();
  dlg.showModal();
}

/* ---------- Rejouer une main entière ---------- */
function showReplay(id) {
  const h = hands.find(x => x.id === id);
  if (!h || !h.actions.some(a => a.p === h.pos)) { say('<div class="wrap"><h1>Main introuvable</h1><p class="lead">Elle n\'est pas dans ce navigateur, ou tu n\'y as rien eu à décider.</p><div class="acts"><a class="btn main" href="#/coups">Choisir une main</a></div></div>'); return; }
  if (fmtOf(h) !== state.fmt) pickFormat(fmtOf(h));
  if (play?.id !== id) play = startReplay(h);
  drawReplay();
}
function drawReplay() {
  const near = filterHands(hands.filter(h => fmtOf(h) === state.fmt), HAND_FILTERS[listing] ? listing : 'played'), at = near.findIndex(h => h.id === play.id);
  say(replayView(play, { face, cards, day, next: near[at + 1]?.id })); turn(); app.querySelector('#forward')?.focus({ preventScroll: true });
}

/* ---------- Série ---------- */
function startSeries() {
  const { key } = current();
  if (!key || !ds.length) { location.hash = '#/'; return; }
  // Erreur prouvée depuis le début du travail : le suivi repart d'ici, avec un vrai point de départ.
  // `proven` : une erreur annoncée comme nette ne redevient pas « quelques coups » parce qu'on se met au travail.
  const proven = !!work().proven;
  if (cur.focus?.key !== key || proven) { cur.focus = { key, since: lastTs(), at: Date.now(), ...(proven && { proven }) }; save(); }
  run = { key, results: [], asked: new Set(), said: { play: 0, fold: 0 } }; ask();
}
function ask() {
  const s = makeSpot(run.key, ds, run.results, run.asked, Math.random, run.said);
  if (s.kind === 'range') run.said[s.answer]++;
  run.single ||= s.single;
  if (s.id) run.asked.add(s.id);
  const real = s.real && hands.find(h => h.id === s.real.id);
  s.cards = real ? real.cards : s.hand && dealClass(s.hand);
  s.board = s.kind === 'price' ? real?.board.slice(0, s.real.st === undefined ? 5 : s.real.st + 2) : null; // avant le flop, le tableau dirait la suite
  run.spot = s; run.answered = false; renderDrill();
}
function seriesLine() {
  const step = 100 / SERIES; let p = 'M0 10';
  run.results.forEach((ok, i) => { const x = (i + 0.5) * step; p += ok ? `H${(i + 1) * step}` : `H${x - 1.2}L${x} 38L${x + 1.2} 10H${(i + 1) * step}`; });
  const at = run.results.length * step;
  return `<svg class="series" viewBox="0 0 100 46" preserveAspectRatio="none" role="img" aria-label="${run.results.length} coups faits sur ${SERIES}"><path vector-effect="non-scaling-stroke" d="${p}"/><path class="todo" vector-effect="non-scaling-stroke" d="M${at} 10H100"/></svg>`;
}
function seats(s) {
  if (s.real) {
    const { h, before, bb, mine, shove } = table(s), order = ['UTG-5', 'UTG-4', 'UTG-3', 'UTG-2', 'UTG-1', 'UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].filter(p => h.stacks[p] !== undefined);
    return `<div class="seats">${order.map(p => { const a = before.findLast(a => a.p === p), me = p === h.pos; return `<div class="${me ? 'me' : a?.a === 'fold' ? 'out' : ''}"><b>${me ? 'Toi, ' + p : p}</b><br>${me ? `${bb(mine)} blindes, à toi` : !a ? 'attend' : a.a === 'fold' ? 'a passé' : a.a === 'call' ? 'simple call' : shove(a) ? `tapis, ${bb(a.to)} bb` : `relance à ${bb(a.to)} bb`}</div>`; }).join('')}</div>`;
  }
  const t = scene(s.spot, s.chartPos);
  if (t?.mtt) {
    const early = t.k === 8, from = early ? 'UTG-3' : ['SB', 'BTN', 'CO', 'HJ', 'UTG'][t.k - 1], order = early ? [from, '5 joueurs', 'BTN', 'SB', 'BB'] : ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].slice(5 - t.k), mi = order.indexOf(t.me);
    return `<div class="seats">${order.map((p, i) => { const mine = p === t.me, him = p === t.foe, name = p === 'UTG-3' ? '1er' : p; return `<div class="${mine ? 'me' : !him && i < mi ? 'out' : ''}"><b>${mine ? 'Toi, ' + name : name}</b><br>${mine ? `${t.depth} blindes, à toi` : him ? (t.size ? `relance à ${nf(t.size)} bb` : `tapis, ${t.depth} blindes`) : i < mi ? (p === '5 joueurs' ? 'ont passé' : 'a passé') : p === '5 joueurs' ? 'attendent' : 'attend'}</div>`; }).join('')}</div>`;
  }
  const x = scene(s.spot, s.chartPos), order = x ? (isThree(s) ? ['BTN', 'SB', 'BB'] : ['SB', 'BB']) : [...PLACES, 'BB'], [a, b] = x ? [] : pair(s.chartPos);
  const me = x ? x.me : s.spot === 'vs' ? b : a, mi = order.indexOf(me);
  return `<div class="seats">${order.map((p, i) => {
    let txt = i < mi ? 'a passé' : 'attend', cls = i < mi ? 'out' : '';
    if (p === me) { cls = 'me'; txt = s.spot === 'three' ? 'tu as ouvert' : x ? `${x.depth} blindes, à toi` : 'à toi'; }
    else if (x) { if (p === x.foe) { cls = ''; txt = x.limp ? `simple call, ${x.depth} blindes` : x.size ? `relance à ${nf(x.size)} bb` : `tapis, ${x.depth} blindes`; } }
    else if (s.spot === 'vs' && p === a) { cls = ''; txt = `relance à ${a === 'SB' ? 3 : '2,5'} bb`; }
    else if (s.spot === 'three') { cls = p === b ? '' : 'out'; txt = p === b ? 'sur-relance' : 'a passé'; }
    return `<div class="${cls}"><b>${p === me ? 'Toi, ' + p : p}</b><br>${txt}</div>`;
  }).join('')}</div>`;
}
function renderDrill(choice) {
  const s = run.spot, done = run.answered, right = done && choice === s.answer, chart = s.kind === 'range' && CHARTS[s.spot][s.chartPos], limit = chart && clarity(chart, s.hand) <= 1;
  say(`<div class="wrap">${seriesLine()}${s.kind === 'price' ? '' : seats(s)}</div>
    <div class="wrap hero drill ${s.cards ? '' : 'bare'}"><section>
      <h1 class="small">${done ? (right ? 'Oui' : limit ? 'Raté, mais de peu' : 'Non') : s.kind === 'price' ? `Le pot fait ${s.pot}. On te mise ${s.bet}.` : 'À toi de parler'}</h1>
      <p class="lead" aria-live="polite">${done ? told(s) : s.kind === 'price' ? `Il faut gagner combien de fois sur cent pour que payer ne perde rien${offRake()} ?` : situation(s)}</p>
      ${s.real ? `<p class="quiet">Tu as eu ce coup le ${day(s.real.ts)}${s.kind === 'price' ? ', montants en blindes arrondis' : ''}.${done && s.kind === 'range' ? ' ' + nearest(s) : ''}</p>` : ''}
      ${done ? `<div class="acts"><button class="main" id="go">${run.results.length === SERIES ? 'Voir la série' : 'Coup suivant'}</button></div>` : buttons(s)}
    </section>${s.cards ? flip(s, done) : ''}</div>`);
  turn();
  if (done) app.querySelector('#go').focus({ preventScroll: true });
}
function answer(raw) {
  if (!run || run.answered) return;
  const v = run.spot.kind === 'price' ? +raw : raw;
  if (!run.solo && isTight(run.spot, run.results)) { run.tight = (run.tight || 0) + 1; run.held = (run.held || 0) + (v === run.spot.answer); }
  run.answered = true; run.results.push(v === run.spot.answer); run.solo ? renderSolo(v) : renderDrill(v);
}
function advance() {
  if (run.results.length < SERIES) return ask();
  const good = run.results.filter(Boolean).length, late = run.results.slice(5).filter(Boolean).length, early = good - late, tight = run.results.some((_, i) => nextLevel(run.results.slice(0, i)) > 1);
  cur.series.push({ key: run.key, at: Date.now(), good }); save();
  const line = seriesLine(), sure = mastered(good, run.spot.kind === 'range' && !run.single && run.said), single = run.single, met = run.tight || 0, held = run.held || 0; run = null;
  say(`<div class="wrap"><h1 class="small">${good} sur ${SERIES}</h1>${line}
    <p class="lead">${late > early ? 'La fin de série est meilleure que le début.' : sure ? (single ? 'Ici, le calcul ne trouve aucune main à passer franchement. C\'est le réflexe à prendre.' : held >= 3 && held >= met * 0.75 ? 'Les cas nets sont acquis, et tu tiens aussi quand les coups se resserrent.' : met >= 3 ? 'Les cas nets sont acquis. Les coups serrés demandent encore du travail.' : 'Les cas nets sont acquis. Cette série n\'a presque pas contenu de coups serrés.') : good >= 8 ? 'Belle série, mais presque toujours avec la même réponse. Refais-en une pour confirmer.' : tight ? 'Les coups se sont resserrés quand tu as répondu juste deux fois de suite. La prochaine série repartira des cas nets.' : 'Les coups ne se resserrent qu\'après deux bonnes réponses de suite. La prochaine série repartira des cas nets, à ton rythme.'}</p>
    <p>Une série réussie ne prouve encore rien. Joue ta prochaine session comme d'habitude, importe-la, et on verra si l'erreur recule.</p>
    <div class="acts"><a class="btn main" href="#/jeu">Revenir à mon jeu</a><button id="again">Encore ${SERIES} coups</button></div></div>`);
}

/* ---------- Import ---------- */
function importView(first) {
  say(`<div class="wrap"><h1>${first ? 'Une seule erreur à la fois' : 'Ajouter des parties'}</h1>
    <p class="lead">${first ? 'Donne tes parties. On cherche l\'erreur qui te coûte le plus, tu la travailles, et tes parties suivantes disent si elle a reculé.' : 'Les mains déjà importées ne comptent pas deux fois.'}</p>
    <div class="panels first"><section class="panel drop" id="drop"><input type="file" id="files" multiple accept=".txt,.json,text/plain,application/json"><label class="btn main" for="files">Choisir les fichiers</label> <span class="or">ou les déposer ici</span>
        <p class="msg" id="msg" role="status"></p>
        <ul><li><b>Winamax</b> : dossier « Winamax Poker », puis accounts, ton pseudo, history.</li><li><b>Unibet</b> : l'export d'historique du client.</li><li>Seulement tes propres mains, une fois le logiciel de poker fermé.</li><li class="quiet">Une sauvegarde téléchargée d'ici se dépose aussi.</li><li class="quiet">Hold'em no limit. Cash game, Expresso (ou Power Spin) et tournois, avec ou sans prime.</li></ul></section>
      <section class="panel dark">${hands.length ? `<h2>${nf(hands.length)} mains en mémoire</h2><p>Du ${day(hands.reduce((m, h) => Math.min(m, h.ts), Infinity))} au ${day(lastAll())}.</p><p>${promise()}</p><div class="acts">${demo ? '' : '<button data-save>Télécharger une sauvegarde</button>'}<button data-wipe>Tout effacer</button></div>` : `<h2>Pas de fichier sous la main ?</h2><p>Regarde ce que ça donne avec un joueur inventé : 1 800 mains de cash game, 500 d'Expresso et 1 200 de tournoi.</p><div class="acts"><button class="main" data-demo="novembre,expresso,tournoi,prime">Essayer avec ce joueur</button></div><p class="fine">${promise()}</p>`}</section></div></div>`);
}
const lastAll = () => hands.reduce((m, h) => Math.max(m, h.ts), 0);
async function ingest(texts) {
  const msg = document.querySelector('#msg'); if (msg) msg.textContent = 'Lecture en cours…';
  // Une main importée avant qu'on lise le rake est remplacée si son fichier revient.
  const known = new Set(hands.filter(h => h.rake !== undefined).map(h => h.id)), old = new Set(hands.map(h => h.id)), add = new Map(); let other = 0, bad = 0, twice = 0;
  for (const t of texts) {
    const r = parseFile(t); other += r.skipped.format; bad += r.skipped.unreadable;
    for (const h of r.hands) known.has(h.id) || add.has(h.id) ? twice++ : add.set(h.id, h);
  }
  await store.saveHands([...add.values()]); touch(); await refresh();
  // On ouvre le premier format importé où il y a une erreur à travailler, sinon le premier qui a des mains.
  const now = current();
  if (add.size && !cur.focus && !now.dg.leaks.length) {
    const has = Object.keys(FORMATS).filter(k => [...add.values()].some(h => fmtOf(h) === k)), seen = k => diagnose(analyzeAll(hands.filter(h => fmtOf(h) === k)), state.by[k].done, k), f = has.find(k => seen(k).leaks.length) || (!now.key && has.find(k => seen(k).hints.length)) || (!ds.length && has[0]);
    if (f) { pickFormat(f); await save(false); } // sinon un rechargement ramène à l'ancien format
  }
  const again = [...add.keys()].filter(id => old.has(id)).length, parts = [`${nf(add.size - again)} mains ajoutées.`];
  if (again) parts.push(`${nf(again)} relues avec le rake.`);
  if (twice) parts.push(`${nf(twice)} déjà connues.`);
  if (other) parts.push(`${nf(other)} mises de côté : autre variante, ou main sans tes cartes.`);
  if (bad) parts.push(`${nf(bad)} illisibles.`);
  return { added: add.size, text: parts.join(' ') };
}
async function takeFiles(files) {
  try {
    const texts = await Promise.all([...files].map(f => f.text())), saves = texts.filter(t => t.startsWith('{')).map(t => read(t, KEYS)); let back = 0;
    for (const s of saves) { back += s.hands.length; await restore(s.hands, merge(state, s.state)); }
    const r = await ingest(texts.filter(t => !t.startsWith('{')));
    if (saves.length) { r.text = `Sauvegarde relue : ${nf(back)} mains et ta progression.${r.added ? ' ' + r.text : ''}`; r.added += back; }
    importView(false);
    const msg = document.querySelector('#msg'); msg.textContent = r.text;
    if (r.added) msg.insertAdjacentHTML('afterend', '<div class="acts"><a class="btn main" href="#/">Rejouer un de mes coups</a></div>');
  } catch (e) { document.querySelector('#msg').textContent = `L'import a échoué : ${e.message}`; }
}

/* ---------- Sauvegarde ---------- */
const KEYS = Object.keys(COPY);
const adopt = s => { const c = cleanState(s, KEYS), base = fresh(); if (c) state = { ...base, ...c, by: Object.fromEntries(Object.entries(base.by).map(([f, b]) => [f, { ...b, ...c.by[f] }])) }; cur = state.by[state.fmt]; };
/** Mains et suivi venus d'un fichier ou du compte, ajoutés à ce qui est là. */
async function restore(more, next) { if (more.length) await store.saveHands(more); if (next) adopt(next); await store.saveState(state); await refresh(); touch(); }
function download() {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([dump(hands, state)], { type: 'application/json' })), download: `sauvegarde-poker-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const showAccount = () => { app.innerHTML = accountView(); };

/* ---------- Navigation ---------- */
const ROUTES = { '#/': replay, '#/jeu': gameView, '#/ranges': chartsView, '#/coups': handsView, '#/import': () => importView(!hands.length), '#/serie': startSeries, '#/compte': showAccount };
function route() {
  const id = location.hash.match(/^#\/main\/([\w-]+)$/)?.[1], h = id ? '#/coups' : ROUTES[location.hash] ? location.hash : '#/'; run = null; if (!id) play = null; if (dlg.open) dlg.close();
  document.querySelectorAll('header a').forEach(a => a.getAttribute('href') === h && !a.classList.contains('name') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  id ? showReplay(id) : ROUTES[h](); scrollTo(0, 0);
}
const go = h => location.hash === h ? route() : location.hash = h;
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-account],[data-save],[data-hand],[data-answer],[data-demo],[data-wipe],[data-focus],[data-fmt],[data-pick],[data-style],[data-mode],[data-pos],[data-sit],[data-foe],[data-depth],[data-list],[data-act],#forward,#restart,#go,#again,#next,#other'); if (!t) return;
  const d = t.dataset;
  if (d.account) actOn(d.account);
  else if ('save' in d) download();
  else if (d.hand) showHand(d.hand);
  else if (d.answer) answer(d.answer);
  else if (t.id === 'go') advance();
  else if (t.id === 'again') startSeries();
  else if (t.id === 'other') { run.at++; soloSpot(); }
  else if (t.id === 'next') { cur.done[cur.focus.key] = cur.focus.since; cur.focus = null; await save(); route(); }
  else if (d.fmt) { pickFormat(d.fmt); await save(false); /^#\/(serie|main\/.*)$/.test(location.hash) ? go('#/') : route(); }
  else if (d.list) { listing = d.list; handsView(); }
  else if (d.act) { pickMove(play, d.act); drawReplay(); }
  else if (t.id === 'forward') { nextMove(play); drawReplay(); scrollTo(0, 0); }
  else if (t.id === 'restart') { play = startReplay(play.h); drawReplay(); scrollTo(0, 0); }
  else if (d.pick || d.style || d.mode || d.pos || d.sit || d.foe || d.depth) {
    if (d.pick) view.hand = d.pick; else if (d.style) { cur.style = d.style; await save(); } else if (d.depth) view.depth = +d.depth; else Object.assign(view, d);
    const sel = Object.entries(d)[0], y = scrollY; chartsView(); scrollTo(0, y); app.querySelector(`[data-${sel[0]}="${sel[1]}"]`)?.focus({ preventScroll: true });
  }
  else if (d.focus) { cur.focus = { key: d.focus, since: lastTs(), at: Date.now() }; await save(); route(); }
  else if (d.demo) { t.disabled = true; await ingest(await Promise.all(d.demo.split(',').map(async f => (await fetch(`demo/${f}.txt`)).text()))); go(d.demo === 'decembre' ? '#/jeu' : '#/'); }
  else if ('wipe' in d && (hands.every(h => DEMO.test(h.id)) || confirm(`Effacer toutes les mains et tout le suivi de ce navigateur ? Tes fichiers d'origine ne bougent pas${saved() ? ', et la copie de ton compte non plus : tu peux la reprendre depuis « Compte »' : ''}.`))) { await pause(); await store.wipe(); state = fresh(); cur = state.by[state.fmt]; view = null; await save(false); await refresh(); go('#/'); }
});
document.addEventListener('keydown', e => {
  if (run && !run.answered && ['ArrowLeft', 'ArrowRight', '1', '2', '3'].includes(e.key)) {
    const b = app.querySelectorAll('[data-answer]'); (e.key === 'ArrowLeft' ? b[0] : e.key === 'ArrowRight' ? b[b.length - 1] : b[e.key - 1])?.click();
  }
  if (play && !dlg.open && ['1', '2', '3'].includes(e.key)) app.querySelectorAll('[data-act]')[e.key - 1]?.click();
});
document.addEventListener('change', e => { if (e.target.id === 'files') takeFiles(e.target.files); });
document.addEventListener('dragover', e => { e.preventDefault(); document.querySelector('#drop')?.classList.add('over'); });
document.addEventListener('dragleave', () => document.querySelector('#drop')?.classList.remove('over'));
document.addEventListener('drop', e => { e.preventDefault(); if (document.querySelector('#drop') && e.dataTransfer.files.length) takeFiles(e.dataTransfer.files); });
addEventListener('hashchange', route);
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.dataset.form) actOn(e.target.dataset.form, e.target); });

adopt(await store.getState()); await refresh();
await initAccount({ data: () => ({ hands, state }), replace: restore, keys: KEYS, show: showAccount });
document.querySelector('#account').hidden = !me; route();
