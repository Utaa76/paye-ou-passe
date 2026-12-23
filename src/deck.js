// Le paquet : une carte par décision, la plus ancienne en bas. Celles de l'erreur travaillée dépassent.
const CARDS = 260, STEP = 1.15;
const jitter = (i, k) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1 - 0.5;

export function deckHTML(ds, isDip, since, topCard) {
  const list = ds.slice(-CARDS); let cut = false, out = '', z = 0;
  list.forEach((d, i) => {
    if (since && !cut && d.ts > since) { cut = true; out += `<i class="cut" style="transform:translateZ(${(z += 3)}px)"></i>`; z += 3; }
    const e = isDip(d), side = i % 2, pull = 30 + (jitter(i, 3) + 0.5) * 26;
    const x = e ? (side ? pull : jitter(i, 1) * 8) : jitter(i, 1) * 1.6, y = e ? (side ? jitter(i, 2) * 8 : pull) : jitter(i, 2) * 1.6;
    z += STEP;
    out += `<i class="${e ? 'e' : ''}" ${e ? `data-hand="${d.id}" data-say="${d.hand}"` : ''} style="transform:translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) rotateZ(${(jitter(i, 4) * (e ? 9 : 0.7)).toFixed(1)}deg)"></i>`;
  });
  return `<div class="stage"><div class="deck" role="img" aria-label="Un paquet de ${list.length} cartes, une par décision. ${list.filter(isDip).length} dépassent."><i class="shade"></i>${out}<b style="transform:translateZ(${z + 1}px)">${topCard}</b></div></div>`;
}
export const DECK_MAX = CARDS;

/** Faire tourner le paquet à la souris ou au doigt ; nommer la carte survolée. */
export function bindDeck(root, onHover) {
  const stage = root.querySelector('.stage'), deck = root.querySelector('.deck'); if (!deck) return;
  let rz = -36, rx = 60, from = null, moved = false;
  const put = () => { deck.style.setProperty('--rz', rz + 'deg'); deck.style.setProperty('--rx', rx + 'deg'); };
  stage.addEventListener('pointerdown', e => { from = [e.clientX, e.clientY, rz, rx]; moved = false; });
  stage.addEventListener('pointermove', e => {
    if (from) {
      const dx = e.clientX - from[0], dy = e.clientY - from[1];
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      rz = Math.max(-85, Math.min(-5, from[2] - dx * 0.25)); rx = Math.max(35, Math.min(76, from[3] - dy * 0.15)); put();
    } else { const c = e.target.closest?.('i.e'); onHover(c?.dataset.say || ''); }
  });
  stage.addEventListener('pointerup', () => { from = null; }); stage.addEventListener('pointerleave', () => { from = null; onHover(''); });
  stage.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); } });
}
