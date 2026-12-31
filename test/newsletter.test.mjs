import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { start } from './editor/server.mjs';
import news from '../newsletter/worker.mjs';
import { newsletter } from '../newsletter/letter.mjs';
import { HOLD, letterProblems, onlyLetter } from '../admin/public/letter.mjs';
import { BLOCKS, SWATCHES, cleanDesign, newBlock } from '../admin/public/design.mjs';
import { colour, contrast, paint } from '../admin/public/email.mjs';
import { READY } from '../admin/public/templates.mjs';
import { all } from '../newsletter/store.mjs';
import { database } from './editor/server.mjs';

const s = await start(); const oldFetch = globalThis.fetch; let human = true;
globalThis.fetch = (u, i) => (String(u).includes('turnstile') ? Response.json({ success: human }) : oldFetch(u, i));
test.after(() => { globalThis.fetch = oldFetch; s.stop(); });
const hook = Buffer.from('a secret for hooks'), env = { ...s.env, SEGMENT_ID: 'seg', TOPIC_ID: 'top', LINK_SECRET: 'links', TURNSTILE_SECRET: 't', WEBHOOK_SECRET: `whsec_${hook.toString('base64')}` };
const out = async (path, body, headers = {}) => { const r = await news.fetch(new Request(`http://n${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }), env); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const tick = (t = Date.now()) => news.scheduled({ scheduledTime: t }, env);
const soon = () => Date.now() + HOLD + 1000; // once the time to cancel is up
const due = id => s.NEWS.rows(`UPDATE letters SET send_at = '2020-01-01T00:00:00Z' WHERE id = '${id}'`);
const people = () => Object.fromEntries(s.NEWS.rows('SELECT email, state FROM people').map(r => [r.email, r.state]));
const letter = (subject, more = {}) => ({ subject, preview: '', body: 'Hello **you**.', ...more });
const get = async id => (await s.call('/api/letters')).letters.find(l => l.id === id);
const save = (how, l, from = null, send_at = null) => s.call('/api/letter/save', { how, from, letter: l, send_at });
const event = (type, data, { at = new Date(Date.now() + 1500), key = hook } = {}) => { const body = JSON.stringify({ type, created_at: at.toISOString(), data }), t = String(Math.floor(Date.now() / 1000)); return out('/resend', body, { 'svix-id': 'm', 'svix-timestamp': t, 'svix-signature': `v1,xx v1,${createHmac('sha256', key).update(`m.${t}.${body}`).digest('base64')}` }); };
const quiet = async f => { const e = console.error; console.error = () => {}; try { await f(); } finally { console.error = e; } };
const tokenIn = m => /newsletter\/#(\S+)/.exec(m.text)[1];

test('nobody joins until they press the button in the email', async () => {
  assert.equal((await out('/join', { email: 'Ann@Example.com' })).status, 200); assert.deepEqual(people?.(), {});
  const mail = s.post.mails.at(-1); assert.equal(mail.to, 'ann@example.com');
  assert.equal((await out('/confirm', { token: `${tokenIn(mail)}x`.replace(/^./, 'Z') })).status, 400); assert.deepEqual(people(), {});
  assert.equal((await out('/confirm', { token: tokenIn(mail) })).status, 200); assert.deepEqual(people(), { 'ann@example.com': 'active' });
  const n = s.post.mails.length; assert.equal((await out('/join', { email: 'ann@example.com' })).status, 200); assert.equal(s.post.mails.length, n, 'no second email, and the same answer');
});
test('the form keeps robots and pests out', async () => {
  const n = s.post.mails.length; human = false; assert.equal((await out('/join', { email: 'b@example.com' })).status, 400); human = true;
  assert.equal((await out('/join', { email: 'b@example.com', website: 'x' })).status, 200);
  for (const bad of ['', 'nope', 'a@b', 'a b@example.com', 'a@example.com,b@example.com', '<a>@example.com']) assert.equal((await out('/join', { email: bad })).status, 400, bad);
  assert.equal(s.post.mails.length, n);
  for (let i = 0; i < 5; i++) await out('/join', { email: 'c@example.com' }); assert.equal(s.post.mails.length, n + 3, 'three a day to one address');
  env.DAILY_CONFIRMATIONS = '4'; await quiet(async () => assert.equal((await out('/join', { email: 'd@example.com' })).status, 429)); delete env.DAILY_CONFIRMATIONS;
});
test('sends once, at its time, to the people on the list', async () => {
  const at = '2099-01-05T08:00:00Z'; assert.equal((await save('scheduled', letter('Past'), null, '2020-01-01T00:00:00Z')).status, 400);
  const { id } = await save('scheduled', letter('First one'), null, at);
  await tick(); assert.equal(s.post.deliveries.length, 0);
  await tick(Date.parse(at)); assert.deepEqual(s.post.deliveries, [['ann@example.com', 'First one']]);
  const l = await get(id); assert.equal(l.state, 'sent'); assert.equal(l.people, 1);
  await tick(Date.parse(at) + 3e5); assert.equal(s.post.deliveries.length, 1);
  assert.equal((await save('draft', letter('Changed'), { id, rev: l.rev })).status, 409, 'can’t be changed once sent');
  const b = [...s.post.broadcasts.values()].at(-1); assert.match(b.html, /\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/); assert.match(b.text, /\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/);
});
test('a lost answer never sends it twice, and a fault never loses it', async () => {
  const before = s.post.deliveries.length, { id } = await save('now', letter('Bumpy')); let t = soon();
  await quiet(async () => {
    s.post.fail = go => (go === 'POST broadcasts' ? { status: 500 } : null); await tick(t); assert.equal((await get(id)).state, 'sending'); assert.match((await get(id)).problem, /Resend/);
    s.post.fail = go => (/\/send$/.test(go) ? { status: 500, after: true } : null); await tick(t += 3e5); assert.equal(s.post.deliveries.length, before + 1); assert.equal((await get(id)).state, 'sending');
    s.post.fail = null; await tick(t += 3e5);
  });
  assert.equal(s.post.deliveries.length, before + 1); assert.equal((await get(id)).state, 'sent');
});
test('two runs at once send it once', async () => {
  const before = s.post.deliveries.length; await save('now', letter('Together')); const t = soon();
  await Promise.all([tick(t), tick(t), tick(t)]); assert.equal(s.post.deliveries.length, before + 1);
});
test('a clear refusal turns it back into a draft', async () => {
  const { id } = await save('now', letter('Too many')); await quiet(async () => { s.post.fail = go => (/\/send$/.test(go) ? { status: 403 } : null); await tick(soon()); s.post.fail = null; });
  const l = await get(id); assert.equal(l.state, 'draft'); assert.match(l.problem, /plan/); assert.equal((await s.call('/api/letter/delete', { id, rev: l.rev })).status, 200);
});
test('people who leave stop getting it, wherever they leave from', async () => {
  await s.call('/api/people/add', { text: 'bo@example.com, cy@example.com; di@example.com\nel@example.com ann@example.com rubbish@', agreed: true }).then(r => { assert.equal(r.added, 4); assert.equal(r.already, 1); assert.equal(r.odd, 1); });
  assert.equal((await s.call('/api/people/add', { text: 'zed@example.com' })).status, 400, 'needs the box ticked');
  await tick(); assert.equal((await event('contact.updated', { email: 'bo@example.com', unsubscribed: true }, { key: Buffer.from('wrong') })).status, 401); assert.equal(people()['bo@example.com'], 'active');
  await event('contact.updated', { email: 'bo@example.com', unsubscribed: true });
  await event('contact.topics.updated', { email: 'cy@example.com', topics: [{ id: 'other', subscription: 'opt_out' }] }); assert.equal(people()['cy@example.com'], 'active', 'another brand’s list is nothing to do with this one');
  await event('contact.topics.updated', { email: 'cy@example.com', topics: [{ id: 'top', subscription: 'opt_out' }] });
  await event('email.bounced', { to: ['di@example.com'], from: 'x@elsewhere.example', bounce: { type: 'Permanent' } });
  assert.equal((await s.call('/api/people/remove', { email: 'el@example.com' })).status, 200);
  assert.deepEqual(Object.entries(people()).filter(([, v]) => v === 'active').map(([k]) => k), ['ann@example.com']);
  await save('now', letter('After leaving')); await tick(soon());
  assert.deepEqual(s.post.deliveries.filter(d => d[1] === 'After leaving'), [['ann@example.com', 'After leaving']]);
  const again = await s.call('/api/people/add', { text: 'el@example.com', agreed: true }); assert.equal(again.left, 1); assert.equal(people()['el@example.com'], 'left', 'only they can come back');
});
test('someone who left can join again, but an old link can’t bring them back', async () => {
  const old = s.post.mails.find(m => m.to === 'ann@example.com'); await event('contact.updated', { email: 'ann@example.com', unsubscribed: true }); s.post.contacts.get('ann@example.com').unsubscribed = true;
  assert.equal((await out('/confirm', { token: tokenIn(old) })).status, 410); assert.equal(people()['ann@example.com'], 'left');
  await new Promise(ok => setTimeout(ok, 2600)); await out('/join', { email: 'ann@example.com' }); assert.equal((await out('/confirm', { token: tokenIn(s.post.mails.at(-1)) })).status, 200);
  await event('contact.updated', { email: 'ann@example.com', unsubscribed: true }, { at: new Date(Date.now() - 60e3) }); assert.equal(people()['ann@example.com'], 'active', 'old news is ignored');
  await tick(); assert.equal(s.post.contacts.get('ann@example.com').unsubscribed, false);
});
test('won’t send while someone who left is still on Resend’s list', async () => {
  await s.call('/api/people/remove', { email: 'ann@example.com' }); await s.call('/api/people/add', { text: 'fay@example.com', agreed: true });
  const { id } = await save('now', letter('Careful')), t = soon();
  await quiet(async () => { s.post.fail = go => (go.includes('ann@') ? { status: 500 } : null); await tick(t); }); assert.equal(s.post.deliveries.filter(d => d[1] === 'Careful').length, 0);
  s.post.fail = null; await tick(t + 3e5); assert.deepEqual(s.post.deliveries.filter(d => d[1] === 'Careful'), [['fay@example.com', 'Careful']]); assert.equal((await get(id)).state, 'sent');
});
test('a run stays inside Cloudflare’s limit of 50 outside requests', async () => {
  await s.call('/api/people/add', { text: Array.from({ length: 95 }, (_, i) => `p${i}@example.com`).join('\n'), agreed: true });
  for (let i = 0; i < 12; i++) { s.post.calls = 0; await tick(); assert.ok(s.post.calls <= 50, String(s.post.calls)); }
  assert.equal(s.post.contacts.size >= 95, true);
});
test('what someone types can’t become an instruction to Resend or run as code', () => {
  const m = newsletter({ subject: 'A "b" & c', preview: 'x', body: '{{{contact.email}}} and [link](/blog/x/) ![Pic](/images/a.jpg)' }, { site: 'https://s.example', media: 'https://m.example' });
  assert.equal(m.html.match(/\{\{\{/g).length, 1); assert.equal(m.text.match(/\{\{\{/g).length, 1); assert.match(m.html, /https:\/\/s\.example\/blog\/x\//); assert.match(m.html, /https:\/\/m\.example\/images\/a\.jpg/);
});
test('the private side needs a sign-in, and the public side shows nothing', async () => {
  const worker = (await import('../admin/worker.mjs')).default; for (const p of ['/api/letters', '/api/people', '/api/people/export', '/letter?id=1']) assert.equal((await worker.fetch(new Request(`http://x${p}`), s.env)).status, 403);
  assert.equal((await s.call('/api/people/remove', { email: 'fay@example.com' }, {})).status, 403);
  for (const p of ['/api/people', '/', '/people']) assert.equal((await news.fetch(new Request(`http://n${p}`), env)).status, 404);
});
test('the blog manager’s timer sends newsletters, and nobody outside can set it off', async () => {
  const editor = (await import('../admin/worker.mjs')).default, bound = { ...s.env, NEWSLETTER: { fetch: (u, i) => news.fetch(new Request(u, i), env) } };
  const { id } = await save('now', letter('By timer')); assert.equal((await news.fetch(new Request('http://n/'), env)).status, 404); assert.equal((await get(id)).state, 'scheduled');
  await editor.scheduled({ scheduledTime: Date.now() }, bound); assert.equal((await get(id)).state, 'scheduled', 'still time to cancel');
  due(id); await editor.scheduled({ scheduledTime: Date.now() }, bound); assert.notEqual((await get(id)).state, 'scheduled');
  await quiet(() => editor.scheduled({ scheduledTime: Date.now() }, { ...s.env, NEWSLETTER: { fetch: async () => { throw new Error('down'); } } }));
});
test('Send now can be cancelled until the countdown ends, and only goes once', async () => {
  const before = s.post.broadcasts.size, was = s.env.NEWSLETTER; s.env.NEWSLETTER = { fetch: (u, i) => news.fetch(new Request(u, i), env) };
  const go = id => s.call('/api/letter/go', { id }), cancel = id => s.call('/api/letter/cancel', { id });
  const { id } = await save('now', letter('Second thoughts')); assert.equal((await go(id)).letter.state, 'scheduled', 'asking early does nothing');
  assert.equal((await cancel(id)).status, 200); const l = await get(id); assert.equal(l.state, 'draft'); assert.equal(l.send_at, null);
  await tick(soon()); await go(id); assert.equal(s.post.broadcasts.size, before);
  await save('now', letter('Second thoughts'), { id, rev: l.rev }); assert.equal((await save('now', letter('Second thoughts'), { id, rev: l.rev })).status, 409, 'can’t be sent twice');
  due(id); for (let i = 0; i < 12 && (await go(id)).letter.state !== 'sent'; i++); await Promise.all([go(id), go(id), tick(soon())]);
  assert.equal((await get(id)).state, 'sent'); assert.equal(s.post.broadcasts.size, before + 1); assert.equal((await cancel(id)).status, 409);
  s.env.NEWSLETTER = was;
});

const place = { site: 'https://s.example', media: 'https://m.example' };
test('the ready-made templates suit any brand, and their prompts are never sent', () => {
  for (const t of READY) {
    assert.deepEqual(cleanDesign(t.design), t.design, t.id); assert.ok(Object.values(t.design.look).every(v => v[0] !== '#'), 'colours by name');
    const { html, text } = newsletter({ subject: 'S', preview: '', design: t.design }, place), hints = t.design.blocks.flatMap(b => Object.values(b.hints)); assert.ok(hints.length);
    for (const h of hints) { assert.equal(html.includes(h), false, h); assert.equal(text.includes(h), false, h); }
  }
});
test('every block reaches both kinds of email, safely', () => {
  const nasty = '"><script>x</script> {{{contact.email}}}';
  for (const type of Object.keys(BLOCKS)) {
    const b = newBlock(type); for (const [k, [kind]] of Object.entries(BLOCKS[type].fields)) if (kind === 'line' || kind === 'long') b[k] = `${k} ${nasty}`; else if (kind === 'rich') b[k] = 'rich words'; else if (kind === 'link') b[k] = '/blog/x/'; else if (kind === 'picture') b[k] = '/images/a.jpg';
    const m = newsletter({ subject: 'S', preview: '', design: { blocks: [b, { type: 'words', md: 'end' }] } }, place); assert.equal(/<script/.test(m.html), false, type); assert.equal(m.html.match(/\{\{\{/g).length, 1, type); assert.equal(m.text.match(/\{\{\{/g).length, 1, type);
    for (const [k, [kind]] of Object.entries(BLOCKS[type].fields)) if ((kind === 'line' && !/^alt/.test(k)) || kind === 'long') { assert.match(m.html, new RegExp(`${k} &quot;`), type); assert.match(m.text, new RegExp(`${k} "`), `${type} ${k}`); }
    if (b.to) { assert.match(m.html, /href="https:\/\/s\.example\/blog\/x\//, type); assert.match(m.text, /https:\/\/s\.example\/blog\/x\//, type); } if (b.src) assert.match(m.html, /https:\/\/m\.example\/images\/a\.jpg/, type);
  }
});
test('two stories with one empty is just one story', () => { const m = newsletter({ subject: 'S', preview: '', design: { blocks: [{ type: 'pair', title2: 'Only me' }] } }, place); assert.match(m.html, /Only me/); assert.equal(/class="half"/.test(m.html), false); });
test('a design can’t hold anything it shouldn’t', () => {
  const d = cleanDesign({ look: { back: 'red;x:url(y)', card: '#ABCDEF', header: 'constructor' }, blocks: [{ type: 'constructor' }, { type: 'button', label: 'x', to: 'javascript:alert(1)' }, { type: 'picture', src: 'data:x', wide: 'toString' }, null] });
  assert.equal(d.look.back, 'back'); assert.equal(d.look.card, '#ABCDEF'); assert.equal(d.look.header, 'left'); assert.deepEqual(d.blocks.map(b => b.type), ['button', 'picture']); assert.equal(d.blocks[0].to, ''); assert.equal(d.blocks[1].src, ''); assert.equal(d.blocks[1].wide, 'yes');
});
test('words can be read whatever colours are chosen', () => {
  for (const s of [...SWATCHES, '#777777', '#ff0000', '#00ff00', '#808000']) { const p = paint(cleanDesign({ look: { card: s }, blocks: [] }).look); for (const k of ['ink', 'link', 'quiet']) assert.ok(contrast(p[k], colour(s)) >= 4.4, `${k} on ${s}`); }
});
test('it won’t send a button that goes nowhere', () => {
  const l = design => letterProblems(onlyLetter({ subject: 'S', design: { blocks: [{ type: 'words', md: 'Hello' }, design] } }), true).join();
  assert.match(l({ type: 'button', label: 'Go' }), /where the “Go” button goes/); assert.match(l({ type: 'story', title: 'T', label: 'Read' }), /where “Read” goes/); assert.equal(l({ type: 'button' }), ''); assert.equal(l({ type: 'story', label: 'Read' }), '', 'an empty one is left out');
});
test('templates are saved, changed and deleted, and one being used elsewhere isn’t overwritten', async () => {
  const design = READY[2].design, put = (from, name) => s.call('/api/template/save', { from, template: { name, design } }), list = async () => (await s.call('/api/letters')).templates;
  assert.equal((await put(null, ' ')).status, 400); const { id } = await put(null, 'Monthly'); assert.equal((await list())[0].name, 'Monthly'); assert.deepEqual(cleanDesign((await list())[0].design), design);
  assert.equal((await put({ id, rev: 1 }, 'Monthly two')).status, 200); assert.equal((await put({ id, rev: 1 }, 'Stale')).status, 409); assert.equal((await list())[0].name, 'Monthly two');
  s.NEWS.rows("INSERT INTO pictures VALUES ('p.jpg', 'x')"); const withPicture = { blocks: [{ type: 'picture', src: '/images/p.jpg', alt: 'P' }, { type: 'words', md: 'Hi' }] }, t = await s.call('/api/template/save', { from: null, template: { name: 'P', design: withPicture } }), l = await save('draft', { subject: 'P', design: withPicture });
  await s.call('/api/letter/delete', { id: l.id, rev: 1 }); assert.equal(s.NEWS.rows('SELECT name FROM pictures').length, 1, 'the template still needs it'); await s.call('/api/template/delete', { id: t.id, rev: 1 }); assert.equal(s.NEWS.rows('SELECT name FROM pictures').length, 0);
  assert.equal((await s.call('/api/template/delete', { id, rev: 2 })).status, 200); assert.equal((await s.call('/api/template/save', { from: null, template: { name: 'x', design } }, {})).status, 403);
});
test('newsletters from before templates still open and send', async () => {
  const NEWS = database(); NEWS.rows("CREATE TABLE letters (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL, send_at TEXT, saved_at TEXT NOT NULL, subject TEXT NOT NULL, preview TEXT NOT NULL, body TEXT NOT NULL, broadcast TEXT, claimed_at TEXT, sent_at TEXT, people INTEGER, problem TEXT)"); NEWS.rows("INSERT INTO letters (id, rev, state, saved_at, subject, preview, body) VALUES ('old', 1, 'draft', 'x', 'Old', '', 'Hello **there**')");
  const [l] = await all({ NEWS }, 'SELECT * FROM letters'); assert.equal(l.design, null); assert.match(newsletter(l, place).html, /Hello <strong>there<\/strong>/); assert.equal(onlyLetter(l).body, 'Hello **there**');
});
