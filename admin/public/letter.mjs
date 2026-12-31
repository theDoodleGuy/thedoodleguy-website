// What a newsletter and a template are, and their rules. Shared by the screens and their Worker.
import { oddMarkdown, picturesIn, wordsOf } from './markdown.mjs';
import { cleanDesign, designProblems, wordsIn } from './design.mjs';
// After Send now, how long there is to cancel. Nothing goes out before it's up.
export const HOLD = 2 * 60e3;
const line = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
// `body` is the design's words as Markdown. It's always worked out here, so the two can't disagree.
const withBody = (l, from) => { const design = cleanDesign(from?.design, typeof from?.body === 'string' ? from.body : ''); return { ...l, design, body: wordsIn(design) }; };
export const onlyLetter = l => withBody({ subject: line(l?.subject), preview: line(l?.preview) }, l);
export const onlyTemplate = t => withBody({ name: line(t?.name) }, t);

const odd = body => (oddMarkdown(body) ? ['It has formatting an email can’t show. Paste that part again as plain text.'] : []);
const long = body => (body.length > 60_000 ? ['It’s too long. Gmail cuts long emails short.'] : []);
export const templateProblems = t => [...(t.name ? t.name.length > 60 ? ['Shorten the name to 60 characters.'] : [] : ['Give the template a name.']), ...(t.design.blocks.length ? [] : ['Add at least one block.']), ...long(t.body), ...odd(t.body)];
export function letterProblems(l, ready) {
  const out = [], say = (bad, t) => { if (bad) out.push(t); };
  say(!l.subject, 'Add a subject.');
  for (const [name, text, most] of [['subject', l.subject, 150], ['preview line', l.preview, 200]]) { say(text.length > most, `Shorten the ${name} to ${most} characters.`); say(/[<>]|\{\{/.test(text), `Take signs like < > and {{ out of the ${name}.`); }
  out.push(...long(l.body), ...odd(l.body));
  if (!ready) return out;
  say(!wordsOf(l.body), 'Write the newsletter.');
  picturesIn(l.body).forEach((i, n, all) => say(!i.alt.trim(), `Say what ${all.length > 1 ? `picture ${n + 1}` : 'the picture'} shows. Many email apps hide pictures at first.`));
  return [...out, ...designProblems(l.design)];
}
