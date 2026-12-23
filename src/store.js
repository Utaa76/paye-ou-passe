// Les mains vivent dans ce navigateur (IndexedDB). Elles n'en sortent que si le joueur active la sauvegarde de son compte (account.js).
const open = () => new Promise((ok, ko) => {
  const r = indexedDB.open('paye-ou-passe', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('hands', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const db = open();
const run = async (stores, mode, fn) => {
  const tx = (await db).transaction(stores, mode), req = fn(tx);
  return new Promise((ok, ko) => { tx.oncomplete = () => ok(req?.result); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });
};
export const allHands = () => run(['hands'], 'readonly', t => t.objectStore('hands').getAll());
export const saveHands = hs => run(['hands'], 'readwrite', t => { const s = t.objectStore('hands'); hs.forEach(h => s.put(h)); });
export const getState = () => run(['meta'], 'readonly', t => t.objectStore('meta').get('state'));
export const saveState = v => run(['meta'], 'readwrite', t => { t.objectStore('meta').put(v, 'state'); });
export const getMeta = k => run(['meta'], 'readonly', t => t.objectStore('meta').get(k));
export const setMeta = (k, v) => run(['meta'], 'readwrite', t => { t.objectStore('meta').put(v, k); });
export const wipe = () => run(['hands', 'meta'], 'readwrite', t => { t.objectStore('hands').clear(); t.objectStore('meta').clear(); });
