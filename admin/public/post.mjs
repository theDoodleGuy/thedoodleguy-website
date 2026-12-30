// What a blog post is: its rules, and how it's written as a file in src/posts. Shared by the screen and its Worker.
import { isTime } from './schedule.mjs';
import { oddMarkdown, picturesIn, wordsOf } from './markdown.mjs';

export const PILLARS = ['Adaptation', 'Tech Advances', 'Past Experience'];
// The parts of a post, in the order they're written at the top of its file. The words themselves are `body`, in Markdown.
const PARTS = ['title', 'metaTitle', 'description', 'excerpt', 'date', 'pillar', 'readTime'];
export const slug = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f’'“”"]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
export const slugOf = p => slug(p.slug || p.title);
export const isSlug = s => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length <= 80;
export const readTime = body => `${Math.max(1, Math.round(wordsOf(body).split(' ').length / 180))} min`;
// Keeps only what a post is made of, whatever the browser sent.
export const only = p => Object.fromEntries(['slug', ...PARTS, 'body'].map(k => [k, typeof p?.[k] === 'string' ? (k === 'body' ? p[k] : p[k].replace(/\s+/g, ' ').trim()) : '']));

// ---------- the file ----------
const value = raw => {
  if (raw.startsWith('"')) { try { return JSON.parse(raw); } catch { return null; } }
  if (raw.startsWith("'")) return /^'(?:[^']|'')*'$/.test(raw) ? raw.slice(1, -1).replace(/''/g, "'") : null;
  return /^[[{|>&*!%@`#]|: | #/.test(raw) ? null : raw;
};
function split(text) {
  const [, top, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n')) || [];
  if (top === undefined) return null;
  const lines = top.split('\n').map(line => { const [, key, raw] = /^([A-Za-z]\w*):\s*(.*?)\s*$/.exec(line) || []; return { line, key, value: key ? value(raw) : null }; });
  return lines.some(l => l.value === null) ? null : { lines, body };
}
// Reads a file. `locked` means it holds something this screen can't edit without damaging it.
export function readPost(name, text) {
  const file = split(text), post = Object.fromEntries(PARTS.map(k => [k, '']));
  if (file) for (const l of file.lines) if (PARTS.includes(l.key)) post[l.key] = l.value;
  const body = file ? file.body.trim() : '', slug = name.replace(/\.md$/, '');
  return { ...post, title: post.title || slug, slug, body, locked: !file || oddMarkdown(body) || !isTime(post.date) && !/^\d{4}-\d\d-\d\d$/.test(post.date) };
}
// Writes a file. Lines that haven't changed stay exactly as they were, and so does anything this screen doesn't know about.
export function writePost(p, old) {
  const was = (old && split(old)?.lines) || [], now = { ...p, description: p.description || p.excerpt, readTime: p.readTime || readTime(p.body) };
  const line = k => { const before = was.find(l => l.key === k); return !now[k] ? null : before?.value === now[k] ? before.line : `${k}: ${['date', 'pillar', 'readTime'].includes(k) ? now[k] : JSON.stringify(now[k])}`; };
  const lines = was.length ? [...was.map(l => (PARTS.includes(l.key) ? line(l.key) : l.line)), ...PARTS.filter(k => !was.some(l => l.key === k)).map(line)] : PARTS.map(line);
  return `---\n${lines.filter(l => l !== null).join('\n')}\n---\n\n${p.body.trim()}\n`;
}

// ---------- the rules ----------
// Returns a list of plain-English problems. A draft only needs a title; the rest matters once people can read it.
export function problems(p, ready) {
  const out = [], say = (bad, t) => { if (bad) out.push(t); };
  say(!slug(p.title), 'Add a title.');
  say(p.slug && !isSlug(p.slug), 'The web address can only use small letters, numbers and single dashes.');
  for (const [name, text, most] of [['title', p.title, 120], ['teaser', p.excerpt, 400], ['Google title', p.metaTitle, 160], ['Google description', p.description, 400]]) {
    say(text.length > most, `Shorten the ${name} to ${most} characters.`);
    say(/[<>]|\{[{%#]/.test(text), `Take signs like < > and {{ out of the ${name}.`);
  }
  say(p.pillar && !PILLARS.includes(p.pillar), 'Choose a topic from the list.');
  say(p.body.length > 200_000, 'The post is too long to save.');
  say(oddMarkdown(p.body), 'The post has formatting the site can’t show. Paste that part again as plain text.');
  say(p.date && !isTime(p.date) && !/^\d{4}-\d\d-\d\d$/.test(p.date), 'The date it was published isn’t right.');
  say(p.readTime && !/^\d{1,3} min$/.test(p.readTime), 'The reading time isn’t right.');
  if (!ready) return out;
  say(!p.pillar, 'Choose a topic.');
  say(!wordsOf(p.body), 'Write the post.');
  say(!p.excerpt, 'Write the teaser, the short text shown on the blog page.');
  picturesIn(p.body).forEach((i, n, all) => say(!i.alt.trim(), `Say what ${all.length > 1 ? `picture ${n + 1}` : 'the picture'} shows, for people using a screen reader.`));
  return out;
}
