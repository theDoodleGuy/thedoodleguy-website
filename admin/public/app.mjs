// The blog manager: the list of posts, and the page for writing one.
import { PILLARS, problems, slug, slugOf } from './post.mjs';
import { picturesIn, toHtml, toMarkdown } from './markdown.mjs';
import { h, main, blog, page, api, load, viewLink, progress, updatingMark, toast, busy, addPicture, upload, fresh, fileOf, shown } from './ui.mjs';
import { tidy, ownLink } from './words.mjs';
import { badTime, day, dueWords, fromUk, inWords, nextMorning, toUk } from './schedule.mjs';

const newPost = () => ({ slug: '', title: '', metaTitle: '', description: '', excerpt: '', date: '', pillar: '', readTime: '', body: '', publish_at: null });
const stage = p => (p.oid ? (Date.parse(p.date) > Date.now() ? 'scheduled' : 'live') : p.publish_at ? 'scheduled' : 'hidden');
const linkTo = p => (p.oid ? `#/post/${p.slug}` : `#/draft/${p.id}`);
const NAMES = { live: 'Published', scheduled: 'Scheduled', hidden: 'Draft' };

// ---------- unsaved writing ----------
// Kept in this browser as it's typed, so a phone closing the page or a lost sign-in doesn't lose a post.
const spare = {
  key: p => `post:${p.oid ? `live:${p.slug}` : p.id ? `draft:${p.id}` : 'new'}`,
  get(p) { try { return JSON.parse(localStorage.getItem(this.key(p))); } catch { return null; } },
  put(p, value) { try { localStorage.setItem(this.key(p), JSON.stringify(value)); } catch { /* full or switched off: saving still works */ } },
  drop(p) { try { localStorage.removeItem(this.key(p)); } catch { /* nothing kept */ } },
  // A post that went live on schedule while changes were waiting: they move across to the published one.
  follow() {
    try {
      for (const key of Object.keys(localStorage).filter(k => k.startsWith('post:draft:') && !blog.drafts.has(k.slice(11)))) {
        const kept = JSON.parse(localStorage.getItem(key)), now = blog.live.get(slugOf(kept.was));
        if (now && !this.get(now)) this.put(now, { ...kept, p: { ...kept.p, slug: now.slug, date: now.date, readTime: now.readTime, publish_at: null }, from: { slug: now.slug, oid: now.oid } });
        if (now) localStorage.removeItem(key);
      }
    } catch { /* nothing kept */ }
  }
};

// ---------- list ----------
function showList() {
  const order = ['scheduled', 'hidden', 'live'], when = p => p.publish_at || p.date || p.saved_at;
  const posts = [...blog.drafts.values(), ...blog.live.values()].sort((a, b) => order.indexOf(stage(a)) - order.indexOf(stage(b)) || (stage(a) === 'scheduled' ? when(a).localeCompare(when(b)) : (b.saved_at || b.date).localeCompare(a.saved_at || a.date)));
  main.replaceChildren(h('h1', {}, 'Blog posts'),
    h('div', { class: 'row field' }, h('button', { class: 'main', type: 'button', onclick: () => { location.hash = '#/new'; } }, 'Write a new post')),
    spare.get({}) ? h('p', { class: 'card' }, 'You have a new post that isn’t saved yet. ', h('a', { href: '#/new' }, 'Carry on writing')) : '',
    h('ul', { class: 'list' }, posts.map(p => h('li', {}, h('a', { class: 'item', href: linkTo(p) },
      h('span', {}, h('b', {}, p.title), stage(p) === 'live' ? day(p.date) : p.publish_at ? dueWords(p.publish_at) : p.oid ? `Goes live on ${day(p.date)}` : 'Only you can see it', updatingMark(p)), h('i', { class: `tag ${stage(p)}` }, NAMES[stage(p)]))))));
}

// ---------- writing ----------
function showPost(source) {
  const kept = spare.get(source), isLive = !!source.oid, isNew = !isLive && !source.id;
  let from = isLive ? { slug: source.slug, oid: source.oid } : isNew ? null : { id: source.id, rev: source.rev };
  let p = { ...source };
  if (source.locked) return main.replaceChildren(h('a', { href: '#/' }, 'Back to all posts'), h('h1', {}, source.title), h('div', { class: 'card' }, h('p', {}, 'This post has something in it that this screen can’t edit safely, such as a table or code. Ask Claude to change it for you.')), h('div', { class: 'save' }, viewLink(source)));
  if (kept) {
    p = kept.p; from = kept.from;
    // Pictures that were never uploaded went when the page closed.
    const have = new Set(picturesIn(source.body).map(i => i.src)), lost = picturesIn(p.body).map(i => i.src).filter(s => s.startsWith('/images/') && !have.has(s) && !fresh.has(fileOf(s)));
    for (const s of lost) p.body = p.body.replaceAll(new RegExp(`!\\[[^\\]]*\\]\\(${s.replace(/\./g, '\\.')}\\)`, 'g'), '');
  }
  page.dirty = !!kept;
  const state = h('span', { role: 'status' }, kept ? 'Not saved yet' : ''), wrong = h('div', { class: 'wrong', hidden: true, role: 'alert', tabindex: '-1' });
  let timer;
  const keep = () => spare.put(source, { p, from, was: { slug: source.slug, title: source.title } });
  const touch = () => { page.dirty = true; state.textContent = 'Not saved yet'; drawButtons(); clearTimeout(timer); timer = setTimeout(() => { if (page.dirty && main.contains(rich)) keep(); }, 400); };
  const text = (id, label, key, hint, max, tag = 'input') => { const el = h(tag, { id, maxlength: String(max), rows: tag === 'textarea' ? '3' : null, oninput: () => { p[key] = el.value.replace(/\s*\n\s*/g, ' '); touch(); } }); el.value = p[key] || ''; return h('div', { class: 'field' }, h('label', { for: id }, label), el, hint && h('p', { class: 'hint' }, hint)); };

  // The words
  const rich = h('div', { class: 'rich post', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': 'words-label', oninput: () => typed(), onpaste: e => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    if (!html) return void document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    const pasted = new DOMParser().parseFromString(html, 'text/html').body, lost = [...pasted.querySelectorAll('img')].some(i => !i.dataset.src);
    let clean = tidy(pasted);
    if (/^<p>(?:(?!<\/?p>).)*<\/p>$/.test(clean)) clean = clean.slice(3, -4); // part of a sentence stays in its sentence
    document.execCommand('insertHTML', false, clean); typed();
    if (lost) toast('The words are in. Pictures don’t come across when you paste, so add those with the Picture button.');
  } });
  const typed = () => { p.body = toMarkdown(tidy(rich)); touch(); if ([...rich.querySelectorAll('img')].map(i => i.dataset.src).join() !== listed) drawInside(); };
  // While editing, a picture is shown from wherever it can be seen now, and data-src holds the address to save.
  const parsed = new DOMParser().parseFromString(toHtml(p.body), 'text/html').body;
  parsed.querySelectorAll('img').forEach(i => { i.dataset.src = i.getAttribute('src'); i.setAttribute('src', shown(i.dataset.src)); });
  rich.append(...parsed.childNodes);

  // Where the cursor was, because pressing a button or choosing a file on a phone loses it.
  let place = null;
  const states = [];
  const remember = () => {
    if (!rich.isConnected) return document.removeEventListener('selectionchange', remember);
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
  const others = [...blog.live.values()].filter(x => x.slug !== source.slug && stage(x) === 'live').sort((a, b) => a.title.localeCompare(b.title));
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
  const linkButton = tool('Link', 'Link', () => {
    const a = within('a'); linkBox.hidden = !linkBox.hidden; unlink.hidden = !a; linkWrong.textContent = '';
    address.value = a?.getAttribute('href') || ''; pick.value = address.value; if (pick.selectedIndex < 0) pick.value = '';
  }, () => within('a'));

  // Pictures
  const inner = h('div'); let listed = '';
  const blockOf = el => { while (el.parentNode !== rich) el = el.parentNode; return el; };
  const drawInside = () => {
    const imgs = [...rich.querySelectorAll('img')], changed = () => { p.body = toMarkdown(tidy(rich)); touch(); };
    listed = imgs.map(i => i.dataset.src).join();
    inner.replaceChildren(...(imgs.length ? [h('h3', {}, 'Pictures in the post')] : []), ...imgs.map((img, n) => {
      const move = d => { const b = blockOf(img), to = d < 0 ? b.previousElementSibling : b.nextElementSibling; if (to) { if (d < 0) to.before(b); else to.after(b); } changed(); drawInside(); };
      const drop = () => { const b = blockOf(img); img.remove(); if (b !== img && !b.textContent.trim() && !b.querySelector('img')) b.remove(); changed(); drawInside(); };
      const alt = h('input', { id: `inside-${n}`, maxlength: '250', oninput: () => { img.alt = alt.value; changed(); } }); alt.value = img.alt;
      return h('div', { class: 'pic' }, h('img', { src: img.src, alt: '' }), h('div', {}, h('label', { for: `inside-${n}` }, `What picture ${n + 1} shows`), alt,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'small', 'aria-label': `Move picture ${n + 1} up the post`, onclick: () => move(-1) }, 'Move up'), h('button', { type: 'button', class: 'small', 'aria-label': `Move picture ${n + 1} down the post`, onclick: () => move(1) }, 'Move down'), h('button', { type: 'button', class: 'small danger', 'aria-label': `Remove picture ${n + 1} from the post`, onclick: drop }, 'Remove'))));
    }));
  };
  const insertButton = h('button', { type: 'button', class: 'small', onmousedown: e => e.preventDefault(), onclick: () => insertFile.click() }, 'Picture');
  const insertFile = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const [f] = insertFile.files; insertFile.value = '';
    if (f) await busy(insertButton, 'Adding…', async () => {
      const src = await addPicture(f, slug(p.title) || 'post'), para = h('p', {}, h('img', { alt: '', 'data-src': src, src: shown(src) }));
      const at = place && rich.contains(place.startContainer) && place.startContainer !== rich ? blockOf(place.startContainer) : null;
      if (!at) rich.append(para); else if (at.nodeType === 1 && !at.textContent.trim() && !at.querySelector('img')) at.replaceWith(para); else at.after(para);
      if (!para.nextElementSibling) para.after(h('p', {}, h('br')));
      typed(); toast('Picture added. Say what it shows in the box under the post.');
    }).catch(e => toast(e.message));
  } });

  // Topic
  const pillar = h('select', { id: 'pillar', onchange: () => { p.pillar = pillar.value; touch(); } }, h('option', { value: '' }, 'Choose one'), PILLARS.map(t => h('option', { value: t, selected: p.pillar === t }, t)));

  // Saving
  const send = async (button, label, how) => busy(button, label, async () => {
    const next = { ...p, title: p.title.trim(), slug: isLive ? source.slug : slug(p.slug) }, at = how === 'scheduled' ? p.publish_at : null, address = slugOf(next);
    const clash = how !== 'draft' && !isLive && (blog.live.has(address) || [...blog.drafts.values()].some(d => d.id !== source.id && d.publish_at && slugOf(d) === address));
    const bad = [...(how === 'scheduled' ? badTime(at) : []), ...problems(Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v ?? ''])), how !== 'draft'), ...(clash ? ['Another post already uses that web address. Change it under “Google and web address”.'] : [])];
    wrong.hidden = !bad.length;
    if (bad.length) { wrong.replaceChildren(h('b', {}, how === 'scheduled' ? 'Not scheduled yet. Fix these first:' : how === 'live' && !isLive ? 'Not published yet. Fix these first:' : 'Not saved yet. Fix these first:'), h('ul', {}, bad.map(b => h('li', {}, b)))); wrong.focus(); wrong.scrollIntoView({ block: 'center' }); return; }
    clearTimeout(timer); keep();
    await upload(picturesIn(next.body).map(i => i.src).filter(s => s.startsWith('/images/')));
    const made = await api('/api/save', JSON.stringify({ how, from, post: next, publish_at: at }));
    await done(made.slug ? `#/post/${made.slug}` : `#/draft/${made.id}`, how === 'scheduled' ? `Scheduled for ${inWords(at)}.` : how === 'live' ? (isLive ? 'Saved.' : 'Published.') : isLive ? 'Taken off the blog. It’s a draft again.' : source.publish_at ? 'Schedule stopped. It’s a draft again.' : 'Draft saved.');
  }).catch(e => toast(e.message));
  const done = async (hash, words) => {
    clearTimeout(timer); page.dirty = false; spare.drop(source);
    await load();
    if (location.hash === hash) dispatchEvent(new HashChangeEvent('hashchange')); else location.replace(hash);
    toast(words);
  };
  const later = () => !isLive && p.publish_at !== null;
  const first = h('button', { type: 'button', class: 'main', onclick: () => send(first, later() || isLive ? 'Saving…' : 'Publishing…', later() ? 'scheduled' : 'live') });
  const draft = !isLive && h('button', { type: 'button', onclick: () => send(draft, 'Saving…', 'draft') }, 'Save draft');
  const drawButtons = () => {
    const same = !isNew && !page.dirty, saves = isLive || (later() && !!source.publish_at);
    first.textContent = saves ? 'Save' : later() ? 'Schedule' : 'Publish'; first.disabled = saves && same;
    if (draft) { draft.hidden = saves; draft.disabled = same; }
  };
  const taken = new Set([...blog.drafts.values()].map(x => x.publish_at));
  const at = h('input', { id: 'publish-at', type: 'datetime-local', oninput: () => { p.publish_at = fromUk(at.value); touch(); } }); if (p.publish_at) at.value = toUk(p.publish_at);
  const timed = h('div', { class: 'field', hidden: !later() }, h('label', { for: 'publish-at' }, 'Date and time (UK time)'), at, h('p', { class: 'hint' }, 'It shows on the blog within about 10 minutes of this. You don’t need to be here.'));
  const when = h('select', { id: 'when', onchange: () => {
    timed.hidden = when.value !== 'later';
    if (timed.hidden) p.publish_at = null; else { p.publish_at = nextMorning(t => !taken.has(t)); at.value = toUk(p.publish_at); }
    touch();
  } }, h('option', { value: 'now' }, 'When I press Publish'), h('option', { value: 'later', selected: later() }, 'At a set date and time'));
  const down = h('button', { type: 'button', class: 'danger', onclick: () => { if (confirm('Take this post off the blog? It’s kept here as a draft.')) send(down, 'Taking it down…', 'draft'); } }, 'Take it off the blog');
  const bin = h('button', { type: 'button', class: 'danger', onclick: () => {
    if (!confirm('Delete this draft for good? It can’t be brought back.')) return;
    busy(bin, 'Deleting…', async () => { await api('/api/delete', JSON.stringify({ id: source.id, rev: source.rev })); await done('#/', 'Draft deleted.'); }).catch(e => toast(e.message));
  } }, 'Delete this draft');
  const back = kept ? h('div', { class: 'card', role: 'status' }, h('p', {}, 'Your unsaved changes from last time are back. Check any pictures you’d just added.'), h('button', { type: 'button', class: 'small danger', onclick: () => { clearTimeout(timer); page.dirty = false; spare.drop(source); showPost(source); } }, 'Throw them away')) : '';
  const about = isLive ? (stage(source) === 'live' ? `Published ${day(source.date)}` : `Goes live on ${day(source.date)}. It’s already in the site’s public files.`) : source.publish_at ? `${dueWords(source.publish_at)}. Only you can see it until then.` : 'Draft. Only you can see it.';

  main.replaceChildren(h('a', { href: '#/' }, 'Back to all posts'), h('h1', {}, isNew ? 'New post' : source.title), ...(isNew ? [] : [h('p', { class: 'quiet' }, about), progress(source)]), back, wrong,
    h('section', { class: 'card' }, text('title', 'Title', 'title', 'The headline on the page.', 120), h('div', {}, h('label', { for: 'pillar' }, 'Topic'), pillar, h('p', { class: 'hint' }, 'Sets the coloured tag and the blog page’s filter buttons.'))),
    h('section', { class: 'card' }, h('h2', { id: 'words-label' }, 'The post'), h('p', { class: 'quiet' }, 'Type here, or paste from Google Docs or Word. The reading time is worked out for you.'),
      h('div', {}, h('div', { class: 'sticky' }, h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Formatting' },
        tool('Heading', 'Heading', turn('h2'), () => within('h2')), tool('B', 'Bold', does('bold'), is('bold')), tool('I', 'Italic', does('italic'), is('italic')), tool('List', 'Bulleted list', does('insertUnorderedList'), is('insertUnorderedList')), tool('1. 2.', 'Numbered list', does('insertOrderedList'), is('insertOrderedList')), linkButton, insertButton), linkBox), rich), insertFile, inner),
    h('section', { class: 'card' }, h('h2', {}, 'Teaser'), text('excerpt', 'One or two sentences', 'excerpt', 'Shown on the blog page and the homepage.', 400, 'textarea')),
    h('section', { class: 'card' }, h('h2', {}, 'Google and web address'), h('p', { class: 'quiet' }, 'Leave these empty to use the title and teaser.'), text('seo-title', 'Google title', 'metaTitle', 'About 60 characters fits.', 160), text('seo-words', 'Google description', 'description', 'About 155 characters fits.', 400, 'textarea'),
      isLive ? h('p', { class: 'hint' }, `Web address: ${blog.site}/blog/${source.slug}/. It stays the same so links keep working.`) : text('slug', 'Web address ending', 'slug', 'Short is best, like my-to-do-list. It can’t be changed once the post is published.', 80)),
    isLive ? '' : h('section', { class: 'card' }, h('h2', {}, 'When it goes on the blog'), h('div', { class: 'field' }, h('label', { for: 'when' }, 'Publish it'), when), timed),
    isNew ? '' : h('section', { class: 'card' }, isLive ? down : bin),
    h('div', { class: 'save' }, state, isNew ? null : viewLink(source), draft, first));
  drawButtons(); drawInside(); document.addEventListener('selectionchange', remember); scrollTo(0, 0);
}

// ---------- moving about ----------
let here = location.hash;
function route() {
  if (page.dirty && location.hash !== here && !confirm('Leave without saving your changes?')) { history.replaceState(null, '', here || '#/'); return; }
  page.dirty = false; here = location.hash; spare.follow();
  const [, kind, id] = /^#\/(post|draft)\/([a-z0-9-]+)$/.exec(here) || [], found = kind === 'post' ? blog.live.get(id) : kind && blog.drafts.get(id);
  if (found) showPost(found); else if (here === '#/new') showPost(newPost()); else showList();
  main.focus({ preventScroll: true });
}
addEventListener('hashchange', route);
addEventListener('beforeunload', e => { if (page.dirty) e.preventDefault(); });
load().then(route).catch(e => main.replaceChildren(h('div', { class: 'wrong', role: 'alert' }, e.message)));
