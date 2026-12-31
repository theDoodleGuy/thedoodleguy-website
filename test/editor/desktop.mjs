// Looks at every screen on a computer: nothing runs off the side, the questions it asks can be answered either way, and
// unsaved writing isn't lost by leaving. Needs Playwright:  node test/editor/desktop.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { start } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright'), shots = process.argv[2];
const s = await start(), browser = await chromium.launch(), errors = [], page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
page.setDefaultTimeout(10000); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('dialog', d => d.accept());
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
  await go('#/letters'); await page.waitForSelector('.next'); await look('letters'); await go('#/letter/new'); await page.waitForSelector('#start'); await page.selectOption('#start', 'i-wrote-a-book-in-three-days'); await page.fill('#preview', 'Honestly.'); await page.waitForTimeout(600); await look('letter'); assert.match(await page.textContent('.seen'), /book/);
  await page.click('.tabs >> text=Subscribers'); await press('Leave'); await page.waitForSelector('.person'); await look('people');
  await page.click('[aria-label="Take ann@example.com off the list"]'); await press('Cancel'); assert.equal(await page.textContent('.big'), '3');
});
const names = () => page.locator('.block-open').evaluateAll(all => all.map(b => b.getAttribute('aria-label'))), toTop = () => page.evaluate(() => scrollTo(0, 0)), pick = (group, name) => page.click(`[aria-label="${group}"] [aria-label="${name}"]`);
await step('makes a template of your own from a ready-made one', async () => {
  await go('#/letters'); await page.click('.head >> text=Templates'); await page.waitForSelector('.gallery'); assert.equal(await page.locator('.gallery li').count(), 6); await look('templates');
  await page.click('[aria-label="Make your own version of Round-up"]'); await page.waitForSelector('.block'); await page.fill('#template-name', 'Monthly round-up'); const before = await names();
  await page.locator('.block-open').nth(0).click(); await page.keyboard.type('Here’s what I made this month.'); await press('Done'); assert.match((await names())[0], /what I made/);
  await page.locator('.block-open').nth(1).click(); await press('Move down this block'); await press('Done'); assert.deepEqual((await names()).slice(1, 3), [before[2], before[1]]);
  await toTop(); await page.locator('.block').nth(2).hover(); await page.locator('.grip').nth(2).dragTo(page.locator('.block').nth(1), { targetPosition: { x: 200, y: 4 } }); assert.deepEqual((await names()).slice(1), before.slice(1), 'dragging puts it back');
  await press('Add a block'); await look('add-block'); await page.click('.kinds button:has-text("Button")'); await page.fill('.for-line input', 'See it all'); await page.fill('.for-link input', 'example.com/shop'); await press('Done');
  await pick('Behind the newsletter', 'Pale link colour'); await page.selectOption('#look-corners', 'square'); await toTop(); await look('template'); await press('Phone'); await look('template-phone');
  await press('Save template'); await page.waitForSelector('[aria-label="Edit Monthly round-up"]'); await look('templates-yours');
});
await step('writes with it, changes the colours, and what’s sent is what was on the screen', async () => {
  await page.click('[aria-label="Write with Monthly round-up"]'); await press('Replace it'); await page.waitForSelector('.block'); await page.fill('#subject', 'What I made in December');
  await page.locator('.block-open').nth(1).click(); await page.getByLabel('Fill it in from a blog post').selectOption('i-wrote-a-book-in-three-days'); assert.match(await page.locator('.for-line input').first().inputValue(), /book/); await look('story'); await press('Done');
  await page.click('summary'); await pick('The newsletter', 'Ink'); await press('Send now'); await page.waitForSelector('dialog'); await press('Cancel'); await press('Send me a test'); await page.waitForFunction(() => /Test sent/.test(document.querySelector('#toast').textContent));
  const m = s.post.mails.at(-1); assert.match(m.html, /what I made this month/); assert.match(m.html, /https:\/\/example\.com\/shop/); assert.equal(/Keep each one short|Three is plenty|<svg/.test(m.html), false, 'prompts are never sent'); assert.match(m.html, /background:#17161A/);
  const view = await page.context().newPage(); await view.setViewportSize({ width: 700, height: 900 }); await view.setContent(m.html); if (shots) await view.screenshot({ path: join(shots, 'd-email.png'), fullPage: true }); await view.close();
  await press('Save as a template'); await page.fill('#ask-words', 'Dark one'); await press('Save it'); await page.waitForFunction(() => /Dark one/.test(document.querySelector('#toast').textContent)); assert.equal(s.NEWS.rows('SELECT name FROM templates').length, 2); await press('Save draft'); await page.waitForFunction(() => /Draft saved/.test(document.querySelector('#toast').textContent));
});
await step('deletes a template, and newsletters made with it stay', async () => {
  await go('#/templates'); await page.click('[aria-label="Edit Monthly round-up"]'); await page.waitForSelector('.block'); await press('Delete it'); await page.click('dialog >> text="Delete it"'); await page.waitForSelector('.gallery'); assert.deepEqual(s.NEWS.rows('SELECT name FROM templates').map(t => t.name), ['Dark one']);
  await go('#/letters'); await page.click('text=What I made in December'); await page.waitForSelector('.block'); assert.match((await names())[0], /what I made/);
});
await step('a second in-between size', async () => { await page.setViewportSize({ width: 820, height: 1100 }); for (const [at, name] of [['#/', 'tablet'], ['#/new', 'tablet-post'], ['#/people', 'tablet-people']]) { await go(at); await page.waitForTimeout(300); await look(name); } });
await step('nothing went wrong behind the scenes', async () => { assert.deepEqual(errors.filter(e => !/Applying inline style/.test(e)), []); });
await browser.close(); s.stop();
