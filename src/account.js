// Compte, accès et sauvegarde en ligne. Sans serveur (simple dossier de fichiers), tout ceci reste éteint et l'app marche seule.
import * as store from './store.js';
import { dump, merge, read } from './backup.js';

/** null : pas de serveur. Sinon { user, offer } tel que le serveur le donne. */
export let me = null;
let app, sync = { on: false, rev: 0 }, timer, busy, note = '';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = ts => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
async function api(method, path, body, raw) {
  const r = await fetch('/api/' + path, { method, headers: body === undefined ? {} : { 'content-type': raw ? 'application/octet-stream' : 'application/json' }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  if (r.ok) return r; const e = new Error((await r.json().catch(() => ({}))).error || 'le serveur ne répond pas'); e.status = r.status; e.rev = +r.headers.get('x-rev') || 0; throw e;
}
const pipe = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream));

/** `hooks` : { data() -> { hands, state }, replace(hands, state), keys, show() } */
export async function initAccount(hooks) {
  app = hooks;
  try { const r = await fetch('/api/me'); if (r.ok && /json/.test(r.headers.get('content-type'))) me = await r.json(); } catch { /* hors ligne ou sans serveur */ }
  sync = await store.getMeta('sync') || sync;
  if (sync.on && me?.user && sync.id === me.user.id) await pull().catch(fail); else if (sync.on && me && !me.user) note = 'Ta sauvegarde est en pause : reconnecte-toi pour la reprendre.';
}
const active = () => sync.on && me?.user && sync.id === me.user.id;
const fail = e => { note = `La sauvegarde en ligne n'a pas abouti : ${e.message}. Tes mains sont toujours dans ce navigateur.`; };
const setSync = async v => { sync = v; await store.setMeta('sync', v); };
/** Avant de vider ce navigateur : la copie en ligne ne doit jamais être remplacée par du vide. */
export const pause = async () => { clearTimeout(timer); if (active()) await push().catch(() => {}); await setSync({ on: false, rev: 0 }); };
export const saved = () => active();
/** À appeler après chaque changement : envoie la sauvegarde un peu plus tard, d'un seul coup. */
export function touch() { if (!active()) return; clearTimeout(timer); timer = setTimeout(() => push().catch(fail), 3000); }
async function pull(starting) {
  let r; try { r = await api('GET', 'backup'); } catch (e) {
    if (e.status !== 410) throw e; if (starting) return setSync({ ...sync, rev: e.rev });
    await setSync({ on: false, rev: 0 }); throw new Error('la copie a été supprimée depuis un autre appareil, la sauvegarde est donc arrêtée ici aussi');
  } if (r.status === 204) return setSync({ ...sync, rev: 0 });
  const rev = +r.headers.get('x-rev'), got = read(await pipe(await r.arrayBuffer(), new DecompressionStream('gzip')).text(), app.keys), now = app.data();
  if (got.hands.length || got.state) await app.replace(got.hands, merge(now.state, got.state));
  await setSync({ ...sync, rev });
}
async function push(again = true) {
  if (!active() || busy) return busy && touch(); busy = true;
  try {
    const { hands, state } = app.data(), r = await api('PUT', 'backup?rev=' + sync.rev, await pipe(dump(hands, state), new CompressionStream('gzip')).arrayBuffer(), true);
    await setSync({ ...sync, rev: (await r.json()).rev, at: Date.now() }); note = '';
  } catch (e) {
    // Un autre appareil a écrit entre-temps : on réunit les deux, puis on renvoie.
    if (e.status !== 409 || !again) throw e; await pull(); busy = false; await push(false);
  } finally { busy = false; }
}

/** Ce qu'on dit du trajet des mains : jamais « rien n'est envoyé » si la sauvegarde est active. */
export const promise = () => active() ? `Tes mains sont dans ce navigateur, et une copie est sauvegardée dans ton compte. Les pseudos adverses sont effacés avant l'envoi.` : `Tes mains restent dans ce navigateur. Rien n'est envoyé${me ? ' tant que tu n\'actives pas la sauvegarde' : ''}, et les pseudos adverses sont effacés à la lecture.`;
/** Invitation affichée à la place d'un écran réservé. */
export const locked = what => `<section class="panel dark"><h2>${what}</h2><p>${me?.user ? 'Ton essai est terminé. L\'offre gratuite garde l\'Expresso en tête-à-tête et tous les tapis et paiements jugés au prix du pot.' : `Cette partie s'ouvre avec un compte : ${me?.offer.trialDays || 14} jours complets, sans carte bancaire.`}</p><div class="acts"><a class="btn main" href="#/compte">${me?.user ? 'Voir l\'offre' : 'Essayer gratuitement'}</a></div></section>`;

const price = () => me.offer.price ? `${esc(me.offer.price)} TTC par mois, sans engagement` : 'Prix pas encore fixé';
function offerPanel() {
  const u = me.user, bill = t => `<ul id="invoices"><li><button class="plain" data-account="invoices">${t}</button></li></ul>`;
  if (u.owing) return `<section class="panel dark"><h2>Mon offre</h2><p><b>Ton dernier paiement n'est pas passé.</b> L'offre complète est en pause. Elle revient dès que la facture est réglée. Si tu résilies, plus aucun prélèvement ne sera tenté.</p>${bill('Voir la facture à régler')}<div class="acts"><button data-account="cancel">Résilier mon abonnement</button><a class="btn" href="/renoncer">Renoncer au contrat ici</a></div></section>`;
  const state = u.kind === 'beta' ? `<p><b>Tout est ouvert jusqu'au ${day(u.until)}</b> : tu fais partie des testeurs.</p>` : u.kind === 'trial' ? `<p><b>Essai complet jusqu'au ${day(u.until)}.</b> Rien n'est prélevé à la fin : tu passes à l'offre gratuite.</p>`
    : u.kind === 'paid' ? `<p><b>Offre complète.</b> ${u.renews ? `Prochain paiement le ${day(u.until)}.` : `Résiliée : tout reste ouvert jusqu'au ${day(u.until)}, puis plus aucun paiement.`}</p>` : me.offer.beta ? '<p><b>Version d\'essai : tout est ouvert.</b> Rien n\'est à payer.</p>' : '<p><b>Offre gratuite.</b></p>';
  const buy = u.kind === 'paid' ? (u.renews ? '<div class="acts"><button data-account="cancel">Résilier mon abonnement</button><a class="btn" href="/renoncer">Renoncer au contrat ici</a></div>' : '')
    : me.offer.open ? `<h3>Offre complète</h3><p>${price()}. Premier paiement aujourd'hui, puis chaque mois à la même date jusqu'à ce que tu résilies, ici ou depuis <a href="/resilier">cette page</a>.</p><form data-form="checkout"><label class="check"><input type="checkbox" name="terms" required> J'accepte les <a href="/cgv" target="_blank">conditions de vente</a>.</label><label class="check"><input type="checkbox" name="now" required> Je demande l'accès immédiat. Je garde mes 14 jours pour changer d'avis et être remboursé.</label><p class="quiet">Avant le flop, tout est jugé dans les quatre formats. Après le flop, seuls les paiements à la river et les tapis payés le sont. Le rejeu d'une main y ajoute des avis fondés sur une estimation. Aucun gain n'est promis.</p><div class="acts"><button class="main">Commander avec obligation de paiement</button></div></form>`
    : '<p class="quiet">L\'abonnement n\'est pas encore en vente.</p>';
  const bills = u.kind === 'paid' ? bill('Voir mes factures') : '';
  return `<section class="panel dark"><h2>Mon offre</h2>${state}${buy}${bills}</section>`;
}
export function accountView() {
  if (!me) return '<div class="wrap"><h1>Mon compte</h1><p class="lead">Les comptes ne sont pas disponibles sur cette adresse. L\'app marche quand même, et tu peux télécharger une sauvegarde depuis « Importer ».</p></div>';
  const u = me.user, msg = `<p class="msg" id="amsg" role="status">${esc(note)}</p>`;
  if (!u) return `<div class="wrap"><h1>Tout essayer pendant ${me.offer.trialDays} jours</h1><p class="lead">Sans carte bancaire. Pas de mot de passe : on t'envoie un code par e-mail.</p><div class="panels first"><section class="panel">
      <form data-form="code"><label>Ton adresse e-mail<input type="email" name="email" required autocomplete="email" maxlength="254"></label><label class="check"><input type="checkbox" name="terms" required> J'ai au moins 18 ans et j'accepte les <a href="/cgv" target="_blank">conditions d'utilisation</a>.</label><div class="acts"><button class="main">Recevoir un code</button></div></form>
      <form data-form="login" hidden><label>Code reçu, à 6 chiffres<input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"></label><div class="acts"><button class="main">Me connecter</button></div></form>${msg}</section>
      <section class="panel"><h2>Ce que ça change</h2><ul><li><b>Sans payer, sans limite de temps</b> : l'Expresso en tête-à-tête, tes tapis et tes paiements au prix du pot dans tous les formats, l'entraînement et le suivi dessus.</li><li><b>Offre complète</b> : l'Expresso à trois, les relances, le cash game et les tournois.</li><li>Ton adresse sert à te connecter. <a href="/confidentialite">Ce qu'on en fait</a>.</li></ul></section></div></div>`;
  return `<div class="wrap"><h1>Mon compte</h1><p class="lead">${esc(u.email)}</p>${msg}<div class="panels">${offerPanel()}
    <section class="panel"><h2>Sauvegarde en ligne</h2>${active() ? `<p>Active.${sync.at ? ` Dernier envoi depuis cet appareil le ${day(sync.at)}.` : ''} Connecte-toi ailleurs et active-la pour retrouver tes mains et ta progression.</p><div class="acts"><button data-account="push">Sauvegarder maintenant</button><button data-account="stop">Arrêter et supprimer la copie</button></div>`
      : `<p>Tes mains et ta progression ne sont que dans ce navigateur : si tu le vides, tu les perds. En activant la sauvegarde, tu envoies tes cartes, tes actions, tes résultats et ton suivi sur notre serveur. Les pseudos adverses n'y sont pas.</p><div class="acts"><button class="main" data-account="start">Activer la sauvegarde</button>${u.backupAt ? '<button data-account="stop">Supprimer la copie en ligne</button>' : ''}</div>`}</section></div>
    <div class="panels one"><section class="panel"><h2>Quitter</h2><p>Supprimer le compte efface ton adresse, la copie en ligne et ${u.kind === 'paid' ? 'arrête ton abonnement tout de suite' : 'ton accès'}. Les mains de ce navigateur restent.</p><div class="acts"><button data-account="logout">Me déconnecter</button><button data-account="delete">Supprimer mon compte</button></div></section></div></div>`;
}
const tell = t => { const m = document.querySelector('#amsg'); if (m) m.textContent = t; };
/** Empreinte du dernier compte sauvegardé ici : l'adresse elle-même n'est pas gardée après la déconnexion. */
const mark = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
let email;
/** Boutons et formulaires de l'écran de compte. */
export async function actOn(what, form) {
  const send = form?.querySelector('button'); if (send) send.disabled = true;
  try {
    if (what === 'code') { email = form.elements.email.value.trim(); await api('POST', 'code', { email }); form.hidden = true; const next = document.querySelector('[data-form=login]'); next.hidden = false; next.elements.code.focus(); tell('Le code est parti. Il est valable 10 minutes.'); }
    else if (what === 'login') { await api('POST', 'login', { email, code: form.elements.code.value, terms: true }); location.reload(); }
    else if (what === 'checkout') location.href = (await (await api('POST', 'checkout', { terms: true, now: true })).json()).url;
    else if (what === 'start') {
      // Un navigateur partagé : ne pas verser les mains d'un compte dans un autre sans le dire.
      const mine = await mark(me.user.email), last = await store.getMeta('owner');
      if (last && last !== mine && app.data().hands.length && !confirm('Les mains de ce navigateur ont été sauvegardées avec un autre compte. Les ajouter au tien ? Sinon, annule, puis efface-les depuis « Importer » avant d\'activer ta sauvegarde.')) return;
      await store.setMeta('owner', mine); await setSync({ on: true, rev: 0, id: me.user.id }); await pull(true); await push(); app.show();
    }
    else if (what === 'invoices') { const xs = await (await api('GET', 'invoices')).json(); document.querySelector('#invoices').innerHTML = xs.map(i => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener">${day(i.at)}, ${(i.cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €${i.due ? ', à régler' : ''}</a></li>`).join('') || '<li>Aucune facture.</li>'; }
    else if (what === 'push') { await push(); app.show(); tell('C\'est sauvegardé.'); }
    else if (what === 'stop') { if (!confirm('Supprimer la copie en ligne ? Les mains de ce navigateur restent.')) return; clearTimeout(timer); await api('DELETE', 'backup'); await setSync({ on: false, rev: 0 }); me.user.backupAt = null; app.show(); }
    else if (what === 'cancel') { if (!confirm(me.user.owing ? 'Résilier ? L\'abonnement s\'arrête tout de suite et plus aucun prélèvement ne sera tenté.' : 'Résilier ? Ce que tu as déjà payé reste ouvert jusqu\'à son terme, puis plus aucun paiement.')) return; me = await (await api('POST', 'cancel', {})).json(); app.show(); }
    else if (what === 'logout') { if (active()) await push().catch(() => {}); clearTimeout(timer); await setSync({ on: false, rev: 0 }); await api('POST', 'logout', {}); location.reload(); }
    else if (what === 'delete') { if (!confirm('Supprimer ton compte et la copie en ligne ? C\'est définitif.')) return; clearTimeout(timer); await api('DELETE', 'account'); await setSync({ on: false, rev: 0 }); location.reload(); }
  } catch (e) { tell(e.message[0].toUpperCase() + e.message.slice(1) + '.'); } finally { if (send) send.disabled = false; }
}
