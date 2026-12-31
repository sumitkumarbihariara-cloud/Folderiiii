import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, report, checkStock, checkShape, paymentStatus } from '../js/ledger.js';
let at = 0;
const T = (type, date, x = {}) => ({ id: 't' + ++at, type, date, at, no: at, ...x });
const L = (qty, rate) => [{ modelId: 'm', qty, ...(rate != null ? { rate } : {}) }];
const base = () => [
  T('opening', '2026-01-01', { lines: L(20) }),
  T('due_opening', '2026-01-01', { shopId: 'a', amount: 50000 }),
  T('purchase', '2026-01-02', { lines: L(10) }),
  T('issue', '2026-01-02', { shopId: 'a', lines: L(12) }),
  T('issue', '2026-01-02', { shopId: 'b', lines: L(5) }),
  T('install', '2026-01-03', { shopId: 'a', lines: L(4, 30000) }),
  T('payment', '2026-01-03', { shopId: 'a', amount: 100000 }),
  T('return', '2026-01-04', { shopId: 'a', lines: L(2), cond: 'good' }),
  T('return', '2026-01-04', { shopId: 'a', lines: L(1), cond: 'damaged' }),
  T('return', '2026-01-04', { shopId: 'a', lines: L(1), cond: 'inspect' }),
  T('damage', '2026-01-04', { lines: L(1) }),
  T('damage', '2026-01-04', { shopId: 'b', lines: L(1) }),
  T('payment', '2026-01-05', { shopId: 'b', amount: 70000 }),
];
test('stock formulas', () => {
  const s = compute(base()), m = s.models.m;
  assert.equal(m.central, 20 + 10 + 2 - 17 - 1);
  assert.equal(s.shops.a.held, 12 - 4 - 4);
  assert.equal(s.shops.b.held, 5 - 1);
  assert.deepEqual([m.installed, m.returned, m.damaged, m.inspect], [4, 4, 3, 1]);
});
test('money: partial and advance payments counted once', () => {
  const s = compute(base());
  assert.equal(s.shops.a.balance, 50000 + 120000 - 100000);
  assert.equal(s.shops.b.balance, -70000);
  const install = base().find(t => t.type === 'install');
  const st = paymentStatus(base());
  assert.equal(Object.values(st).reduce((n, x) => n + x.paid, 0), 100000);
  assert.ok(install);
});
test('advance settles a later installation', () => {
  const list = [...base(), T('install', '2026-01-06', { shopId: 'b', lines: L(2, 30000) })];
  assert.equal(compute(list).shops.b.balance, -10000);
  assert.equal(paymentStatus(list)[list.at(-1).id].status, 'Paid');
});
test('negative stock is refused, including backdated and reversed entries', () => {
  const list = base();
  checkStock(list);
  assert.throws(() => checkStock([...list, T('issue', '2026-01-06', { shopId: 'a', lines: L(99) })]), /central/);
  assert.throws(() => checkStock([...list, T('install', '2026-01-06', { shopId: 'b', lines: L(5, 1) })]), /hold/);
  assert.throws(() => checkStock([...list, T('install', '2026-01-01', { shopId: 'a', lines: L(1, 1) })]), /hold/);
  assert.throws(() => checkStock(list.map(t => t.type === 'issue' && t.shopId === 'a' ? { ...t, void: true } : t)), /hold/);
});
test('reports reconcile, and daily totals add up to the month', () => {
  const list = base(), month = report(list, '2026-01-01', '2026-01-31');
  const days = ['01', '02', '03', '04', '05'].map(d => report(list, '2026-01-' + d, '2026-01-' + d));
  for (const r of [month, ...days]) assert.equal(r.closing, r.opening + r.purchased + r.goodIn + r.adjusted - r.issued - r.centralDamage);
  for (const k of ['installed', 'issued', 'amount', 'received']) assert.equal(days.reduce((n, r) => n + r[k], 0), month[k]);
  days.slice(1).forEach((r, i) => assert.equal(r.opening, days[i].closing));
});
test('bad input is rejected', () => {
  assert.throws(() => checkShape(T('payment', '2026-01-01', { shopId: 'a', amount: 0 })));
  assert.throws(() => checkShape(T('issue', '2026-01-01', { shopId: 'a', lines: L(1.5) })));
  assert.throws(() => checkShape(T('purchase', '2026-01-01', { lines: L(-1) })));
});
