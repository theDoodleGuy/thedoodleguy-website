// The typing box's Markdown has to mean the same thing to the site. markdown-it is what the site is built with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import MarkdownIt from 'markdown-it';
import { toHtml, toMarkdown, oddMarkdown, picturesIn } from '../admin/public/markdown.mjs';
import { readPost, writePost, problems, slugOf } from '../admin/public/post.mjs';

const site = new MarkdownIt({ html: true });
const B = '(?:p|ul|ol|li|h2|h3|hr|blockquote)';
const flat = html => html.replace(/<br>\n/g, '<br>').replace(new RegExp(`(</?${B}>)\\n+`, 'g'), '$1').replace(new RegExp(`\\n+(</?${B}>)`, 'g'), '$1').replace(/\n/g, ' ').replace(/&quot;/g, '"').replace(/<li><p>(.*?)<\/p><\/li>/g, '<li>$1</li>').trim();
const dir = new URL('../src/posts/', import.meta.url), files = readdirSync(dir).filter(f => f.endsWith('.md'));

for (const f of files) test(`existing post is safe to edit: ${f}`, () => {
  const text = readFileSync(new URL(f, dir), 'utf8'), p = readPost(f, text);
  assert.equal(p.locked, false);
  assert.equal(flat(toHtml(p.body)), flat(site.render(p.body)), 'shown as the site shows it');
  assert.equal(writePost(p, text), text, 'saving without changes changes nothing');
  const again = toMarkdown(toHtml(p.body));
  assert.equal(flat(site.render(again)), flat(site.render(p.body)), 'typing in it loses nothing');
  assert.deepEqual(problems(p, true), []);
});
test('things that look like formatting stay as typed', () => {
  for (const [html, md] of [
    ['<p>1. Not a list</p>'], ['<p>- nor this</p>'], ['<p># 5 stars ***</p>'], ['<p>a_b_c [x](y) `z` ~~q~~ \\n</p>'], ['<p>{{ site.url }} {% raw %} &amp;amp; &lt;script&gt;</p>'],
    ['<p>mid<strong>dle</strong>word and <strong>"quoted"</strong>next</p>'], ['<p><strong>both <em>at once</em></strong></p>'], ['<p><em>a</em><strong>b</strong></p>'],
    ['<p>one<br>- two</p>'], ['<p>one<br>2. two</p>'], ['<blockquote><p>a</p><p>b</p></blockquote>'], ['<blockquote><ul><li>a</li><li>b</li></ul></blockquote>'], ['<h2>C#</h2>'], ['<h2>Part #</h2>'],
    ['<p><a href="https://x.test/a_(b)?c=1&amp;copy=2">l*nk</a></p>', 0], ['<p><img src="/images/a-1.webp" alt="A cat &amp; dog"></p>'], ['<p>x</p><hr><p>y</p>'], ['<ul><li>1. a</li><li>- b</li><li>c<br>d</li></ul><ol><li>e</li></ol>'], ['<p>=</p>'], ['<p>+ a</p>'], ['<p>a &copy; b &amp;copy; c</p>', 0]
  ]) {
    const out = toMarkdown(html);
    assert.equal(oddMarkdown(out), false, out);
    if (md !== 0) assert.equal(flat(site.render(out)), html.replace(/&quot;/g, '"'), out);
    assert.equal(flat(toHtml(out)), flat(site.render(out)), out);
    assert.equal(toMarkdown(toHtml(out)), out, 'steady');
  }
  assert.doesNotMatch(toMarkdown('<p>{{ a }} {% b %}</p>'), /\{[{%#]/); // page-template signs never reach the site's template reader
});
test('thousands of jumbled posts read the same here and on the site', () => {
  let seed = 7; const r = n => (seed = (seed * 48271) % 2147483647) % n, pick = a => a[r(a.length)];
  const bit = () => pick(['word', 'two words', ' ', '*', '**', '_', '. ', '"quoted"', '(x)', '1. ', '- ', '#', '\\', '[', ']', '&lt;', '&amp;', '!', '{{', ' end', 'é', '’', '~', '`', '>'.replace('>', '&gt;'), '+', '=', '|', ':']);
  const run = d => Array.from({ length: 1 + r(4) }, () => (d && r(3) === 0 ? pick([x => `<strong>${x}</strong>`, x => `<em>${x}</em>`, x => `<a href="/blog/a/">${x}</a>`, () => '<br>'])(run(d - 1)) : bit())).join('');
  const block = () => pick([() => `<p>${run(2)}</p>`, () => `<p>${run(2)}</p>`, () => `<h2>${run(1)}</h2>`, () => `<ul><li>${run(2)}</li><li>${run(2)}</li></ul>`, () => `<ol><li>${run(1)}</li></ol>`, () => `<blockquote><p>${run(1)}</p></blockquote>`, () => '<hr>'])();
  const text = h => h.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/\s+/g, '');
  for (let n = 0; n < 20000; n++) {
    const html = Array.from({ length: 1 + r(3) }, block).join(''), out = toMarkdown(html);
    assert.equal(flat(toHtml(out)), flat(site.render(out)), `${html}\n${out}`);
    assert.equal(text(site.render(out)), text(html), `${html}\n${out}`);
    assert.equal(oddMarkdown(out), false, out);
  }
});
test('posts this screen would damage are locked', () => {
  for (const body of ['```\ncode\n```', '| a | b |\n|---|---|', '<div>x</div>', '- a\n  - b', '{{ site.url }}', 'Title\n---', '[a](javascript:alert(1))']) assert.equal(readPost('a.md', `---\ntitle: A\ndate: 2026-01-01\n---\n${body}\n`).locked, true, body);
  assert.equal(readPost('a.md', '---\ntitle: A\ntags:\n  - x\n---\nhi\n').locked, true);
});
test('a new post becomes a file the site understands', () => {
  const p = { title: 'It’s "quoted": yes', metaTitle: '', description: '', excerpt: 'Short.', date: '2027-01-05T08:00:00Z', pillar: 'Adaptation', readTime: '', body: 'Hi ![A cat](/images/a.webp)' };
  const text = writePost(p), back = readPost('x.md', text);
  assert.equal(back.title, p.title); assert.equal(back.description, 'Short.'); assert.equal(back.readTime, '1 min'); assert.equal(back.locked, false);
  assert.equal(slugOf(p), 'its-quoted-yes'); assert.deepEqual(picturesIn(p.body), [{ src: '/images/a.webp', alt: 'A cat' }]);
  const changed = writePost({ ...back, title: 'New' }, text.replace('---\n\n', 'extra: kept\n---\n\n'));
  assert.match(changed, /title: "New"/); assert.match(changed, /extra: kept/);
});
