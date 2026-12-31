// Turns whatever is in the typing box, or pasted into it, into the plain, safe formatting the site shows.
// A picture's real address is kept in data-src while it's being edited.
const KEEP = { P: 'p', DIV: 'p', B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', UL: 'ul', OL: 'ol', LI: 'li', BR: 'br', A: 'a', H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', BLOCKQUOTE: 'blockquote', HR: 'hr', IMG: 'img' };
// Made in a page nobody sees, so half-finished pictures aren't fetched.
const inert = document.implementation.createHTMLDocument('');
const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, hr';
export const ownLink = to => to.trim().replace(/^https?:\/\/(www\.)?thedoodleguy\.com(?=\/|$)/i, '').replace(/^$/, '/');
// What someone typed as a link, made into a whole one. Empty if it can't be a link.
export function fixLink(typed) {
  let to = typed.trim() && ownLink(typed);
  if (/^[^\s@/:]+@[^\s@/]+\.\w+$/.test(to)) to = `mailto:${to}`; else if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(to)) to = `https://${to}`;
  return /^(https?:\/\/[^\s"<>]+\.|mailto:|\/(?!\/))[^\s"<>]*$/i.test(to) ? to : '';
}

export function tidy(root) {
  const document = inert;
  const walk = node => {
    if (node.nodeType === 3) return document.createTextNode(node.data.replace(/[\u00a0\n\t]+/g, ' '));
    if (node.nodeType !== 1 || ['SCRIPT', 'STYLE'].includes(node.tagName)) return null;
    const style = node.getAttribute('style') || '';
    const kids = [...node.childNodes].map(walk).filter(Boolean);
    let tag = KEEP[node.tagName];
    // Google Docs and Word say bold and italic in their own ways.
    if (tag === 'strong' && /font-weight:\s*(normal|400)/.test(style)) tag = null;
    if (node.tagName === 'SPAN') tag = /font-weight:\s*(bold|[6-9]00)/.test(style) ? 'strong' : /font-style:\s*italic/.test(style) ? 'em' : null;
    if ((tag === 'p' || tag === 'strong' || tag === 'em') && node.querySelector(BLOCKS)) tag = null;
    if (tag === 'img' && !node.dataset.src) return null;
    const out = tag ? document.createElement(tag) : document.createDocumentFragment();
    if (tag === 'img') { out.setAttribute('src', node.dataset.src); out.setAttribute('alt', node.alt.replace(/[<>"]/g, '')); for (const k of ['width', 'height']) if (/^\d+$/.test(node.getAttribute(k) || '')) out.setAttribute(k, node.getAttribute(k)); return out; }
    if (tag === 'a') { const to = ownLink(node.getAttribute('href') || '#'); if (/^(https?:\/\/|mailto:|\/(?!\/))[^"<>]*$/i.test(to)) out.setAttribute('href', to); else { const f = document.createDocumentFragment(); f.append(...kids); return f; } }
    out.append(...kids);
    return out;
  };
  const something = n => n.textContent.trim() || (n.nodeType === 1 && (/^(IMG|HR)$/.test(n.tagName) || n.querySelector('img')));
  const box = document.createElement('div'); let para = null;
  for (const n of [...root.childNodes].map(walk).filter(Boolean).flatMap(n => (n.nodeType === 11 ? [...n.childNodes] : [n]))) {
    if (n.nodeType === 1 && /^(P|UL|OL|H2|H3|BLOCKQUOTE|HR)$/.test(n.tagName)) { para = null; if (something(n)) box.append(n); } else if (para || something(n)) { if (!para) box.append(para = document.createElement('p')); para.append(n); }
  }
  box.querySelectorAll('p p, li p, h2 p, h3 p').forEach(p => p.replaceWith(...(p.previousSibling ? [' '] : []), ...p.childNodes));
  box.querySelectorAll('p > br:last-child, h2 > br:last-child, h3 > br:last-child, li > br:last-child').forEach(b => b.remove());
  return box.innerHTML.replace(/&nbsp;/g, ' ');
}
