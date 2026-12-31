const NAME = 'folder-manager-pro';
export const STORES = ['meta', 'shops', 'models', 'txns', 'audit'];
let dbp;
function open() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
    r.onerror = () => { dbp = null; rej(r.error); };
  });
}
// Reads the whole database, lets `change` validate it and describe writes, then applies them in ONE
// transaction. If `change` throws, nothing is written. This also protects against two open tabs.
export async function transact(change) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORES, change ? 'readwrite' : 'readonly');
    const state = {}; let left = STORES.length, result, error;
    for (const name of STORES) {
      const q = tx.objectStore(name).getAll();
      q.onsuccess = () => {
        state[name] = q.result;
        if (--left) return;
        try {
          if (!change) { result = state; return; }
          result = change(state, {
            put: (s, v) => tx.objectStore(s).put(v),
            add: (s, v) => tx.objectStore(s).add(v),
            del: (s, id) => tx.objectStore(s).delete(id),
            clear: s => tx.objectStore(s).clear()
          });
        } catch (e) { error = e; tx.abort(); }
      };
    }
    tx.oncomplete = () => res(result);
    tx.onabort = tx.onerror = () => rej(error || tx.error || new Error('Could not save. Check free storage on this device.'));
  });
}
