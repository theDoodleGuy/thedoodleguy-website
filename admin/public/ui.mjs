// What every page of the blog manager uses: making page elements, asking the server, and pictures.
import { readPost } from './post.mjs';
import { icon } from './icons.mjs';

export const $ = (s, el = document) => el.querySelector(s);
// Builds page elements. Text is always set as text, so nothing typed in a post can run as code.
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k in el && typeof v !== 'string') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false && k !== ''));
  return el;
}
export const main = $('#main');
export const blog = { live: new Map(), drafts: new Map(), site: '', savedAt: '' };
// Whether the open page has changes that aren't saved, and how to keep them in this browser straight away.
export const page = { dirty: false, keep: null };

export async function api(path, body, type = 'application/json') {
  let r;
  try { r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': type, 'X-Blog-Editor': '1' }, body }); } catch { throw new Error('No connection. Check your signal and try again.'); }
  if (r.redirected || !/json/.test(r.headers.get('Content-Type') || '')) throw new Error('You’ve been signed out. Reload the page to sign in again.');
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'That didn’t work. Try again in a minute.');
  return data;
}
export async function load() {
  const { site, savedAt, files, drafts } = await api('/api/posts');
  Object.assign(blog, { site, savedAt });
  const visit = $('#site-link'); visit.href = site; visit.hidden = false;
  blog.live = new Map(files.map(f => { const p = readPost(f.name, f.text); return [p.slug, { ...p, oid: f.oid }]; }));
  blog.drafts = new Map(drafts.map(d => [d.id, d]));
  watchSite();
}

// ---------- is it on the site yet ----------
// Publishing rebuilds the site, which takes a few minutes. The site lists the versions it was built from (saved.json).
// If the site can't be asked, links work as normal.
let built = null, watching = 0;
const dated = p => Date.parse(p.date) > Date.now(); // held back by the site until its date
const isUp = p => !built || dated(p) || built[p.slug] === p.oid;
const draws = new Set(), LATE = 15 * 60e3;
async function watchSite() {
  const turn = ++watching;
  let now = null;
  try { const r = await fetch(`${blog.site}/saved.json?${Date.now()}`, { cache: 'no-store' }); if (r.ok) now = await r.json(); } catch { /* can't be asked */ }
  if (turn !== watching) return; // a newer save is being watched instead
  built = now;
  const waiting = built && ([...blog.live.values()].some(p => !isUp(p)) || Object.keys(built).some(s => !blog.live.has(s))), late = Date.now() - new Date(blog.savedAt) > LATE;
  const state = $('#site-state'); state.dataset.state = !waiting ? 'ready' : late ? 'late' : 'waiting';
  state.textContent = !built ? '' : !waiting ? 'Site is up to date' : late ? 'Last change didn’t publish' : 'Updating the site…';
  for (const d of draws) d(late);
  if (waiting && !late) setTimeout(() => { if (turn === watching) watchSite(); }, 5000);
}
const follow = (el, draw) => { const d = late => { if (el.parentNode && !el.isConnected) return draws.delete(d); draw(late); }; draws.add(d); draw(false); return el; };
export function viewLink(p) {
  if (!p.oid) return h('a', { class: 'button', target: '_blank', rel: 'noopener', href: `/preview?id=${p.id}` }, 'Preview');
  if (dated(p)) return null;
  const a = h('a', { class: 'button', target: '_blank', rel: 'noopener' });
  return follow(a, () => { const up = isUp(p); a.textContent = up ? 'View' : 'View soon'; if (up) { a.href = `${blog.site}/blog/${p.slug}/`; a.removeAttribute('aria-disabled'); } else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); } });
}
// Says where a saved change has got to, and stays there until it's on the site.
export function progress(p) {
  const note = h('p', { class: 'progress', role: 'status', hidden: true });
  if (!p.oid) return note;
  let waited = false;
  return follow(note, late => {
    const up = isUp(p); note.hidden = up && !waited; note.classList.toggle('done', up); if (!up) waited = true;
    const words = up ? 'This is on the site now.' : late ? 'Your change is saved, but it hasn’t reached the site. Save it again, or ask for help if that doesn’t work.' : 'Your change is saved. It takes about 2 minutes to show on the site, and you don’t need to save it again or stay on this page.';
    if (note.textContent !== words) note.textContent = words;
  });
}
export function updatingMark(p) { const m = h('span'); return p.oid ? follow(m, () => { m.textContent = isUp(p) ? '' : ' · updating the site…'; }) : m; }
// Shows a screen once its details arrive, unless the person has moved on by then.
export const fail = e => main.replaceChildren(h('div', { class: 'wrong', role: 'alert' }, e.message));
export const post = (path, body) => api(path, JSON.stringify(body));
export const open = async (path, draw) => { const at = location.hash; main.replaceChildren(h('p', { class: 'quiet' }, 'Loading…')); try { const data = await api(path); if (location.hash === at) draw(data); } catch (e) { if (location.hash === at) fail(e); } };
// Unsaved newsletters and templates are kept in this browser, so a phone closing the page doesn't lose them.
export const spare = { get: k => { try { return JSON.parse(localStorage.getItem(`letter:${k}`)); } catch { return null; } }, put: (k, v) => { try { localStorage.setItem(`letter:${k}`, JSON.stringify(v)); } catch { /* full: saving still works */ } }, drop: k => { try { localStorage.removeItem(`letter:${k}`); } catch { /* nothing kept */ } } };
let toastTimer;
export function toast(text) { $('#toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 7000); }
export async function busy(button, label, work) {
  const was = [...button.childNodes];
  button.disabled = true; button.textContent = label;
  try { return await work(); } finally { button.disabled = false; button.replaceChildren(...was); }
}
// Asks before something that matters. Answers true only if they press the button that says what will happen.
export function ask(title, text, yes, { danger = false, no = 'Cancel' } = {}) {
  document.querySelector('dialog')?.close();
  return new Promise(answer => {
    const box = h('dialog', { 'aria-labelledby': 'ask-title', onclose: () => { box.remove(); answer(box.returnValue === 'yes'); } }, h('h2', { id: 'ask-title' }, title), h('p', {}, text),
      h('div', { class: 'row' }, h('button', { type: 'button', autofocus: true, onclick: () => box.close() }, no), h('button', { type: 'button', class: danger ? 'danger' : 'main', onclick: () => box.close('yes') }, yes)));
    document.body.append(box); box.showModal();
  });
}
// Asks for a few words, such as a name. Answers null if they change their mind.
export function askWords(title, label, value, yes, max = 60) {
  document.querySelector('dialog')?.close();
  return new Promise(answer => {
    const el = h('input', { id: 'ask-words', maxlength: String(max), autofocus: true, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); done(); } } }), done = () => { if (el.value.trim()) box.close('yes'); else el.focus(); };
    const box = h('dialog', { 'aria-labelledby': 'ask-title', onclose: () => { box.remove(); answer(box.returnValue === 'yes' ? el.value.trim() : null); } }, h('h2', { id: 'ask-title' }, title), h('div', { class: 'field' }, h('label', { for: 'ask-words' }, label), el),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => box.close() }, 'Cancel'), h('button', { type: 'button', class: 'main', onclick: done }, yes)));
    el.value = value; document.body.append(box); box.showModal(); el.select();
  });
}

// ---------- the parts every screen is made of ----------
export const head = (title, about, ...buttons) => h('div', { class: 'head' }, h('div', {}, h('h1', {}, title), about && h('p', { class: 'quiet' }, about)), h('div', { class: 'row' }, buttons));
export const card = (title, about, ...kids) => h('section', { class: 'card' }, title && h('h2', {}, title), about && h('p', { class: 'quiet' }, about), kids);
export const empty = (picture, title, text) => h('div', { class: 'empty' }, icon(picture), h('p', { class: 'note' }, title), h('p', {}, text));
export const search = (id, label, oninput) => h('div', { class: 'search' }, icon('search'), h('input', { id, type: 'search', 'aria-label': label, placeholder: label, autocapitalize: 'none', autocomplete: 'off', oninput }));
// The top of a page for writing: the way back, and the buttons that save. On a phone the buttons sit at the bottom.
export const topBar = (to, words, ...buttons) => h('div', { class: 'bar-top' }, h('a', { class: 'back', href: to }, icon('back'), words), h('div', { class: 'save' }, buttons));
// The big line at the top of a page for writing. It grows as it's typed in.
export function headline(id, label, value, max, oninput) {
  const el = h('textarea', { id, rows: '1', maxlength: String(max), onkeydown: e => { if (e.key === 'Enter') e.preventDefault(); }, oninput: () => { fit(); oninput(el.value.replace(/\s*\n\s*/g, ' ')); } });
  const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 3}px`; };
  el.value = value; new ResizeObserver(() => { if (el.offsetWidth !== el.was) { el.was = el.offsetWidth; fit(); } }).observe(el);
  document.fonts?.ready.then(fit);
  return h('div', { class: 'headline' }, h('label', { for: id }, label), el);
}
// A list with buttons to narrow it down. Each item is { state, title, when, about, href, tags }, already in order.
export function board(items, names, thing) {
  let only = '', typed = '';
  const list = h('ul', { class: 'list' }), none = h('p', { class: 'quiet', role: 'status' });
  const mark = i => { const d = i.when && new Date(i.when), part = o => d.toLocaleDateString('en-GB', { timeZone: 'Europe/London', ...o }); return h('span', { class: 'date' }, d ? [h('strong', {}, part({ day: 'numeric' })), part({ month: 'short', year: '2-digit' })] : icon('pencil')); };
  const chips = [['', 'All'], ...Object.entries(names).filter(([k]) => items.some(i => i.state === k))].map(([k, name]) => h('button', { type: 'button', 'aria-pressed': String(!k), onclick: e => { only = k; for (const c of chips) c.setAttribute('aria-pressed', String(c === e.currentTarget)); draw(); } }, name, h('small', {}, String(items.filter(i => !k || i.state === k).length))));
  const draw = () => {
    const fits = items.filter(i => (!only || i.state === only) && i.title.toLowerCase().includes(typed));
    list.replaceChildren(...fits.map(i => h('li', {}, h('a', { class: 'item', href: i.href }, mark(i), h('span', {}, h('b', {}, i.title), h('small', {}, i.about)), h('span', { class: 'tags' }, i.tags, h('span', { class: `tag ${i.state}` }, names[i.state]))))));
    list.hidden = !fits.length; none.textContent = fits.length ? '' : `No ${thing} match that.`; none.hidden = !!fits.length;
  };
  draw();
  return [h('div', { class: 'tools' }, h('div', { class: 'chips', role: 'group', 'aria-label': `Which ${thing} to show` }, chips), items.length > 5 && search('search', `Search ${thing}`, e => { typed = e.target.value.trim().toLowerCase(); draw(); })), list, none];
}
export const nextUp = (words, title, when, href) => h('a', { class: 'next', href }, h('span', {}, h('span', { class: 'note' }, words), h('b', {}, title)), h('span', {}, when));

// ---------- pictures ----------
export const fresh = new Map(); // file name -> { blob, url } for pictures not saved yet
export const fileOf = src => src.split('/').pop();
export const shown = src => (/^https:/.test(src) ? src : fresh.get(fileOf(src))?.url || `/api/image?name=${encodeURIComponent(fileOf(src))}`);
export async function addPicture(blob, name, { email = false } = {}) {
  let bitmap;
  try { bitmap = await createImageBitmap(blob); } catch { throw new Error('That file isn’t a picture this browser can read. Use a JPG or PNG.'); }
  const canvas = h('canvas'), g = canvas.getContext('2d'), encode = (type, q) => new Promise(done => canvas.toBlob(done, type, q));
  let out;
  for (const [most, q] of email ? [[1200, 0.85], [1200, 0.6]] : [[1600, 0.88], [1600, 0.7], [1200, 0.7]]) { // smaller again only if it's still too big to send
    const scale = Math.min(1, most / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.imageSmoothingQuality = 'high'; g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    out = email ? null : await encode('image/webp', q); // Outlook can't show WebP
    if (out?.type !== 'image/webp') out = await encode('image/jpeg', q); // Safari can't make WebP
    if (out.size < 1_300_000) break;
  }
  bitmap.close();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await out.arrayBuffer()))].slice(0, 5).map(b => b.toString(16).padStart(2, '0')).join('');
  const file = `${name.slice(0, 60).replace(/-+$/, '')}-${digest}.${out.type === 'image/webp' ? 'webp' : 'jpg'}`;
  if (!fresh.has(file)) fresh.set(file, { blob: out, url: URL.createObjectURL(out) });
  return `/images/${file}`;
}
export async function upload(srcs) {
  for (const name of new Set(srcs.map(fileOf))) { const f = fresh.get(name); if (f) await api(`/api/picture?name=${name}`, f.blob, f.blob.type); }
}
