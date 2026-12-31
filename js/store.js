import { transact, STORES } from './db.js';
import { checkShape, checkStock } from './ledger.js';

export const data = { meta: {}, shops: [], models: [], txns: [], audit: [] };
export const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const channel = 'BroadcastChannel' in self ? new BroadcastChannel('fmp') : null;

export async function load() {
  const s = await transact();
  data.meta = s.meta.find(m => m.id === 'app') || { id: 'app' };
  data.shops = s.shops.sort((a, b) => a.order - b.order);
  data.models = s.models.sort((a, b) => a.name.localeCompare(b.name));
  data.txns = s.txns; data.audit = s.audit;
}
export const onExternalChange = fn => channel && (channel.onmessage = fn);
async function write(change) {
  const r = await transact(change);
  await load(); channel?.postMessage('changed');
  return r;
}
export const names = (s = data) => Object.fromEntries([...s.shops, ...s.models].map(x => [x.id, x.name]));

const audit = (io, action, before, after, reason) =>
  io.add('audit', { id: uid(), at: Date.now(), action, txnId: (after || before).id, before, after, reason: reason || '' });

// Single gateway for all ledger changes: validate shape, replay history, then write with audit.
function change(s, io, list, reason) {
  let next = s.txns.slice();
  let no = next.reduce((m, t) => Math.max(m, t.no || 0), 0);
  for (const t of list) {
    checkShape(t);
    const old = next.find(x => x.id === t.id);
    const rec = old ? { ...t, no: old.no, at: old.at, updatedAt: Date.now() } : { ...t, no: ++no, at: t.at || Date.now() };
    next = old ? next.map(x => x.id === t.id ? rec : x) : [...next, rec];
  }
  checkStock(next, names(s));
  for (const t of list) {
    const old = s.txns.find(x => x.id === t.id), rec = next.find(x => x.id === t.id);
    io.put('txns', rec);
    audit(io, !old ? 'created' : rec.void && !old.void ? 'reversed' : !rec.void && old.void ? 'restored' : 'edited', old || null, rec, reason);
  }
}
export const addTxns = list => write((s, io) => {
  if (list.some(t => s.txns.some(x => x.id === t.id))) throw new Error('This entry is already saved.');
  change(s, io, list);
});
export const editTxn = (t, reason) => write((s, io) => change(s, io, [t], reason));
export const setVoid = (ids, isVoid, reason) => write((s, io) =>
  change(s, io, s.txns.filter(t => ids.includes(t.id)).map(t => ({ ...t, void: isVoid, voidReason: isVoid ? reason : '' })), reason));

export const saveMeta = patch => write((s, io) => io.put('meta', { ...(s.meta.find(m => m.id === 'app') || { id: 'app' }), ...patch }));

const clash = (list, x, key) => list.some(o => o.id !== x.id && key(o) === key(x));
export function saveShop(shop) {
  return write((s, io) => {
    if (!shop.name.trim()) throw new Error('Enter a shop name.');
    if (clash(s.shops, shop, o => o.name.trim().toLowerCase())) throw new Error('A shop with this name already exists.');
    io.put('shops', shop);
  });
}
// openingQty: undefined leaves the opening entry alone; a number creates, edits or reverses it.
export function saveModels(items) {
  return write((s, io) => {
    const models = s.models.slice(), list = [];
    for (const { model, openingQty } of items) {
      if (!model.name.trim()) throw new Error('Enter a model name.');
      const key = o => (o.brand + '|' + o.name).trim().toLowerCase();
      if (clash(models, model, key)) throw new Error(`"${model.name}" already exists for this brand.`);
      const i = models.findIndex(m => m.id === model.id);
      i < 0 ? models.push(model) : models[i] = model;
      io.put('models', model);
      if (openingQty === undefined) continue;
      if (!Number.isSafeInteger(openingQty) || openingQty < 0) throw new Error('Opening stock must be 0 or a whole number.');
      const old = s.txns.find(t => t.type === 'opening' && !t.void && t.lines[0].modelId === model.id);
      if (old && old.lines[0].qty === openingQty) continue;
      if (old) list.push(openingQty ? { ...old, lines: [{ modelId: model.id, qty: openingQty }] } : { ...old, void: true, voidReason: 'Opening stock set to 0' });
      else if (openingQty) list.push({ id: uid(), type: 'opening', date: today(), lines: [{ modelId: model.id, qty: openingQty }], notes: '' });
    }
    if (list.length) change({ ...s, models }, io, list, 'Opening stock updated');
  });
}
// Unused records are deleted; records with history are hidden so old reports stay correct.
export function removeItem(store, id) {
  return write((s, io) => {
    const used = s.txns.some(t => t.shopId === id || t.lines?.some(l => l.modelId === id));
    if (!used) return io.del(store, id), 'deleted';
    io.put(store, { ...s[store].find(x => x.id === id), archived: true });
    return 'archived';
  });
}
export const restoreItem = (store, id) => write((s, io) => io.put(store, { ...s[store].find(x => x.id === id), archived: false }));

export function integrity(s = data) {
  const problems = [], ids = new Set(), known = names(s);
  for (const t of s.txns) {
    if (ids.has(t.id)) problems.push(`Duplicate transaction ID ${t.id}`);
    ids.add(t.id);
    try { checkShape(t); } catch (e) { problems.push(`#${t.no}: ${e.message}`); continue; }
    if (t.shopId && !(t.shopId in known)) problems.push(`#${t.no}: shop is missing`);
    if (t.lines?.some(l => !(l.modelId in known))) problems.push(`#${t.no}: folder model is missing`);
  }
  if (!problems.length) try { checkStock(s.txns, known); } catch (e) { problems.push(e.message); }
  return problems;
}
export const backup = () => ({ app: 'folder-manager-pro', version: 1, exportedAt: new Date().toISOString(), data: { meta: [data.meta], shops: data.shops, models: data.models, txns: data.txns, audit: data.audit } });
export function restore(file) {
  const d = file?.data;
  if (file?.app !== 'folder-manager-pro' || !d || !STORES.every(s => Array.isArray(d[s]) && d[s].every(x => x && typeof x.id === 'string' && /^[\w-]+$/.test(x.id))))
    throw new Error('This is not a Folder Manager Pro backup file.');
  const problems = integrity(d);
  if (problems.length) throw new Error('Backup failed the integrity check: ' + problems[0]);
  return write((s, io) => STORES.forEach(n => { io.clear(n); d[n].forEach(x => io.put(n, x)); }));
}
