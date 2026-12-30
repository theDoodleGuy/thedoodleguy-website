import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from './editor/server.mjs';
import { pass } from './editor/sign-in.mjs';
import { signedIn } from '../admin/access.mjs';
import { fromUk, toUk, inWords } from '../admin/public/schedule.mjs';
import worker from '../admin/worker.mjs';

const s = await start(); test.after(() => s.stop());
const post = (title, more = {}) => ({ title, slug: '', metaTitle: '', description: '', excerpt: 'A teaser.', date: '', pillar: 'Adaptation', readTime: '', body: 'Some words.', ...more });
const drafts = async () => (await s.call('/api/posts')).drafts, oid = slug => s.git('rev-parse', `main:src/posts/${slug}.md`);
const save = (how, p, from = null, publish_at = null) => s.call('/api/save', { how, from, post: p, publish_at });
const soon = '2099-01-05T08:00:00Z';

test('only a real sign-in gets in, and other websites can’t save', async () => {
  const at = (path, headers) => worker.fetch(new Request(`http://x${path}`, { headers }), s.env);
  for (const path of ['/', '/api/posts', '/preview?id=1']) for (const headers of [{}, { 'Cf-Access-Jwt-Assertion': pass({}, { forged: true }) }, { 'Cf-Access-Jwt-Assertion': pass({ aud: ['other'] }) }, { 'Cf-Access-Jwt-Assertion': pass({ exp: 1 }) }]) assert.equal((await at(path, headers)).status, 403);
  assert.equal(await signedIn(new Request('http://x', { headers: { 'Cf-Access-Jwt-Assertion': pass() } }), {}), null);
  assert.equal((await s.call('/api/save', { how: 'draft', post: post('X') }, {})).status, 403);
});
test('a draft never touches the public repository', async () => {
  const before = s.git('rev-parse', 'main'), made = await save('draft', post('Secret plan'));
  assert.equal(made.status, 200); assert.equal(s.git('rev-parse', 'main'), before);
  let [d] = await drafts(); assert.equal(d.title, 'Secret plan');
  assert.equal((await save('draft', { ...d, title: 'Secret plan 2' }, { id: d.id, rev: d.rev })).status, 200);
  assert.equal((await save('draft', d, { id: d.id, rev: d.rev })).status, 409, 'an old copy can’t overwrite a newer one');
  [d] = await drafts(); assert.equal(d.title, 'Secret plan 2');
  assert.equal((await s.call('/api/delete', { id: d.id, rev: 1 })).status, 409);
  assert.equal((await s.call('/api/delete', { id: d.id, rev: d.rev })).status, 200);
  assert.deepEqual(await drafts(), []); assert.equal(s.git('rev-parse', 'main'), before);
});
test('a scheduled post goes live at its time, once, dated then', async () => {
  assert.equal((await save('scheduled', post('On time'), null, '2020-01-01T00:00:00Z')).status, 400);
  assert.equal((await save('scheduled', post('On time', { excerpt: '' }), null, soon)).status, 400);
  await save('scheduled', post('On time'), null, soon);
  await s.tick('2099-01-05T07:55:00Z'); assert.equal(s.file('on-time'), null);
  s.state.down = true; const log = console.error; console.error = () => {}; await s.tick(soon); s.state.down = false; console.error = log;
  assert.equal(s.file('on-time'), null); assert.equal((await drafts()).length, 1, 'still waiting after a fault');
  await s.tick('2099-01-05T08:05:00Z');
  assert.match(s.file('on-time'), /date: 2099-01-05T08:00:00Z/); assert.deepEqual(await drafts(), []);
  const head = s.git('rev-parse', 'main'); await s.tick('2099-01-05T08:10:00Z'); assert.equal(s.git('rev-parse', 'main'), head);
  assert.doesNotMatch(s.log(), /@|owner/, 'the public history doesn’t name anyone');
});
test('one stuck post doesn’t hold up the others, and a used address is never overwritten', async () => {
  await save('scheduled', post('On time', { body: 'Different.' }), null, soon); await save('scheduled', post('Next one'), null, soon);
  const log = console.error; console.error = () => {}; await s.tick(soon); console.error = log;
  assert.ok(s.file('next-one')); assert.match(s.file('on-time'), /Some words/);
  const [d] = await drafts(); assert.equal(d.title, 'On time');
  assert.equal((await save('live', d, { id: d.id, rev: d.rev })).status, 409);
  assert.equal((await drafts())[0].rev, d.rev, 'can be tried again'); await s.call('/api/delete', { id: d.id, rev: d.rev });
});
test('publish, edit, take down', async () => {
  assert.equal((await save('live', post('Hello there'))).slug, 'hello-there');
  const from = { slug: 'hello-there', oid: oid('hello-there') }, p = post('Hello again', { date: '2026-01-02', slug: 'elsewhere' });
  s.state.race = () => { s.git('update-ref', 'refs/heads/main', s.git('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'someone else')); };
  assert.equal((await save('live', p, from)).slug, 'hello-there');
  assert.match(s.file('hello-there'), /title: "Hello again"/); assert.equal(s.file('elsewhere'), null);
  assert.equal((await save('live', p, from)).status, 409);
  assert.equal((await save('draft', p, from)).status, 409); assert.deepEqual(await drafts(), [], 'no stray copy after a refusal');
  const made = await save('draft', p, { slug: 'hello-there', oid: oid('hello-there') });
  assert.equal(s.file('hello-there'), null); assert.equal((await drafts())[0].id, made.id);
});
test('refuses anything odd', async () => {
  for (const [how, p, from] of [['live', post('X', { body: '<script>alert(1)</script>' })], ['live', post('X', { body: '{{ site }}' })], ['live', post('X', { slug: '../../x' })], ['live', post('X'), { slug: '../x', oid: 'a'.repeat(40) }], ['live', post('X', { pillar: 'Nope' })], ['live', post('X', { date: 'today' })], ['other', post('X')]]) assert.equal((await save(how, p, from)).status, 400);
  assert.equal(s.file('x'), null);
});
test('times are UK times, summer and winter', () => {
  assert.equal(fromUk('2027-07-01T08:00'), '2027-07-01T07:00:00Z'); assert.equal(fromUk('2027-01-05T08:00'), '2027-01-05T08:00:00Z');
  assert.equal(toUk('2027-07-01T07:00:00Z'), '2027-07-01T08:00'); assert.equal(inWords('2027-01-05T08:00:00Z'), 'Tuesday 5 January 2027 at 08:00');
});
