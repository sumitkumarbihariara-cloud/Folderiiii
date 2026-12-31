// Pure business logic. Every stock and money figure is derived from transactions; nothing is stored as a running total.
export const TYPES = {
  opening: 'Opening stock', shop_opening: 'Opening stock at shop', due_opening: 'Purana baaki',
  purchase: 'Kharidi', issue: 'Folder diya', install: 'Folder laga', return: 'Wapsi',
  damage: 'Kharab', adjust: 'Stock adjustment', inspect: 'Inspection result', payment: 'Payment'
};
export const CONDITIONS = { good: 'Good condition', damaged: 'Damaged', faulty: 'Faulty', inspect: 'Needs inspection' };
export const METHODS = ['Cash', 'UPI', 'Bank transfer', 'Other'];
const NEEDS_SHOP = ['shop_opening', 'due_opening', 'issue', 'install', 'return', 'payment'];

export const active = txns => txns.filter(t => !t.void);
export const byTime = (a, b) => a.date.localeCompare(b.date) || a.at - b.at;
export const qtyOf = t => (t.lines || []).reduce((s, l) => s + l.qty, 0);
export const amountOf = t => t.type === 'install'
  ? t.lines.reduce((s, l) => s + l.qty * l.rate, 0) : (t.amount || 0); // money is integer paise

const model = () => ({ opening: 0, purchased: 0, central: 0, issued: 0, installed: 0, returned: 0, goodReturned: 0, damaged: 0, inspect: 0, adjusted: 0, held: {} });
const shop = () => ({ received: 0, installed: 0, returned: 0, damaged: 0, held: 0, charges: 0, openingDue: 0, paid: 0, balance: 0, last: null });

function apply(s, t) {
  const sh = t.shopId ? (s.shops[t.shopId] ||= shop()) : null;
  if (sh && (!sh.last || byTime(sh.last, t) < 0)) sh.last = t;
  if (t.type === 'payment') { sh.paid += t.amount; return; }
  if (t.type === 'due_opening') { sh.openingDue += t.amount; return; }
  for (const l of t.lines) {
    const m = (s.models[l.modelId] ||= model());
    const q = l.qty;
    const hold = d => { m.held[t.shopId] = (m.held[t.shopId] || 0) + d; sh.held += d; };
    switch (t.type) {
      case 'opening': m.opening += q; m.central += q; break;
      case 'shop_opening': m.issued += q; sh.received += q; hold(q); break; // already at the shop: not taken from central
      case 'purchase': m.purchased += q; m.central += q; break;
      case 'issue': m.central -= q; m.issued += q; sh.received += q; hold(q); break;
      case 'install': m.installed += q; sh.installed += q; hold(-q); sh.charges += q * l.rate; break;
      case 'return':
        m.returned += q; sh.returned += q; hold(-q);
        if (t.cond === 'good') { m.central += q; m.goodReturned += q; }
        else if (t.cond === 'inspect') m.inspect += q;
        else m.damaged += q;
        break;
      case 'damage':
        m.damaged += q;
        if (t.shopId) { sh.damaged += q; hold(-q); } else m.central -= q;
        break;
      case 'adjust': m.central += q; m.adjusted += q; break;
      case 'inspect':
        m.inspect -= q;
        if (t.cond === 'good') { m.central += q; m.goodReturned += q; } else m.damaged += q;
        break;
    }
  }
}

export function compute(txns) {
  const s = { models: {}, shops: {} };
  for (const t of active(txns).sort(byTime)) apply(s, t);
  for (const x of Object.values(s.shops)) x.balance = x.openingDue + x.charges - x.paid; // negative = advance
  return s;
}
export const stockOf = (s, id) => s.models[id] || model();
export const shopOf = (s, id) => s.shops[id] || shop();

export function checkShape(t) {
  const fail = m => { throw new Error(m); };
  if (!TYPES[t.type]) fail('Unknown transaction type.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || isNaN(Date.parse(t.date))) fail('Choose a valid date.');
  if (NEEDS_SHOP.includes(t.type) && !t.shopId) fail('Choose a shop.');
  if (t.type === 'payment' || t.type === 'due_opening') {
    if (!Number.isSafeInteger(t.amount) || t.amount <= 0) fail('Enter an amount greater than zero.');
    return;
  }
  if (!t.lines?.length) fail('Add at least one folder model.');
  for (const l of t.lines) {
    if (!l.modelId) fail('Choose a folder model on every row.');
    if (!Number.isSafeInteger(l.qty) || l.qty === 0 || (l.qty < 0 && t.type !== 'adjust')) fail('Quantity must be a whole number greater than zero.');
    if (t.type === 'install' && (!Number.isSafeInteger(l.rate) || l.rate < 0)) fail('Enter a rate (0 or more) on every row.');
  }
  if (['return', 'inspect'].includes(t.type) && !CONDITIONS[t.cond]) fail('Choose the condition.');
}

// Replays history and throws if any stock is negative at the end of any day.
export function checkStock(txns, names = {}) {
  const s = { models: {}, shops: {} };
  const list = active(txns).sort(byTime);
  const name = id => names[id] || 'a model';
  for (let i = 0; i < list.length; i++) {
    apply(s, list[i]);
    if (list[i + 1]?.date === list[i].date) continue;
    const day = list[i].date;
    for (const [id, m] of Object.entries(s.models)) {
      if (m.central < 0) throw new Error(`Not enough central stock of ${name(id)} on ${day} (short by ${-m.central}).`);
      if (m.inspect < 0) throw new Error(`Not that many ${name(id)} are waiting for inspection on ${day}.`);
      for (const [sid, h] of Object.entries(m.held))
        if (h < 0) throw new Error(`${names[sid] || 'This shop'} does not hold enough ${name(id)} on ${day} (short by ${-h}).`);
    }
  }
}

// Payments settle the opening due first, then the oldest installations. Each rupee is used once.
export function paymentStatus(txns) {
  const pool = {}, out = {};
  const list = active(txns).sort(byTime);
  for (const t of list) if (t.type === 'payment') pool[t.shopId] = (pool[t.shopId] || 0) + t.amount;
  const dues = [...list.filter(t => t.type === 'due_opening'), ...list.filter(t => t.type === 'install')];
  for (const t of dues) {
    const amt = amountOf(t), used = Math.min(amt, pool[t.shopId] || 0);
    pool[t.shopId] = (pool[t.shopId] || 0) - used;
    out[t.id] = { paid: used, status: used >= amt ? 'Paid' : used > 0 ? 'Partially Paid' : 'Unpaid' };
  }
  return out;
}

export function report(txns, from, to) {
  const all = active(txns);
  const inRange = all.filter(t => t.date >= from && t.date <= to);
  const before = compute(all.filter(t => t.date < from));
  const end = compute(all.filter(t => t.date <= to));
  const sum = (obj, k) => Object.values(obj).reduce((a, x) => a + x[k], 0);
  const r = { opening: sum(before.models, 'central'), purchased: 0, issued: 0, installed: 0, returned: 0, goodIn: 0, centralDamage: 0, adjusted: 0, amount: 0, received: 0, shops: {}, end, txns: inRange.sort(byTime) };
  for (const t of inRange) {
    const q = qtyOf(t);
    const sh = t.shopId ? (r.shops[t.shopId] ||= { issued: 0, installed: 0, returned: 0, amount: 0, received: 0 }) : null;
    if (t.type === 'opening') r.opening += q;
    if (t.type === 'purchase') r.purchased += q;
    if (t.type === 'issue') { r.issued += q; sh.issued += q; }
    if (t.type === 'install') { r.installed += q; sh.installed += q; r.amount += amountOf(t); sh.amount += amountOf(t); }
    if (t.type === 'return') { r.returned += q; sh.returned += q; if (t.cond === 'good') r.goodIn += q; }
    if (t.type === 'inspect' && t.cond === 'good') r.goodIn += q;
    if (t.type === 'damage' && !t.shopId) r.centralDamage += q;
    if (t.type === 'adjust') r.adjusted += q;
    if (t.type === 'payment') { r.received += t.amount; sh.received += t.amount; }
  }
  r.closing = sum(end.models, 'central');
  r.outstanding = Object.values(end.shops).reduce((a, x) => a + Math.max(0, x.balance), 0);
  r.advance = Object.values(end.shops).reduce((a, x) => a + Math.max(0, -x.balance), 0);
  return r;
}
