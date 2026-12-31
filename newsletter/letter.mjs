// Turns the words of a newsletter into an email. Email apps ignore stylesheets, so every style is written on its element.
import { escapeHtml, toHtml } from '../admin/public/markdown.mjs';
import { BRAND } from './brand.mjs';

export const UNSUBSCRIBE = '{{{RESEND_UNSUBSCRIBE_URL}}}'; // Resend swaps this for each person's own link
const { colours: c, font } = BRAND;
const STYLES = {
  p: 'margin:0 0 18px;font-size:17px;line-height:1.6', h2: 'margin:28px 0 10px;font-size:24px;line-height:1.25', h3: 'margin:22px 0 8px;font-size:19px;line-height:1.3',
  ul: 'margin:0 0 18px;padding-left:24px;font-size:17px;line-height:1.6', ol: 'margin:0 0 18px;padding-left:24px;font-size:17px;line-height:1.6', li: 'margin:0 0 6px',
  blockquote: `margin:0 0 18px;padding-left:16px;border-left:4px solid ${c.button}`, hr: `border:0;border-top:2px solid ${c.ink};margin:26px 0`, a: `color:${c.link}`,
  img: 'display:block;max-width:100%;height:auto;border:0;border-radius:10px'
};
// Curly brackets typed in a newsletter are shown as typed, never read as one of Resend's own instructions.
const plainBraces = html => html.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');
const body = (md, { site, media }) => plainBraces(toHtml(md))
  .replace(/(src)="\/images\//g, `$1="${media}/images/`).replace(/href="\//g, `href="${site}/`)
  .replace(/<(p|h2|h3|ul|ol|li|blockquote|hr|a|img)(?=[ >])/g, (_, t) => `<${t} style="${STYLES[t]}"`);

function frame({ title, preview = '', inner, foot, site }) {
  const text = `font-family:${font};color:${c.ink}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><title>${title}</title></head>
<body style="margin:0;padding:0;background:${c.back}">${preview ? `<div style="display:none;max-height:0;overflow:hidden">${preview}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${c.back}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="${text};padding:0 4px 16px"><a href="${site}" style="color:${c.ink};font-size:22px;font-weight:bold;text-decoration:none">${escapeHtml(BRAND.name)}</a></td></tr>
<tr><td bgcolor="${c.card}" style="${text};background:${c.card};border:2px solid ${c.ink};border-radius:16px;padding:28px 24px 12px">${inner}</td></tr>
<tr><td style="${text};color:${c.quiet};font-size:13px;line-height:1.5;padding:18px 4px 0">${foot}</td></tr>
</table></td></tr></table></body></html>`;
}
const button = (words, to) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 24px"><tr><td bgcolor="${c.button}" style="background:${c.button};border:2px solid ${c.ink};border-radius:99px"><a href="${escapeHtml(to)}" style="display:inline-block;padding:13px 26px;color:${c.ink};font-size:17px;font-weight:bold;text-decoration:none">${escapeHtml(words)}</a></td></tr></table>`;
const p = words => `<p style="${STYLES.p}">${escapeHtml(words)}</p>`;

// Plain text for the few apps that only show that. Links are written out after their words.
const plain = md => toHtml(md).replace(/<img src="[^"]*" alt="([^"]*)">/g, '[$1]').replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, '$2 ($1)').replace(/<li>/g, '- ').replace(/<br>|<\/li>/g, '\n').replace(/<\/(p|h2|h3|ul|ol|blockquote)>|<hr>/g, '\n\n').replace(/<[^>]*>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\{(?=\{)/g, '{ ').replace(/\n{3,}/g, '\n\n').trim();

// `address` is the postal address some countries require in a newsletter. `unsubscribe` is null in a test or a preview.
export function newsletter({ subject, preview, body: md }, { site, media, address = '', unsubscribe = UNSUBSCRIBE }) {
  const leave = unsubscribe ? `<a href="${unsubscribe}" style="color:${c.quiet}">Unsubscribe</a>` : '<u>Unsubscribe</u> (works in the real one)';
  return {
    html: frame({ site, title: plainBraces(escapeHtml(subject)), preview: plainBraces(escapeHtml(preview)), inner: `<h1 style="margin:0 0 20px;font-size:29px;line-height:1.2">${plainBraces(escapeHtml(subject))}</h1>${body(md, { site, media })}<p style="${STYLES.p}">${escapeHtml(BRAND.signoff)}</p>`, foot: `${escapeHtml(BRAND.why)}<br>${leave}${address ? `<br>${plainBraces(escapeHtml(address))}` : ''}` }),
    text: [subject.replace(/\{(?=\{)/g, '{ '), plain(md).replace(/\(\//g, `(${site}/`), BRAND.signoff, BRAND.why, `Unsubscribe: ${unsubscribe || 'works in the real one'}`, address].filter(Boolean).join('\n\n')
  };
}
export function confirmation(link, site) {
  const { subject, words, button: label } = BRAND.confirm;
  return { subject, html: frame({ site, title: escapeHtml(subject), inner: `${words.map(p).join('')}${button(label, link)}`, foot: 'The link works for 7 days.' }), text: [...words, `${label}: ${link}`, 'The link works for 7 days.'].join('\n\n') };
}
