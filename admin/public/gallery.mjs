// The templates: choosing one, and designing your own.
import { READY, blank } from './templates.mjs';
import { designer, storyOf, thumbnail } from './blocks.mjs';
import { cleanDesign } from './design.mjs';
import { onlyTemplate, templateProblems } from './letter.mjs';
import { picturesIn } from './markdown.mjs';
import { slug } from './post.mjs';
import { h, main, page, blog, ask, askWords, busy, card, fail, head, headline, open, post, spare, toast, topBar, upload } from './ui.mjs';
import { icon } from './icons.mjs';

const mine = data => data.templates.map(t => ({ ...t, own: true, design: cleanDesign(t.design, t.body) }));
export const own = data => [...mine(data), ...READY];
// `buttons` makes the buttons for one template.
export function gallery(data, buttons) {
  const list = all => h('ul', { class: 'gallery' }, all.map(t => h('li', {}, thumbnail(t.design, t.own ? '' : t.name), h('div', { class: 'about' }, h('h3', {}, t.name), t.about && h('p', { class: 'quiet' }, t.about), h('div', { class: 'row' }, buttons(t))))));
  const yours = mine(data);
  return [...(yours.length ? [h('h2', { class: 'part' }, 'Yours'), list(yours)] : []), h('h2', { class: 'part' }, 'Ready-made'), list(READY)];
}
// A newsletter about one blog post, mostly written.
export function fromPost(p) {
  const design = structuredClone(READY.find(t => t.id === 'post').design);
  Object.assign(design.blocks[0], storyOf(p));
  return { subject: p.title.slice(0, 150), design };
}
export async function saveAsTemplate(design, name) {
  const given = await askWords('Save as a template', 'What should it be called?', (name || 'My template').slice(0, 60), 'Save it'); if (!given) return;
  const t = onlyTemplate({ name: given, design }), wrong = templateProblems(t); if (wrong.length) throw new Error(wrong[0]);
  await upload(picturesIn(t.body).map(i => i.src).filter(s => s.startsWith('/images/')));
  await post('/api/template/save', { from: null, template: t }); toast(`“${given}” is with your templates.`);
}

export const showTemplates = () => open('/api/letters', data => {
  const use = async t => {
    if (spare.get('new')) { if (!await ask('Replace the newsletter you haven’t saved?', 'There’s a new one part written on this device.', 'Replace it', { danger: true, no: 'Keep it' })) return; spare.drop('new'); }
    page.template = t.id; location.hash = '#/letter/new';
  };
  main.replaceChildren(topBar('#/letters', 'All newsletters'), head('Templates', 'Designs to start a newsletter from.', h('a', { class: 'button', href: '#/template/new' }, icon('plus'), 'Design a new one')),
    ...gallery(data, t => [h('button', { type: 'button', class: 'main', 'aria-label': `Write with ${t.name}`, onclick: () => use(t) }, 'Write with it'), h('a', { class: 'button', 'aria-label': t.own ? `Edit ${t.name}` : `Make your own version of ${t.name}`, href: `#/template/${t.own ? t.id : `new-${t.id}`}` }, t.own ? 'Edit' : 'Make it yours')]));
  scrollTo(0, 0);
});

export const showTemplate = id => open('/api/letters', data => {
  const isNew = /^new(-|$)/.test(id), base = isNew && READY.find(t => `new-${t.id}` === id), found = isNew ? { ...(base || blank()), name: base ? `My ${base.name.toLowerCase()}` : '' } : data.templates.find(t => t.id === id);
  if (!found) return fail(new Error('That template isn’t here any more.'));
  const key = `template-${id}`, kept = spare.get(key), from = isNew ? null : kept?.from || { id: found.id, rev: found.rev };
  let t = onlyTemplate(kept?.t || found), timer;
  page.dirty = !!kept;
  const state = h('span', { role: 'status' }, kept ? 'Not saved yet' : ''), wrong = h('div', { class: 'wrong', hidden: true, role: 'alert', tabindex: '-1' });
  const keep = page.keep = () => spare.put(key, { t, from });
  const touch = () => { page.dirty = true; state.textContent = 'Not saved yet'; clearTimeout(timer); timer = setTimeout(() => { if (page.dirty && main.contains(wrong)) keep(); }, 400); };
  const forget = () => { clearTimeout(timer); page.dirty = false; spare.drop(key); };
  const editor = designer({ design: t.design, posts: [...blog.live.values()].filter(p => Date.parse(p.date) <= Date.now()), address: data.address, looks: own(data).filter(x => x.id !== id), pictureName: () => slug(t.name) || 'template', onchange: design => { t.design = design; touch(); } });
  const save = h('button', { type: 'button', class: 'main', onclick: () => busy(save, 'Saving…', async () => {
    const next = onlyTemplate(t), bad = templateProblems(next); wrong.hidden = !bad.length;
    if (bad.length) { wrong.replaceChildren(h('b', {}, 'Fix these first:'), h('ul', {}, bad.map(b => h('li', {}, b)))); wrong.focus(); wrong.scrollIntoView({ block: 'center' }); return; }
    clearTimeout(timer); if (page.dirty) keep();
    await upload(picturesIn(next.body).map(i => i.src).filter(s => s.startsWith('/images/')));
    await post('/api/template/save', { from, template: next }); forget(); location.hash = '#/templates'; toast('Template saved.');
  }).catch(e => toast(e.message)) }, 'Save template');
  const bin = h('button', { type: 'button', class: 'danger', onclick: async () => { if (await ask('Delete this template for good?', 'Newsletters you’ve made with it stay as they are.', 'Delete it', { danger: true })) busy(bin, 'Deleting…', async () => { await post('/api/template/delete', { id: found.id, rev: found.rev }); forget(); location.hash = '#/templates'; toast('Deleted.'); }).catch(e => toast(e.message)); } }, 'Delete it');
  const old = kept ? h('div', { class: 'progress', role: 'status' }, h('p', {}, 'Your unsaved changes are here. Check any pictures you’d just added.'), h('button', { type: 'button', class: 'small danger', onclick: () => { forget(); showTemplate(id); } }, 'Throw them away')) : '';
  main.replaceChildren(topBar('#/templates', 'Templates', state, save), h('h1', { class: 'unseen' }, isNew ? 'New template' : found.name), old, wrong,
    h('div', { class: 'desk' }, h('div', {}, headline('template-name', 'Template name', t.name, 60, v => { t.name = v; touch(); }), ...editor.parts),
      h('div', {}, card('Colours and fonts', 'Whatever you choose, the words stay readable.', ...editor.look), card('What to write here', null, h('p', { class: 'hint' }, 'Put in what’s the same every time, such as your opening line or a closing button. Leave the rest empty to write in each newsletter.')), isNew ? '' : card('Delete it', 'This can’t be undone.', bin))));
  scrollTo(0, 0);
});
