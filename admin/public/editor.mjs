// The typing box, with its buttons, links and pictures. Blog posts and newsletters both use it.
import { toHtml, toMarkdown } from './markdown.mjs';
import { h, busy, toast, addPicture, shown } from './ui.mjs';
import { tidy, ownLink } from './words.mjs';
import { icon } from './icons.mjs';

// `value` is the Markdown it starts with, and onchange gets the new Markdown. `posts` are the ones that can be linked to.
// `email` keeps pictures to a kind every email app can show.
export function typingBox({ value, onchange, posts, pictureName, thing = 'post', email = false }) {
  const rich = h('div', { class: 'rich', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': 'words-label', oninput: () => typed(), onpaste: e => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    if (!html) return void document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    const pasted = new DOMParser().parseFromString(html, 'text/html').body, lost = [...pasted.querySelectorAll('img')].some(i => !i.dataset.src);
    let clean = tidy(pasted);
    if (/^<p>(?:(?!<\/?p>).)*<\/p>$/.test(clean)) clean = clean.slice(3, -4); // part of a sentence stays in its sentence
    document.execCommand('insertHTML', false, clean); typed();
    if (lost) toast('The words are in. Pictures don’t come across when you paste, so add those with the Picture button.');
  } });
  const typed = () => { value = toMarkdown(tidy(rich)); onchange(value); if ([...rich.querySelectorAll('img')].map(i => i.dataset.src).join() !== listed) drawInside(); };
  // While editing, a picture is shown from wherever it can be seen now, and data-src holds the address to save.
  const parsed = new DOMParser().parseFromString(toHtml(value), 'text/html').body;
  parsed.querySelectorAll('img').forEach(i => { i.dataset.src = i.getAttribute('src'); i.setAttribute('src', shown(i.dataset.src)); });
  rich.append(...parsed.childNodes);

  // Where the cursor was, because pressing a button or choosing a file on a phone loses it.
  let place = null;
  const states = [];
  let used = false;
  const remember = () => {
    if (!rich.isConnected) { if (used) document.removeEventListener('selectionchange', remember); return; }
    used = true;
    const s = getSelection();
    if (!s.rangeCount || !rich.contains(s.getRangeAt(0).commonAncestorContainer)) return;
    place = s.getRangeAt(0).cloneRange();
    for (const [b, on] of states) b.setAttribute('aria-pressed', String(!!on()));
  };
  const putBack = () => { rich.focus(); if (!place) { place = document.createRange(); place.selectNodeContents(rich); place.collapse(false); } const s = getSelection(); s.removeAllRanges(); s.addRange(place); };
  const within = tags => { const n = place?.startContainer, el = n && (n.nodeType === 1 ? n : n.parentElement)?.closest(tags); return el && rich.contains(el) && el !== rich ? el : null; };
  const tool = (label, name, run, on) => {
    const b = h('button', { type: 'button', class: 'small', 'aria-label': name, 'aria-pressed': on && 'false', onmousedown: e => e.preventDefault(), onclick: () => { putBack(); document.execCommand('defaultParagraphSeparator', false, 'p'); run(); typed(); remember(); } }, label);
    if (on) states.push([b, on]);
    return b;
  };
  const does = cmd => () => document.execCommand(cmd), is = cmd => () => document.queryCommandState(cmd);
  const turn = tag => () => document.execCommand('formatBlock', false, within(tag) ? 'p' : tag);

  // Links
  const address = h('input', { id: 'link-to', inputmode: 'url', autocapitalize: 'none', autocomplete: 'off', placeholder: 'https://', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } } });
  const others = posts.toSorted((a, b) => a.title.localeCompare(b.title));
  const pick = h('select', { id: 'link-pick', onchange: () => { address.value = pick.value; } }, h('option', { value: '' }, 'Choose one, or type an address below'), others.map(x => h('option', { value: `/blog/${x.slug}/` }, x.title)));
  const linkWrong = h('p', { class: 'hint bad', role: 'alert' });
  const closeLink = () => { linkBox.hidden = true; };
  const addLink = () => {
    let to = ownLink(address.value);
    if (/^[^\s@/:]+@[^\s@/]+\.\w+$/.test(to)) to = `mailto:${to}`; else if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(to)) to = `https://${to}`;
    if (!address.value.trim() || !/^(https?:\/\/[^\s"<>]+\.|mailto:|\/(?!\/))[^\s"<>]*$/i.test(to)) { linkWrong.textContent = 'Choose a post from the list, or type a web address like https://example.com'; return; }
    putBack();
    const old = within('a');
    if (old) old.setAttribute('href', to);
    else if (place.collapsed) { const name = pick.value === address.value && pick.selectedOptions[0]?.textContent; document.execCommand('insertHTML', false, h('div', {}, h('a', { href: to }, name || address.value.trim())).innerHTML); } else document.execCommand('createLink', false, to);
    typed(); closeLink();
  };
  const unlink = h('button', { type: 'button', class: 'small danger', onclick: () => { putBack(); const a = within('a'); if (a) a.replaceWith(...a.childNodes); typed(); closeLink(); } }, 'Remove link');
  const linkBox = h('div', { class: 'link-box', hidden: true }, h('div', { class: 'field' }, h('label', { for: 'link-pick' }, 'Link to one of your posts'), pick), h('div', { class: 'field' }, h('label', { for: 'link-to' }, 'Web address'), address, linkWrong),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'small', onclick: addLink }, 'Add link'), unlink, h('button', { type: 'button', class: 'small', onclick: closeLink }, 'Cancel')));
  const linkButton = tool([icon('link'), h('span', { class: 'word' }, 'Link')], 'Link', () => {
    const a = within('a'); linkBox.hidden = !linkBox.hidden; unlink.hidden = !a; linkWrong.textContent = '';
    address.value = a?.getAttribute('href') || ''; pick.value = address.value; if (pick.selectedIndex < 0) pick.value = '';
  }, () => within('a'));

  // Pictures
  const inner = h('div'); let listed = '';
  const blockOf = el => { while (el.parentNode !== rich) el = el.parentNode; return el; };
  const drawInside = () => {
    const imgs = [...rich.querySelectorAll('img')], changed = () => { value = toMarkdown(tidy(rich)); onchange(value); };
    listed = imgs.map(i => i.dataset.src).join();
    inner.replaceChildren(...(imgs.length ? [h('h3', {}, `Pictures in the ${thing}`)] : []), ...imgs.map((img, n) => {
      const move = d => { const b = blockOf(img), to = d < 0 ? b.previousElementSibling : b.nextElementSibling; if (to) { if (d < 0) to.before(b); else to.after(b); } changed(); drawInside(); };
      const drop = () => { const b = blockOf(img); img.remove(); if (b !== img && !b.textContent.trim() && !b.querySelector('img')) b.remove(); changed(); drawInside(); };
      const alt = h('input', { id: `inside-${n}`, maxlength: '250', oninput: () => { img.alt = alt.value; changed(); } }); alt.value = img.alt;
      return h('div', { class: 'pic' }, h('img', { src: img.src, alt: '' }), h('div', {}, h('label', { for: `inside-${n}` }, `What picture ${n + 1} shows`), alt,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'small', 'aria-label': `Move picture ${n + 1} up the ${thing}`, onclick: () => move(-1) }, 'Move up'), h('button', { type: 'button', class: 'small', 'aria-label': `Move picture ${n + 1} down the ${thing}`, onclick: () => move(1) }, 'Move down'), h('button', { type: 'button', class: 'small danger', 'aria-label': `Remove picture ${n + 1} from the ${thing}`, onclick: drop }, 'Remove'))));
    }));
  };
  const insertButton = h('button', { type: 'button', class: 'small', onmousedown: e => e.preventDefault(), onclick: () => insertFile.click() }, icon('picture'), h('span', { class: 'word' }, 'Picture'));
  const insertFile = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const [f] = insertFile.files; insertFile.value = '';
    if (f) await busy(insertButton, 'Adding…', async () => {
      const src = await addPicture(f, pictureName(), { email }), para = h('p', {}, h('img', { alt: '', 'data-src': src, src: shown(src) }));
      const at = place && rich.contains(place.startContainer) && place.startContainer !== rich ? blockOf(place.startContainer) : null;
      if (!at) rich.append(para); else if (at.nodeType === 1 && !at.textContent.trim() && !at.querySelector('img')) at.replaceWith(para); else at.after(para);
      if (!para.nextElementSibling) para.after(h('p', {}, h('br')));
      typed(); toast('Picture added. Say what it shows in the box under the words.');
    }).catch(e => toast(e.message));
  } });

  const bar = h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Formatting' },
    tool('Heading', 'Heading', turn('h2'), () => within('h2')), tool(h('b', {}, 'B'), 'Bold', does('bold'), is('bold')), tool(h('em', {}, 'I'), 'Italic', does('italic'), is('italic')), tool(icon('bullets'), 'Bulleted list', does('insertUnorderedList'), is('insertUnorderedList')), tool(icon('numbers'), 'Numbered list', does('insertOrderedList'), is('insertOrderedList')), linkButton, insertButton);
  document.addEventListener('selectionchange', remember);
  drawInside();
  return { rich, parts: [h('div', { class: 'paper' }, h('div', { class: 'sticky' }, bar, linkBox), rich), insertFile, inner] };
}
