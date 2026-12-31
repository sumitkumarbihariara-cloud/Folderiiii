export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = p => (p < 0 ? '-' : '') + '₹' + (Math.abs(p) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const paise = v => String(v).trim() === '' ? NaN : Math.round(Number(v) * 100);
export const date = d => d ? new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';
export const icon = n => `<i data-lucide="${n}" aria-hidden="true"></i>`;
export const icons = () => window.lucide?.createIcons();
export const empty = (ic, title, text, action = '') => `<div class="empty">${icon(ic)}<h3>${title}</h3><p>${text}</p>${action}</div>`;
export const table = (head, rows, none = 'Nothing to show yet.') => rows.length
  ? `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td data-l="${head[i]}"><div>${c}</div></td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : `<p class="muted">${none}</p>`;
export const pill = (text, tone = '') => `<span class="pill ${tone}">${text}</span>`;

export function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  ($$('dialog[open]').at(-1) || $('#toasts')).append(t); setTimeout(() => t.remove(), bad ? 6000 : 3000);
}
export function modal(title, body) {
  const d = document.createElement('dialog');
  d.innerHTML = `<header><h2>${title}</h2><button type="button" class="ghost" data-close aria-label="Close">✕</button></header><div class="body">${body}</div>`;
  document.body.append(d);
  d.addEventListener('click', e => e.target.closest('[data-close]') && d.close());
  d.addEventListener('close', () => d.remove());
  d.showModal(); icons();
  return d;
}
export function confirmBox(title, text, { ok = 'Confirm', danger, reason } = {}) {
  return new Promise(res => {
    const d = modal(title, `<p>${text}</p>${reason ? '<label>Reason<input name="reason" maxlength="120" placeholder="e.g. Wrong quantity"></label>' : ''}<div class="actions"><button type="button" class="ghost" data-close>Cancel</button><button type="button" class="${danger ? 'danger' : ''}" data-ok>${ok}</button></div>`);
    let out = false;
    $('[data-ok]', d).onclick = () => {
      const r = reason ? $('[name=reason]', d).value.trim() : '';
      if (reason && !r) return toast('Enter a reason.', true);
      out = reason ? r : true; d.close();
    };
    d.addEventListener('close', () => res(out));
  });
}
export function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// Cells starting with = + @ are prefixed so spreadsheet apps do not run them as formulas.
export const toCSV = rows => '\ufeff' + rows.map(r => r.map(c => {
  let s = String(c ?? ''); if (/^[=+@\t\r]|^-(?!\d)/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\r\n');
export function parseCSV(text) {
  const rows = [[]]; let cell = '', q = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(x => x.trim()));
}

let live = [];
export const clearCharts = () => { live.forEach(c => c.destroy()); live = []; };
export const SHOP_COLORS = ['#d9771e', '#12877c', '#5b6ee1', '#b8456b', '#6b8e23', '#8a63a8'];
export function chart(el, { type = 'bar', labels, series, cash }) {
  const fmt = v => cash ? money(v) : v;
  if (!labels.length || series.every(s => s.data.every(v => !v))) { el.innerHTML = '<p class="muted">No entries yet for this chart.</p>'; return; }
  if (window.Chart) {
    const css = getComputedStyle(document.documentElement);
    const c = document.createElement('canvas'); el.replaceChildren(c);
    const axis = { grid: { color: css.getPropertyValue('--line') }, ticks: { color: css.getPropertyValue('--muted') } };
    live.push(new Chart(c, {
      type,
      data: { labels, datasets: series.map(s => ({ label: s.label, data: s.data, backgroundColor: s.colors || s.color, borderColor: s.color, borderRadius: 4, tension: .3 })) },
      options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: series.length > 1, labels: { color: css.getPropertyValue('--muted') } }, tooltip: { callbacks: { label: x => `${x.dataset.label}: ${fmt(x.parsed.y)}` } } }, scales: { x: axis, y: { ...axis, beginAtZero: true, ticks: { ...axis.ticks, precision: 0, callback: fmt } } } }
    }));
    return;
  }
  // Plain bars when the chart library has not been downloaded yet.
  const max = Math.max(1, ...series.flatMap(s => s.data.map(Math.abs)));
  el.innerHTML = '<div class="bars">' + labels.map((l, i) => series.map((s, j) => `<div><span>${esc(l)}${series.length > 1 ? ' (' + s.label + ')' : ''}</span><b style="width:${Math.abs(s.data[i]) / max * 45}%;background:${s.colors?.[i] || s.color}"></b><em>${fmt(s.data[i])}</em></div>`).join('')).join('') + '</div>';
}
