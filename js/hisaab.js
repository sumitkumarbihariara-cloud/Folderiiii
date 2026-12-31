import { data, editTxn, today, addTxns, uid, saveModels } from './store.js';
import { compute, shopOf, qtyOf, amountOf, active, byTime, TYPES, METHODS } from './ledger.js';
import { $, esc, money, date, icon, icons, modal, toast, confirmBox, table, pill } from './ui.js';

const nameOf = (list, id) => data[list].find(x => x.id === id)?.name || '?';
const items = t => (t.lines || []).map(l => `${l.qty} × ${nameOf('models', l.modelId)}`).join(', ');
const payments = () => active(data.txns).filter(t => t.type === 'payment').sort(byTime).reverse();

export async function verifyPayment(id) {
  const t = data.txns.find(x => x.id === id);
  if (!await confirmBox('Payment verify karein?', `${esc(nameOf('shops', t.shopId))} se ${money(t.amount)} (${esc(t.method)}) sach me mil gaya? Cash gin lein ya bank/UPI app me check karein.`, { ok: 'Haan, verify' })) return false;
  await editTxn({ ...t, verified: Date.now() }, 'Payment verified');
  toast('Payment verified'); return true;
}

export function receipt(id) {
  const t = data.txns.find(x => x.id === id), s = shopOf(compute(data.txns), t.shopId), pay = t.type === 'payment';
  const rows = [
    ['Receipt no.', '#' + t.no], ['Date', date(t.date)], ['Dukaan', nameOf('shops', t.shopId)], ['Type', TYPES[t.type]],
    ...(pay ? [['Amount', money(t.amount)], ['Kisne diya', t.payer || '-'], ['Method', t.method || '-'], ['Reference', t.ref || '-'], ['Status', t.verified ? 'Verified ' + date(today(new Date(t.verified))) : 'Verify baaki']]
      : [...(t.lines || []).map(l => [nameOf('models', l.modelId), l.rate != null ? `${l.qty} × ${money(l.rate)} = ${money(l.qty * l.rate)}` : l.qty + ' pcs']), ['Total folder', qtyOf(t)], ...(t.type === 'install' ? [['Total amount', money(amountOf(t))]] : [])]),
    ...(t.void ? [['', 'CANCELLED ENTRY']] : []),
    ['Dukaan ka kul kaam + purana', money(s.charges + s.openingDue)], ['Kul diya', money(s.paid)],
    [s.balance < 0 ? 'Advance jama' : 'Baaki (pending)', money(Math.abs(s.balance))]
  ];
  const biz = data.meta.business || 'Folder Manager Pro';
  const d = modal('Receipt', `<div class="rc"><h3>${esc(biz)}</h3>${rows.map(([k, v]) => `<p><span>${esc(k)}</span><b>${esc(v)}</b></p>`).join('')}<small>Hisaab ${date(today())} tak</small></div>
    <div class="actions"><button type="button" class="primary" data-share>${icon('share-2')} Share / WhatsApp</button><button type="button" data-print>${icon('printer')} Print / PDF</button></div>`);
  $('[data-share]', d).onclick = async () => {
    const text = [biz, ...rows.map(([k, v]) => k ? `${k}: ${v}` : v), `Hisaab ${date(today())} tak`].join('\n');
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('Receipt copy ho gayi'); }
    } catch (e) { if (e.name !== 'AbortError') toast('Share nahi ho paya', true); }
  };
  $('[data-print]', d).onclick = () => {
    const p = document.createElement('div'); p.id = 'rcprint'; p.innerHTML = $('.rc', d).outerHTML;
    document.getElementById('rcprint')?.remove(); document.body.append(p); document.body.classList.add('pr');
    addEventListener('afterprint', () => { p.remove(); document.body.classList.remove('pr'); }, { once: true });
    d.close(); print();
  };
}

export function remind(x, bal) {
  if (bal <= 0) return '';
  let n = (x.phone || '').replace(/\D/g, '').replace(/^0/, ''); if (n.length === 10) n = '91' + n;
  const msg = `Namaste ${x.name}, ${date(today())} tak aapka ${money(bal)} baaki hai. Kripya payment kar dein. Dhanyavaad. ${data.meta.business || ''}`;
  return `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${n}?text=${encodeURIComponent(msg)}">WhatsApp yaad dilayein</a>`;
}

export function hisaab(el) {
  const s = compute(data.txns), all = active(data.txns), pays = payments();
  const shops = data.shops.filter(x => !x.archived || shopOf(s, x.id).balance || shopOf(s, x.id).held);
  const unverified = pays.filter(t => !t.verified);
  const total = f => shops.reduce((n, x) => n + f(shopOf(s, x.id)), 0);
  const last = data.meta.lastBackup, old = data.txns.length && (!last || Date.now() - new Date(last) > 3 * 864e5);
  const card = x => {
    const v = shopOf(s, x.id), mine = all.filter(t => t.shopId === x.id).sort(byTime).reverse();
    const count = (id, types) => mine.filter(t => types.includes(t.type)).flatMap(t => t.lines).filter(l => l.modelId === id).reduce((n, l) => n + l.qty, 0);
    const rows = data.models.map(m => [esc(m.name), count(m.id, ['issue', 'shop_opening']), count(m.id, ['install']), count(m.id, ['return']), count(m.id, ['damage'])]).filter(r => r.slice(1).some(Boolean));
    return `<section class="card"><h2>${esc(x.name)}</h2>
      <div class="money"><p>Kul hisaab<b>${money(v.charges + v.openingDue)}</b></p><p class="ok">Diya<b>${money(v.paid)}</b></p><p class="due">${v.balance < 0 ? 'Advance' : 'Baaki'}<b>${money(Math.abs(v.balance))}</b></p></div>
      <p>${v.received} folder diye, ${v.installed} lage, ${v.held} dukaan par hain</p>${promised(x.id, v.balance)}${remind(x, v.balance)}
      <details><summary>Kaunsa folder, kab gaya</summary>${table(['Model', 'Diya', 'Laga', 'Wapas', 'Kharab'], rows, 'Abhi koi folder nahi diya.')}
      ${table(['Date', 'Folder', ''], mine.filter(t => t.type === 'issue' || t.type === 'shop_opening').map(t => [date(t.date), esc(items(t)), `<button type="button" class="small" data-rc="${t.id}">Receipt</button>`]), '')}</details></section>`;
  };
  el.innerHTML = `<div class="head"><h1>Hisaab</h1></div>
    ${old ? '<p class="card warnbox">3 din se backup nahi liya. <a href="#/backup">Backup lein</a></p>' : ''}
    <section class="card"><div class="money"><p class="ok">Kul mila<b>${money(total(v => v.paid))}</b></p><p class="due">Kul baaki<b>${money(total(v => Math.max(0, v.balance)))}</b></p><p>Verify baaki<b>${money(unverified.reduce((n, t) => n + t.amount, 0))}</b></p></div></section>
    <div class="tiles">${shops.map(card).join('')}</div>
    <section class="card"><h2>Payments: kisne, kitna diya</h2>${table(['Date', 'Dukaan', 'Kisne diya', 'Amount', 'Status', ''], pays.map(t => [date(t.date), esc(nameOf('shops', t.shopId)), esc(t.payer || '-'), money(t.amount) + ' ' + esc(t.method || ''),
      t.verified ? pill('Verified', 'good') : `<button type="button" class="small" data-verify="${t.id}">Verify karein</button>`, `<button type="button" class="small" data-rc="${t.id}">Receipt</button>`]), 'Abhi koi payment nahi.')}</section>`;
  el.onclick = async e => {
    const r = e.target.closest('[data-rc]'), v = e.target.closest('[data-verify]');
    if (r) receipt(r.dataset.rc);
    if (v) try { if (await verifyPayment(v.dataset.verify)) dispatchEvent(new Event('rerender')); } catch (err) { toast(err.message, true); }
  };
  icons();
}

// Evening entry: what was fitted, what came back, and any money, saved together or not at all.
export function shaam(shopId) {
  const shops = data.shops.filter(s => !s.archived);
  const d = modal('Shaam ka hisaab', `<form class="entry" novalidate><label>Dukaan<select name="shop">${shops.map(s => `<option value="${s.id}"${s.id === shopId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label><div data-rows></div>
    <label>Aaj kitna paisa mila ₹ (kal denge to khali chhodein)<input name="got" type="number" min="0" inputmode="decimal"></label><label>Kaise mila<select name="method">${METHODS.map(m => `<option>${m}</option>`).join('')}</select></label>
    <label>Baaki paisa kab denge (optional)<input name="promise" type="date" min="${today()}"></label><button class="primary">Hisaab save karein</button></form>`);
  const f = $('form', d).elements;
  const draw = () => {
    const s = compute(data.txns);
    const have = data.models.map(m => [m, s.models[m.id]?.held[f.shop.value] || 0]).filter(x => x[1] > 0);
    $('[data-rows]', d).innerHTML = have.map(([m, n]) => `<fieldset data-m="${m.id}"><legend>${esc(m.name)}: dukaan par ${n}</legend><div class="four">${[['lage', 'Lage'], ['wapas', 'Wapas'], ['kharab', 'Kharab']].map(([k, l]) => `<label>${l}<input data-k="${k}" type="number" min="0" inputmode="numeric"></label>`).join('')}<label>Rate ₹<input data-k="rate" type="number" min="0" inputmode="decimal" value="${m.rate != null ? m.rate / 100 : ''}"></label></div></fieldset>`).join('') || '<p class="muted">Is dukaan par koi folder nahi hai. Sirf paisa likh sakte hain.</p>';
  };
  f.shop.onchange = draw; draw();
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const btn = $('.primary', d); if (btn.disabled) return; btn.disabled = true;
    try {
      const lage = [], wapas = [], kharab = [];
      for (const row of d.querySelectorAll('[data-m]')) {
        const v = k => row.querySelector(`[data-k="${k}"]`).value, modelId = row.dataset.m;
        if (Number(v('lage'))) lage.push({ modelId, qty: Number(v('lage')), rate: Math.round(Number(v('rate') || NaN) * 100) });
        if (Number(v('wapas'))) wapas.push({ modelId, qty: Number(v('wapas')) });
        if (Number(v('kharab'))) kharab.push({ modelId, qty: Number(v('kharab')) });
      }
      const base = { date: today(), shopId: f.shop.value, notes: 'Shaam ka hisaab' }, list = [];
      if (lage.length) list.push({ ...base, id: uid(), type: 'install', lines: lage, promise: f.promise.value });
      if (wapas.length) list.push({ ...base, id: uid(), type: 'return', cond: 'good', lines: wapas });
      if (kharab.length) list.push({ ...base, id: uid(), type: 'return', cond: 'damaged', lines: kharab });
      const got = Math.round(Number(f.got.value) * 100);
      if (got > 0) list.push({ ...base, id: uid(), type: 'payment', amount: got, method: f.method.value, ref: '' });
      if (!list.length) throw new Error('Kuch to likhein: lage, wapas, kharab ya paisa.');
      await addTxns(list);
      d.close(); toast('Hisaab save ho gaya'); dispatchEvent(new Event('rerender'));
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}
export function promised(id, bal) {
  const t = active(data.txns).filter(t => t.shopId === id && t.promise).sort(byTime).at(-1);
  return t && bal > 0 ? `<small>Paisa dene ka wada: ${date(t.promise)}</small>` : '';
}

// Paste a plain list ("MI 9A — 2 Pieces") to add stock without typing each model.
const OTHER = { c20: 'realme c20', 'k8.5': 'tecno ke5' };
// Quality is kept in the model name, so each quality has its own stock and price.
const QUALITY = /\s*\(?\b(crown|elite|wd)\b\)?\s*$/i;
const split = n => { const q = n.match(QUALITY)?.[1].toLowerCase(); return { base: n.replace(QUALITY, '').trim(), q: q ? (q === 'wd' ? 'WD' : q[0].toUpperCase() + q.slice(1)) : '' }; };
export function pasteStock() {
  const d = modal('Stock list paste karein', '<form><label>Har line me model, quantity, price<textarea name="list" rows="9" placeholder="👑 MI 9A - 2 - 530&#10;C55 (Elite) - 2 - 630"></textarea></label><button class="primary" value="stock">Stock aur price jodein</button><button value="price">Sirf price set karein (stock nahi badhega)</button></form>');
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter || $('.primary', d), only = btn.value === 'price'; if (btn.disabled) return; btn.disabled = true;
    try {
      const want = new Map(), skipped = [];
      for (const raw of e.target.elements.list.value.split('\n')) {
        const line = raw.replace(/\*/g, '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
        if (!line || /^(total|new stock)/i.test(line)) continue;
        const qtyLine = x => x.match(/^(.+?)\s*(?:[—–:=]|\s-|-\s)\s*(\d+)\s*(?:pieces?|pcs?\.?)?$/i) || x.match(/^(.+?)\s+(\d+)\s*(?:pieces?|pcs?\.?)$/i);
        const pm = line.match(/(?:\s*(?:[—–:=,@|]|\s-|-\s)\s*(?:₹|rs\.?)?|\s*(?:₹|rs\.?)|(?<=pieces|piece|pcs|pc))\s*(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|\/-)?$/i);
        const rest = pm ? line.slice(0, pm.index).trim() : '';
        let m = pm && qtyLine(rest), name, qty = 0, price = null;
        if (m) { name = m[1]; qty = Number(m[2]); price = Number(pm[1]); }
        else if (only && pm && rest) { name = rest; price = Number(pm[1]); }
        else if ((m = qtyLine(line))) { name = m[1]; qty = Number(m[2]); }
        if (!name || (only ? price === null : !qty)) { skipped.push(line); continue; }
        const part = split(name.trim()), q = part.q || (raw.includes('👑') ? 'Crown' : raw.includes('⚡') ? 'Elite' : '');
        name = part.base;
        const base = OTHER[name.toLowerCase()] || name.toLowerCase(), key = base + '|' + q, had = want.get(key);
        want.set(key, { name, base, q, qty: qty + (had?.qty || 0), rate: price === null ? had?.rate ?? null : Math.round(price * 100) });
      }
      if (!want.size) throw new Error('Koi line samajh nahi aayi. Aise likhein: MI 9A - 2');
      const used = new Set();
      const rows = [...want.values()].map(w => {
        const same = data.models.filter(x => {
          const n = split(x.name).base.toLowerCase(), br = (x.brand || '').toLowerCase() + ' ';
          return !used.has(x.id) && [w.base, w.name.toLowerCase(), w.base.split(' / ')[0]].some(k => k === n || br + k === n || k === br + n);
        });
        const old = same.find(x => split(x.name).q === w.q) || same.find(x => !split(x.name).q) || (!w.q && same.length === 1 ? same[0] : null);
        if (old) used.add(old.id);
        const title = old && !w.name.includes(' / ') ? split(old.name).base : w.name, q = w.q || (old ? split(old.name).q : '');
        const model = { ...(old || { id: uid(), brand: '', rate: null, price: null, notes: '' }), name: q ? `${title} (${q})` : title };
        if (w.rate !== null) model.rate = w.rate;
        return { ...w, old, model, renamed: old && old.name !== model.name };
      });
      const use = only ? rows.filter(r => r.old) : rows;
      if (only) skipped.push(...rows.filter(r => !r.old).map(r => r.name + ' (app me nahi hai)'));
      if (!use.length) throw new Error('Ye model app me nahi mile. Pehle stock jodein.');
      const total = use.reduce((n, r) => n + r.qty, 0);
      const text = use.map(r => `${esc(r.model.name)}: ${only ? '' : '+' + r.qty + ' '}${r.rate === null ? '' : money(r.rate)}${r.old ? '' : ' (naya model)'}`).join('<br>') + (only ? '' : `<br><b>Total ${total} pieces</b>`) + (skipped.length ? `<br>Ye lines chhoot jaayengi: ${esc(skipped.join('; '))}` : '');
      if (!await confirmBox(only ? 'Ye price set karein?' : 'Ye stock jodein?', text, { ok: only ? 'Set karein' : 'Jodein' })) return;
      const changed = use.filter(r => !r.old || r.old.archived || r.rate !== null || r.renamed);
      if (changed.length) await saveModels(changed.map(r => ({ model: { ...r.model, archived: false } })));
      if (!only) await addTxns([{ id: uid(), type: 'purchase', date: today(), lines: use.map(r => ({ modelId: r.model.id, qty: r.qty })), notes: 'List se joda' }]);
      d.close(); toast(only ? 'Price set ho gaye' : total + ' pieces stock me jud gaye'); dispatchEvent(new Event('rerender'));
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  };
}

// All installation rates on one screen. Past entries keep the rate they were saved with.
export function bulkRates() {
  const list = data.models.filter(m => !m.archived);
  const d = modal('Sabke price', `<form novalidate><label>Sab me ek hi price ₹<input name="all" type="number" min="0" inputmode="decimal" placeholder="Likhte hi sab me bhar jaayega"></label>${list.map(m => `<label>${esc(m.name)}<input data-id="${m.id}" type="number" min="0" step="0.01" inputmode="decimal" value="${m.rate != null ? m.rate / 100 : ''}"></label>`).join('')}<button class="primary">Sab price save karein</button></form>`);
  const boxes = [...d.querySelectorAll('[data-id]')];
  $('[name=all]', d).oninput = e => { if (e.target.value) boxes.forEach(b => b.value = e.target.value); };
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    try {
      if (boxes.some(b => b.validity.badInput || Number(b.value) < 0)) throw new Error('Price 0 ya usse zyada likhein.');
      await saveModels(list.map((m, i) => ({ model: { ...m, rate: boxes[i].value === '' ? null : Math.round(Number(boxes[i].value) * 100) } })));
      d.close(); toast('Price save ho gaye'); dispatchEvent(new Event('rerender'));
    } catch (err) { toast(err.message, true); }
  };
}
