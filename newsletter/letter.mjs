// The finished emails: a newsletter, and the one that asks someone to confirm. How they look is in admin/public/email.mjs.
import { escapeHtml, toHtml } from '../admin/public/markdown.mjs';
import { cleanDesign, wordsIn } from '../admin/public/design.mjs';
import { button, inside, page, paint, safe, small } from '../admin/public/email.mjs';
import { BRAND } from '../admin/public/brand/email.mjs';

export const UNSUBSCRIBE = '{{{RESEND_UNSUBSCRIBE_URL}}}'; // Resend swaps this for each person's own link

// Plain text for the few apps that only show that. Links are written out after their words.
const plain = md => toHtml(md).replace(/<img src="[^"]*" alt="([^"]*)">/g, '[$1]').replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, '$2 ($1)').replace(/<li>/g, '- ').replace(/<br>|<\/li>/g, '\n').replace(/<\/(p|h2|h3|ul|ol|blockquote)>|<hr>/g, '\n\n').replace(/<[^>]*>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\{(?=\{)/g, '{ ').replace(/\n{3,}/g, '\n\n').trim();

export function newsletter({ subject, preview, body, design: d }, { site, media, address = '', unsubscribe = UNSUBSCRIBE }) {
  const design = cleanDesign(d, body), at = { site, picture: src => (src.startsWith('/') ? media + src : src) };
  return {
    html: page({ look: design.look, site, title: safe(subject), preview: safe(preview), inner: inside(subject, design, at), foot: small({ unsubscribe, address }) }),
    text: [subject.replace(/\{(?=\{)/g, '{ '), plain(wordsIn(design)).replace(/\(\//g, `(${site}/`), BRAND.signoff, BRAND.why, `Unsubscribe: ${unsubscribe || 'works in the real one'}`, address].filter(Boolean).join('\n\n')
  };
}
export function confirmation(link, site) {
  const { subject, words, button: label } = BRAND.confirm, { look } = cleanDesign(null), p = paint(look);
  return { subject, html: page({ look, site, title: escapeHtml(subject), inner: `<div style="padding:28px 24px 12px">${words.map(w => `<p style="margin:0 0 18px;font-size:17px;line-height:1.6">${escapeHtml(w)}</p>`).join('')}${button(escapeHtml(label), escapeHtml(link), p)}</div>`, foot: () => 'The link works for 7 days.' }), text: [...words, `${label}: ${link}`, 'The link works for 7 days.'].join('\n\n') };
}
