// Writes, schedules, publishes, edits and takes down a post the way the owner would, on a phone. Needs Playwright:
//   node test/editor/phone.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { start } from './server.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = new URL('../..', import.meta.url).pathname, shots = process.argv[2];
const s = await start(), browser = await chromium.launch(), errors = [];
const page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
page.on('console', m => { if (m.type() === 'error' && /Security Policy/.test(m.text()) && !/Applying inline style/.test(m.text())) errors.push(m.text()); });
const shot = async (n, fullPage) => { if (shots) await page.screenshot({ path: join(shots, `${n}.png`), fullPage }); };
const step = async (name, f) => { try { await f(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 14).join('\n     ')); process.exitCode = 1; await shot(`fail-${name.replace(/\W+/g, '-')}`); } };
const toast = t => page.waitForFunction(x => document.querySelector('#toast').textContent.includes(x), t, { timeout: 15000 });
const press = name => page.getByRole('button', { name, exact: true }).click();
const paste = html => page.evaluate(x => { const d = new DataTransfer(); d.setData('text/html', x); d.setData('text/plain', 'plain'); document.querySelector('.rich').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, html);
const build = () => { const w = join(s.repo, 'out'); if (existsSync(w)) s.git('worktree', 'remove', '--force', w); s.git('worktree', 'add', '-qf', '--detach', w, 'main'); symlinkSync(join(root, 'node_modules'), join(w, 'node_modules')); execFileSync('npx', ['eleventy', '--quiet'], { cwd: w }); return f => (existsSync(join(w, '_site', f)) ? readFileSync(join(w, '_site', f), 'utf8') : null); };
const png = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#ffe94a'; g.fillRect(0, 0, 900, 500); g.fillStyle = '#2b4eff'; g.arc(450, 250, 150, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
const drafts = () => s.DB.rows('SELECT * FROM drafts').map(r => ({ ...r, ...JSON.parse(r.post) }));

await step('lists every post, and opening one changes nothing', async () => {
  await page.goto(s.url); await page.waitForSelector('h1:text("Blog posts")');
  const all = Object.keys(s.state.up); assert.equal(await page.locator('.item').count(), all.length); await shot('1-list');
  await page.waitForFunction(() => document.querySelector('#site-state').textContent === 'Site is up to date');
  for (const slug of all) {
    await page.goto(`${s.url}/#/post/${slug}`); await page.waitForSelector('.rich');
    const same = await page.evaluate(async slug => { const [{ tidy }, { toHtml, toMarkdown }, { blog }] = await Promise.all(['words', 'markdown', 'ui'].map(f => import(`/${f}.mjs`))); const p = blog.live.get(slug); return document.querySelector('h1').textContent === p.title && toMarkdown(tidy(document.querySelector('.rich'))) === toMarkdown(toHtml(p.body)); }, slug);
    assert.ok(same, slug); assert.ok(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled());
  }
});
await step('writes a post with a heading, bold, a link, a list and a picture', async () => {
  await page.goto(`${s.url}/#/`); await press('Write a new post'); await page.fill('#title', 'Drawing with robots'); await page.selectOption('#pillar', 'Tech Advances'); await page.click('.rich');
  await page.keyboard.type('Robots can draw.'); await page.keyboard.press('Enter');
  await press('Heading'); await page.keyboard.type('Can they though?'); await page.keyboard.press('Enter');
  await page.waitForSelector('[aria-label=Heading][aria-pressed=false]', { timeout: 3000 });
  await page.keyboard.type('Not '); await press('Bold'); await page.keyboard.type('really'); await press('Bold'); await page.keyboard.type('. See '); await press('Link');
  await page.selectOption('#link-pick', '/blog/how-to-build-ai-agents/'); await press('Add link'); await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await press('Bulleted list'); await page.keyboard.type('Pencil'); await page.keyboard.press('Enter'); await page.keyboard.type('Paper {{ x }} <b>');
  await page.setInputFiles('input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: png }); await page.waitForSelector('#inside-0'); await page.fill('#inside-0', 'A blue circle');
  await page.fill('#excerpt', 'A short teaser about robots.'); await shot('2-writing', true);
});
await step('unsaved writing survives the page closing', async () => {
  await page.waitForTimeout(600); await page.reload(); await page.waitForSelector('text=Your unsaved changes from last time are back');
  assert.equal(await page.inputValue('#title'), 'Drawing with robots');
  await page.click('.rich'); await page.setInputFiles('input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: png }); await page.waitForSelector('#inside-0');
});
await step('says what’s missing, then saves a private draft with a preview', async () => {
  await press('Publish'); await page.waitForSelector('.wrong:not([hidden])'); assert.match(await page.textContent('.wrong'), /picture shows/);
  await page.fill('#inside-0', 'A blue circle'); const head = s.git('rev-parse', 'main');
  await press('Save draft'); await toast('Draft saved'); assert.equal(s.git('rev-parse', 'main'), head); assert.equal(drafts().length, 1);
  const [other] = await Promise.all([page.context().waitForEvent('page'), page.click('text=Preview')]); await other.waitForLoadState();
  assert.equal(await other.textContent('h1'), 'Drawing with robots'); assert.ok(await other.evaluate(() => document.querySelector('.article-body img').naturalWidth > 0));
  if (shots) await other.screenshot({ path: join(shots, '3-preview.png'), fullPage: true }); await other.close();
});
await step('schedules it, and it goes live by itself', async () => {
  await page.selectOption('#when', 'later'); assert.match(await page.inputValue('#publish-at'), /T08:00$/);
  await page.fill('#publish-at', '2027-07-01T09:30'); await page.locator('#when').scrollIntoViewIfNeeded(); await shot('4-schedule');
  await press('Schedule'); await toast('Scheduled for Thursday 1 July 2027 at 09:30');
  await page.goto(`${s.url}/#/`); await page.waitForSelector('.tag.scheduled'); await shot('5-scheduled-list');
  await s.tick('2027-07-01T08:25:00Z'); assert.equal(s.file('drawing-with-robots'), null);
  await s.tick('2027-07-01T08:30:00Z'); const f = s.file('drawing-with-robots'); assert.match(f, /date: 2027-07-01T08:30:00Z/); assert.match(f, /\[Stop building robots[^\]]*\]\(\/blog\/how-to-build-ai-agents\/\)/); assert.deepEqual(drafts(), []);
  assert.equal(s.git('ls-tree', '--name-only', 'main:src/images').split('\n').length, 1); assert.equal(s.DB.rows('SELECT * FROM pictures').length, 0);
});
await step('publishes straight away, and the real site shows it properly', async () => {
  await page.goto(`${s.url}/#/new`); await page.reload(); await page.fill('#title', 'Pasted from Docs'); await page.selectOption('#pillar', 'Adaptation'); await page.click('.rich');
  await paste('<b style="font-weight:normal"><h1>Top</h1><p><span style="font-weight:700">Bold</span><span> and plain {{ site.url }} *stars*</span></p><ul><li><p>one</p></li></ul><script>alert(1)</script></b>');
  await page.setInputFiles('input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: png }); await page.waitForSelector('#inside-0'); await page.fill('#inside-0', 'Circle');
  await page.fill('#excerpt', 'Teaser.'); await page.fill('#slug', 'docs'); await press('Publish'); await toast('Published');
  assert.match(await page.textContent('.progress'), /about 2 minutes/); await shot('6-published');
  const read = build(), html = read('blog/docs/index.html');
  assert.match(html, /<h2>Top<\/h2>/); assert.match(html, /<strong>Bold<\/strong> and plain \{\{ site\.url \}\} \*stars\*/); const [, img] = /<img src="\/(images\/[^"]+)" alt="Circle">/.exec(html); assert.ok(read(img));
  assert.match(read('blog/index.html'), /Pasted from Docs/); assert.match(read('sitemap.xml'), /blog\/docs\//); assert.deepEqual(JSON.parse(read('saved.json')).docs, s.git('rev-parse', 'main:src/posts/docs.md'));
  s.built(); await page.waitForFunction(() => /on the site now/.test(document.querySelector('.progress').textContent), null, { timeout: 9000 });
});
await step('edits a published post, changing only what was changed', async () => {
  const slug = 'i-wrote-a-book-in-three-days', before = s.file(slug).split('\n'); await page.goto(`${s.url}/#/post/${slug}`); await page.waitForFunction(() => document.querySelector('h1').textContent.startsWith('I wrote a book'));
  await page.fill('#excerpt', 'New teaser.'); await press('Save'); await toast('Saved.'); const after = s.file(slug).split('\n');
  assert.equal(after.length, before.length); assert.deepEqual(after.filter((l, i) => l !== before[i]), ['excerpt: "New teaser."']);
});
await step('takes a post down, keeps it as a draft, then deletes it', async () => {
  await page.goto(`${s.url}/#/post/docs`); await page.waitForFunction(() => document.querySelector('h1').textContent === 'Pasted from Docs'); await press('Take it off the blog'); await press('Take it off'); await toast('Taken off the blog');
  assert.equal(s.file('docs'), null); assert.equal(drafts()[0].slug, 'docs'); await press('Delete this draft'); await press('Delete it'); await toast('Draft deleted'); assert.deepEqual(drafts(), []);
});
await step('fits the phone, and nothing went wrong behind the scenes', async () => {
  for (const at of ['#/', '#/new', '#/post/how-to-build-ai-agents']) { await page.goto(`${s.url}/${at}`); await page.waitForTimeout(200); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at); }
  assert.deepEqual(errors, []);
});
await browser.close(); s.stop();
