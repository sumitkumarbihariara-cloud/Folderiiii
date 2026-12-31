import { data, uid, today, addTxns, editTxn, names } from './store.js';
import { compute, stockOf, shopOf, qtyOf, amountOf, CONDITIONS, METHODS, TYPES, active } from './ledger.js';
import { $, $$, esc, money, paise, date, icon, icons, toast, confirmBox } from './ui.js';

const opts = (list, sel, first) => (first ? `<option value="">${first}</option>` : '') + list.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');
const SAVE = { issue: 'Folder de diya', install: 'Installation save karein', payment: 'Payment save karein', return: 'Wapsi save karein', damage: 'Record damage', purchase: 'Add new stock', adjust: 'Adjust stock', inspect: 'Save result', shop_opening: 'Save shop stock', due_opening: 'Save opening due', opening: 'Save opening stock' };
const isMoney = t => t === 'payment' || t === 'due_opening';

export function entryForm(host, type, { txn, preset = {}, done } = {}) {
  const t = txn || { id: uid(), type, date: today(), ...preset };
  const hasShop = !['purchase', 'adjust', 'inspect', 'opening'].includes(type);
  const shops = data.shops.filter(s => !s.archived || s.id === t.shopId).map(s => [s.id, s.name]);
  const models = data.models.filter(m => !m.archived || t.lines?.some(l => l.modelId === m.id)).map(m => [m.id, `${m.name}${m.brand ? ' (' + m.brand + ')' : ''}`]);
  if (!isMoney(type) && !models.length) { host.innerHTML = '<p class="muted">Add a folder model first. <a href="#/models">Go to Folder Models</a></p>'; return; }

  host.innerHTML = `<form class="entry" novalidate>
    <div class="grid2">
      <label>Tareekh<input type="date" name="date" value="${t.date}" max="${today()}" required></label>
      ${hasShop ? `<label>${type === 'damage' ? 'Kahan kharab hua' : 'Dukaan'}<select name="shopId">${opts(shops, t.shopId, type === 'damage' ? 'Central stock' : 'Dukaan chunein')}</select></label>` : ''}
    </div>
    <p class="hint" data-shopinfo></p>
    ${type === 'return' ? `<label>Return condition<select name="cond">${opts(Object.entries(CONDITIONS), t.cond || 'good')}</select></label>` : ''}
    ${type === 'inspect' ? `<label>Inspection result<select name="cond">${opts([['good', 'Good: back to central stock'], ['damaged', 'Damaged']], t.cond || 'good')}</select></label>` : ''}
    ${isMoney(type) ? `<div class="grid2"><label>Amount${type === 'payment' ? ' mila' : ''} (₹)<input type="number" name="amount" min="0" step="0.01" inputmode="decimal" value="${t.amount ? t.amount / 100 : ''}"></label>
      ${type === 'payment' ? `<label>Kaise diya<select name="method">${opts(METHODS.map(m => [m, m]), t.method || 'Cash')}</select></label>` : ''}</div>
      ${type === 'payment' ? `<label>Payment kisne diya (naam)<input name="payer" maxlength="40" value="${esc(t.payer)}"></label><label>Transaction / reference number<input name="ref" maxlength="60" value="${esc(t.ref)}"></label>` : ''}`
      : `<div data-lines></div><button type="button" class="ghost" data-add>${icon('plus')} Aur model jodein</button><p class="total" data-total></p>`}
    ${type === 'install' && !txn ? `<div class="grid2"><label>Payment status<select name="status">${opts([['unpaid', 'Unpaid'], ['paid', 'Paid now (full)'], ['partial', 'Partially paid now']], 'unpaid')}</select></label>
      <label data-if="partial" hidden>Received now (₹)<input type="number" name="got" min="0" step="0.01" inputmode="decimal"></label>
      <label data-if="paid partial" hidden>Kaise diya<select name="method">${opts(METHODS.map(m => [m, m]), 'Cash')}</select></label></div>` : ''}
    <label>${type === 'adjust' ? 'Reason for adjustment' : 'Note'}<input name="notes" maxlength="200" value="${esc(t.notes)}"></label>
    ${txn ? '<label>Why are you editing this?<input name="why" maxlength="120"></label>' : ''}
    <button class="primary">${txn ? 'Badlav save karein' : SAVE[type]}</button>
  </form>`;
  const form = $('form', host), f = form.elements, box = $('[data-lines]', form);
  const base = () => compute(data.txns.filter(x => x.id !== t.id));

  function available(modelId) {
    const s = base(), m = stockOf(s, modelId), sid = f.shopId?.value;
    if (type === 'inspect') return `${m.inspect} waiting for inspection`;
    if (['install', 'return'].includes(type) || (type === 'damage' && sid)) return sid ? `Shop holds ${m.held[sid] || 0}` : 'Choose a shop to see its stock';
    return `Central stock ${m.central}`;
  }
  function refresh() {
    let total = 0, qty = 0;
    for (const row of $$('.line', form)) {
      const id = $('[data-model]', row).value, q = Number($('[data-qty]', row).value) || 0;
      $('.hint', row).textContent = id ? available(id) : '';
      qty += q; total += q * (paise($('[data-rate]', row)?.value ?? '') || 0);
    }
    const out = $('[data-total]', form);
    if (out) out.textContent = type === 'install' ? `Total amount: ${money(total)} for ${qty} folder(s)` : `Total: ${qty} folder(s)`;
    const sid = f.shopId?.value, info = $('[data-shopinfo]', form);
    if (sid && info) { const s = shopOf(base(), sid); info.textContent = `${s.held} folders in hand. ${s.balance < 0 ? 'Advance ' + money(-s.balance) : 'Pending ' + money(s.balance)}`; }
    else if (info) info.textContent = '';
    if (f.status) $$('[data-if]', form).forEach(el => el.hidden = !el.dataset.if.split(' ').includes(f.status.value));
  }
  function addLine(l = {}) {
    const row = document.createElement('div'); row.className = 'line' + (type === 'install' ? ' rated' : '');
    row.innerHTML = `<label class="m">Folder ka model<select data-model>${opts(models, l.modelId, 'Model chunein')}</select></label>
      <label>${type === 'adjust' ? 'Change (+/-)' : 'Kitne'}<input data-qty type="number" step="1" ${type === 'adjust' ? '' : 'min="1" inputmode="numeric"'} value="${l.qty ?? ''}"></label>
      ${type === 'install' ? `<label>Rate (₹)<input data-rate type="number" min="0" step="0.01" inputmode="decimal" value="${l.rate != null ? l.rate / 100 : ''}"></label>` : ''}
      <button type="button" class="ghost" data-del aria-label="Remove row">✕</button><span class="hint"></span>`;
    box.append(row);
  }
  if (box) (t.lines || [{}]).forEach(addLine);
  form.addEventListener('click', e => {
    if (e.target.closest('[data-add]')) { addLine(); icons(); }
    if (e.target.closest('[data-del]') && $$('.line', form).length > 1) e.target.closest('.line').remove();
    refresh();
  });
  form.addEventListener('change', e => {
    if (e.target.matches('[data-model]') && type === 'install') {
      const m = data.models.find(x => x.id === e.target.value);
      $('[data-rate]', e.target.closest('.line')).value = m?.rate != null ? m.rate / 100 : '';
    }
    refresh();
  });
  form.addEventListener('input', refresh);
  refresh(); icons();

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('.primary', form); if (btn.disabled) return;
    btn.disabled = true;
    try {
      const rec = { ...t, date: f.date.value, notes: f.notes.value.trim() };
      if (hasShop) rec.shopId = f.shopId.value || null;
      if (f.cond) rec.cond = f.cond.value;
      if (isMoney(type)) { rec.amount = paise(f.amount.value); if (type === 'payment') { rec.method = f.method.value; rec.ref = f.ref.value.trim(); rec.payer = f.payer.value.trim(); if (txn && ['amount', 'shopId', 'date', 'method', 'ref', 'payer'].some(k => (rec[k] || '') !== (txn[k] || ''))) delete rec.verified; } }
      else rec.lines = $$('.line', form).map(r => ({ modelId: $('[data-model]', r).value, qty: Number($('[data-qty]', r).value), ...(type === 'install' ? { rate: paise($('[data-rate]', r).value) } : {}) }));
      if (rec.date > today()) throw new Error('Date cannot be in the future.');
      if (type === 'adjust' && !rec.notes) throw new Error('Write the reason for this adjustment.');
      const key = x => JSON.stringify([x.type, x.date, x.shopId || '', x.amount || 0, x.ref || '', x.cond || '', (x.lines || []).map(l => [l.modelId, l.qty])]);
      if (!txn && active(data.txns).some(x => key(x) === key(rec)) &&
        !await confirmBox('Possible duplicate', `The same ${TYPES[type].toLowerCase()} is already saved for ${date(rec.date)}. Save it again?`, { ok: 'Save anyway' })) return;
      if (txn) await editTxn(rec, f.why.value.trim());
      else {
        const list = [rec];
        const status = f.status?.value;
        if (status && status !== 'unpaid') {
          const full = amountOf(rec), got = status === 'paid' ? full : paise(f.got.value);
          if (!(got > 0) || (status === 'partial' && got >= full)) throw new Error('For partial payment, enter more than 0 and less than the total.');
          list.push({ id: uid(), type: 'payment', date: rec.date, shopId: rec.shopId, amount: got, method: f.method.value, ref: '', notes: 'Received with installation', link: rec.id });
        }
        await addTxns(list);
      }
      done?.();
      toast(txn ? 'Changes saved' : 'Saved');
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  });
}

export function describe(t) {
  const n = names();
  if (isMoney(t.type)) return money(t.amount) + (t.method ? ' by ' + esc(t.method) : '') + (t.payer ? ', ' + esc(t.payer) + ' ne diya' : '') + (t.ref ? ', ref ' + esc(t.ref) : '');
  return t.lines.map(l => `${l.qty} × ${esc(n[l.modelId] || '?')}`).join(', ') + (t.type === 'install' ? ` = ${money(amountOf(t))}` : '') + (t.cond ? ` (${CONDITIONS[t.cond]})` : '');
}
export { qtyOf };
