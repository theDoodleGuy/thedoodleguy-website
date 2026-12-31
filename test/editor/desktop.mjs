// Looks at every screen on a computer: nothing runs off the side, the questions it asks can be answered either way, and
// unsaved writing isn't lost by leaving. Needs Playwright:  node test/editor/desktop.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { start } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright'), shots = process.argv[2];
const s = await start(), browser = await chromium.launch(), errors = [], page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('dialog', d => d.accept());
const step = async (name, f) => { try { await f(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 12).join('\n     ')); process.exitCode = 1; } };
const press = name => page.getByRole('button', { name, exact: true }).click(), go = async at => { await page.goto(`${s.url}/${at}`); await page.waitForSelector('h1'); };
const look = async name => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150); if (shots) await page.screenshot({ path: join(shots, `d-${name}.png`) }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} runs off the side`); };
const letter = { subject: 'Three tools I’d keep if I could only keep three', preview: 'And the one I finally cancelled.', body: 'Hello, it’s Paul.' };
const words = { slug: '', title: 'What a client really buys', metaTitle: '', description: '', excerpt: 'It was never the logo.', date: '', pillar: 'Adaptation', readTime: '', body: 'It was never the logo.' };

await step('lists nothing yet', async () => { await go('#/letters'); await page.waitForSelector('.empty'); await look('letters-empty'); });
await s.call('/api/save', { how: 'scheduled', from: null, post: words, publish_at: '2027-01-05T08:00:00Z' });
await s.call('/api/save', { how: 'draft', from: null, post: { ...words, title: 'Notes on taste', pillar: '' } });
await s.call('/api/people/add', { text: 'ann@example.com\nbo@example.com\ncy@example.com', agreed: true });
await s.call('/api/letter/save', { how: 'scheduled', from: null, letter, send_at: '2027-01-06T08:00:00Z' });
await s.call('/api/letter/save', { how: 'draft', from: null, letter: { ...letter, subject: 'A quiet one about sketchbooks' } });

await step('narrows the list down', async () => {
  await go('#/'); await page.reload(); await page.waitForSelector('.next'); await look('posts'); const all = await page.locator('.item').count();
  await page.click('.chips button:has-text("Draft")'); assert.equal(await page.locator('.item').count(), 1); await page.click('.chips button:has-text("All")'); await page.fill('#search', 'CLIENT'); assert.ok(await page.locator('.item').count() < all); await page.fill('#search', 'zzz'); await page.waitForSelector('text=No posts match that');
});
await step('writing a post', async () => {
  await go('#/post/i-wrote-a-book-in-three-days'); await page.waitForSelector('.rich'); await look('post');
  const all = await page.inputValue('#title'); await page.fill('#title', `${all} and then some more words to make it long`); assert.match(await page.textContent('.seen'), /thing|book/); assert.ok(await page.evaluate(() => { const t = document.querySelector('#title'); return t.scrollHeight <= t.clientHeight + 4; }));
});
await step('asks before leaving unsaved writing, and keeps it', async () => {
  await page.click('.tabs >> text=Subscribers'); await page.waitForSelector('dialog'); await look('ask'); await press('Stay here'); assert.match(page.url(), /#\/post\//); assert.match(await page.inputValue('#title'), /some more words/);
  await page.click('.tabs >> text=Subscribers'); await press('Leave'); await page.waitForSelector('h1:text("Subscribers")'); await page.goBack(); await page.waitForSelector('text=Your unsaved changes from last time are back'); assert.match(await page.inputValue('#title'), /some more words/); await press('Throw them away');
});
await step('the newsletter screens', async () => {
  await go('#/letters'); await page.waitForSelector('.next'); await look('letters'); await go('#/letter/new'); await page.waitForSelector('#start'); await page.selectOption('#start', 'i-wrote-a-book-in-three-days'); await page.waitForTimeout(600); await look('letter'); assert.match(await page.textContent('.seen'), /book/);
  await page.click('.tabs >> text=Subscribers'); await press('Leave'); await page.waitForSelector('.person'); await look('people');
  await page.click('[aria-label="Take ann@example.com off the list"]'); await press('Cancel'); assert.equal(await page.textContent('.big'), '3');
});
await step('a second in-between size', async () => { await page.setViewportSize({ width: 820, height: 1100 }); for (const [at, name] of [['#/', 'tablet'], ['#/new', 'tablet-post'], ['#/people', 'tablet-people']]) { await go(at); await page.waitForTimeout(300); await look(name); } });
await step('nothing went wrong behind the scenes', async () => { assert.deepEqual(errors.filter(e => !/Applying inline style/.test(e)), []); });
await browser.close(); s.stop();
