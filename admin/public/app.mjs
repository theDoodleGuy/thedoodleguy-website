// The blog manager: the list of posts, the page for writing one, and moving between screens. Newsletters are in newsletter.mjs.
import { PILLARS, problems, slug, slugOf } from './post.mjs';
import { picturesIn } from './markdown.mjs';
import { h, main, blog, page, api, load, viewLink, progress, updatingMark, toast, busy, upload, fresh, fileOf } from './ui.mjs';
import { typingBox } from './editor.mjs';
import { showLetters, showLetter, showPeople } from './newsletter.mjs';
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
  const { rich, parts } = typingBox({ value: p.body, posts: [...blog.live.values()].filter(x => x.slug !== source.slug && stage(x) === 'live'), pictureName: () => slug(p.title) || 'post', onchange: body => { p.body = body; touch(); } });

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
      ...parts),
    h('section', { class: 'card' }, h('h2', {}, 'Teaser'), text('excerpt', 'One or two sentences', 'excerpt', 'Shown on the blog page and the homepage.', 400, 'textarea')),
    h('section', { class: 'card' }, h('h2', {}, 'Google and web address'), h('p', { class: 'quiet' }, 'Leave these empty to use the title and teaser.'), text('seo-title', 'Google title', 'metaTitle', 'About 60 characters fits.', 160), text('seo-words', 'Google description', 'description', 'About 155 characters fits.', 400, 'textarea'),
      isLive ? h('p', { class: 'hint' }, `Web address: ${blog.site}/blog/${source.slug}/. It stays the same so links keep working.`) : text('slug', 'Web address ending', 'slug', 'Short is best, like my-to-do-list. It can’t be changed once the post is published.', 80)),
    isLive ? '' : h('section', { class: 'card' }, h('h2', {}, 'When it goes on the blog'), h('div', { class: 'field' }, h('label', { for: 'when' }, 'Publish it'), when), timed),
    isNew ? '' : h('section', { class: 'card' }, isLive ? down : bin),
    h('div', { class: 'save' }, state, isNew ? null : viewLink(source), draft, first));
  drawButtons(); scrollTo(0, 0);
}

// ---------- moving about ----------
let here = location.hash;
function route() {
  if (page.dirty && location.hash !== here && !confirm('Leave without saving your changes?')) { history.replaceState(null, '', here || '#/'); return; }
  page.dirty = false; here = location.hash; spare.follow();
  const [, kind, id] = /^#\/(post|draft)\/([a-z0-9-]+)$/.exec(here) || [], found = kind === 'post' ? blog.live.get(id) : kind && blog.drafts.get(id);
  const letter = /^#\/letter\/([a-z0-9-]+)$/.exec(here)?.[1];
  for (const a of document.querySelectorAll('.tabs a')) { if ((a.hash === '#/letters' && /^#\/letter/.test(here)) || (a.hash === '#/people' && here === '#/people') || (a.hash === '#/' && !/^#\/(letter|people)/.test(here))) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (found) showPost(found); else if (here === '#/new') showPost(newPost()); else if (here === '#/letters') showLetters(); else if (letter) showLetter(letter); else if (here === '#/people') showPeople(); else showList();
  main.focus({ preventScroll: true });
}
addEventListener('hashchange', route);
addEventListener('beforeunload', e => { if (page.dirty) e.preventDefault(); });
load().then(route).catch(e => main.replaceChildren(h('div', { class: 'wrong', role: 'alert' }, e.message)));
