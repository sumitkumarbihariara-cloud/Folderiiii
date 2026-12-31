import * as S from './store.js';
import { data, uid } from './store.js';
import { $, $$, esc, paise, icon, icons, toast, clearCharts } from './ui.js';
import { PAGES, restoreFrom } from './pages.js';
import { MY_STOCK } from './stocklist.js';
import { lock } from './lock.js';

const theme = t => { document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch {} };
try { theme(localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')); } catch { theme('light'); }

const link = k => `<a href="#/${k}" data-nav="${k}">${icon(PAGES[k][1])}<span>${PAGES[k][0]}</span></a>`;
const BOTTOM = [['dashboard', 'Home'], ['hisaab', 'Hisaab'], ['install', 'Install'], ['issue', 'Issue'], ['payment', 'Payment']];

function shell() {
  $('#side').innerHTML = `<p class="brand">${esc(data.meta.business || 'Folder Manager Pro')}</p>` + Object.keys(PAGES).filter(k => k !== 'search').map(link).join('');
  $('#bottom').innerHTML = BOTTOM.map(([k, l]) => `<a href="#/${k}" data-nav="${k}">${icon(PAGES[k][1])}<span>${l}</span></a>`).join('') + `<button type="button" id="more">${icon('menu')}<span>Aur</span></button>`;
  $('#title').textContent = data.meta.business || 'Folder Manager Pro';
  $('#more').onclick = () => document.body.classList.toggle('menu');
}
function render() {
  if (!data.meta.setup) return wizard();
  document.body.classList.remove('setup', 'menu');
  shell(); clearCharts();
  const key = location.hash.slice(2) in PAGES ? location.hash.slice(2) : 'dashboard';
  const main = document.createElement('main'); main.id = 'main';
  $('#main').replaceWith(main); // fresh element per page so old listeners never pile up
  PAGES[key][2](main);
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === key));
  icons();
}

function wizard() {
  document.body.classList.add('setup');
  const main = $('#main');
  const shopRow = i => `<div class="grid2"><label>Shop ${i} name<input name="shop" maxlength="40" value="Shop ${i}"></label><label>Old pending amount ₹ (optional)<input name="due" type="number" min="0" step="0.01"></label></div>`;
  const modelRow = ([n, b, q] = ['', '', '']) => `<div class="wrow"><input name="model" value="${esc(n)}" placeholder="Model, e.g. Realme C55" aria-label="Model name"><input name="brand" value="${esc(b)}" placeholder="Brand" aria-label="Brand"><input name="qty" type="number" min="0" step="1" value="${q}" placeholder="Opening qty" aria-label="Opening quantity"><input name="rate" type="number" min="0" step="0.01" placeholder="Rate ₹" aria-label="Installation rate"></div>`;
  main.innerHTML = `<div class="wizard"><h1>Set up your folder register</h1><p class="muted">Everything except shop names can be skipped and added later.</p>
    <form id="wiz"><section class="card"><label>Business name (optional)<input name="business" maxlength="60"></label>${[1, 2, 3].map(shopRow).join('')}</section>
    <section class="card"><h2>Folder models you have now</h2><div id="rows">${MY_STOCK.map(modelRow).join('')}</div><button type="button" class="ghost" id="addrow">${icon('plus')} Add row</button></section>
    <button class="primary">Start using the app</button> <button type="button" class="ghost" id="wrestore">Restore a backup instead</button></form></div>`;
  $('#addrow').onclick = () => $('#rows').insertAdjacentHTML('beforeend', modelRow());
  $('#wrestore').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json'; i.onchange = () => restoreFrom(i.files[0]).catch(e => toast(e.message, true)); i.click(); };
  $('#wiz').onsubmit = async e => {
    e.preventDefault();
    const btn = $('.primary', e.target); btn.disabled = true;
    try {
      const shopNames = $$('[name=shop]').map(x => x.value.trim());
      if (shopNames.some(n => !n) || new Set(shopNames.map(n => n.toLowerCase())).size < 3) throw new Error('Give each of the three shops a different name.');
      const dues = $$('[name=due]').map(x => x.value === '' ? 0 : paise(x.value));
      if (dues.some(d => !(d >= 0))) throw new Error('Pending amounts cannot be negative.');
      const items = $$('.wrow').map(r => { const [n, b, q, rate] = $$('input', r).map(i => i.value.trim()); return n ? { openingQty: Number(q || 0), model: { id: uid(), name: n, brand: b, rate: rate === '' ? null : paise(rate), price: null, notes: '' } } : null; }).filter(Boolean);
      // Validate models before anything is written.
      if (items.some(i => !Number.isInteger(i.openingQty) || i.openingQty < 0 || (i.model.rate !== null && !(i.model.rate >= 0)))) throw new Error('Check quantities and rates: no negative or decimal quantities.');
      if (new Set(items.map(i => (i.model.brand + '|' + i.model.name).toLowerCase())).size < items.length) throw new Error('The same model is listed twice.');
      for (const old of data.shops) await S.removeItem('shops', old.id);
      const shops = shopNames.map((name, i) => ({ id: uid(), name, order: i }));
      for (const s of shops) await S.saveShop(s);
      const have = new Set(data.models.map(m => (m.brand + '|' + m.name).toLowerCase()));
      await S.saveModels(items.filter(i => !have.has((i.model.brand + '|' + i.model.name).toLowerCase())));
      const opening = shops.map((s, i) => dues[i] ? { id: uid(), type: 'due_opening', date: S.today(), shopId: s.id, amount: dues[i], notes: 'Added at setup' } : null).filter(Boolean);
      if (opening.length) await S.addTxns(opening);
      await S.saveMeta({ setup: true, business: e.target.elements.business.value.trim() });
      navigator.storage?.persist?.();
      location.hash = '#/dashboard'; render();
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
  icons();
}

addEventListener('hashchange', () => { $$('dialog:not(#lock)').forEach(d => d.close()); render(); scrollTo(0, 0); });
addEventListener('rerender', () => { const y = scrollY; render(); scrollTo(0, y); });
document.addEventListener('click', e => {
  if (e.target.closest('[data-theme-toggle]')) { theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); render(); }
  if (e.target.closest('#side a')) document.body.classList.remove('menu');
});
// Keep other open tabs current, but never wipe a form someone is filling in.
S.onExternalChange(async () => { await S.load(); if (!$('dialog') && !$('form.entry')) render(); else toast('Data changed in another tab.'); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
navigator.storage?.persist?.();
lock();
let day = S.today();
function newDay() {
  const now = S.today(); if (now === day) return;
  for (const i of $$('input[type=date]')) {
    if (i.form?.elements.why || i.name === 'promise') continue;
    if (i.max === day) i.max = now;
    if (i.value === day) i.value = now;
  }
  day = now;
  if (!$('dialog:not(#lock)') && !$('form.entry')) render();
}
setInterval(newDay, 30000);
document.addEventListener('visibilitychange', newDay);
S.load().then(render).catch(e => { $('#main').innerHTML = `<div class="empty"><h2>The database could not open</h2><p>${esc(e.message)}. Do not use private/incognito mode.</p></div>`; });
