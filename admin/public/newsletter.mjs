// The newsletter screens: the list of newsletters, the page for writing one, and the subscribers.
import { HOLD, letterProblems, onlyLetter } from './letter.mjs';
import { picturesIn } from './markdown.mjs';
import { slug } from './post.mjs';
import { h, main, blog, page, api, toast, busy, upload } from './ui.mjs';
import { typingBox } from './editor.mjs';
import { badTime, day, fromUk, inWords, nextMorning, toUk } from './schedule.mjs';

const NAMES = { draft: 'Draft', scheduled: 'Scheduled', sending: 'Sending', sent: 'Sent' };
const people = n => `${n.toLocaleString('en-GB')} ${n === 1 ? 'person' : 'people'}`;
const fail = e => main.replaceChildren(h('div', { class: 'wrong', role: 'alert' }, e.message));
const post = (path, body) => api(path, JSON.stringify(body));
// Shows a screen once its details arrive, unless the person has moved on by then.
const open = async (path, draw) => { const at = location.hash; main.replaceChildren(h('p', { class: 'quiet' }, 'Loading…')); try { const data = await api(path); if (location.hash === at) draw(data); } catch (e) { if (location.hash === at) fail(e); } };
// Counting down, or on its way. The server's clock decides, in case this device's is wrong.
let ahead = 0;
const left = l => Date.parse(l.send_at) - Date.now() - ahead, leaving = l => l.state === 'sending' || (l.state === 'scheduled' && left(l) <= HOLD);
const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// Runs `tick` every second while `el` is on the page. When the countdown ends, it asks for the newsletter to be sent,
// then keeps asking how it's going until that's settled.
function countDown(l, el, tick, settled) {
  let asking = false, next = 0;
  const step = async () => {
    if (!el.isConnected) return clearInterval(every);
    tick(l);
    if (asking || (l.state === 'scheduled' && left(l) > 0) || Date.now() < next) return;
    asking = true;
    try { const r = await post('/api/letter/go', { id: l.id }); ahead = r.time - Date.now(); if (r.letter) l = r.letter; if (el.isConnected && (!r.letter || !leaving(l))) { clearInterval(every); settled(l); } } catch { /* the five-minute timer sends it anyway */ }
    asking = false; next = Date.now() + 8000;
  }, every = setInterval(step, 1000);
  tick(l);
}
const status = l => (l.state === 'sent' ? `Sent ${day(l.sent_at)} to ${people(l.people || 0)}` : leaving(l) ? l.problem || (l.state === 'scheduled' && left(l) > 0 ? `Sends in ${clock(left(l))}. Open it to cancel` : 'Sending now') : l.state === 'scheduled' ? `Goes out on ${inWords(l.send_at)}` : l.problem || `Saved ${day(l.saved_at)}`);
const setUp = ready => (ready.sending ? '' : h('p', { class: 'progress' }, 'Sending isn’t set up yet. You can write and save drafts.'));

export const showLetters = () => open('/api/letters', ({ letters, people: n, ready, time }) => {
  ahead = time - Date.now();
  const order = ['sending', 'scheduled', 'draft', 'sent'], when = l => l.sent_at || l.saved_at;
  letters.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.state === 'scheduled' ? a.send_at.localeCompare(b.send_at) : when(b).localeCompare(when(a))));
  const soon = [];
  main.replaceChildren(h('h1', {}, 'Newsletters'), setUp(ready), h('p', { class: 'quiet' }, `${people(n.active)} on the list.`),
    h('div', { class: 'row field' }, h('button', { class: 'main', type: 'button', onclick: () => { location.hash = '#/letter/new'; } }, 'Write a newsletter')),
    letters.length ? h('ul', { class: 'list' }, letters.map(l => { const words = h('span', {}, status(l)); if (leaving(l)) soon.push([l, words]); return h('li', {}, h('a', { class: 'item', href: `#/letter/${l.id}` }, h('span', {}, h('b', {}, l.subject), words), h('i', { class: `tag ${l.state === 'draft' ? 'hidden' : l.state}` }, NAMES[l.state]))); })) : h('p', {}, 'Nothing here yet.'));
  for (const [l, words] of soon) countDown(l, words, x => { words.textContent = status(x); }, showLetters);
});

// Unsaved writing is kept in this browser, so a phone closing the page doesn't lose it.
const spare = { get: k => { try { return JSON.parse(localStorage.getItem(`letter:${k}`)); } catch { return null; } }, put: (k, v) => { try { localStorage.setItem(`letter:${k}`, JSON.stringify(v)); } catch { /* full: saving still works */ } }, drop: k => { try { localStorage.removeItem(`letter:${k}`); } catch { /* nothing kept */ } } };

export const showLetter = id => open('/api/letters', data => {
  ahead = data.time - Date.now();
  const found = data.letters.find(l => l.id === id);
  if (id !== 'new' && !found) return fail(new Error('That newsletter isn’t here any more.'));
  drawLetter(found || { subject: '', preview: '', body: '', state: 'draft', send_at: null }, data);
});
// After Send now: how long is left, and one button to cancel. Nothing else can be pressed, so it can't be sent twice.
function drawLeaving(l, { people: n }) {
  const title = h('h2', {}), time = h('span', { class: 'big', role: 'timer' }), note = h('p', { class: 'quiet', role: 'status' }), say = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const stop = h('button', { type: 'button', class: 'danger', onclick: () => busy(stop, 'Cancelling…', async () => { await post('/api/letter/cancel', { id: l.id }); await showLetter(l.id); toast('Cancelled. Nothing was sent, and it’s a draft again.'); }).catch(e => { toast(e.message); }) }, 'Cancel sending');
  const card = h('section', { class: 'card leaving' }, title, time, note, stop);
  main.replaceChildren(h('a', { href: '#/letters' }, 'Back to all newsletters'), h('h1', {}, l.subject), card, h('div', { class: 'save' }, h('a', { class: 'button', target: '_blank', rel: 'noopener', href: `/letter?id=${l.id}` }, 'Preview')));
  countDown(l, card, x => {
    const waiting = x.state === 'scheduled' && left(x) > 0;
    say(title, waiting ? `Sending to ${people(n.active)} in` : 'Sending…'); say(time, waiting ? clock(left(x)) : ''); time.hidden = !waiting;
    stop.hidden = !waiting && !(x.problem && !x.broadcast && !x.claimed_at);
    say(note, waiting ? 'Nothing has gone out yet. Cancel if you’ve spotted something to change. You can close this page: it still goes out, up to 5 minutes after the countdown ends.' : x.problem || 'It’s leaving now, so it can’t be cancelled.');
  }, async x => { await showLetter(l.id); toast(x.state === 'sent' ? `Sent to ${people(x.people || 0)}.` : 'It wasn’t sent. It’s a draft again.'); });
  scrollTo(0, 0);
}
function drawLetter(source, data) {
  if (source.id && leaving(source)) return drawLeaving(source, data);
  const { people: n, me, ready, from: sender } = data;
  const isNew = !source.id, key = source.id || 'new', back = h('a', { href: '#/letters' }, 'Back to all newsletters'), see = !isNew && h('a', { class: 'button', target: '_blank', rel: 'noopener', href: `/letter?id=${source.id}` }, 'Preview');
  if (source.state === 'sent') {
    const again = h('button', { type: 'button', onclick: () => { spare.put('new', { l: onlyLetter({ ...source, subject: `Copy of ${source.subject}`.slice(0, 150) }), send_at: null }); location.hash = '#/letter/new'; } }, 'Copy to a new one');
    return main.replaceChildren(back, h('h1', {}, source.subject), h('p', { class: 'quiet' }, status(source)), h('div', { class: 'card' }, 'It’s on its way or already in people’s inboxes, so it can’t be changed.'), h('div', { class: 'save' }, see, again));
  }
  const kept = spare.get(key), from = isNew ? null : kept?.from || { id: source.id, rev: source.rev };
  let l = kept?.l || onlyLetter(source), send_at = kept ? kept.send_at : source.state === 'draft' ? null : source.send_at, later = !!send_at, timer, box;
  page.dirty = !!kept;
  const state = h('span', { role: 'status' }, kept ? 'Not saved yet' : ''), wrong = h('div', { class: 'wrong', hidden: true, role: 'alert', tabindex: '-1' });
  const keep = () => spare.put(key, { l, from, send_at });
  const touch = () => { page.dirty = true; state.textContent = 'Not saved yet'; clearTimeout(timer); timer = setTimeout(() => { if (page.dirty && main.contains(wrong)) keep(); }, 400); };
  const line = (id, label, name, hint, max) => { const el = h('input', { id, maxlength: String(max), oninput: () => { l[name] = el.value; touch(); } }); el.value = l[name]; return h('div', { class: 'field' }, h('label', { for: id }, label), el, h('p', { class: 'hint' }, hint)); };
  const live = [...blog.live.values()].filter(p => Date.parse(p.date) <= Date.now()).sort((a, b) => b.date.localeCompare(a.date));

  const words = h('section', { class: 'card' });
  const drawWords = () => { box = typingBox({ value: l.body, posts: live, thing: 'newsletter', email: true, pictureName: () => slug(l.subject) || 'newsletter', onchange: body => { l.body = body; touch(); } }); words.replaceChildren(h('h2', { id: 'words-label' }, 'The newsletter'), h('p', { class: 'quiet' }, 'Type here, or paste from Google Docs or Word. Your name and the unsubscribe link are added for you.'), ...box.parts); };
  const top = h('section', { class: 'card' });
  const drawTop = () => top.replaceChildren(line('subject', 'Subject', 'subject', 'About 50 characters shows on a phone.', 150), line('preview', 'Preview line', 'preview', 'The grey words after the subject in an inbox. You can leave it empty.', 200));
  const start = h('select', { id: 'start', onchange: () => {
    const p = blog.live.get(start.value); if (!p) return;
    l = { subject: p.title.slice(0, 150), preview: '', body: `${mdText(p.excerpt)}\n\n[Read the whole thing](/blog/${p.slug}/)` };
    drawTop(); drawWords(); touch();
  } }, h('option', { value: '' }, 'Choose a post, or just start writing'), live.map(p => h('option', { value: p.slug }, p.title)));

  const send = (button, label, how) => busy(button, label, async () => {
    const next = onlyLetter(l), bad = [...(how === 'scheduled' ? badTime(send_at).map(w => w.replace('goes live', 'goes out')) : []), ...letterProblems(next, how === 'scheduled' || how === 'now')];
    wrong.hidden = !bad.length;
    if (bad.length) { wrong.replaceChildren(h('b', {}, 'Fix these first:'), h('ul', {}, bad.map(b => h('li', {}, b)))); wrong.focus(); wrong.scrollIntoView({ block: 'center' }); return; }
    if (how === 'now' && !confirm(`Send this to ${people(n.active)}? You’ll have 2 minutes to cancel.`)) return;
    clearTimeout(timer); if (page.dirty) keep();
    await upload(picturesIn(next.body).map(i => i.src).filter(s => s.startsWith('/images/')));
    if (how === 'test') { const { to } = await post('/api/letter/test', { letter: next }); return toast(`Test sent to ${to}.`); }
    const made = await post('/api/letter/save', { how, from, letter: next, send_at });
    await done(`#/letter/${made.id}`, how === 'draft' ? (source.state === 'draft' ? 'Draft saved.' : 'Stopped. It’s a draft again.') : how === 'now' ? 'Not sent yet. You can still cancel.' : `Scheduled for ${inWords(send_at)}.`);
  }).catch(e => toast(e.message));
  const done = async (hash, text) => { clearTimeout(timer); page.dirty = false; spare.drop(key); if (location.hash === hash) await showLetter(hash.slice(9)); else location.replace(hash); toast(text); };

  const first = h('button', { type: 'button', class: 'main', onclick: () => send(first, 'Saving…', later ? 'scheduled' : 'now') }), draft = h('button', { type: 'button', onclick: () => send(draft, 'Saving…', 'draft') }, source.state === 'draft' ? 'Save draft' : 'Stop and keep as draft');
  const test = h('button', { type: 'button', onclick: () => send(test, 'Sending…', 'test') }, 'Send me a test');
  const name = () => { first.textContent = later ? (source.state === 'draft' ? 'Schedule' : 'Save') : 'Send now'; };
  const at = h('input', { id: 'send-at', type: 'datetime-local', oninput: () => { send_at = fromUk(at.value); touch(); } }); if (send_at) at.value = toUk(send_at);
  const timed = h('div', { class: 'field', hidden: !later }, h('label', { for: 'send-at' }, 'Date and time (UK time)'), at, h('p', { class: 'hint' }, 'It goes out within about 5 minutes of this. You don’t need to be here.'));
  const when = h('select', { id: 'when', onchange: () => { later = when.value === 'later'; timed.hidden = !later; send_at = later ? nextMorning() : null; if (later) at.value = toUk(send_at); name(); touch(); } }, h('option', { value: 'now' }, 'When I press Send now'), h('option', { value: 'later', selected: later }, 'At a set date and time'));
  const bin = h('button', { type: 'button', class: 'danger', onclick: () => { if (confirm('Delete this newsletter for good? It can’t be brought back.')) busy(bin, 'Deleting…', async () => { await post('/api/letter/delete', { id: source.id, rev: source.rev }); await done('#/letters', 'Deleted.'); }).catch(e => toast(e.message)); } }, 'Delete it');
  const old = kept ? h('div', { class: 'card', role: 'status' }, h('p', {}, 'Your unsaved changes are here. Check any pictures you’d just added.'), h('button', { type: 'button', class: 'small danger', onclick: () => { clearTimeout(timer); page.dirty = false; spare.drop(key); showLetter(key); } }, 'Throw them away')) : '';

  drawTop(); drawWords(); name();
  main.replaceChildren(back, h('h1', {}, isNew ? 'New newsletter' : source.subject), isNew ? '' : h('p', { class: 'quiet' }, status(source)), setUp(ready), old, wrong,
    isNew && !kept ? h('section', { class: 'card' }, h('label', { for: 'start' }, 'Start from a blog post'), start, h('p', { class: 'hint' }, 'Puts in its title, teaser and a link. Change anything you like.')) : '',
    top, words,
    h('section', { class: 'card' }, h('h2', {}, 'Who gets it, and when'), h('p', { class: 'quiet' }, `${people(n.active)} on the list. It comes from ${sender || 'an address that isn’t set yet'}.`), h('div', { class: 'field' }, h('label', { for: 'when' }, 'Send it'), when), timed),
    h('section', { class: 'card' }, h('h2', {}, 'Check it first'), h('p', { class: 'quiet' }, `Sends what’s on this page to you, at ${me}.`), test),
    isNew ? '' : h('section', { class: 'card' }, bin), h('div', { class: 'save' }, state, see, draft, first));
  scrollTo(0, 0);
}
const mdText = s => s.replace(/[\\`*_[\]<~]/g, '\\$&');

// ---------- subscribers ----------
const LEFT = { unsubscribed: 'Unsubscribed', bounced: 'Address doesn’t work', complained: 'Marked it as junk', removed: 'You took them off' };
const JOINED = { form: 'Joined on the site', added: 'Added by you' };
export const showPeople = () => open('/api/people', first => {
  const list = h('div'), line = p => {
    const off = h('button', { type: 'button', class: 'small danger', 'aria-label': `Take ${p.email} off the list`, onclick: () => { if (confirm(`Take ${p.email} off the list? They can only come back by joining again on the site.`)) busy(off, 'Removing…', async () => { await post('/api/people/remove', { email: p.email }); await showPeople(); toast('Taken off the list.'); }).catch(e => toast(e.message)); } }, 'Remove');
    return h('div', { class: 'person' }, h('span', {}, p.email, h('small', {}, p.state === 'active' ? `${JOINED[p.source] || p.source}, ${day(p.agreed_at)}` : `${LEFT[p.why] || 'Left'}, ${day(p.changed_at)}`)), p.state === 'active' ? off : '');
  };
  const draw = d => list.replaceChildren(...(d.people.length ? d.people.map(line) : [h('p', {}, find.value ? 'Nobody matches that.' : 'Nobody yet.')]), d.people.length === 100 ? h('p', { class: 'hint' }, 'Showing the latest 100. Search to find someone else.') : '');
  let timer, turn = 0;
  const find = h('input', { id: 'find', type: 'search', autocapitalize: 'none', oninput: () => { clearTimeout(timer); timer = setTimeout(async () => { const mine = ++turn; try { const d = await api(`/api/people?q=${encodeURIComponent(find.value)}`); if (mine === turn) draw(d); } catch (e) { toast(e.message); } }, 300); } });
  const text = h('textarea', { id: 'add', rows: '4', autocapitalize: 'none' }), agreed = h('input', { type: 'checkbox', id: 'agreed' });
  const file = h('input', { type: 'file', id: 'file', accept: '.csv,.txt,text/csv,text/plain', onchange: async () => { const [f] = file.files; if (f) text.value = await f.text(); } });
  const add = h('button', { type: 'button', onclick: () => busy(add, 'Adding…', async () => {
    const r = await post('/api/people/add', { text: text.value, agreed: agreed.checked }); await showPeople();
    toast([`${people(r.added)} added.`, r.already && `${r.already} already on the list.`, r.left && `${r.left} left before, so they stay off.`, r.odd && `${r.odd} didn’t look like email addresses.`].filter(Boolean).join(' '));
  }).catch(e => toast(e.message)) }, 'Add them');
  const save = h('button', { type: 'button', onclick: () => busy(save, 'Getting it…', async () => { const { csv } = await api('/api/people/export'), a = h('a', { download: 'subscribers.csv', href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })) }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10e3); }).catch(e => toast(e.message)) }, 'Download the list');
  const c = first.counts;
  main.replaceChildren(h('h1', {}, 'Subscribers'), h('section', { class: 'card' }, h('span', { class: 'big' }, c.active.toLocaleString('en-GB')), h('p', { class: 'quiet' }, `on the list. ${c.recent} joined in the last 30 days, ${c.gone} no longer on it.`), save),
    h('section', { class: 'card' }, h('label', { for: 'find' }, 'Find someone'), find, list),
    h('section', { class: 'card' }, h('h2', {}, 'Add people yourself'), h('p', { class: 'quiet' }, 'Only for people who’ve already said yes. Everyone else should use the form on the site.'), h('div', { class: 'field' }, h('label', { for: 'add' }, 'Email addresses'), text), h('div', { class: 'field' }, h('label', { for: 'file' }, 'Or choose a file, such as a CSV'), file), h('label', { class: 'check', for: 'agreed' }, agreed, 'These people agreed to get this newsletter.'), add));
  draw(first);
});
