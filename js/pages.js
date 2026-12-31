import * as S from './store.js';
import { data, today, uid } from './store.js';
import { compute, report, stockOf, shopOf, qtyOf, amountOf, paymentStatus, active, byTime, TYPES } from './ledger.js';
import { $, $$, esc, money, paise, date, icon, icons, empty, table, pill, toast, modal, confirmBox, download, toCSV, parseCSV, chart, SHOP_COLORS } from './ui.js';
import { entryForm, describe } from './forms.js';
import { hisaab, receipt, verifyPayment } from './hisaab.js';
import { remind, shaam, promised, pasteStock, bulkRates } from './hisaab.js';
import { setPin, removePin, hasPin } from './lock.js';
import { MY_STOCK } from './stocklist.js';

const go = () => dispatchEvent(new Event('rerender'));
const shopName = id => data.shops.find(s => s.id === id)?.name || (id ? '?' : 'Central');
const color = id => SHOP_COLORS[Math.max(0, data.shops.findIndex(s => s.id === id)) % SHOP_COLORS.length];
const dot = id => `<span class="dot" style="--c:${color(id)}"></span>`;
const liveShops = () => data.shops.filter(s => !s.archived);
const liveModels = () => data.models.filter(m => !m.archived);
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
const stat = (label, value, tone = '') => `<div class="stat ${tone}"><span>${label}</span><b>${value}</b></div>`;
const head = (title, actions = '') => `<div class="head"><h1>${title}</h1><div class="actions">${actions}</div></div>`;
const card = (title, body, cls = '') => `<section class="card ${cls}">${title ? `<h2>${title}</h2>` : ''}${body}</section>`;
const balance = b => b < 0 ? pill('Advance ' + money(-b), 'good') : b ? pill(money(b) + ' baaki', 'bad') : pill('Hisaab barabar', 'good');
const btn = (label, attrs, ic, cls = '') => `<button type="button" class="${cls}" ${attrs}>${ic ? icon(ic) : ''}${label}</button>`;
const on = (el, sel, fn) => $$(sel, el).forEach(b => b.onclick = () => Promise.resolve(fn(b.dataset)).catch(e => toast(e.message, true)));

/* ---------- ledger rows (shared by many pages) ---------- */
function ledger(list) {
  const status = paymentStatus(data.txns);
  return table(['Date', 'No.', 'Type', 'Shop', 'Details', ''], list.map(t => [
    date(t.date), '#' + t.no,
    TYPES[t.type] + (t.void ? ' ' + pill('Reversed', 'bad') : t.type === 'install' ? ' ' + pill(status[t.id].status, status[t.id].status === 'Paid' ? 'good' : status[t.id].status === 'Unpaid' ? 'bad' : 'warn') : ''),
    t.shopId ? dot(t.shopId) + esc(shopName(t.shopId)) : 'Central',
    `<span class="${t.void ? 'struck' : ''}">${describe(t)}</span>${t.notes ? `<small>${esc(t.notes)}</small>` : ''}`,
    btn('Open', `data-open="${t.id}"`, '', 'ghost small')
  ]), 'No entries yet.');
}
const wireLedger = el => el.addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) openTxn(b.dataset.open); });

function openTxn(id) {
  const t = data.txns.find(x => x.id === id);
  const history = data.audit.filter(a => a.txnId === id).sort((a, b) => a.at - b.at);
  const d = modal(`${TYPES[t.type]} #${t.no}`, `<p><b>${date(t.date)}</b>, ${esc(shopName(t.shopId))}</p><p>${describe(t)}</p>${t.notes ? `<p class="muted">${esc(t.notes)}</p>` : ''}
    <div class="actions">${t.void ? btn('Entry wapas laayein', 'data-restore', 'undo-2') : btn('Edit', 'data-edit', 'pencil') + btn('Entry cancel karein', 'data-void', 'ban', 'danger')}${t.shopId ? btn('Receipt', 'data-receipt', 'receipt') : ''}${t.type === 'payment' && !t.void && !t.verified ? btn('Verify payment', 'data-ok-pay', 'check') : ''}</div>
    <h3>History</h3><ul class="history">${history.map(a => `<li><b>${a.action}</b> ${new Date(a.at).toLocaleString('en-IN')}${a.reason ? ': ' + esc(a.reason) : ''}${a.action === 'edited' ? `<small>Before: ${date(a.before.date)}, ${esc(shopName(a.before.shopId))}, ${describe(a.before)}</small>` : ''}</li>`).join('')}</ul><div data-form></div>`);
  on(d, '[data-receipt]', () => { d.close(); receipt(id); });
  on(d, '[data-ok-pay]', async () => { if (await verifyPayment(id)) { d.close(); go(); } });
  on(d, '[data-edit]', () => entryForm($('[data-form]', d), t.type, { txn: t, done: () => { d.close(); go(); } }));
  on(d, '[data-void]', async () => {
    const linked = data.txns.filter(x => x.link === id && !x.void);
    const reason = await confirmBox('Reverse this entry?', 'Stock and balances will be recalculated. The entry stays in the ledger, marked as reversed.', { ok: 'Reverse', danger: true, reason: true });
    if (!reason) return;
    const ids = [id];
    if (linked.length && await confirmBox('Also reverse the payment?', `${money(sum(linked, x => x.amount))} was recorded with this installation. Reverse it only if the money was not received. Cancel keeps it as shop credit.`, { ok: 'Reverse payment too', danger: true })) ids.push(...linked.map(x => x.id));
    await S.setVoid(ids, true, reason); d.close(); toast('Entry reversed'); go();
  });
  on(d, '[data-restore]', async () => { await S.setVoid([id], false, 'Restored'); d.close(); toast('Entry restored'); go(); });
}

export function quickEntry(type, preset) {
  const d = modal(TYPES[type], '<div data-form></div>');
  entryForm($('[data-form]', d), type, { preset, done: () => { d.close(); go(); } });
  icons();
}
const wireQuick = el => on(el, '[data-quick]', d => quickEntry(d.quick, d.shop ? { shopId: d.shop } : {}));

/* ---------- monthly series ---------- */
function months(n = 6) {
  const d = new Date(); d.setDate(1);
  return Array.from({ length: n }, (_, i) => { const x = new Date(d.getFullYear(), d.getMonth() - (n - 1 - i), 1); return { key: today(x).slice(0, 7), label: x.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }) }; });
}
const monthSum = (key, type, f, shopId) => sum(active(data.txns).filter(t => t.type === type && t.date.startsWith(key) && (!shopId || t.shopId === shopId)), f);

/* ---------- pages ---------- */
function dashboard(el) {
  const s = compute(data.txns), ms = Object.values(s.models), shops = liveShops();
  const day = report(data.txns, today(), today());
  const tot = k => sum(ms, m => m[k]);
  const all = active(data.txns);
  const received = sum(all.filter(t => t.type === 'payment'), t => t.amount);
  const held = sum(Object.values(s.shops), x => x.held);
  const due = sum(Object.values(s.shops), x => Math.max(0, x.balance));
  el.innerHTML = `<section class="hero">Bazaar me baaki paisa<b>${money(due)}</b>Aaj mila ${money(day.received)}, ab tak kul ${money(received)}</section>
    <p class="muted">Aaj: ${date(today())}</p><div class="quick">${btn('Shaam ka hisaab', 'data-shaam', 'clipboard-check', 'primary')}${btn('Folder dena', 'data-quick="issue"', 'truck')}${btn('Folder laga', 'data-quick="install"', 'wrench')}${btn('Paisa mila', 'data-quick="payment"', 'indian-rupee')}</div>` +
    card('Dukaan khata', shops.map(x => { const v = shopOf(s, x.id), t = v.charges + v.openingDue; return `<div class="khata"><p><b>${dot(x.id)}${esc(x.name)}</b>${balance(v.balance)}</p><div class="meter" style="${t ? '' : 'visibility:hidden'}"><i style="width:${t ? Math.min(100, v.paid / t * 100) : 0}%"></i></div><p>${v.held} folder dukaan par ${remind(x, v.balance)}</p>${promised(x.id, v.balance)}</div>`; }).join('') + '<p><a href="#/hisaab">Poora hisaab dekhein</a></p>') +
    `<div class="stats">${stat('Central stock', tot('central'))}${stat('Dukaano par', held)}${stat('Aaj lage', day.installed, 'hot')}${stat('Aaj ka kaam', money(day.amount), 'hot')}</div>
    <details><summary>Charts dekhein</summary><div class="cols">${card('Dukaan ke hisaab se lage', '<div class="chart" id="c1"></div>')}${card('Dukaan ke hisaab se payment', '<div class="chart" id="c2"></div>')}
    ${card('Pichhle 14 din', '<div class="chart" id="c3"></div>')}${card('Stock ka aana-jaana', '<div class="chart" id="c4"></div>')}
    ${card('Mahine ka business', '<div class="chart" id="c5"></div>', 'wide')}</div></details>`;
  wireQuick(el);
  on(el, '[data-shaam]', () => { shaam(); icons(); });
  const names = shops.map(x => x.name), colors = shops.map(x => color(x.id));
  chart($('#c1'), { labels: names, series: [{ label: 'Installed', data: shops.map(x => shopOf(s, x.id).installed), colors, color: colors[0] }] });
  chart($('#c2'), { cash: true, labels: names, series: [{ label: 'Received', data: shops.map(x => shopOf(s, x.id).paid), colors, color: colors[1] }] });
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return today(d); });
  chart($('#c3'), { type: 'line', labels: days.map(d => d.slice(8) + '/' + d.slice(5, 7)), series: [{ label: 'Installed', color: '#d9771e', data: days.map(d => sum(all.filter(t => t.type === 'install' && t.date === d), qtyOf)) }] });
  const m = months();
  chart($('#c4'), { labels: m.map(x => x.label), series: [['purchase', 'Purchased', '#5b6ee1'], ['issue', 'Issued', '#12877c'], ['install', 'Installed', '#d9771e'], ['return', 'Returned', '#b8456b']].map(([ty, label, c]) => ({ label, color: c, data: m.map(x => monthSum(x.key, ty, qtyOf)) })) });
  chart($('#c5'), { cash: true, labels: m.map(x => x.label), series: [{ label: 'Work amount', color: '#d9771e', data: m.map(x => monthSum(x.key, 'install', amountOf)) }, { label: 'Received', color: '#12877c', data: m.map(x => monthSum(x.key, 'payment', t => t.amount)) }] });
}

function stock(el) {
  const s = compute(data.txns);
  el.innerHTML = head('Stock', btn('List paste karein', 'data-paste', 'clipboard-paste', 'primary') + btn('Naya stock jodein', 'data-quick="purchase"', 'package-plus', 'primary') + btn('Adjust', 'data-quick="adjust"', 'sliders-horizontal') + btn('Inspection result', 'data-quick="inspect"', 'search-check')) +
    card('', table(['Model', 'Opening', 'Purchased', 'Central', 'Issued', 'In shops', 'Installed', 'Returned', 'Damaged', 'To inspect', 'Stock value'], data.models.filter(m => !m.archived || stockOf(s, m.id).central).map(m => {
      const x = stockOf(s, m.id);
      return [`<b>${esc(m.name)}</b><small>${esc(m.brand)}</small>`, x.opening, x.purchased, pill(x.central, x.central ? 'good' : 'bad'), x.issued, sum(Object.values(x.held), v => v), x.installed, x.returned, x.damaged, x.inspect, m.price != null ? money(m.price * x.central) : '-'];
    }), 'No folder models yet. Add them on the Folder Models page.'));
  on(el, '[data-paste]', () => { pasteStock(); icons(); });
  wireQuick(el);
}

function modelDialog(m) {
  const opening = m && active(data.txns).find(t => t.type === 'opening' && t.lines[0].modelId === m.id)?.lines[0].qty;
  const v = p => p != null ? p / 100 : '';
  const d = modal(m ? 'Edit model' : 'Model jodein', `<form><label>Model name<input name="name" required maxlength="60" value="${esc(m?.name)}"></label><label>Brand<input name="brand" maxlength="40" value="${esc(m?.brand)}"></label>
    <label>Opening stock<input name="opening" type="number" min="0" step="1" value="${opening || 0}"></label>
    <div class="grid2"><label>Purchase price ₹ (optional)<input name="price" type="number" min="0" step="0.01" value="${v(m?.price)}"></label><label>Installation rate ₹ (optional)<input name="rate" type="number" min="0" step="0.01" value="${v(m?.rate)}"></label></div>
    <label>Notes<input name="notes" maxlength="200" value="${esc(m?.notes)}"></label><button class="primary">Model save karein</button></form>`);
  $('form', d).onsubmit = async e => {
    e.preventDefault(); const f = e.target.elements;
    const opt = x => x.value === '' ? null : paise(x.value);
    try {
      await S.saveModels([{ openingQty: Number(f.opening.value || 0), model: { id: m?.id || uid(), name: f.name.value.trim(), brand: f.brand.value.trim(), price: opt(f.price), rate: opt(f.rate), notes: f.notes.value.trim() } }]);
      d.close(); toast('Model saved'); go();
    } catch (err) { toast(err.message, true); }
  };
}
const CSV_HEAD = ['name', 'brand', 'openingStock', 'purchasePrice', 'installRate', 'notes', 'centralStock'];
function exportModels() {
  const s = compute(data.txns);
  download(`folder-models-${today()}.csv`, toCSV([CSV_HEAD, ...liveModels().map(m => [m.name, m.brand, stockOf(s, m.id).opening, m.price != null ? m.price / 100 : '', m.rate != null ? m.rate / 100 : '', m.notes, stockOf(s, m.id).central])]), 'text/csv');
}
async function importModels(file) {
  const [h, ...rows] = parseCSV(await file.text());
  const col = n => h.findIndex(x => x.trim().toLowerCase() === n.toLowerCase());
  if (col('name') < 0) throw new Error('The CSV needs a "name" column.');
  const get = (r, n) => (r[col(n)] ?? '').trim().replace(/^'(?=[=+@-])/, '');
  const num = x => { if (x === '') return null; const p = paise(x); if (!(p >= 0)) throw new Error(`"${x}" is not a valid price.`); return p; };
  const have = new Set(data.models.map(m => (m.brand + '|' + m.name).toLowerCase()));
  const items = [];
  for (const r of rows) {
    const name = get(r, 'name'), brand = get(r, 'brand');
    if (!name || have.has((brand + '|' + name).toLowerCase())) continue;
    have.add((brand + '|' + name).toLowerCase());
    items.push({ openingQty: Number(get(r, 'openingStock') || 0), model: { id: uid(), name, brand, price: num(get(r, 'purchasePrice')), rate: num(get(r, 'installRate')), notes: get(r, 'notes') } });
  }
  if (!await confirmBox('Import models', `${items.length} new model(s) will be added. ${rows.length - items.length} blank or existing row(s) will be skipped.`, { ok: 'Import' })) return;
  await S.saveModels(items); toast('Import complete'); go();
}
const pickFile = (accept, fn) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => Promise.resolve(fn(i.files[0])).catch(e => toast(e.message, true)); i.click(); };

// Names already in the app are skipped, so pressing twice never doubles the stock.
const missingStock = () => data.models.length ? [] : MY_STOCK.filter(([n, , , old]) => !data.models.some(m => [n, old].some(x => x?.toLowerCase() === m.name.toLowerCase())));
async function addMyStock() {
  const list = missingStock(), pieces = sum(list, x => x[2]);
  if (!await confirmBox('Add my stock list', `${list.length} model(s), ${pieces} piece(s) will be added as opening stock. Models already in the app are not changed.`, { ok: 'Add stock' })) return;
  await S.saveModels(list.map(([name, brand, openingQty]) => ({ openingQty, model: { id: uid(), name, brand, rate: null, price: null, notes: '' } })));
  toast('Stock added'); go();
}
function models(el) {
  const brands = [...new Set(liveModels().map(m => m.brand).filter(Boolean))].sort();
  el.innerHTML = head('Folder models', btn('Sabke price', 'data-rates', 'indian-rupee', 'primary') + btn('Model jodein', 'data-new', 'plus', 'primary') + (missingStock().length ? btn('Add my stock list', 'data-mine', 'list-plus') : '') + btn('Import CSV', 'data-imp', 'upload') + btn('Export CSV', 'data-exp', 'download')) +
    `<div class="filters"><input type="search" id="q" placeholder="Search model"><select id="brand"><option value="">All brands</option>${brands.map(b => `<option>${esc(b)}</option>`).join('')}</select></div><div id="list"></div>`;
  const draw = () => {
    const q = $('#q').value.toLowerCase(), b = $('#brand').value, s = compute(data.txns);
    const list = liveModels().filter(m => (m.name + ' ' + m.brand).toLowerCase().includes(q) && (!b || m.brand === b));
    $('#list').innerHTML = list.length ? `<div class="tiles">${list.map(m => `<article class="card"><h3>${esc(m.name)}</h3><p class="muted">${esc(m.brand || 'No brand')}</p><p>${pill(stockOf(s, m.id).central + ' in central', stockOf(s, m.id).central ? 'good' : 'bad')} ${m.rate != null ? pill('Rate ' + money(m.rate)) : ''}</p>${m.notes ? `<small>${esc(m.notes)}</small>` : ''}<div class="actions">${btn('Edit', `data-edit="${m.id}"`, 'pencil', 'ghost small')}${btn('Delete', `data-del="${m.id}"`, 'trash-2', 'ghost small')}</div></article>`).join('')}</div>`
      : empty('smartphone', 'No models found', 'Add your first folder model, or change the search.');
    on($('#list'), '[data-edit]', d => modelDialog(data.models.find(m => m.id === d.edit)));
    on($('#list'), '[data-del]', async d => {
      if (!await confirmBox('Delete this model?', 'If it has history, it is only hidden so old reports stay correct.', { ok: 'Delete', danger: true })) return;
      toast('Model ' + await S.removeItem('models', d.del)); go();
    });
    icons();
  };
  $('#q').oninput = draw; $('#brand').onchange = draw; draw();
  on(el, '[data-rates]', () => { bulkRates(); icons(); });
  on(el, '[data-new]', () => modelDialog());
  on(el, '[data-mine]', addMyStock);
  on(el, '[data-exp]', exportModels);
  on(el, '[data-imp]', () => pickFile('.csv,text/csv', importModels));
}

function shopDialog(shop) {
  const d = modal(shop ? 'Rename shop' : 'Dukaan jodein', `<form><label>Dukaan ka naam<input name="name" maxlength="40" required value="${esc(shop?.name)}"></label><label>WhatsApp number<input name="phone" inputmode="tel" maxlength="15" value="${esc(shop?.phone)}"></label><button class="primary">Dukaan save karein</button></form>`);
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    try { await S.saveShop({ ...(shop || { id: uid(), order: Date.now() }), name: e.target.elements.name.value.trim(), phone: e.target.elements.phone.value.trim() }); d.close(); toast('Shop saved'); go(); }
    catch (err) { toast(err.message, true); }
  };
}
let openShop;
function shops(el) {
  const s = compute(data.txns);
  if (!liveShops().some(x => x.id === openShop)) openShop = liveShops()[0]?.id;
  el.innerHTML = head('Shop management', btn('Dukaan jodein', 'data-new', 'plus', 'primary')) +
    `<div class="tiles">${liveShops().map(x => { const v = shopOf(s, x.id); return `<article class="card shopcard ${x.id === openShop ? 'on' : ''}" style="--c:${color(x.id)}"><h2>${esc(x.name)}</h2><p>${balance(v.balance)}</p>
      <dl>${[['Received', v.received], ['Installed', v.installed], ['Returned', v.returned], ['Damaged', v.damaged], ['In hand now', v.held], ['Work amount', money(v.charges)], ['Opening due', money(v.openingDue)], ['Paid', money(v.paid)], ['Last entry', v.last ? date(v.last.date) : 'None']].map(([k, w]) => `<dt>${k}</dt><dd>${w}</dd>`).join('')}</dl>
      <div class="actions">${btn('Ledger', `data-ledger="${x.id}"`, 'list', 'small')}${btn('Naam / number', `data-edit="${x.id}"`, 'pencil', 'ghost small')}${btn('Delete', `data-del="${x.id}"`, 'trash-2', 'ghost small')}</div>
      <div class="actions">${btn('Stock already at shop', `data-quick="shop_opening" data-shop="${x.id}"`, '', 'ghost small')}${btn('Old due', `data-quick="due_opening" data-shop="${x.id}"`, '', 'ghost small')}</div></article>`; }).join('')}</div>` +
    (openShop ? card(`${esc(shopName(openShop))}: folders in hand`, table(['Model', 'Quantity'], data.models.map(m => [m, stockOf(s, m.id).held[openShop] || 0]).filter(x => x[1]).map(([m, q]) => [esc(m.name), q]), 'This shop holds no folders.')) +
      card(`${esc(shopName(openShop))}: full history`, ledger(data.txns.filter(t => t.shopId === openShop).sort(byTime).reverse())) : '');
  wireQuick(el);
  on(el, '[data-new]', () => shopDialog());
  on(el, '[data-edit]', d => shopDialog(data.shops.find(x => x.id === d.edit)));
  on(el, '[data-ledger]', d => { openShop = d.ledger; go(); });
  on(el, '[data-del]', async d => {
    const v = shopOf(s, d.del);
    if (v.held || v.balance) throw new Error('Return the stock and settle the balance before removing this shop.');
    if (await confirmBox('Remove this shop?', 'If it has history, it is only hidden so old reports stay correct.', { ok: 'Remove', danger: true })) { toast('Shop ' + await S.removeItem('shops', d.del)); go(); }
  });
}

const entryPage = (title, types, extra) => el => {
  let type = types[0];
  const draw = () => {
    el.innerHTML = head(title) + (types.length > 1 ? `<div class="tabs">${types.map(t => btn(TYPES[t], `data-tab="${t}"`, '', t === type ? 'on' : 'ghost')).join('')}</div>` : '') +
      `<div class="split">${card('', '<div data-form></div>')}<div>${extra ? extra() : ''}${card('Haal ki entries', ledger(data.txns.filter(t => types.includes(t.type)).sort(byTime).reverse().slice(0, 15)))}</div></div>`;
    entryForm($('[data-form]', el), type, { done: go });
    on(el, '[data-tab]', d => { type = d.tab; draw(); icons(); });
  };
  draw();
};
const balances = () => { const s = compute(data.txns); return card('Dukaan ka baaki', table(['Shop', 'Work + old due', 'Paid', 'Balance'], liveShops().map(x => { const v = shopOf(s, x.id); return [dot(x.id) + esc(x.name), money(v.charges + v.openingDue), money(v.paid), balance(v.balance)]; }))); };

function reportView(el, from, to, monthly) {
  const r = report(data.txns, from, to);
  const rows = liveShops().concat(data.shops.filter(s => s.archived && r.shops[s.id])).map(x => {
    const d = r.shops[x.id] || {}, e = shopOf(r.end, x.id);
    return [dot(x.id) + esc(x.name), d.issued || 0, d.installed || 0, d.returned || 0, money(d.amount || 0), money(d.received || 0), e.held, balance(e.balance)];
  });
  let perDay = '';
  if (monthly) {
    const days = [...new Set(r.txns.map(t => t.date))];
    perDay = card('Day by day', table(['Date', 'Issued', 'Installed', 'Returned', 'Work amount', 'Received', 'Closing stock'], days.map(d => { const x = report(data.txns, d, d); return [date(d), x.issued, x.installed, x.returned, money(x.amount), money(x.received), x.closing]; })));
  }
  el.innerHTML = `<p class="printonly"><b>${esc(data.meta.business || 'Folder Manager Pro')}</b>, report for ${date(from)}${from === to ? '' : ' to ' + date(to)}</p>
    <div class="stats">${[['Opening stock', r.opening], ['New stock', r.purchased], ['Issued', r.issued], ['Installed', r.installed], ['Returned', r.returned], ['Good stock back', r.goodIn], ['Central damage', r.centralDamage], ['Adjustment', r.adjusted], ['Closing central stock', r.closing], ['Installation amount', money(r.amount)], ['Payment received', money(r.received)], ['Outstanding', money(r.outstanding)], ['Advance held', money(r.advance)]].map(x => stat(...x)).join('')}</div>
    ${card('Shop-wise', table(['Shop', 'Issued', 'Installed', 'Returned', 'Amount', 'Received', 'In hand', 'Balance'], rows))}${perDay}${card('Entries', ledger(r.txns))}`;
  icons();
}
const reportPage = monthly => el => {
  el.innerHTML = head(monthly ? 'Mahine ki report' : 'Roz ki report', btn('Print / Save PDF', 'data-print', 'printer', 'primary') + btn('Export CSV', 'data-csv', 'download')) +
    `<div class="filters"><input type="${monthly ? 'month' : 'date'}" id="when" value="${monthly ? today().slice(0, 7) : today()}" aria-label="Report period"></div><div id="rep"></div>`;
  const range = () => { const v = $('#when').value || (monthly ? today().slice(0, 7) : today()); if (!monthly) return [v, v]; const [y, m] = v.split('-').map(Number); return [v + '-01', today(new Date(y, m, 0))]; };
  const draw = () => reportView($('#rep'), ...range(), monthly);
  $('#when').onchange = draw; draw(); wireLedger($('#rep'));
  on(el, '[data-print]', () => print());
  on(el, '[data-csv]', () => exportLedger(report(data.txns, ...range()).txns, `report-${range()[0]}.csv`));
};

function analytics(el) {
  const s = compute(data.txns), list = liveShops(), m = months();
  el.innerHTML = head('Dukaan analysis') + `<div class="cols">${card('Folders installed per month', '<div class="chart" id="a1"></div>', 'wide')}${card('Work amount per month', '<div class="chart" id="a2"></div>', 'wide')}${card('Collected and pending', '<div class="chart" id="a3"></div>', 'wide')}</div>` +
    card('Comparison', table(['Shop', 'Folders used', 'Business', 'Collected', 'Pending', 'In hand'], list.map(x => { const v = shopOf(s, x.id); return [dot(x.id) + esc(x.name), v.installed, money(v.charges), money(v.paid), balance(v.balance), v.held]; }))) +
    card('Installation history', ledger(data.txns.filter(t => t.type === 'install').sort(byTime).reverse()));
  const per = (type, f) => list.map(x => ({ label: x.name, color: color(x.id), data: m.map(k => monthSum(k.key, type, f, x.id)) }));
  chart($('#a1'), { labels: m.map(k => k.label), series: per('install', qtyOf) });
  chart($('#a2'), { cash: true, labels: m.map(k => k.label), series: per('install', amountOf) });
  chart($('#a3'), { cash: true, labels: list.map(x => x.name), series: [{ label: 'Collected', color: '#12877c', data: list.map(x => shopOf(s, x.id).paid) }, { label: 'Pending', color: '#b8456b', data: list.map(x => Math.max(0, shopOf(s, x.id).balance)) }] });
}

function exportLedger(list, name) {
  const n = S.names();
  download(name, toCSV([['no', 'date', 'type', 'shop', 'model', 'quantity', 'rate', 'amount', 'method', 'reference', 'condition', 'status', 'notes', 'paid_by', 'verified'],
    ...list.flatMap(t => (t.lines || [null]).map(l => [t.no, t.date, TYPES[t.type], t.shopId ? n[t.shopId] : '', l ? n[l.modelId] : '', l?.qty ?? '', l?.rate != null ? l.rate / 100 : '', l ? (l.rate != null ? l.qty * l.rate / 100 : '') : t.amount / 100, t.method, t.ref, t.cond, t.void ? 'reversed' : 'active', t.notes, t.payer, t.type === 'payment' ? (t.verified ? 'yes' : 'no') : '']))]), 'text/csv');
}
const matches = (t, q) => {
  const n = S.names();
  return [t.date, date(t.date), '#' + t.no, TYPES[t.type], n[t.shopId], t.payer, t.notes, t.ref, t.method, ...(t.lines || []).map(l => n[l.modelId]), amountOf(t) ? String(amountOf(t) / 100) : ''].join(' ').toLowerCase().includes(q.toLowerCase());
};
function ledgerPage(el) {
  const sel = (id, label, list) => `<select id="${id}" aria-label="${label}"><option value="">${label}</option>${list.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select>`;
  el.innerHTML = head('Saari entries', btn('Export CSV', 'data-csv', 'download')) + `<div class="filters"><input type="search" id="q" placeholder="Search"><label>From<input type="date" id="from"></label><label>To<input type="date" id="to"></label>
    ${sel('shop', 'All shops', data.shops.map(s => [s.id, s.name]))}${sel('model', 'All models', data.models.map(m => [m.id, m.name]))}${sel('type', 'All types', Object.entries(TYPES))}</div><div id="list"></div>`;
  let shown = [], limit = 100;
  const draw = () => {
    const v = id => $('#' + id).value;
    shown = data.txns.filter(t => (!v('from') || t.date >= v('from')) && (!v('to') || t.date <= v('to')) && (!v('shop') || t.shopId === v('shop')) && (!v('model') || t.lines?.some(l => l.modelId === v('model'))) && (!v('type') || t.type === v('type')) && (!v('q') || matches(t, v('q')))).sort(byTime).reverse();
    $('#list').innerHTML = card(`${shown.length} entries`, ledger(shown.slice(0, limit)) + (shown.length > limit ? btn('Show more', 'data-more') : ''));
    on($('#list'), '[data-more]', () => { limit += 200; draw(); });
    icons();
  };
  $$('.filters :is(input,select)', el).forEach(i => i.oninput = draw); draw(); wireLedger($('#list'));
  on(el, '[data-csv]', () => exportLedger(shown, `ledger-${today()}.csv`));
}

function search(el, q = '') {
  el.innerHTML = head('Search') + `<div class="filters"><input type="search" id="q" placeholder="Model, shop, payment ref, date (2026-12-31)" value="${esc(q)}"></div><div id="res"></div>`;
  const draw = () => {
    const v = $('#q').value.trim().toLowerCase();
    if (!v) { $('#res').innerHTML = '<p class="muted">Type to search models, shops, transactions, payments and dates.</p>'; return; }
    const ms = data.models.filter(m => (m.name + ' ' + m.brand).toLowerCase().includes(v));
    const ss = data.shops.filter(s => s.name.toLowerCase().includes(v));
    const st = compute(data.txns);
    $('#res').innerHTML = (ms.length ? card('Models', table(['Model', 'Brand', 'Central stock'], ms.map(m => [esc(m.name), esc(m.brand), stockOf(st, m.id).central]))) : '') +
      (ss.length ? card('Shops', table(['Shop', 'In hand', 'Balance'], ss.map(s => [esc(s.name), shopOf(st, s.id).held, balance(shopOf(st, s.id).balance)]))) : '') +
      card('Transactions', ledger(data.txns.filter(t => matches(t, v)).sort(byTime).reverse().slice(0, 100)));
    icons();
  };
  $('#q').oninput = draw; draw(); wireLedger($('#res')); $('#q').focus();
}

async function doBackup() {
  download(`folder-manager-backup-${today()}.json`, JSON.stringify(S.backup()), 'application/json');
  await S.saveMeta({ lastBackup: new Date().toISOString() });
}
export async function restoreFrom(file) {
  const json = JSON.parse(await file.text().then(x => x || 'null'));
  const count = json?.data?.txns?.length ?? 0;
  if (data.meta.setup) {
    if (!await confirmBox('Replace all data?', `Your current ${data.txns.length} entries will be REPLACED by the ${count} entries in this file (saved ${esc((json?.exportedAt || '').slice(0, 10))}). A backup of current data is downloaded first.`, { ok: 'Replace data', danger: true })) return;
    await doBackup();
  }
  await S.restore(json); toast('Data restored'); location.hash = '#/dashboard'; go();
}
function backupPage(el) {
  el.innerHTML = head('Backup') +
    card('Backup', `<p>Last backup: <b>${data.meta.lastBackup ? new Date(data.meta.lastBackup).toLocaleString('en-IN') : 'Never'}</b></p><p class="muted">Your data is stored only in this browser on this device. Download a backup often and keep it in Drive or send it to yourself.</p><div class="actions">${btn('Backup download karein', 'data-b', 'download', 'primary')}${btn('Backup se wapas laayein', 'data-r', 'upload', 'danger')}</div>`) +
    card('CSV', `<div class="actions">${btn('Export ledger', 'data-l', 'file-spreadsheet')}${btn('Export models', 'data-m', 'file-spreadsheet')}${btn('Import models', 'data-i', 'upload')}</div><p class="muted">For printable PDF, open a Daily or Monthly report and choose Print / Save PDF.</p>`) +
    card('Integrity check', `${btn('Check database', 'data-c', 'shield-check')}<div id="chk"></div>`);
  on(el, '[data-b]', async () => { await doBackup(); go(); });
  on(el, '[data-r]', () => pickFile('.json,application/json', restoreFrom));
  on(el, '[data-l]', () => exportLedger(data.txns.slice().sort(byTime), `ledger-${today()}.csv`));
  on(el, '[data-m]', exportModels);
  on(el, '[data-i]', () => pickFile('.csv,text/csv', importModels));
  on(el, '[data-c]', () => { const p = S.integrity(); $('#chk').innerHTML = p.length ? `<p>${pill(p.length + ' problem(s)', 'bad')}</p><ul>${p.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${pill('All ' + data.txns.length + ' entries are consistent', 'good')}</p>`; });
}

function settings(el) {
  const hidden = [...data.shops.filter(x => x.archived).map(x => ['shops', x]), ...data.models.filter(x => x.archived).map(x => ['models', x])];
  el.innerHTML = head('Settings') +
    card('Business', `<form id="biz"><label>Business name<input name="business" maxlength="60" value="${esc(data.meta.business)}"></label><button class="primary">Save name</button></form>`) +
    card('PIN lock', `<div class="actions">${btn(hasPin() ? 'PIN badlein' : 'PIN lagayein', 'data-pin', 'lock', 'primary')}${hasPin() ? btn('PIN hatayein', 'data-nopin', '', 'danger') : ''}</div><p class="muted">Ye sirf app ki screen lock karta hai.</p>`) +
    card('Appearance', btn('Switch dark / light', 'data-theme-toggle', 'sun-moon')) +
    card('Shops and rates', '<p>Rename or add shops in <a href="#/shops">Shop management</a>. Set each model’s installation rate in <a href="#/models">Folder models</a>.</p>') +
    card('Install on Android', '<p>Open this site in Chrome, tap the ⋮ menu, then "Add to Home screen" or "Install app".</p>') +
    (hidden.length ? card('Hidden items', table(['Name', ''], hidden.map(([s, x]) => [esc(x.name), btn('Show again', `data-un="${x.id}" data-s="${s}"`, '', 'small')]))) : '');
  on(el, '[data-pin]', setPin);
  on(el, '[data-nopin]', async () => { if (await confirmBox('PIN hatayein?', 'App bina PIN ke khulega.', { ok: 'Hatayein', danger: true })) { removePin(); go(); } });
  $('#biz').onsubmit = async e => { e.preventDefault(); await S.saveMeta({ business: e.target.elements.business.value.trim() }); toast('Saved'); go(); };
  on(el, '[data-un]', async d => { await S.restoreItem(d.s, d.un); go(); });
}

export const PAGES = {
  dashboard: ['Home', 'layout-dashboard', dashboard],
  hisaab: ['Dukaan hisaab', 'receipt', hisaab],
  stock: ['Stock', 'boxes', el => { stock(el); }],
  models: ['Folder model', 'smartphone', models],
  shops: ['Dukaanein', 'store', el => { shops(el); wireLedger(el.lastElementChild); }],
  issue: ['Folder dena', 'truck', el => { entryPage('Folder dena', ['issue'])(el); wireLedger(el); }],
  install: ['Folder laga', 'wrench', el => { entryPage('Folder laga', ['install'])(el); wireLedger(el); }],
  payment: ['Payment', 'indian-rupee', el => { entryPage('Payment', ['payment'], balances)(el); wireLedger(el); }],
  returns: ['Wapsi aur kharab', 'undo-2', el => { entryPage('Wapsi aur kharab', ['return', 'damage', 'inspect'])(el); wireLedger(el); }],
  daily: ['Roz ki report', 'calendar-days', reportPage(false)],
  monthly: ['Mahine ki report', 'calendar-range', reportPage(true)],
  analytics: ['Dukaan analysis', 'bar-chart-3', el => { analytics(el); wireLedger(el.lastElementChild); }],
  ledger: ['Saari entries', 'scroll-text', ledgerPage],
  backup: ['Backup', 'database-backup', backupPage],
  settings: ['Setting', 'settings', settings],
  search: ['Khojein', 'search', search]
};
