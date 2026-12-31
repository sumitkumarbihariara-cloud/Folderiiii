import { $, modal, toast } from './ui.js';
const get = () => { try { return JSON.parse(localStorage.getItem('pin')); } catch { return null; } };
const hash = async (v, salt) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + v)))].map(b => b.toString(16).padStart(2, '0')).join('');
export const hasPin = () => !!get();
export function lock() {
  if (!get() || $('#lock')) return;
  const d = document.createElement('dialog'); d.id = 'lock';
  d.innerHTML = '<form><h2>PIN daalein</h2><input type="password" inputmode="numeric" maxlength="8" autocomplete="off" aria-label="PIN" autofocus><button class="primary">Kholein</button><small>PIN bhool gaye? 8 ankon ka recovery code daalein.</small></form>';
  d.oncancel = e => e.preventDefault();
  let open = false;
  d.onclose = () => { d.remove(); if (!open) lock(); };
  d.firstChild.onsubmit = async e => {
    e.preventDefault();
    const p = get(), i = $('input', d), h = await hash(i.value, p.salt);
    if (h === p.pin || h === p.rec) {
      if (h === p.rec) { localStorage.removeItem('pin'); toast('PIN hata diya. Settings me naya banayein.'); }
      open = true; d.close();
    } else { i.value = ''; toast('Galat PIN', true); }
  };
  document.body.append(d); d.showModal();
}
export function setPin() {
  const d = modal(hasPin() ? 'PIN badlein' : 'PIN banayein', '<form><label>Naya PIN (4 se 6 ank)<input name="a" type="password" inputmode="numeric" maxlength="6"></label><label>PIN dobara<input name="b" type="password" inputmode="numeric" maxlength="6"></label><button class="primary">PIN save karein</button></form>');
  $('form', d).onsubmit = async e => {
    e.preventDefault(); const { a, b } = e.target.elements;
    if (!/^\d{4,6}$/.test(a.value) || a.value !== b.value) return toast('4-6 ank ka same PIN do baar likhein', true);
    const salt = String(crypto.getRandomValues(new Uint32Array(1))[0]);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e8).padStart(8, '0');
    localStorage.setItem('pin', JSON.stringify({ salt, pin: await hash(a.value, salt), rec: await hash(code, salt) }));
    $('.body', d).innerHTML = `<p>PIN lag gaya. Ye recovery code abhi likh lein, dobara nahi dikhega:</p><h2>${code}</h2><button type="button" data-close>Likh liya</button>`;
  };
}
export const removePin = () => localStorage.removeItem('pin');
let left = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) left = Date.now(); else if (left && Date.now() - left > 60000) lock(); });
