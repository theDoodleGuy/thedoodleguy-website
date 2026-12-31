// What a newsletter is, and its rules. Shared by the screen and its Worker.
import { oddMarkdown, picturesIn, wordsOf } from './markdown.mjs';
// After Send now, how long there is to cancel. Nothing goes out before it's up.
export const HOLD = 2 * 60e3;
export const onlyLetter = l => Object.fromEntries(['subject', 'preview', 'body'].map(k => [k, typeof l?.[k] === 'string' ? (k === 'body' ? l[k] : l[k].replace(/\s+/g, ' ').trim()) : '']));
export function letterProblems(l, ready) {
  const out = [], say = (bad, t) => { if (bad) out.push(t); };
  say(!l.subject, 'Add a subject.');
  for (const [name, text, most] of [['subject', l.subject, 150], ['preview line', l.preview, 200]]) { say(text.length > most, `Shorten the ${name} to ${most} characters.`); say(/[<>]|\{\{/.test(text), `Take signs like < > and {{ out of the ${name}.`); }
  say(l.body.length > 60_000, 'The newsletter is too long. Gmail cuts long emails short.');
  say(oddMarkdown(l.body), 'It has formatting an email can’t show. Paste that part again as plain text.');
  if (!ready) return out;
  say(!wordsOf(l.body), 'Write the newsletter.');
  picturesIn(l.body).forEach((i, n, all) => say(!i.alt.trim(), `Say what ${all.length > 1 ? `picture ${n + 1}` : 'the picture'} shows. Many email apps hide pictures at first.`));
  return out;
}
