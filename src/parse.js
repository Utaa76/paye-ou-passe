// Historiques Winamax et Unibet (texte) -> mains normalisées.
// Les pseudos adverses ne sortent jamais d'ici : chaque joueur devient sa position.
const STREETS = { 'PRE-FLOP': 0, PREFLOP: 0, FLOP: 1, TURN: 2, RIVER: 3 };
const num = s => parseFloat(s.replace(/[€\uFFFD\s]/g, '').replace(',', '.'));
const MONEY = '(€?\\d+(?:[.,]\\d+)?[€\uFFFD]?)';
const round = n => Math.round(n * 100) / 100;

export function parseFile(text) {
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r/g, '')
    .split(/^(?=Winamax Poker - |Unibet Hand #|Game #\d+:)/m).filter(b => /^(Winamax|Unibet|Game) /.test(b))
    .filter(b => !/^Winamax Poker - Tournament summary/i.test(b)); // résumé de tournoi : aucune main dedans
  const hands = [], skipped = { format: 0, unreadable: 0 };
  for (const b of blocks) {
    try {
      const h = parseHand(b);
      if (h) hands.push(h); else skipped.format++;
    } catch { skipped.unreadable++; }
  }
  return { hands, skipped };
}

// cash, expresso (Winamax Expresso, Unibet Power Spin), ko (prime à l'élimination), mtt (autres tournois)
function winamaxFormat(kind) {
  if (!/^Tournament/i.test(kind)) return 'cash';
  if (/^Tournament "Expresso/i.test(kind)) return 'expresso';
  // Un « Mystery » n'affiche ses primes qu'une fois les places payées atteintes : avant, il se joue comme un tournoi sans prime.
  return /buyIn: [^+]+\+[^+]+\+/.test(kind) ? 'ko' : 'mtt';
}
function header(line) {
  let m;
  if ((m = line.match(/^Winamax Poker - (.*) - HandId: #(\S+) - (.+?) \((?:[^/)]+\/)?([^/)]+)\/([^/)]+)\) - (\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d)/)))
    return { site: 'Winamax', id: 'W' + m[2], ...(/^Tournament "[^"]*(satellite|\bsat\b|qualif|ticket)/i.test(m[1]) && { sat: true }), nlhe: /^Holdem no limit$/i.test(m[3]), format: winamaxFormat(m[1]),
      sb: num(m[4]), bb: num(m[5]), ts: Date.UTC(m[6], m[7] - 1, m[8], m[9], m[10], m[11]) };
  if ((m = line.match(/^Unibet Hand #(\d+)(?:,| -) (.*)$/)) || (m = line.match(/^Game #(\d+): (.*)$/))) {
    const blinds = m[2].match(/([\d.]+)\/([\d.]+)/), d = m[2].match(/(\d\d):(\d\d):(\d\d) (\d{4})\/(\d\d)\/(\d\d)/);
    if (!d) throw new Error('date');
    return { site: 'Unibet', id: 'U' + m[1], nlhe: !!blinds && /No Limit Hold'?em/i.test(m[2]), format: /^Unibet.*Tournament #/.test(line) ? 'mtt' : 'cash',
      sb: blinds && +blinds[1], bb: blinds && +blinds[2], ts: Date.UTC(d[4], d[5] - 1, d[6], d[1], d[2], d[3]) };
  }
  throw new Error('en-tête');
}

function parseHand(block) {
  const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
  const head = header(lines[0]);
  if (!head.nlhe) return null;

  const seats = [];
  let format = head.format;
  let heroName, cards, buttonSeat, buttonName, bbName, sbName, street = -1, board = [], pot = 0, totalPot = null, rake = 0;
  const put = {}, streetPut = {}, collected = {}, refund = {}, shown = {}, raw = [], dealt = new Set();
  const add = (p, amt) => { put[p] = (put[p] || 0) + amt; streetPut[p] = (streetPut[p] || 0) + amt; pot += amt; };

  let summary = false;
  for (const l of lines.slice(1)) {
    let m;
    if ((m = l.match(/^\*\*\* (.+?) \*\*\*(.*)$/))) {
      const key = m[1].toUpperCase();
      if (key === 'SUMMARY') summary = true;
      if (key in STREETS) {
        street = STREETS[key];
        if (street > 0) { for (const k in streetPut) delete streetPut[k]; board = m[2].match(/[2-9TJQKA][shdc]/g) || []; }
      }
      continue;
    }
    if (summary) {
      if ((m = l.match(new RegExp(`^Total pot ${MONEY}`)))) totalPot = num(m[1]);
      if ((m = l.match(new RegExp(`Rake ${MONEY}`)))) rake = num(m[1]);
      continue;
    }
    if ((m = l.match(/Seat #(\d+) is the button/))) { buttonSeat = +m[1]; continue; }
    if (format === 'mtt' && head.site === 'Unibet' && /^Table .* 3-max/.test(l)) format = 'expresso';
    if (street < 0 && (m = l.match(new RegExp(`^Seat (\\d+): (.+) \\(${MONEY}(, .*bounty)?\\)`)))) { if (m[4]) format = 'ko'; seats.push({ seat: +m[1], name: m[2], stack: num(m[3]) }); continue; }
    if ((m = l.match(/^Dealt to (.+) \[(..) (..)\]$/))) {
      // Unibet écrit aussi « Dealt to » pour un adversaire qui a montré : le vrai joueur porte une étiquette [Unibet_...].
      const tagged = m[1].includes('[Unibet_');
      dealt.add(m[1]);
      if (heroName && !tagged) { if (!heroName.includes('[Unibet_')) throw new Error('joueur ambigu'); continue; }
      heroName = m[1]; cards = [m[2], m[3]]; continue;
    }
    if ((m = l.match(/^Dealt in (.+)$/))) { dealt.add(m[1]); continue; }
    if ((m = l.match(new RegExp(`^Uncalled bet returned to (.+): ${MONEY}`)))) { refund[m[1]] = (refund[m[1]] || 0) + num(m[2]); continue; }

    const who = seats.filter(s => l.startsWith(s.name + ' ') || l.startsWith(s.name + ': ')).sort((a, b) => b.name.length - a.name.length)[0]?.name;
    if (!who) continue;
    const rest = l.slice(who.length).replace(/^:?\s*/, '');
    if (/^has the button/.test(rest)) { buttonName = who; continue; }
    if ((m = rest.match(new RegExp(`^posts (.+?) ${MONEY}`)))) {
      dealt.add(who); const amt = num(m[2]);
      if (m[1] === 'small blind' && !/out of position/.test(rest)) sbName = who;
      if (m[1] === 'big blind' && !/out of position/.test(rest)) bbName = who;
      if (/missed small|ante/.test(m[1])) { put[who] = (put[who] || 0) + amt; pot += amt; } else add(who, amt);
      continue;
    }
    if ((m = rest.match(new RegExp(`^(?:collected|wins) ${MONEY}`)))) { collected[who] = (collected[who] || 0) + num(m[1]); continue; }
    if ((m = rest.match(/^shows \[(.+?)\]/))) { shown[who] = m[1].split(' '); continue; }
    const allin = /all-in/.test(rest), before = pot;
    const toCall = Math.max(0, ...Object.values(streetPut)) - (streetPut[who] || 0);
    let a;
    if (/^folds/.test(rest)) a = { a: 'fold' };
    else if (/^checks/.test(rest)) a = { a: 'check' };
    else if ((m = rest.match(new RegExp(`^calls ${MONEY}`)))) { a = { a: 'call', amt: num(m[1]) }; add(who, a.amt); }
    else if ((m = rest.match(new RegExp(`^bets ${MONEY}`)))) { a = { a: 'bet', amt: num(m[1]), to: num(m[1]) }; add(who, a.amt); }
    else if ((m = rest.match(new RegExp(`^raises ${MONEY} to ${MONEY}`)))) { const to = num(m[2]); a = { a: 'raise', to, amt: round(to - (streetPut[who] || 0)) }; add(who, a.amt); }
    else continue;
    dealt.add(who);
    raw.push({ ...a, who, st: Math.max(street, 0), pot: round(before), toCall: round(toCall), ...(allin && { allin }) });
  }
  if (!heroName || !cards) return null; // main observée ou joueur absent
  if (!bbName) throw new Error('blindes');

  // Positions : on tourne depuis le siège qui suit la grosse blinde.
  const inHand = seats.filter(s => dealt.has(s.name)).sort((a, b) => a.seat - b.seat);
  const i = inHand.findIndex(s => s.name === bbName);
  const order = [...inHand.slice(i + 1), ...inHand.slice(0, i)].filter(s => s.name !== sbName);
  const pos = { [bbName]: 'BB' };
  if (sbName) pos[sbName] = 'SB';
  const names = ['BTN', 'CO', 'HJ', 'UTG', 'UTG-1', 'UTG-2', 'UTG-3', 'UTG-4'];
  order.reverse().forEach((s, k) => { pos[s.name] = names[k] || 'UTG-5'; });

  // Winamax ne signale pas la part de mise non suivie : c'est l'excédent sur pot + rake.
  if (totalPot != null && head.site === 'Winamax') {
    const extra = round(pot - totalPot - rake);
    const top = Object.keys(put).sort((a, b) => put[b] - put[a])[0];
    if (extra > 0.004) refund[top] = (refund[top] || 0) + extra;
  }
  // Part gagnée du pot que le joueur pouvait gagner, rake remis : 1 gagné, 0,5 partagé. Une mise rendue n'est pas un gain.
  const sum = o => Object.values(o).reduce((s, x) => s + x, 0), mine = (put[heroName] || 0) - (refund[heroName] || 0);
  const reach = sum(Object.fromEntries(Object.entries(put).map(([p, x]) => [p, Math.min(x - (refund[p] || 0), mine)])));
  const pool = sum(put) - sum(refund), paid = sum(collected);
  const share = collected[heroName] ? Math.min(1, round(collected[heroName] / paid * pool / reach)) : 0;
  // Part du pot gardée par la salle. En tournoi, elle est déjà payée à l'inscription.
  const taken = format === 'cash' && paid ? Math.max(0, 1 - paid / pool) : 0;
  return {
    id: head.id, site: head.site, format, ...(head.sat && { sat: true }), sb: head.sb, bb: head.bb, ts: head.ts, cards, board,
    pos: pos[heroName], n: inHand.length,
    stacks: Object.fromEntries(inHand.map(s => [pos[s.name], s.stack])),
    actions: raw.map(({ who, ...a }) => ({ p: pos[who], ...a })),
    shown: Object.fromEntries(Object.entries(shown).map(([k, v]) => [pos[k], v])),
    net: round((collected[heroName] || 0) - mine),
    share, rake: taken,
  };
}
