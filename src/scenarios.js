// « Mes ranges » : la position d'abord, puis ce qui s'est passé avant toi. Chaque scénario mène à une table calculée.
import { CHARTS, DEPTHS, FULL, LIMP_DEPTHS, MTT_DEPTHS, PLACES } from './ranges.js';

export const SEAT_NAME = { 'UTG-3': '1er sur 9', UTG: 'UTG', HJ: 'Hijack', CO: 'Cutoff', BTN: 'Bouton', SB: 'Petite blinde', BB: 'Grosse blinde' };
export const MODES = { three: 'À trois', hu: 'Tête-à-tête' };
const DEEP = [15, 20, 25], K = { SB: 1, BTN: 2, CO: 3, HJ: 4, UTG: 5, 'UTG-3': 8 };
/** Une ligne : [identifiant, nom, adversaires possibles (null : personne), profondeurs, table(profondeur, adversaire)]. */
const expresso = {
  three: {
    BTN: [['open', 'Tu parles le premier', null, DEPTHS, d => d > 12 ? ['raise', d + ' BTN'] : ['jam3', String(d)]]],
    SB: [['open', 'Le bouton a passé', null, DEPTHS, d => d > 12 ? ['raise', d + ' SB'] : ['jam', String(d)]],
      ['jam', 'Face à un tapis', ['BTN'], DEPTHS, d => ['call3', d + ' SB']],
      ['raise', 'Face à une relance', ['BTN'], DEEP, d => ['defend', d + ' BTN>SB']],
      ['limp', 'Face à un simple call', ['BTN'], LIMP_DEPTHS, d => ['limped', d + ' BTN>SB']]],
    BB: [['jam', 'Face à un tapis', ['BTN', 'SB'], DEPTHS, (d, f) => f === 'SB' ? ['call', String(d)] : ['call3', d + ' BB']],
      ['raise', 'Face à une relance', ['BTN', 'SB'], DEEP, (d, f) => ['defend', `${d} ${f}>BB`]],
      ['limp', 'Face à un simple call', ['BTN', 'SB'], LIMP_DEPTHS, (d, f) => ['limped', `${d} ${f}>BB`]]],
  },
  hu: {
    SB: [['open', 'Tu parles le premier', null, DEPTHS, d => d > 12 ? ['raise', d + ' HU'] : ['jam', String(d)]]],
    BB: [['jam', 'Face à un tapis', ['SB'], DEPTHS, d => ['call', String(d)]],
      ['raise', 'Face à une relance', ['SB'], DEEP, d => ['defend', d + ' SB>BB HU']],
      ['limp', 'Face à un simple call', ['SB'], LIMP_DEPTHS, d => ['limped', d + ' SB>BB HU']]],
  },
};
const cash = Object.fromEntries([...PLACES, 'BB'].map((p, i) => [p, [
  ...(p === 'BB' ? [] : [['open', i ? 'Tout le monde a passé' : 'Tu parles le premier', null, [100], () => ['open', p]]]),
  ...(i ? [['raise', 'Face à une relance', PLACES.slice(0, i), [100], (d, f) => ['vs', `${f}>${p}`]]] : []),
  ...(p === 'BB' ? [] : [['three', 'On te sur-relance', [...PLACES, 'BB'].slice(i + 1), [100], (d, f) => ['three', `${p}>${f}`]]]),
]]));
// Tournoi : antes d'environ une blinde en tout. Au hijack, seul le tapis (12 blindes et moins) est calculé.
const tourney = ko => {
  const x = ko ? 'k' : 'm', open = p => [['open', p === 'UTG' || p === 'UTG-3' ? 'Tu parles le premier' : 'Tout le monde a passé', null, MTT_DEPTHS.open, d => d > 12 ? ['mraise', `${d} ${K[p]}`] : [x + 'jam', `${d} ${K[p]} 1`]]];
  const facing = p => { const foes = Object.keys(K).reverse().filter(f => !(p === 'SB' && f === 'SB')); return [
    ['jam', 'Face à un tapis', foes, MTT_DEPTHS.call, (d, f) => [x + 'call', `${d} ${K[f]}>${p} 1`]],
    ['raise', 'Face à une relance', foes.filter(f => f !== 'HJ'), MTT_DEPTHS.raise, (d, f) => ['mdefend', `${d} ${K[f]}>${p}`]]]; };
  return { 'UTG-3': open('UTG-3'), UTG: open('UTG'), HJ: open('HJ'), CO: open('CO'), BTN: open('BTN'), SB: [...open('SB'), ...facing('SB')], BB: facing('BB') };
};
const TREE = { cash: { cash }, expresso: FULL ? expresso : { hu: expresso.hu }, mtt: { mtt: tourney(false) }, ko: { ko: tourney(true) } };
const has = ([spot, place]) => !!CHARTS[spot][place];
export const shortSeat = p => p === 'UTG-3' ? '1er sur 9' : p;
export const modesOf = fmt => Object.keys(TREE[fmt]);
/** Tout ce que l'écran affiche pour un choix `v` incomplet ou périmé : on garde ce qui existe encore, sinon le plus proche. */
export function pickScene(fmt, v = {}) {
  const mode = TREE[fmt][v.mode] ? v.mode : modesOf(fmt)[0], tree = TREE[fmt][mode];
  const depths = ([, , foes, ds, table], foe) => ds.filter(d => has(table(d, foe))), open = s => (s[2] || [null]).some(f => depths(s, f).length);
  const places = Object.keys(tree).filter(p => tree[p].some(open)), pos = places.includes(v.pos) ? v.pos : places[0];
  const scenes = tree[pos].filter(open), scene = scenes.find(s => s[0] === v.sit) || scenes[0];
  const foes = (scene[2] || []).filter(f => depths(scene, f).length), foe = foes.includes(v.foe) ? v.foe : foes.at(-1) ?? null;
  const ds = depths(scene, foe), depth = ds.includes(v.depth) ? v.depth : ds.find(d => d >= v.depth) ?? ds.at(-1), [spot, place] = scene[4](depth, foe);
  return { mode, pos, sit: scene[0], foe, depth, spot, place, hand: v.hand || (fmt === 'cash' ? 'ATo' : fmt === 'expresso' ? 'K8o' : 'K8s'), places, scenes: scenes.map(([id, name]) => [id, name]), foes, depths: ds };
}
