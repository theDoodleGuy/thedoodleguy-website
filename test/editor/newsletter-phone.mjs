// Writes, tests, schedules and stops a newsletter, and looks after the list, the way the owner would on a phone. Then
// joins from the real site. Needs Playwright:  node test/editor/newsletter-phone.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { start } from './server.mjs';
import news from '../../newsletter/worker.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright'), root = new URL('../..', import.meta.url).pathname, shots = process.argv[2];
const s = await start(), browser = await chromium.launch(), errors = [], page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
page.on('console', m => { if (m.type() === 'error' && /Security Policy/.test(m.text()) && !/Applying inline style/.test(m.text())) errors.push(m.text()); });
const shot = async (n, p = page) => { if (shots) await p.screenshot({ path: join(shots, `n-${n}.png`), fullPage: true }); };
const step = async (name, f) => { try { await f(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 12).join('\n     ')); process.exitCode = 1; await shot(`fail-${name.replace(/\W+/g, '-')}`); } };
const toast = t => page.waitForFunction(x => document.querySelector('#toast').textContent.includes(x), t, { timeout: 15000 }), press = name => page.getByRole('button', { name, exact: true }).click();
const letters = () => s.NEWS.rows('SELECT * FROM letters'), png = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#ffe94a'; g.fillRect(0, 0, 900, 400); g.fillStyle = '#2b4eff'; g.arc(450, 200, 120, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; }), 'base64');

await step('adds people, finds one and removes one', async () => {
  await page.goto(`${s.url}/#/people`); await page.waitForSelector('h1:text("Subscribers")'); await page.fill('#add', 'ann@example.com\nbo@example.com, cy@example.com'); await press('Add them'); await toast('Tick the box');
  await page.check('#agreed'); await press('Add them'); await toast('3 people added'); assert.equal(await page.textContent('.big'), '3');
  await page.fill('#find', 'bo@'); await page.waitForFunction(() => document.querySelectorAll('.person').length === 1); await page.click('[aria-label="Take bo@example.com off the list"]'); await press('Take them off'); await toast('Taken off'); assert.equal(await page.textContent('.big'), '2'); await shot('1-people');
  const [d] = await Promise.all([page.waitForEvent('download'), press('Download the list')]); assert.match(readFileSync(await d.path(), 'utf8'), /"bo@example\.com","removed"/);
});
await step('starts one from a blog post, adds a picture and sends a test', async () => {
  await page.click('.tabs >> text=Newsletters'); await press('Write a newsletter'); await page.waitForSelector('#start'); await page.selectOption('#start', 'i-wrote-a-book-in-three-days');
  assert.match(await page.inputValue('#subject'), /book/); await page.fill('#preview', 'And no, it wasn’t cheating.'); await page.locator('.block-open').nth(1).click();
  await page.click('.rich'); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await press('Heading'); await page.keyboard.type('One thing to try'); await page.keyboard.press('Enter'); await page.keyboard.type('Write the {{{brief}}} first.');
  await page.setInputFiles('.block-edit input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: png }); await page.waitForSelector('#inside-0'); await press('Send now'); await page.waitForSelector('.wrong:not([hidden])'); assert.match(await page.textContent('.wrong'), /picture shows/); await page.fill('#inside-0', 'A blue circle');
  await shot('2-writing'); await press('Send me a test'); await toast('Test sent to owner@example.com'); const m = s.post.mails.at(-1); assert.match(m.html, /https:\/\/media\.example\/images\/[\w-]+\.jpg/); assert.match(m.html, /href="https?:\/\/[^"]+\/blog\/i-wrote-a-book/); assert.equal(m.html.includes('{{{'), false); assert.equal(letters().length, 0);
});
await step('unsaved writing survives the page closing', async () => {
  await page.reload(); await page.waitForSelector('text=Your unsaved changes are here'); assert.match(await page.inputValue('#subject'), /book/);
});
await step('saves, previews, schedules, stops and sends', async () => {
  await press('Save draft'); await toast('Draft saved'); await shot('3-draft'); const [view] = await Promise.all([page.context().waitForEvent('page'), page.click('a.button:text-is("Preview")')]); await view.waitForLoadState();
  assert.ok(await view.evaluate(() => [...document.images].every(i => i.naturalWidth > 0))); await shot('4-email', view); assert.ok(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await view.close();
  await page.selectOption('#when', 'later'); await page.fill('#send-at', '2099-07-01T09:30'); await press('Schedule'); await toast('Scheduled for Wednesday 1 July 2099 at 09:30'); assert.equal(letters()[0].send_at, '2099-07-01T08:30:00Z'); await page.click('text=All newsletters'); await page.waitForSelector('.tag.scheduled'); await shot('5-list');
  await page.click('.item'); await press('Stop and keep as draft'); await toast('Stopped'); assert.equal(letters()[0].state, 'draft'); await page.selectOption('#when', 'now'); await press('Send now'); await press('Send it'); await toast('still cancel');
  await page.waitForFunction(() => /^1:5\d$/.test(document.querySelector('[role=timer]').textContent)); assert.equal(await page.getByRole('button').count(), 1, 'only Cancel can be pressed'); await shot('5b-countdown'); await page.reload(); await page.waitForSelector('[role=timer]'); await page.click('text=All newsletters'); await page.waitForSelector('text=/Sends in 1:/'); await shot('5c-list-countdown'); await page.click('.item');
  await press('Cancel sending'); await toast('Nothing was sent'); assert.equal(letters()[0].state, 'draft'); await press('Send now'); await press('Send it'); await page.waitForSelector('[role=timer]');
  const link = s.env.NEWSLETTER; s.env.NEWSLETTER = { fetch: (u, i) => news.fetch(new Request(u, i), { ...s.env, SEGMENT_ID: 's', TOPIC_ID: 't' }) }; s.NEWS.rows(`UPDATE letters SET send_at = '${new Date(Date.now() + 4000).toISOString().replace(/\.\d+/, '')}'`); await page.reload();
  await page.waitForSelector('[role=timer]'); await toast('Sent to 2 people'); s.env.NEWSLETTER = link; await shot('5d-sent'); await page.goto(`${s.url}/#/letters`); await page.waitForSelector('.tag.sent'); assert.match(await page.textContent('.item'), /to 2 people/); assert.equal(s.post.deliveries.length, 2);
  await page.click('.item'); await page.waitForSelector('text=can’t be changed'); await press('Copy to a new one'); await page.waitForFunction(() => document.querySelector('#subject')?.value.startsWith('Copy of'));
});
await step('fits the phone, and nothing went wrong behind the scenes', async () => {
  for (const at of ['#/letters', '#/letter/new', '#/people', '#/']) { await page.goto(`${s.url}/${at}`); await page.waitForTimeout(300); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at); } assert.deepEqual(errors, []);
});
await step('joins from the real site, and confirms', async () => {
  // The site is built with the form switched on. The robot check is a stand-in.
  const out = mkdtempSync(join(tmpdir(), 'site-')), real = globalThis.fetch; execFileSync('npx', ['eleventy', '--quiet', `--output=${out}`], { cwd: root, env: { ...process.env, NEWSLETTER_CHECK: 'key' } });
  globalThis.fetch = (u, i) => (String(u).includes('turnstile') ? Response.json({ success: true }) : real(u, i)); let env;
  const site = createServer((q, r) => {
    let f = join(out, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; r.writeHead(existsSync(f) ? 200 : 404, { 'Content-Type': f.endsWith('css') ? 'text/css' : 'text/html' }); r.end(existsSync(f) ? readFileSync(f) : '');
  }); await new Promise(ok => site.listen(0, ok)); const at = `http://localhost:${site.address().port}`; env = { ...s.env, SITE_URL: at, LINK_SECRET: 'l', TURNSTILE_SECRET: 't' };
  const p = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage(); await p.route('**/turnstile/**', r => r.fulfill({ contentType: 'text/javascript', body: 'window.turnstile={render:(b,o)=>{setTimeout(()=>o.callback("ok"),50);return 1},reset(){}};newsletterReady();' })); await p.route('https://thedoodleguy-newsletter.*/**', async r => { const q = r.request(), x = await news.fetch(new Request(q.url(), { method: q.method(), headers: q.headers(), body: q.postData() || undefined }), env); await r.fulfill({ status: x.status, headers: Object.fromEntries(x.headers), body: await x.text() }); }); await p.route(/fonts\.g/, r => r.abort());
  await p.goto(at); await p.fill('#newsletter-form [type=email]', 'gem@example.com'); await p.click('#newsletter-form button'); await p.waitForFunction(() => /Nearly there/.test(document.querySelector('#newsletter-said').textContent)); if (shots) await p.locator('#newsletter').screenshot({ path: join(shots, 'n-6-joined.png') });
  const mail = s.post.mails.at(-1); assert.equal(mail.to, 'gem@example.com'); const view = await browser.newPage({ viewport: { width: 412, height: 700 } }); await view.setContent(mail.html); await shot('7-confirm-email', view);
  await p.goto(/http\S+newsletter\/#\S+/.exec(mail.text)[0]); await p.waitForSelector('#confirm-go:not([hidden])'); await shot('8-confirm', p); assert.equal(s.NEWS.rows("SELECT * FROM people WHERE email = 'gem@example.com'").length, 0); await p.click('#confirm-go'); await p.waitForFunction(() => /on the list/.test(document.querySelector('#confirm-said').textContent) && document.querySelector('#confirm-go').hidden);
  assert.equal(s.NEWS.rows("SELECT * FROM people WHERE email = 'gem@example.com'")[0].state, 'active'); site.close(); site.closeAllConnections(); globalThis.fetch = real;
});
await browser.close(); s.stop();
