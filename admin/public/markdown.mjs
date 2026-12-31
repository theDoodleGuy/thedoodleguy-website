// Turns a post's Markdown into HTML for the typing box and previews, and the typing box's HTML back into Markdown.
// It covers what the typing box can make: paragraphs, headings, bold, italic, links, lists, quotes, lines and pictures.
// Tests check that the site's own Markdown reader shows the result the same way.
const PUNCT = /[!-/:-@[-`{-~\u2010-\u2027\u2030-\u205e“”‘’…£€]/;
export const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
const decode = s => s.replace(/&(?:#(\d+)|(\w+));/g, (all, n, name) => (n ? String.fromCodePoint(Number(n)) : NAMED[name] ?? all));
export const LINK = /^(?:https?:\/\/|mailto:|\/(?!\/)|#)[^\s"<>]*$/i, SRC = /^(?:\/images\/[\w.-]+|https:\/\/[^\s"<>]+)$/;

// ---------- Markdown to HTML ----------
function inline(text) {
  let out = '', i = 0;
  const kept = []; // finished pieces of HTML, so later rules can't touch them
  const keep = html => `\u0001${kept.push(html) - 1}\u0002`;
  while (i < text.length) {
    const rest = text.slice(i); let m;
    if ((m = /^\\\n/.exec(rest) || /^ {2,}\n/.exec(rest))) out += keep('<br>');
    else if ((m = /^\\([!-/:-@[-`{-~])/.exec(rest))) out += keep(escapeHtml(m[1]));
    else if ((m = /^&(?:#\d+|amp|lt|gt|quot|nbsp);/.exec(rest))) out += keep(escapeHtml(decode(m[0])));
    else if ((m = /^<(\/?)(strong|em)>/.exec(rest))) out += keep(m[0]);
    else if ((m = /^!\[((?:\\[\s\S]|[^\]\\])*)\]\(([^\s()]+)\)/.exec(rest)) && SRC.test(m[2])) out += keep(`<img src="${escapeHtml(m[2])}" alt="${escapeHtml(decode(m[1].replace(/\\(.)/g, '$1')))}">`);
    else if ((m = /^\[((?:\\[\s\S]|[^\]\\])*)\]\(([^\s()]*)\)/.exec(rest)) && LINK.test(m[2])) out += keep(`<a href="${escapeHtml(decode(m[2]))}">${inline(m[1])}</a>`);
    else { m = [rest[0]]; out += rest[0] === '\n' ? ' ' : escapeHtml(rest[0]); }
    i += m[0].length;
  }
  out = out.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/g, '<strong>$1</strong>').replace(/\*(?=[^\s*])([\s\S]*?[^\s*])\*/g, '<em>$1</em>').replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>');
  while (/\u0001\d+\u0002/.test(out)) out = out.replace(/\u0001(\d+)\u0002/g, (_, n) => kept[n]);
  return out;
}
const ITEM = /^(?:([-*+])|\d{1,9}[.)]) +(?=\S)/;
export function toHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').replace(/[\u0001\u0002]/g, '').split('\n'), out = [];
  const starts = l => /^#{1,6} |^>|^(?:-{3,}|\*{3,})\s*$/.test(l) || ITEM.test(l);
  for (let i = 0; i < lines.length;) {
    const l = lines[i]; let m;
    if (!l.trim()) i++;
    else if ((m = /^(#{1,6}) +(.*?)\s*$/.exec(l))) { const h = m[1].length < 3 ? 'h2' : 'h3'; out.push(`<${h}>${inline(m[2])}</${h}>`); i++; }
    else if (/^(?:-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; }
    else if (l.startsWith('>')) { const q = []; while (i < lines.length && lines[i].startsWith('>')) q.push(lines[i++].replace(/^> ?/, '')); out.push(`<blockquote>${toHtml(q.join('\n'))}</blockquote>`); }
    else if ((m = ITEM.exec(l))) {
      const tag = m[1] ? 'ul' : 'ol', items = [];
      for (let k; i < lines.length; ) {
        if ((k = ITEM.exec(lines[i])) && (k[1] ? 'ul' : 'ol') === tag) items.push([lines[i++].slice(k[0].length)]);
        else if (lines[i].trim() && !starts(lines[i]) && lines[i - 1].trim()) items.at(-1).push(lines[i++].trimStart());
        else if (!lines[i].trim() && (k = ITEM.exec(lines[i + 1] || '')) && (k[1] ? 'ul' : 'ol') === tag) i++;
        else break;
      }
      out.push(`<${tag}>${items.map(x => `<li>${inline(x.join('\n').trimEnd())}</li>`).join('')}</${tag}>`);
    } else { const p = [l]; i++; while (i < lines.length && lines[i].trim() && !starts(lines[i])) p.push(lines[i++]); out.push(`<p>${inline(p.join('\n').trim())}</p>`); }
  }
  return out.join('');
}
// Things the typing box can't hold: code, tables, other HTML, lists inside lists, footnotes and page-template signs.
export function oddMarkdown(md) {
  const bare = md.replace(/\\[!-/:-@[-`{-~]/g, 'x').replace(/<\/?(?:strong|em)>/g, 'x');
  return /[`<]|~~|\{[{%#]|^(?: {4,}|\t)|^(?=.*\|)(?=.*-)[|:\- ]+$|^ +(?:[-*+]|\d+[.)]) |^\[[^\]]+\]:|^=+\s*$|\S\n-+\s*$|&(?!(?:#\d+|amp|lt|gt|quot|nbsp);)\w+;/m.test(bare)
    || [...bare.matchAll(/(!?)\[[^\]]*\]\(([^)]*)\)/g)].some(([, pic, to]) => !(pic ? SRC : LINK).test(to));
}

// ---------- HTML to Markdown ----------
// Only ever given what tidy() makes, so a small reader is enough.
function tree(html) {
  const root = { tag: '', kids: [] }, open = [root];
  for (const [all, close, tag, attrs] of html.matchAll(/<(\/?)([a-z0-9]+)((?:\s[^>]*)?)>|[^<]+/g)) {
    if (!tag) open.at(-1).kids.push(decode(all));
    else if (close) { if (open.length > 1) open.pop(); } else {
      const n = { tag, kids: [], ...Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, decode(v)])) };
      open.at(-1).kids.push(n); if (!/^(br|hr|img)$/.test(tag)) open.push(n);
    }
  }
  return root;
}
const escapeText = s => s.replace(/[\\`*_[\]<~]/g, '\\$&').replace(/&(?=#?\w+;)/g, '&amp;').replace(/\{(?=[{%#])/g, '&#123;');
const address = to => to.trim().replace(/[()\s*_\\]/g, c => ({ '(': '%28', ')': '%29', '*': '%2A', _: '_', '\\': '%5C' }[c] ?? '%20')).replace(/\{(?=[{%#])/g, '%7B').replace(/&(?=#?\w+;)/g, '&amp;');
const isEmpty = n => (typeof n === 'string' ? !n.trim() : !/^(img|br)$/.test(n.tag) && n.kids.every(isEmpty));
function words(kids, marks = '') {
  // Neighbours with the same style are one piece.
  const list = [];
  const inside = marks.split(' '), flat = k => (typeof k === 'string' || !inside.includes(k.tag) && (k.tag !== 'a' || LINK.test(address(k.href || ''))) && !/^(p|span)$/.test(k.tag) ? [k] : k.kids.flatMap(flat));
  for (const k of kids.flatMap(flat)) { const last = list.at(-1); if (typeof k === 'string' && typeof last === 'string') list[list.length - 1] += k; else if (typeof k !== 'string' && /^(strong|em)$/.test(k.tag) && last?.tag === k.tag) last.kids = [...last.kids, ...k.kids]; else list.push(typeof k === 'string' ? k : { ...k }); }
  const done = list.map(n => {
    if (typeof n === 'string') return escapeText(n.replace(/\s+/g, ' '));
    if (n.tag === 'br') return '\\\n';
    if (n.tag === 'img') return `![${(n.alt || '').replace(/[\\`*_[\]<>~{}]/g, '').replace(/&(?=#?\w+;)/g, '&amp;')}](${address(n.src)})`;
    const styled = /^(strong|em)$/.test(n.tag);
    const text = words(n.kids, `${marks}${styled || n.tag === 'a' ? `${n.tag} ` : ''}`);
    if (isEmpty(n)) return text;
    if (!styled && n.tag !== 'a') return text;
    const [, before, inner, after] = /^((?:\s|\\\n)*)([\s\S]*?)((?:\s|\\\n)*)$/.exec(text);
    if (!inner) return text;
    return n.tag === 'a' ? { before, inner: `[${inner}](${address(n.href)})`, after, whole: true } : { tag: n.tag, before, inner, after };
  });
  let out = '';
  done.forEach((d, i) => {
    if (typeof d === 'string') { out += d; return; }
    out += d.before;
    if (d.whole) { out = out.replace(/!$/, '\\!') + d.inner + d.after; return; }
    // Stars only work next to a space or punctuation. Anywhere else, and for bold inside italic, plain tags are used.
    const next = d.after || (typeof done[i + 1] === 'string' ? done[i + 1] : done[i + 1] ? done[i + 1].before || '*' : ''), last = out.at(-1) || '';
    const free = c => !c || /\s/.test(c) || (PUNCT.test(c) && c !== '*' && c !== '\\');
    const plain = !/strong|em/.test(marks) && free(last) && free(next[0] === '\\' ? next[1] === '\n' ? '\n' : next[1] : next[0]) && !/\*|<(?:strong|em)>/.test(d.inner);
    const s = d.tag === 'strong' ? '**' : '*';
    out += (plain ? `${s}${d.inner}${s}` : `<${d.tag}>${d.inner}</${d.tag}>`) + d.after;
  });
  return out;
}
const lineOf = kids => words(kids).replace(/ *\\\n */g, '\\\n').replace(/^(?:\s|\\\n)+|(?:\s|\\\n)+$/g, '').split('\\\n').filter(l => l.trim()).join('\\\n');
// A sentence that happens to start like a list or a heading stays a sentence.
const safeStart = s => s.replace(/^(\d{1,9})([.)])(?=\s|$)/gm, '$1\\$2').replace(/^([-+>]|#{1,6}(?=\s|$)|=+$|[|:](?=[|:\- ]*$))/gm, '\\$1');
function items(list) {
  const out = [];
  for (const li of list.kids) if (typeof li !== 'string') {
    if (li.tag !== 'li') { out.push(...items(li)); continue; }
    const text = lineOf(li.kids.filter(k => !/^(ul|ol)$/.test(k.tag))); // lists inside lists become one list
    if (text) out.push(safeStart(text));
    for (const k of li.kids) if (/^(ul|ol)$/.test(k.tag)) out.push(...items(k));
  }
  return out;
}
function blocks(kids) {
  // Two lists in a row are one list.
  const list = [], out = [];
  for (const n of kids) { if (isGap(n)) continue; const last = list.at(-1); if (/^(ul|ol)$/.test(n.tag) && last?.tag === n.tag) last.kids = [...last.kids, ...n.kids]; else list.push(typeof n === 'string' ? { tag: 'p', kids: [n] } : { ...n }); }
  for (const n of list) {
    let t = '';
    if (n.tag === 'hr') t = '---';
    else if (n.tag === 'h2' || n.tag === 'h3') { t = lineOf(n.kids).replace(/\\\n/g, ' ').replace(/#+$/, '\\$&'); t = t && `${n.tag === 'h2' ? '##' : '###'} ${t}`; }
    else if (n.tag === 'ul' || n.tag === 'ol') t = items(n).map((x, i) => { const mark = n.tag === 'ul' ? '- ' : `${i + 1}. `; return mark + x.replace(/\n/g, `\n${' '.repeat(mark.length)}`); }).join('\n');
    else if (n.tag === 'blockquote') t = blocks(n.kids.some(k => BLOCK.test(k.tag)) ? n.kids : [{ tag: 'p', kids: n.kids }]).join('\n\n').replace(/^/gm, '> ').replace(/ +$/gm, '');
    else t = safeStart(lineOf(n.kids));
    if (t && t !== '>') out.push(t);
  }
  return out;
}
const BLOCK = /^(p|ul|ol|h2|h3|hr|blockquote)$/, isGap = n => typeof n === 'string' && !n.trim();
export const toMarkdown = html => blocks(tree(html).kids).join('\n\n');

// For parts of a newsletter that are typed in plain boxes: the same words, links and pictures as Markdown.
export const plainMarkdown = s => s.split(/\s*\n\s*/).filter(Boolean).map(l => safeStart(escapeText(l.trim()))).join('\n\n');
export const linkMarkdown = (label, to) => (LINK.test(to) ? `[${escapeText(label)}](${address(to)})` : escapeText(label));
export const pictureMarkdown = (alt, src) => (SRC.test(src) ? `![${alt.replace(/[\\`*_[\]<>~{}]/g, '')}](${address(src)})` : '');

export const wordsOf = md => toHtml(md).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
export const picturesIn = md => [...toHtml(md).matchAll(/<img src="([^"]*)" alt="([^"]*)">/g)].map(([, src, alt]) => ({ src: decode(src), alt: decode(alt) }));
