import { callGain, gain, scene } from './ranges.js';
// Tout ce que l'outil dit au joueur. Une erreur est décrite, jamais le joueur.
export const POS_NAME = { UTG: 'UTG, premier à parler', HJ: 'hijack', CO: 'cutoff', BTN: 'bouton', SB: 'petite blinde', BB: 'grosse blinde', 'UTG-1': 'en début de parole', 'UTG-2': 'en début de parole', 'UTG-3': 'en début de parole' };
const BEHIND = { UTG: 5, HJ: 4, CO: 3, BTN: 2, SB: 1 };
const plural = (n, s, p) => `${n} ${n > 1 ? p : s}`;
export const nf = n => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
export const pct = x => Math.round(x * 100) + ' %';

/** Les erreurs d'Expresso existent en deux exemplaires : les bonnes mains ne sont pas les mêmes à trois et à deux. */
function expressoCopy(when, k) {
  const paid = m => `Prix estimé : ${nf(m.cost)} blindes.`, three = k === '3', copy = {
    shortFold: { title: `${when}, tu passes trop quand tu peux attaquer`, count: m => `${m.errors} mains passées sur ${m.n} qui gagnaient à être jouées. ${paid(m)}`,
      why: three ? 'Personne n\'est entré : relancer ou faire tapis ramasse souvent les blindes sans combat. Au bouton, il reste deux joueurs à faire passer, donc on attaque avec moins de mains qu\'en petite blinde, mais avec bien plus que les seules belles mains.' : 'Un seul joueur peut te payer, et tu as une blinde à payer à chaque main. Attendre une belle main coûte plus cher que de se faire payer de temps en temps.',
      ok: m => `${when}, tu attaques quand il faut : ${m.n - m.errors} fois sur ${m.n}.` },
    jamLoose: { title: `${when}, tu attaques avec des mains trop faibles`, count: m => `${m.errors} attaques de trop sur ${m.n}. ${paid(m)}`,
      why: `Plus les tapis sont profonds, plus tu risques gros pour ramasser une blinde et demie. ${three ? 'Et au bouton, deux joueurs peuvent te payer au lieu d\'un.' : 'Les plus mauvaises mains ne gagnent plus assez quand on les paie.'}`,
      ok: m => `${when}, tes attaques sont bien choisies : ${m.n - m.errors} sur ${m.n}.` },
    callTight: { title: `${when}, tu passes trop face à un tapis`, count: m => `${m.errors} mains passées sur ${m.n} qu'il fallait payer. ${paid(m)}`,
      why: 'Une partie de ton argent est déjà au milieu, donc payer coûte moins cher qu\'il n\'y paraît. On ne compte ici que les mains rentables même contre un joueur qui pousse rarement.',
      ok: m => `${when}, face à un tapis, tu paies les bonnes mains : ${m.n - m.errors} sur ${m.n}.` },
    callLoose: { title: `${when}, tu paies des tapis avec des mains trop faibles`, count: m => `${m.errors} paiements de trop sur ${m.n}. ${paid(m)}`,
      why: 'Quand tu paies, plus personne ne peut passer : il ne reste que la force de ta main contre celles qui poussent. Ces mains perdent déjà contre un joueur qui pousse souvent, et aussi contre un joueur prudent.',
      ok: m => `${when}, quand tu paies un tapis, c'est avec les bonnes mains : ${m.n - m.errors} sur ${m.n}.` },
    defTight: { title: `${when}, tu lâches trop face à une petite relance`, count: m => `${m.errors} mains abandonnées sur ${m.n} à défendre. ${paid(m)}`,
      why: 'Face à une relance à deux blindes, il te manque peu pour voir le flop, ou tu peux répondre par un tapis. Passer trop souvent laisse l\'autre ramasser tes blindes avec n\'importe quoi.',
      ok: m => `${when}, tu te défends bien face aux relances : ${m.n - m.errors} mains sur ${m.n}.` },
    isoTight: { title: `${when}, tu laisses passer des occasions d'attaquer un simple call`, count: m => `${m.errors} occasions manquées sur ${m.n}. ${paid(m)}`,
      why: 'Celui qui entre par un simple call a rarement une très belle main. Avec une bonne main, le laisser voir le flop pour rien, c\'est renoncer à prendre le pot tout de suite ou à le faire grossir quand tu es devant.',
      ok: m => `${when}, tu attaques les simples calls avec tes bonnes mains : ${m.n - m.errors} fois sur ${m.n}.` },
    isoLoose: { title: `${when}, tu attaques les simples calls avec des mains trop faibles`, count: m => `${m.errors} attaques de trop sur ${m.n}. ${paid(m)}`,
      why: `Les vrais joueurs qui entrent par un simple call suivent souvent la relance : environ six fois sur dix. Avec une main faible, ${three ? 'il vaut mieux voir le flop pour rien en grosse blinde, ou passer en petite blinde' : 'il vaut mieux voir le flop gratuitement'}.`,
      ok: m => `${when}, tes attaques contre les simples calls sont bien choisies : ${m.n - m.errors} sur ${m.n}.` },
    ...(three && { defLoose: { title: 'À trois, tu suis trop de relances en petite blinde', count: m => `${m.errors} entrées de trop sur ${m.n}. ${paid(m)}`,
      why: 'En petite blinde, tu parles le premier à chaque tour, et la grosse blinde peut encore entrer derrière toi. Il faut une vraie main pour suivre.',
      ok: m => `À trois, tu suis les relances avec de bonnes mains en petite blinde : ${m.n - m.errors} sur ${m.n}.` } }),
  };
  return Object.fromEntries(Object.entries(copy).map(([key, c]) => [key + k, c]));
}

/** Tournois. Avec une prime, éliminer quelqu'un rapporte en plus : les mains à jouer sont plus nombreuses, jamais moins. */
function tourneyCopy(p, name) {
  const paid = m => `Prix estimé : ${nf(m.cost)} blindes.`, ko = p === 'ko';
  return {
    [p + 'Fold']: { title: `${name}, tu passes des mains qu'il faut attaquer`, count: m => `${m.errors} mains passées sur ${m.n} qui gagnaient à être jouées. ${paid(m)}`,
      why: `Avec les antes, il y a déjà près de deux blindes et demie au milieu avant que quelqu'un parle. Les ramasser sans combat fait vivre ton tapis. Attendre une belle main le fait fondre à chaque tour.${ko ? ' On ne compte que les mains rentables même si tu ne gagnes aucune prime.' : ''}`,
      ok: m => `${name}, tu attaques quand il faut : ${m.n - m.errors} fois sur ${m.n}.` },
    [p + 'CallTight']: { title: `${name}, tu passes trop face à un tapis`, count: m => `${m.errors} mains passées sur ${m.n} qu'il fallait payer. ${paid(m)}`,
      why: `Ta blinde et les antes sont déjà au milieu, donc payer coûte moins cher qu'il n'y paraît. On ne compte que les mains rentables même contre un joueur qui pousse rarement${ko ? ', et même sans prime à gagner. Si tu peux éliminer l\'autre, c\'est encore mieux' : ', et même si un jeton perdu pèse 30 % de plus qu\'un jeton gagné'}.`,
      ok: m => `${name}, face à un tapis, tu paies les bonnes mains : ${m.n - m.errors} sur ${m.n}.` },
    [p + 'DefTight']: { title: `${name}, tu lâches tes blindes trop vite`, count: m => `${m.errors} mains abandonnées sur ${m.n} à défendre. ${paid(m)}`,
      why: 'Les antes grossissent le pot sans changer le prix à payer. Face à une petite relance, il te faut une main correcte, pas une belle main.',
      ok: m => `${name}, tu défends bien tes blindes : ${m.n - m.errors} mains sur ${m.n}.` },
    ...(!ko && {
      mttLoose: { title: 'En tournoi, tu attaques avec des mains trop faibles', count: m => `${m.errors} attaques de trop sur ${m.n}. ${paid(m)}`,
        why: 'Plus il reste de joueurs derrière toi, plus l\'un d\'eux a une vraie main. Et en tournoi, un jeton perdu pèse souvent plus lourd qu\'un jeton gagné : une fois éliminé, tu ne peux plus rien gagner.',
        ok: m => `En tournoi, tes attaques sont bien choisies : ${m.n - m.errors} sur ${m.n}.` },
      mttCallLoose: { title: 'En tournoi, tu paies des tapis avec des mains trop faibles', count: m => `${m.errors} paiements de trop sur ${m.n}. ${paid(m)}`,
        why: 'Quand tu paies, plus personne ne peut passer : il ne reste que la force de ta main. Ces mains perdent déjà des jetons contre un joueur qui pousse souvent, sans même compter le risque d\'être éliminé.',
        ok: m => `En tournoi, quand tu paies un tapis, c'est avec les bonnes mains : ${m.n - m.errors} sur ${m.n}.` },
      mttDefLoose: { title: 'En tournoi, tu suis trop de relances en petite blinde', count: m => `${m.errors} entrées de trop sur ${m.n}. ${paid(m)}`,
        why: 'En petite blinde, tu parles le premier à chaque tour, et la grosse blinde peut encore entrer derrière toi. Il faut une vraie main pour suivre.',
        ok: m => `En tournoi, tu suis les relances avec de bonnes mains en petite blinde : ${m.n - m.errors} sur ${m.n}.` } }),
  };
}

const rakeless = m => m.rakeless ? ` Rake non compté sur ${plural(m.rakeless, 'coup importé', 'coups importés')} avant cette version : réimporte tes fichiers pour l'ajouter.` : '';
export const COPY = {
  openLoose: {
    title: 'Tu ouvres des mains qui auraient dû passer',
    count: m => `${m.errors} de tes ${m.n} ouvertures.`,
    why: 'Quand tu relances le premier, tous ceux qui parlent après toi peuvent avoir mieux. Avec une main trop faible, tu te fais payer par des mains qui te dominent, et tu joues un pot plus gros que ce qu\'elle mérite.',
    ok: m => `Tu choisis bien tes ouvertures : ${m.n - m.errors} sur ${m.n} tiennent.`,
  },
  openTight: {
    title: 'Tu passes des mains qui gagnent à être ouvertes',
    count: m => `${m.errors} mains passées sur ${m.n} qu'il fallait ouvrir.`,
    why: 'Personne n\'est encore entré : une relance peut ramasser les blindes tout de suite. Passer ces mains ne coûte rien de visible, et c\'est pour ça que l\'erreur dure.',
    ok: m => `Tu ouvres les mains qu'il faut ouvrir : ${m.n - m.errors} sur ${m.n}.`,
  },
  limp: {
    title: 'Tu entres en payant au lieu de relancer',
    count: m => `${m.errors} entrées sur ${m.n} se font par un simple call. Ce que ça te coûte n'est pas calculé.`,
    why: 'En payant juste la blinde, tu n\'as aucune chance de prendre le coup tout de suite, et la grosse blinde voit le flop gratuitement.',
    ok: m => `Quand tu entres le premier, tu relances : ${m.n - m.errors} fois sur ${m.n}.`,
  },
  bbFold: {
    title: 'Tu lâches ta grosse blinde trop vite',
    count: m => `${m.errors} mains abandonnées sur ${m.n} à défendre.`,
    why: 'Ta blinde est déjà dans le pot. Face à une petite relance, il te manque peu pour voir le flop : tu n\'as pas besoin d\'une belle main, seulement d\'une main correcte.',
    ok: m => `Tu défends bien ta grosse blinde : ${m.n - m.errors} mains sur ${m.n}.`,
  },
  coldLoose: {
    title: 'Tu suis des relances avec des mains trop faibles',
    count: m => `${m.errors} entrées de trop sur ${m.n} face à une relance.`,
    why: 'Celui qui relance a déjà une bonne main. En le suivant avec une main moyenne, tu touches souvent la deuxième meilleure combinaison, et c\'est celle qui coûte le plus cher.',
    ok: m => `Face à une relance, tu entres avec de bonnes mains : ${m.n - m.errors} sur ${m.n}.`,
  },
  threebetLoose: {
    title: 'Tu t\'accroches trop face à une sur-relance',
    count: m => `${m.errors} mains gardées à tort sur ${m.n}.`,
    why: 'Une main bonne pour ouvrir ne l\'est plus forcément quand le pot triple. Ta mise de départ est déjà perdue : seul compte ce que tu ajoutes.',
    ok: m => `Face à une sur-relance, tu continues avec de bonnes mains : ${m.n - m.errors} sur ${m.n}.`,
  },
  threebetFold: {
    title: 'Tu abandonnes de bonnes mains face à une sur-relance',
    count: m => `${m.errors} abandons sur ${m.n} mains assez fortes pour continuer.`,
    why: 'Si tu passes ces mains-là, un adversaire peut te sur-relancer avec n\'importe quoi et gagner à chaque fois.',
    ok: m => `Face à une sur-relance, tu gardes tes bonnes mains : ${m.n - m.errors} sur ${m.n}.`,
  },
  ...expressoCopy('En tête-à-tête', ''), ...expressoCopy('À trois', '3'), ...tourneyCopy('mtt', 'En tournoi'), ...tourneyCopy('ko', 'Avec une prime en jeu'),
  riverCall: {
    title: 'Tu paies trop souvent à la river',
    count: m => `Tu gagnes ${pct(m.rate)} de ces ${m.n} coups. Au prix payé${m.raked ? ', rake compris' : ''}, il en faudrait ${pct(m.need)}.${rakeless(m)}`,
    why: 'Un paiement perdu n\'est pas une erreur en soi. C\'est la série qui parle : aux prix que tu acceptes, tu devrais gagner plus souvent que ça.',
    ok: m => `Tes paiements à la river tiennent : ${pct(m.rate)} de gagnés pour ${pct(m.need)} nécessaires${m.raked ? ', rake compris' : ''}.${rakeless(m)}`,
  },
  allinCall: {
    title: 'Tu paies trop de tapis au flop et au turn',
    count: m => `Au moment de payer, tu avais en moyenne ${pct(m.rate)} de chances sur ces ${m.n} coups. Au prix payé${m.raked ? ', rake compris' : ''}, il en faudrait ${pct(m.need)}.${rakeless(m)}`,
    why: 'Quand tu paies un tapis, plus personne ne peut miser ensuite : seuls comptent tes chances et le prix. Un coup isolé ne dit rien, l\'autre pouvait très bien bluffer. S\'il n\'a pas montré ses cartes, on compte le résultat du coup. C\'est la série qui parle.',
    ok: m => `Tes paiements de tapis au flop et au turn tiennent : ${pct(m.rate)} de chances en moyenne pour ${pct(m.need)} nécessaires${m.raked ? ', rake compris' : ''}.${rakeless(m)}`,
  },
};

const VERB = { mjam: 'Faire tapis avec', kjam: 'Faire tapis avec', mcall: 'Payer avec', kcall: 'Payer avec', mraise: 'Relancer', mdefend: 'Te défendre avec', open: 'Relancer', vs: 'Entrer dans le coup avec', three: 'Continuer avec', jam: 'Faire tapis avec', jam3: 'Faire tapis avec', raise: 'Relancer', limped: 'Attaquer avec', defend: 'Te défendre avec' };
const bbs = x => Math.abs(x) < 0.1 ? 'moins de 0,1 blinde' : `${nf(Math.abs(x))} blinde${Math.abs(x) >= 2 ? 's' : ''}`;
/** Ce qu'on compare à l'action : en grosse blinde face à un simple call, rester ne coûte rien. */
export const passing = (spot, place) => spot === 'limped' && scene(spot, place).me === 'BB' ? 'checker' : 'passer';
/** « Relancer 94o coûte 0,6 blinde de plus que passer » : le chiffre, et sa marge quand il vient d'un modèle. */
export function price(spot, place, hand) {
  if (spot === 'call' || spot === 'call3') {
    const { fair, rare } = callGain(place, hand), say = x => `${x > 0 ? 'rapporte' : 'coûte'} ${bbs(x)}`;
    const both = fair > 0 === rare > 0;
    return `Payer avec ${hand} ${say(fair)} de plus que passer si l'adversaire pousse aussi souvent qu'il le devrait. S'il pousse rarement, ça ${both ? `${say(rare)}` : `${say(rare)} au contraire`}.`;
  }
  const g = gain(spot, place, hand), a = nf(Math.abs(g.lo)), b = nf(Math.abs(g.hi)), same = Math.sign(g.lo) === Math.sign(g.hi);
  return `${VERB[spot]} ${hand} ${g.mid > 0 ? 'rapporte' : 'coûte'} ${bbs(g.mid)} de plus que ${passing(spot, place)}${spot === 'jam' ? ', contre un adversaire qui joue juste' : spot === 'jam3' ? ', contre deux adversaires qui jouent juste' : same ? a === b ? ' sous toutes les hypothèses' : ` (de ${g.mid > 0 ? a : b} à ${g.mid > 0 ? b : a} selon les hypothèses)` : ''}.`;
}

/** Explication d'une réponse d'entraînement, construite sur le coup lui-même. */
export function explain(s) {
  if (s.kind === 'price') return `Tu ajoutes ${s.bet} pour un pot qui fera ${s.pot + 2 * s.bet} : ${s.bet} ÷ ${s.pot + 2 * s.bet} = ${s.answer} %. En dessous, payer perd de l'argent.`;
  const play = s.answer === 'play', n = BEHIND[s.chartPos], cost = price(s.spot, s.chartPos, s.hand);
  const why = s.spot === 'open' ? (play ? `Il reste ${plural(n, 'joueur', 'joueurs')} à faire passer, et la main se défend si on la paie.` : `${plural(n, 'joueur parle', 'joueurs parlent')} encore après toi, et cette main se fait payer par mieux.`)
    : s.spot === 'vs' ? (play ? 'Le prix est bon, et la main touche assez de flops.' : 'Celui qui a relancé a déjà montré une bonne main : il faut mieux que ça.')
    : s.spot === 'three' ? (play ? 'Elle est dans le haut de ce que tu ouvres ici. Si elle passe, presque tout passe.' : 'Elle ne vaut pas un pot trois fois plus gros.')
    : /^[mk]jam$/.test(s.spot) ? (play ? 'Les blindes et les antes au milieu valent le risque.' : `Il reste ${plural(scene(s.spot, s.chartPos).k, 'joueur', 'joueurs')} derrière toi : trop de chances de tomber sur mieux.`)
    : s.spot === 'mcall' || s.spot === 'kcall' ? (play ? 'Même un joueur qui pousse rarement a assez de mains moins bonnes.' : 'Trop des mains qui poussent ici te battent.')
    : s.spot === 'mraise' ? (play ? 'Une petite relance suffit : les antes paient le risque.' : 'Trop de joueurs peuvent encore te suivre avec mieux.')
    : s.spot === 'mdefend' ? (play ? 'Le prix est bon : tu peux payer ou sur-relancer.' : 'Même à ce prix, la main ne récupère pas assez après le flop.')
    : s.spot === 'defend' ? (play ? 'Tu peux payer, ou répondre par un tapis.' : 'Tu parlerais le premier après le flop, avec la grosse blinde encore derrière toi.')
    : s.spot === 'limped' ? (play ? 'Relance ou tapis : prends l\'initiative.' : 'Celui qui est entré suit trop souvent pour que le bluff paie.')
    : s.spot === 'raise' && scene(s.spot, s.chartPos).depth <= 15 && play ? 'Petite relance ou tapis : les deux gagnent mieux que passer.' : '';
  return `${cost} ${why}`;
}

/* ---------- Rejouer une main entière ---------- */
export const STREET = ['Avant le flop', 'Flop', 'Turn', 'River'];
export const VERDICTS = { good: 'Bonne décision', bad: 'À revoir', edge: 'Ça se discute', none: 'Pas jugé' };
const SEAT = { BTN: 'le bouton', SB: 'la petite blinde', BB: 'la grosse blinde', CO: 'le cutoff', HJ: 'le hijack', UTG: 'UTG' };
export const seatName = p => SEAT[p] || `le joueur ${p}`;
/** D'où viennent les mains probables de l'adversaire. */
export const rangeText = (r, share) => ({
  open: `les mains que le calcul ouvre à sa place, ${pct(share)} des mains`,
  entered: `les mains avec lesquelles le calcul entre face à la relance, ${pct(share)} des mains`,
  kept: `les mains que le calcul garde face à la sur-relance, ${pct(share)} des mains`,
  free: 'toutes les mains, puisqu\'il a vu le flop sans rien choisir', locked: 'toutes les mains, car la table de cette entrée est réservée à l\'offre complète', any: 'toutes les mains, faute de table pour cette entrée',
})[r.how];
/** Pourquoi ce verdict. `c` : chances estimées, `s` : la décision. Après le flop, chaque phrase dit sur quelle hypothèse elle repose. */
export function because(code, s, c, real = false) {
  const need = s.price && pct(s.price), lo = c && pct(c.lo), hi = c && pct(c.hi), span = ([a, b]) => pct(a) === pct(b) ? pct(a) : `entre ${pct(a)} et ${pct(b)}`, pay = c && span(c.payers), some = real && c?.paying < 0.5 ? `S'il paie cette grosse mise avec les ${pct(c.paying)} meilleures de ses mains` : 'S\'il paie avec la meilleure moitié de ses mains', win = c && span(real ? c.paid : c.payers);
  return ({
    limp: 'Entrer en payant juste la blinde ne laisse aucune chance de prendre le coup tout de suite. Ici, le choix est entre relancer et passer.',
    noTable: 'On ne donne pas d\'avis sur ce choix : la situation n\'est pas calculée, ou le calcul ne suffit pas à trancher.',
    locked: 'On ne donne pas d\'avis ici : cette situation est réservée à l\'offre complète, ou elle n\'est pas calculée.',
    notJudged: 'Le calcul ne couvre pas ce choix dans cette situation. On ne donne pas d\'avis.',
    many: 'Il reste plusieurs adversaires : tes chances ne sont pas estimées, donc pas d\'avis.',
    unknown: 'On ne sait pas estimer les mains de l\'adversaire après cette entrée. Les chances contre une main au hasard sont trop optimistes pour juger.',
    unknownLocked: 'Les mains probables de l\'adversaire viennent de tables réservées à l\'offre complète. Sans elles, les chances contre une main au hasard sont trop optimistes pour juger.',
    bounty: 'Un tapis est en jeu et une prime avec : elle peut justifier ce que le pot seul ne justifie pas.',
    ticket: 'Dans un qualificatif, seul le ticket compte : les bons choix y sont différents.',
    pays: `Il faut gagner ${need} du temps. Dans le cas le moins favorable qu'on suppose, tu gagnes ${lo} du temps${s.closes ? '' : ', et ça suffit même en ne gardant que 70 % de ces chances, parce qu\'il reste des mises à venir'}. Avec ces hypothèses, continuer gagne plus que passer.`,
    loses: `Il faut gagner ${need} du temps. Dans le cas le plus favorable qu'on suppose, tu gagnes ${hi} du temps. Avec ces hypothèses, payer perd de l'argent.`,
    losesDeep: `Il faut gagner ${need} du temps et tu gagnes ${hi} du temps dans le cas le plus favorable qu'on suppose. Même en gagnant encore une fois ce pot plus tard, payer ne se rattrape pas.`,
    between: `Il faut gagner ${need} du temps. Tu gagnes entre ${lo} et ${hi} du temps selon les mains avec lesquelles il mise. La réponse dépend donc de lui.`,
    betweenDeep: `Il faut gagner ${need} du temps, et tu as entre ${lo} et ${hi} selon ce qu'il mise. Il reste des mises à venir : on ne tranche pas.`,
    raiseValue: `Dans le cas le moins favorable qu'on suppose, tu gagnes encore ${lo} du temps. Relancer fait grossir un pot où tu es devant.`,
    raiseOpen: `${c && (c.lo <= 0.5 ? `Dans le cas le moins favorable qu'on suppose, tu ne gagnes que ${lo} du temps.` : `Une relance aussi grosse peut n'être suivie que par les 5 % meilleures de ses mains : contre elles, tu gagnes ${pct(c.best)} du temps.`)} Cette relance ne vaut que si elle le fait passer assez souvent, et ça, on ne le sait pas.`,
    betValue: `${some}, tu gagnes encore ${win} du temps. Miser fait payer des mains moins bonnes.`,
    betBluff: `${some}, tu gagnes ${win} du temps. La mise ne vaut que s'il passe assez souvent.`,
    missedBet: `Tu parles le dernier et un check termine le coup. S'il paie avec la meilleure moitié de ses mains, tu gagnes ${pay} du temps : avec cette hypothèse, une mise rapportait plus.`,
    checkMiddle: `Tu gagnes ${c && span([c.lo, c.hi])} du temps contre l'ensemble de ses mains, mais ${pay} contre la moitié qui paierait. Miser ferait surtout payer de meilleures mains.`,
    checkStrong: `S'il paie avec la meilleure moitié de ses mains, tu gagnes ${pay} du temps : miser se défend aussi. Checker peut le laisser miser à ta place.`,
    checkWeak: `S'il paie avec la meilleure moitié de ses mains, tu gagnes ${pay} du temps. Rien n'oblige à miser. Un bluff peut marcher, mais ça dépend de lui.`,
  })[code];
}
