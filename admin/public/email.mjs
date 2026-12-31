// Turns a design into an email. The editor, the pictures of each template and the real email all come from here, so what's
// on the screen is what gets sent. Email apps ignore stylesheets, so every style is written on its element.
import { escapeHtml, toHtml } from './markdown.mjs';
import { filled } from './design.mjs';
import { BRAND } from './brand/email.mjs';

const c = BRAND.colours;
// Curly brackets typed in a newsletter are shown as typed, never read as one of Resend's own instructions.
const plainBraces = html => html.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');
export const safe = s => plainBraces(escapeHtml(s));

// ---------- colours ----------
const parts = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const light = hex => { const [r, g, b] = parts(hex).map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const pale = hex => `#${parts(hex).map(v => Math.round(v + (255 - v) * 0.78).toString(16).padStart(2, '0')).join('')}`;
export const colour = name => (name[0] === '#' ? name : name.endsWith('-pale') ? pale(c[name.slice(0, -5)]) : c[name]);
// Whatever colours are chosen, the words on them can be read.
const inkOn = back => { const [a, b] = [c.ink, '#FFFFFF'].sort((x, y) => contrast(y, back) - contrast(x, back)); return contrast(a, back) >= 4.5 || contrast('#000000', back) < contrast(b, back) ? a : '#000000'; };
const readable = (wanted, back) => (contrast(wanted, back) >= 4.5 ? wanted : inkOn(back));

const FONTS = { brand: BRAND.font, display: BRAND.display, plain: 'Arial,Helvetica,sans-serif', serif: 'Georgia,\'Times New Roman\',serif', mono: '\'Courier New\',Courier,monospace' };
export function paint(look) {
  const [back, card, accent] = [look.back, look.card, look.accent].map(colour), round = look.corners === 'round';
  return { look, back, card, accent, ink: inkOn(card), link: readable(c.link, card), quiet: readable(c.quiet, card), edge: look.frame === 'line' ? `2px solid ${inkOn(back)}` : '0', outline: look.frame === 'line' ? `2px solid ${inkOn(card)}` : `2px solid ${accent}`,
    big: round ? '16px' : '0', small: round ? '10px' : '0', pill: round ? '99px' : '0', text: FONTS[look.text], head: look.head === 'brand' ? FONTS[look.text] : FONTS[look.head] };
}
const tone = (p, name) => { const back = name === 'dark' ? c.ink : name === 'pale' ? pale(p.accent) : p.accent; return { ...p, card: back, ink: inkOn(back), link: readable(c.link, back), quiet: readable(c.quiet, back) }; };

// ---------- the pieces ----------
const heading = (p, size, margin) => `margin:${margin};font-family:${p.head};font-weight:bold;font-size:${size}px;line-height:1.25;color:${p.ink}`;
const styles = p => ({
  p: 'margin:0 0 18px;font-size:17px;line-height:1.6', h2: heading(p, 24, '28px 0 10px'), h3: heading(p, 19, '22px 0 8px'),
  ul: 'margin:0 0 18px;padding-left:24px;font-size:17px;line-height:1.6', ol: 'margin:0 0 18px;padding-left:24px;font-size:17px;line-height:1.6', li: 'margin:0 0 6px',
  blockquote: `margin:0 0 18px;padding-left:16px;border-left:4px solid ${p.accent}`, hr: `border:0;border-top:2px solid ${p.ink};margin:26px 0`, a: `color:${p.link}`,
  img: `display:block;max-width:100%;height:auto;border:0;border-radius:${p.small}`
});
// `at` says where links and pictures are: { site, picture }. `prompts` shows grey words where something is still to be written.
const written = (md, p, at) => plainBraces(toHtml(md)).replace(/ src="([^"]*)"/g, (_, src) => ` src="${at.picture(src)}"`).replace(/href="\//g, `href="${at.site}/`).replace(/<(p|h2|h3|ul|ol|li|blockquote|hr|a|img)(?=[ >])/g, (_, t) => `<${t} style="${styles(p)[t]}"`);
const text = (b, k, at, prompt) => (b[k].trim() ? safe(b[k].trim()).replace(/\s*\n\s*/g, '<br>') : at.prompts && (b.hints[k] || prompt) ? `<span style="opacity:.62">${safe(b.hints[k] || prompt)}</span>` : '');
const wrap = (style, inside, tag = 'div') => (inside ? `<${tag} style="${style}">${inside}</${tag}>` : '');
const href = (to, at) => escapeHtml(to.startsWith('/') ? at.site + to : to || '#').replace(/\{/g, '%7B').replace(/\}/g, '%7D');
export const button = (label, to, p, align = 'left') => `<table role="presentation" cellpadding="0" cellspacing="0"${align === 'centre' ? ' align="center"' : ''} style="margin:6px ${align === 'centre' ? 'auto' : '0'} 24px"><tr><td bgcolor="${p.accent}" style="background:${p.accent};border:${p.outline};border-radius:${p.pill}"><a href="${to}" style="display:inline-block;padding:13px 26px;color:${inkOn(p.accent)};font-family:${p.text};font-size:17px;font-weight:bold;text-decoration:none">${label}</a></td></tr></table>${align === 'centre' ? '<div style="clear:both;font-size:0;line-height:0">&nbsp;</div>' : ''}`;
function picture(b, n, p, at, width, corner, margin = '0 0 14px') {
  const src = b[`src${n}`];
  // Where a picture will go. Only ever on the screen, never in an email.
  if (!src) return at.prompts ? `<div style="margin:${margin};height:${Math.round(width * 0.46)}px;border-radius:${corner};background:${pale(p.accent)};color:${inkOn(pale(p.accent))}"><svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width=".5" stroke-linecap="round" stroke-linejoin="round" opacity=".5"><path transform="translate(6.500 6.500) scale(.45)" d="M3.500 5c5.700-.4 11.300-.4 17 0 .3 4.700.3 9.300 0 14-5.700.4-11.300.4-17 0-.3-4.700-.3-9.300 0-14zM4 16.500l4.800-5 4 4.300 2.700-2.600 4.700 4.300M15.600 9.200v.1"/></svg></div>` : '';
  const img = `<img src="${at.picture(escapeHtml(src))}" alt="${safe(b[`alt${n}`])}" width="${width}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;border-radius:${corner}">`, to = b[`to${n}`];
  return `<div style="margin:${margin}">${to ? `<a href="${href(to, at)}" style="text-decoration:none">${img}</a>` : img}</div>`;
}
function link(b, n, p, at, look) {
  const label = b[`label${n}`], to = b[`to${n}`];
  if (!label || (!to && !at.prompts)) return '';
  return look === 'button' ? button(safe(label), href(to, at), p) : `<p style="${styles(p).p}"><a href="${href(to, at)}" style="color:${p.link};font-weight:bold">${safe(label)}</a></p>`;
}
const about = (b, n, p, at, size, how) => wrap(heading(p, size, '0 0 8px'), text(b, `title${n}`, at, 'A heading'), 'h2') + wrap('margin:0 0 14px;font-size:17px;line-height:1.6', text(b, `words${n}`, at, 'A sentence or two about it.'), 'p') + link(b, n, p, at, how);
// Two things side by side, or one above the other where there isn't room. Outlook on Windows needs a table for it.
const beside = (a, b, wa, wb) => `<div style="font-size:0;margin:0 -10px"><!--[if mso]><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="${wa}" valign="top"><![endif]--><div class="half" style="display:inline-block;vertical-align:top;width:100%;max-width:${wa}px;font-size:17px"><div style="padding:0 10px">${a}</div></div><!--[if mso]></td><td width="${wb}" valign="top"><![endif]--><div class="half" style="display:inline-block;vertical-align:top;width:100%;max-width:${wb}px;font-size:17px"><div style="padding:0 10px">${b}</div></div><!--[if mso]></td></tr></table><![endif]--></div>`;
const IN = 552, FULL = 600, SIDE = 'padding:0 24px';

const DRAW = {
  words: (b, p, at) => wrap(SIDE, b.md.trim() ? written(b.md, p, at) : wrap(styles(p).p, text(b, 'md', at, 'Write something here.'), 'p')),
  banner: (b, p, at) => { const t = tone(p, b.tone); return `<div style="background:${t.card};color:${t.ink};padding:36px 24px;margin:0 0 26px">${wrap('margin:0 0 10px;font-size:15px;font-weight:bold;line-height:1.4', text(b, 'small', at, b.title ? '' : 'A small line'), 'p')}${wrap(heading(t, 34, '0').replace('1.25', '1.12'), text(b, 'title', at, 'Your big line'), 'h2')}${wrap('margin:14px 0 0;font-size:18px;line-height:1.5', text(b, 'words', at, ''), 'p')}</div>`; },
  picture: (b, p, at) => { const wide = b.wide === 'yes', gap = b.caption ? '0 0 8px' : '0 0 24px', img = picture(b, '', p, at, wide ? FULL : IN, wide ? '0' : p.small, gap); return (wide ? img : wrap(SIDE, img)) + (b.caption ? wrap(SIDE, wrap(`margin:0 0 22px;font-size:15px;line-height:1.5;color:${p.quiet}`, safe(b.caption), 'p')) : ''); },
  story: (b, p, at) => { const pic = w => picture(b, '', p, at, w, p.small), side = b.side === 'beside' && pic(190); return `<div style="${SIDE};margin:0 0 12px">${side ? beside(side, about(b, '', p, at, 21, b.link), 210, 362) : pic(IN) + about(b, '', p, at, 24, b.link)}</div>`; },
  pair: (b, p, at) => { const has = n => at.prompts || b[`src${n}`] || (b[`title${n}`] + b[`words${n}`]).trim(); if (!has('') || !has('2')) { const n = has('') ? '' : '2'; return `<div style="${SIDE};margin:0 0 12px">${picture(b, n, p, at, IN, p.small)}${about(b, n, p, at, 24, 'words')}</div>`; } const one = n => picture(b, n, p, at, 266, p.small) + about(b, n, p, at, 19, 'words'); return `<div style="${SIDE};margin:0 0 12px">${beside(one(''), one('2'), 286, 286)}</div>`; },
  button: (b, p, at) => (b.to || at.prompts ? wrap(SIDE, button(text(b, 'label', at, 'Press me'), href(b.to, at), p, b.align)) : ''),
  box: (b, p, at) => { const t = { ...tone(p, b.tone), accent: p.accent }; return wrap(SIDE, `<div style="background:${t.card};color:${t.ink};border-radius:${p.small};padding:22px 22px 6px;margin:0 0 24px">${wrap(heading(t, 20, '0 0 8px'), text(b, 'title', at, 'A heading'), 'h2')}${b.md.trim() ? written(b.md, t, at) : wrap(styles(t).p, text(b, 'md', at, 'The words in the box.'), 'p')}</div>`); },
  quote: (b, p, at) => wrap(SIDE, `<div style="border-left:6px solid ${p.accent};padding:4px 0 4px 20px;margin:8px 0 26px">${wrap(heading(p, 23, '0').replace('1.25', '1.4'), text(b, 'words', at, 'Something worth repeating.'), 'p')}${wrap(`margin:10px 0 0;font-size:16px;color:${p.quiet}`, text(b, 'who', at, 'Their name'), 'p')}</div>`),
  line: (b, p) => wrap(SIDE, `<div style="border-top:2px solid ${p.ink};margin:8px 0 28px;font-size:0;line-height:0">&nbsp;</div>`)
};
export const drawBlock = (b, look, at) => { const p = paint(look); return wrap(`font-family:${p.text};color:${p.ink}`, DRAW[b.type](b, p, at)); };
const toEdge = b => b?.type === 'banner' || (b?.type === 'picture' && b.wide === 'yes');
export const topOf = (subject, { look, blocks }, prompts) => { const p = paint(look), title = look.title === 'yes'; return `${title || !toEdge(blocks[0]) ? '<div style="height:28px;font-size:0;line-height:0">&nbsp;</div>' : ''}${title ? `<h1 style="${heading(p, 29, '0').replace('1.25', '1.2')};padding:0 24px 20px">${subject ? safe(subject) : prompts ? '<span style="opacity:.62">Your subject</span>' : ''}</h1>` : ''}`; };
export const signoff = look => { const p = paint(look); return `<p style="font-family:${p.text};color:${p.ink};margin:0;padding:0 24px 30px;font-size:17px;line-height:1.6">${safe(BRAND.signoff)}</p>`; };

// Everything around the blocks: the name at the top, the sheet and the small print.
export function sheet({ look, inner, foot, site }) {
  const p = paint(look), on = inkOn(p.back), name = (ink, size) => `<a href="${site}" style="color:${ink};font-family:${p.head};font-size:${size}px;font-weight:bold;text-decoration:none">${escapeHtml(BRAND.name)}</a>`, align = look.header === 'centre' ? 'center' : 'left', font = `font-family:${p.text}`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${p.back}" style="background:${p.back}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:604px">
${look.header === 'left' || look.header === 'centre' ? `<tr><td align="${align}" style="padding:0 4px 16px">${name(on, 22)}</td></tr>` : ''}
<tr><td align="left" bgcolor="${p.card}" style="${font};color:${p.ink};background:${p.card};border:${p.edge};border-radius:${p.big}"><div style="overflow:hidden;border-radius:${p.big === '0' ? '0' : '14px'}">${look.header === 'band' ? `<div style="background:${p.accent};padding:16px 24px${look.frame === 'line' ? `;border-bottom:${p.edge}` : ''}">${name(inkOn(p.accent), 20)}</div>` : ''}${inner}</div></td></tr>
<tr><td align="${align}" style="${font};color:${readable(c.quiet, p.back)};font-size:13px;line-height:1.5;padding:18px 4px 0">${foot(readable(c.quiet, p.back))}</td></tr>
</table></td></tr></table>`;
}
// Lets things that are side by side stack on a phone.
export const NARROW = '.half{max-width:100%!important}';
export const page = ({ look, title, preview = '', ...rest }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><title>${title}</title><style>@media (max-width:560px){${NARROW}}</style></head>
<body style="margin:0;padding:0;background:${colour(look.back)}">${preview ? `<div style="display:none;max-height:0;overflow:hidden">${preview}</div>` : ''}
${sheet({ look, ...rest })}</body></html>`;

// `address` is the postal address some countries require in a newsletter. `unsubscribe` is null in a test or a preview.
export const small = ({ unsubscribe, address = '' }) => ink => `${escapeHtml(BRAND.why)}<br>${unsubscribe ? `<a href="${unsubscribe}" style="color:${ink}">Unsubscribe</a>` : '<u>Unsubscribe</u> (works in the real one)'}${address ? `<br>${safe(address)}` : ''}`;
export const inside = (subject, design, at) => { const blocks = at.prompts ? design.blocks : filled(design.blocks); return topOf(subject, { ...design, blocks }, at.prompts) + blocks.map(b => drawBlock(b, design.look, at)).join('') + signoff(design.look); };
