// The blog manager: the list of posts, the page for writing one, and moving between screens. Newsletters are in newsletter.mjs.
import { PILLARS, problems, slug, slugOf } from './post.mjs';
import { picturesIn } from './markdown.mjs';
import { $, h, main, blog, page, api, load, viewLink, progress, updatingMark, toast, busy, upload, fresh, fileOf, ask, head, card, empty, topBar, headline, board, nextUp } from './ui.mjs';
import { icon } from './icons.mjs';
import { brand } from './brand/brand.mjs';
import { typingBox } from './editor.mjs';
import { showLetters, showLetter, showPeople } from './newsletter.mjs';
import { showTemplate, showTemplates } from './gallery.mjs';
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
  const next = posts.find(p => stage(p) === 'scheduled'), n = k => posts.filter(p => stage(p) === k).length;
  main.replaceChildren(head('Blog posts', n('live') ? `${n('live')} on your site` : null, h('button', { class: 'main', type: 'button', onclick: () => { location.hash = '#/new'; } }, icon('pencil'), 'Write a new post')),
    spare.get({}) ? h('p', { class: 'progress' }, 'You have a new post that isn’t saved yet. ', h('a', { href: '#/new' }, 'Carry on writing')) : '',
    next ? nextUp('Next one out', next.title, inWords(when(next)), linkTo(next)) : '',
    ...(posts.length ? board(posts.map(p => ({ state: stage(p), title: p.title, href: linkTo(p), when: stage(p) === 'hidden' ? null : when(p),
      about: [stage(p) === 'live' ? p.readTime && `${p.readTime} read` : p.publish_at ? dueWords(p.publish_at) : p.oid ? `Goes live on ${day(p.date)}` : 'Only you can see it', updatingMark(p)], tags: topic(p.pillar) })), NAMES, 'posts') : [empty('post', 'A blank page!', 'Write your first post and it will show up here.')]));
}
const topic = name => (PILLARS.includes(name) ? h('span', { class: `topic topic-${PILLARS.indexOf(name) % 3 + 1}` }, name) : null);

// ---------- writing ----------
function showPost(source) {
  const kept = spare.get(source), isLive = !!source.oid, isNew = !isLive && !source.id;
  let from = isLive ? { slug: source.slug, oid: source.oid } : isNew ? null : { id: source.id, rev: source.rev };
  let p = { ...source };
  if (source.locked) return main.replaceChildren(topBar('#/', 'All posts', viewLink(source)), head(source.title), card(null, null, 'This post has something in it that this screen can’t edit safely, such as a table or code. Ask Claude to change it for you.'));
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
  page.keep = keep;
  const touch = () => { page.dirty = true; state.textContent = 'Not saved yet'; drawButtons(); drawSeen(); clearTimeout(timer); timer = setTimeout(() => { if (page.dirty && main.contains(rich)) keep(); }, 400); };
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
  const down = h('button', { type: 'button', class: 'danger', onclick: async () => { if (await ask('Take this post off the blog?', 'People won’t be able to read it. It’s kept here as a draft.', 'Take it off', { danger: true })) send(down, 'Taking it down…', 'draft'); } }, 'Take it off the blog');
  const bin = h('button', { type: 'button', class: 'danger', onclick: async () => {
    if (!await ask('Delete this draft for good?', 'It can’t be brought back.', 'Delete it', { danger: true })) return;
    busy(bin, 'Deleting…', async () => { await api('/api/delete', JSON.stringify({ id: source.id, rev: source.rev })); await done('#/', 'Draft deleted.'); }).catch(e => toast(e.message));
  } }, 'Delete this draft');
  const back = kept ? h('div', { class: 'progress', role: 'status' }, h('p', {}, 'Your unsaved changes from last time are back. Check any pictures you’d just added.'), h('button', { type: 'button', class: 'small danger', onclick: () => { clearTimeout(timer); page.dirty = false; spare.drop(source); showPost(source); } }, 'Throw them away')) : '';
  const about = isLive ? (stage(source) === 'live' ? `Published ${day(source.date)}` : `Goes live on ${day(source.date)}. It’s already in the site’s public files.`) : source.publish_at ? `${dueWords(source.publish_at)}. Only you can see it until then.` : 'Draft. Only you can see it.';

  // What a search result will look like, from what's been typed so far.
  const seen = h('div', { class: 'seen' }), drawSeen = () => seen.replaceChildren(h('span', {}, `${new URL(blog.site).host} › blog › ${slugOf(p) || '…'}`), h('b', { class: 'cut' }, p.metaTitle || p.title || 'Your title'), h('span', { class: 'cut' }, p.description || p.excerpt || 'Your teaser'));

  main.replaceChildren(topBar('#/', 'All posts', state, isNew ? null : viewLink(source), draft, first), h('h1', { class: 'unseen' }, isNew ? 'New post' : source.title), back, wrong, ...(isNew ? [] : [h('p', { class: 'quiet' }, about), progress(source)]),
    h('div', { class: 'desk' }, h('div', {}, headline('title', 'Title', p.title || '', 120, v => { p.title = v; touch(); }),
      h('section', { class: 'words' }, h('h2', { id: 'words-label', class: 'unseen' }, 'The post'), h('p', { class: 'hint' }, 'Type here, or paste from Google Docs or Word. The reading time is worked out for you.'), ...parts),
      card('Teaser', null, text('excerpt', 'One or two sentences', 'excerpt', 'Shown on the blog page and the homepage.', 400, 'textarea'))),
    h('div', {},
      isLive ? '' : card('When it goes on the blog', null, h('div', { class: 'field' }, h('label', { for: 'when' }, 'Publish it'), when), timed),
      card('Topic', null, h('label', { for: 'pillar', class: 'unseen' }, 'Topic'), pillar, h('p', { class: 'hint' }, 'Sets the coloured tag and the blog page’s filter buttons.')),
      card('How Google shows it', null, seen, text('seo-title', 'Google title', 'metaTitle', 'Leave empty to use the title. About 60 characters fits.', 160), text('seo-words', 'Google description', 'description', 'Leave empty to use the teaser. About 155 characters fits.', 400, 'textarea'),
        isLive ? h('p', { class: 'hint' }, 'The web address stays the same so links keep working.') : text('slug', 'Web address ending', 'slug', 'Short is best, like my-to-do-list. It can’t be changed once the post is published.', 80)),
      isNew ? '' : card(isLive ? 'Take it down' : 'Delete it', isLive ? 'It’s kept here as a draft, so you can put it back.' : 'This can’t be undone.', isLive ? down : bin))));
  drawSeen();
  drawButtons(); scrollTo(0, 0);
}

// ---------- moving about ----------
let here = location.hash;
document.title = `${brand.name} blog and newsletter`;
$('.logo img').alt = brand.name;
for (const a of document.querySelectorAll('.tabs a')) a.prepend(icon(a.dataset.icon));
function route() {
  if (page.dirty && location.hash !== here) {
    page.keep?.();
    const to = location.hash || '#/'; history.replaceState(null, '', here || '#/');
    ask('Leave without saving?', 'What you’ve typed is kept in this browser for when you come back.', 'Leave', { no: 'Stay here' }).then(yes => { if (yes) { page.dirty = false; location.hash = to; } });
    return;
  }
  document.querySelector('dialog')?.close();
  page.dirty = false; here = location.hash; spare.follow();
  const [, kind, id] = /^#\/(post|draft)\/([a-z0-9-]+)$/.exec(here) || [], found = kind === 'post' ? blog.live.get(id) : kind && blog.drafts.get(id);
  const [, screen, one] = /^#\/(letter|template)\/([a-z0-9-]+)$/.exec(here) || [];
  for (const a of document.querySelectorAll('.tabs a')) { if ((a.hash === '#/letters' && /^#\/(letter|template)/.test(here)) || (a.hash === '#/people' && here === '#/people') || (a.hash === '#/' && !/^#\/(letter|template|people)/.test(here))) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (found) showPost(found); else if (here === '#/new') showPost(newPost()); else if (here === '#/letters') showLetters(); else if (here === '#/templates') showTemplates(); else if (screen === 'letter') showLetter(one); else if (screen) showTemplate(one); else if (here === '#/people') showPeople(); else showList();
  main.focus({ preventScroll: true });
}
addEventListener('hashchange', route);
addEventListener('beforeunload', e => { if (page.dirty) { page.keep?.(); e.preventDefault(); } });
load().then(route).catch(e => main.replaceChildren(h('div', { class: 'wrong', role: 'alert' }, e.message)));
