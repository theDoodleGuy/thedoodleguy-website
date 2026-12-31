// The design editor: the newsletter as it will look, made of blocks to open, write in and move about. Newsletters and
// templates both use it.
import { BLOCKS, COLOURS, LOOK, MOST, SWATCHES, cleanDesign, isEmpty, newBlock } from './design.mjs';
import { NARROW, colour, drawBlock, inside, sheet, signoff, small, topOf } from './email.mjs';
import { LINK, SRC, wordsOf } from './markdown.mjs';
import { BRAND } from './brand/email.mjs';
import { typingBox } from './editor.mjs';
import { fixLink } from './words.mjs';
import { h, blog, busy, toast, ask, addPicture, shown } from './ui.mjs';
import { icon } from './icons.mjs';

// ---------- showing an email inside the page ----------
// It's kept apart from the page's own styles, so it looks the way it will in an inbox.
const base = new CSSStyleSheet(), phone = new CSSStyleSheet();
base.replaceSync(`:host{all:initial;display:block}:host(.narrow) ${NARROW}`); phone.replaceSync(`@media (max-width:560px){${NARROW}}`);
function fill(root, html) {
  // The page's safety rules refuse styles written in HTML, so each is put on by hand.
  const { body } = new DOMParser().parseFromString(html.replace(/ style="/g, ' data-style="'), 'text/html');
  for (const el of body.querySelectorAll('[data-style]')) { el.style.cssText = el.dataset.style; el.removeAttribute('data-style'); }
  root.replaceChildren(...body.childNodes);
}
const frame = (sheets = [base, phone], more = {}) => { const el = h('div', { class: 'email', ...more }); el.attachShadow({ mode: 'open' }).adoptedStyleSheets = sheets; return el; };
const at = () => ({ site: blog.site, picture: shown, prompts: true });
// A small picture of a whole design, for choosing between them.
export function thumbnail(design, subject) {
  const email = frame([base]), el = h('div', { class: 'thumb', 'aria-hidden': 'true', inert: true }, email);
  el.style.backgroundColor = colour(design.look.back);
  fill(email.shadowRoot, sheet({ look: design.look, site: '#', inner: inside(subject, design, at()), foot: small({}) }));
  new ResizeObserver(() => { email.style.transform = `scale(${el.clientWidth / 640})`; }).observe(el);
  return el;
}

// ---------- choosing a block to add ----------
function chooseBlock() {
  return new Promise(answer => {
    const box = h('dialog', { class: 'wide', 'aria-labelledby': 'choose-title', onclose: () => { box.remove(); answer(box.returnValue); } }, h('h2', { id: 'choose-title' }, 'Add a block'),
      h('div', { class: 'kinds' }, Object.entries(BLOCKS).map(([type, b]) => h('button', { type: 'button', onclick: () => box.close(type) }, icon(b.icon), h('span', {}, b.name, h('small', {}, b.about))))), h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => box.close('') }, 'Cancel')));
    document.body.append(box); box.showModal();
  });
}

// `looks` are the designs whose look can be copied. onchange gets the whole design after every change.
export function designer({ design, posts, subject = '', address = '', looks = [], pictureName, onchange }) {
  let { look, blocks } = cleanDesign(design), opened = null, narrow = false, dragged = null, count = 0;
  const pieces = new Map(); // block -> what's on the page for it
  const changed = () => onchange({ look, blocks });
  const canvas = frame([base, phone], { class: 'email canvas' }), note = h('p', { class: 'hint' });
  const drawTop = () => { const el = canvas.shadowRoot.querySelector('[data-top]'); if (el) fill(el, topOf(subject, { look, blocks }, true)); };
  const drawFrame = () => { fill(canvas.shadowRoot, sheet({ look, site: '#', inner: `<div data-top></div><slot></slot>${signoff(look)}`, foot: small({ address }) }).replace('overflow:hidden', 'overflow:clip')); canvas.shadowRoot.querySelectorAll('a').forEach(a => a.removeAttribute('href')); drawTop(); };
  const drawNote = () => { const n = blocks.filter(isEmpty).length; note.textContent = n ? 'Grey words and pictures are prompts. Any you leave empty won’t be in the email.' : ''; };

  // ---------- one block ----------
  const says = b => { const t = (b.title || b.words || wordsOf(b.md || '') || b.caption || b.hints.title || b.hints.md || b.hints.words || b.label || '').slice(0, 60); return `Edit ${BLOCKS[b.type].name}${t ? `: ${t}` : ''}`; };
  function piece(b) {
    const view = frame(), hit = h('button', { type: 'button', class: 'block-open', onclick: () => open(b) });
    const grip = h('span', { class: 'grip', draggable: 'true', 'aria-hidden': 'true', title: 'Drag to move', ondragstart: e => { dragged = b; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.setDragImage(view, 20, 20); el.classList.add('moving'); }, ondragend: () => { dragged = null; el.classList.remove('moving'); mark(); } }, icon('grip'));
    const el = h('div', { class: 'block', ondragover: e => { if (!dragged || dragged === b) return; e.preventDefault(); mark(el, after(e) ? 'below' : 'above'); }, ondrop: e => {
      if (!dragged || dragged === b) return; e.preventDefault();
      const moving = dragged; blocks = blocks.filter(x => x !== moving); blocks.splice(blocks.indexOf(b) + (after(e) ? 1 : 0), 0, moving); place(); changed();
    } }, h('div', { class: 'block-view', inert: true }, view), hit, grip);
    const after = e => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    const draw = () => { view.classList.toggle('narrow', narrow); fill(view.shadowRoot, drawBlock(b, look, at())); hit.setAttribute('aria-label', says(b)); };
    draw();
    return { el, draw, hit };
  }
  const mark = (el, where) => { for (const p of pieces.values()) p.el.classList.remove('above', 'below'); el?.classList.add(where); };
  const get = b => { if (!pieces.has(b)) pieces.set(b, piece(b)); return pieces.get(b); };
  // Puts the pieces on the page in order. Ones already in place aren't touched, so typing isn't interrupted.
  const place = () => {
    for (const [b, p] of pieces) if (!blocks.includes(b)) { p.el.remove(); pieces.delete(b); }
    blocks.forEach((b, i) => { const { el } = get(b); if (canvas.children[i] !== el) canvas.insertBefore(el, canvas.children[i] || null); });
    drawTop(); drawNote(); add.hidden = blocks.length >= MOST;
  };
  const shut = () => { if (!opened) return; const p = pieces.get(opened); opened = null; if (p) { p.el.classList.remove('opened'); p.el.querySelector('.block-edit')?.remove(); } };
  function open(b, { focus = true } = {}) {
    shut(); opened = b;
    const { el, draw } = get(b), panel = editPanel(b, () => { draw(); drawTop(); drawNote(); changed(); });
    el.classList.add('opened'); el.append(panel);
    if (!focus) return;
    const box = matchMedia('(pointer: fine)').matches && (panel.querySelector('.rich') || panel.querySelector('.for-line input, .for-long textarea'));
    (box || panel).focus({ preventScroll: true });
    const top = el.getBoundingClientRect().top; if (top < 80 || top > innerHeight * 0.6) scrollBy(0, top - 110);
  }
  const insert = async after => {
    const type = await chooseBlock(); if (!type) return;
    const b = newBlock(type); blocks.splice(after ? blocks.indexOf(after) + 1 : blocks.length, 0, b); place(); changed(); open(b);
  };

  // ---------- the boxes for one block ----------
  function editPanel(b, touch) {
    const kind = BLOCKS[b.type], id = k => `block-${++count}-${k}`;
    const tool = (name, label, run, more = '') => { const el = h('button', { type: 'button', class: `small ${more}`, 'aria-label': `${label} this block`, title: label, onclick: () => run(el) }, icon(name)); return el; };
    const move = d => el => { const i = blocks.indexOf(b), to = i + d; if (to < 0 || to >= blocks.length) return; [blocks[i], blocks[to]] = [blocks[to], blocks[i]]; place(); changed(); el.focus({ preventScroll: true }); get(b).el.scrollIntoView({ block: 'nearest' }); };
    const copy = () => { const twin = structuredClone(b); blocks.splice(blocks.indexOf(b) + 1, 0, twin); place(); changed(); open(twin); };
    const drop = async () => {
      if (!isEmpty(b) && b.type !== 'line' && !await ask('Remove this block?', 'What’s in it goes too.', 'Remove it', { danger: true })) return;
      const i = blocks.indexOf(b); shut(); blocks.splice(i, 1); place(); changed(); (blocks[i] || blocks[i - 1] ? get(blocks[i] || blocks[i - 1]).hit : add).focus({ preventScroll: true });
    };
    const done = h('button', { type: 'button', class: 'small', onclick: () => { shut(); get(b).hit.focus({ preventScroll: true }); } }, 'Done');
    const form = h('div', { class: 'block-form' }), drawForm = () => { form.replaceChildren(...(/^(story|pair)$/.test(b.type) ? (b.type === 'pair' ? ['', '2'] : ['']).map(filler) : []), ...Object.entries(kind.fields).map(([k, f]) => h('div', { class: `field for-${f[0]}`, 'data-key': k }, field(k, f)))), hideAlts(); };
    // What a picture shows is only asked once there is one.
    const hideAlts = () => { for (const el of form.querySelectorAll('[data-key^=alt]')) el.hidden = !b[el.dataset.key.replace('alt', 'src')]; };
    // Fills a story in from a blog post.
    const filler = n => {
      const key = id('post'), pick = h('select', { id: key, onchange: () => {
        const p = posts.find(x => x.slug === pick.value); if (!p) return;
        Object.assign(b, storyOf(p, n)); drawForm(); touch(); toast('Filled in. Change any of it you like.');
      } }, h('option', { value: '' }, 'Choose a post'), posts.map(p => h('option', { value: p.slug }, p.title)));
      return posts.length ? h('div', { class: 'field' }, h('label', { for: key }, b.type === 'pair' ? `Fill in the ${n ? 'second' : 'first'} from a blog post` : 'Fill it in from a blog post'), pick) : '';
    };
    const typed = (k, tag, [, label, prompt, most], more) => { const key = id(k), el = h(tag, { id: key, maxlength: String(most), placeholder: b.hints[k] || prompt || null, ...more, oninput: () => { b[k] = el.value; touch(); } }); el.value = b[k]; return [h('label', { for: key }, label), el]; };
    const FIELD = {
      line: (k, f) => typed(k, 'input', f), long: (k, f) => typed(k, 'textarea', f, { rows: '3' }),
      rich: k => [b.hints[k] ? h('p', { class: 'hint' }, b.hints[k]) : '', typingBox({ value: b[k], posts, thing: 'block', email: true, pictureName, onchange: v => { b[k] = v; touch(); } }).parts],
      choice: (k, [, label, options]) => { const key = id(k), el = h('select', { id: key, onchange: () => { b[k] = el.value; touch(); } }, Object.entries(options).map(([v, t]) => h('option', { value: v, selected: b[k] === v }, t))); return [h('label', { for: key }, label), el]; },
      link: (k, [, label]) => {
        const key = id(k), wrong = h('p', { class: 'hint bad', role: 'alert' }), el = h('input', { id: key, inputmode: 'url', autocapitalize: 'none', autocomplete: 'off', placeholder: 'https://', oninput: () => { b[k] = fixLink(el.value); if (b[k] || !el.value) wrong.textContent = ''; pick.value = b[k]; if (pick.selectedIndex < 0) pick.value = ''; touch(); }, onchange: () => { wrong.textContent = el.value.trim() && !b[k] ? 'That isn’t a whole web address. Try one like https://example.com' : ''; } });
        const pick = h('select', { 'aria-label': `${label}: one of your posts`, onchange: () => { if (pick.value) { el.value = b[k] = pick.value; wrong.textContent = ''; touch(); } } }, h('option', { value: '' }, 'Or choose one of your posts'), posts.map(p => h('option', { value: `/blog/${p.slug}/` }, p.title)));
        el.value = LINK.test(b[k]) ? b[k] : ''; pick.value = b[k]; if (pick.selectedIndex < 0) pick.value = '';
        return [h('label', { for: key }, label), el, wrong, posts.length ? pick : ''];
      },
      picture: (k, [, label]) => {
        const box = h('div', { class: 'row' }), file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const [f] = file.files; file.value = ''; if (f) busy(choose, 'Adding…', async () => { b[k] = await addPicture(f, pictureName(), { email: true }); touch(); }).catch(e => toast(e.message)).then(show); } });
        const choose = h('button', { type: 'button', class: 'small', onclick: () => file.click() }), away = h('button', { type: 'button', class: 'small danger', onclick: () => { b[k] = ''; touch(); show(); choose.focus(); } }, 'Remove picture');
        const show = () => { hideAlts(); choose.replaceChildren(icon('picture'), b[k] ? 'Change picture' : 'Choose a picture'); box.replaceChildren(...(b[k] ? [h('img', { src: shown(b[k]), alt: '' })] : []), choose, ...(b[k] ? [away] : [])); };
        show(); return [h('span', { class: 'label' }, label), box, file];
      }
    };
    const field = (k, f) => FIELD[f[0]](k, f);
    drawForm();
    return h('div', { class: 'block-edit', role: 'group', tabindex: '-1', 'aria-labelledby': 'words-label', onkeydown: e => { if (e.key === 'Escape') done.click(); } },
      h('div', { class: 'block-tools' }, h('h2', { id: 'words-label' }, kind.name), tool('up', 'Move up', move(-1)), tool('down', 'Move down', move(1)), tool('copy', 'Copy', copy), tool('bin', 'Remove', drop, 'danger'), done),
      form, h('button', { type: 'button', class: 'small', onclick: () => insert(b) }, icon('plus'), 'Add a block below'));
  }

  // ---------- the look ----------
  const drawAll = () => { drawFrame(); for (const p of pieces.values()) p.draw(); };
  const lookBox = h('div'), NAMES = { card: 'Paper', back: 'Background', button: 'Highlight', 'button-pale': 'Pale highlight', link: 'Link colour', 'link-pale': 'Pale link colour', ink: 'Ink' };
  const setLook = next => { look = { ...look, ...next }; drawAll(); changed(); };
  const drawLook = () => lookBox.replaceChildren(
    ...Object.entries(COLOURS).map(([k, label]) => {
      const own = h('input', { type: 'color', 'aria-label': `${label}: any colour`, title: 'Any colour', oninput: () => { setLook({ [k]: own.value }); press(); } }), all = SWATCHES.map(s => { const el = h('button', { type: 'button', class: 'swatch', 'aria-label': NAMES[s], title: NAMES[s], onclick: () => { setLook({ [k]: s }); press(); } }); el.style.backgroundColor = colour(s); return [s, el]; });
      const press = () => { own.value = colour(look[k]).toLowerCase(); own.classList.toggle('on', look[k][0] === '#'); for (const [s, el] of all) el.setAttribute('aria-pressed', String(look[k] === s)); }; press();
      return h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', { class: 'label' }, label), h('div', { class: 'swatches' }, all.map(([, el]) => el), own));
    }),
    ...Object.entries(LOOK).map(([k, [label, options]]) => { const el = h('select', { id: `look-${k}`, onchange: () => setLook({ [k]: el.value }) }, Object.entries(options).map(([v, t]) => h('option', { value: v, selected: look[k] === v }, t))); return h('div', { class: 'field' }, h('label', { for: `look-${k}` }, label), el); }));
  const borrow = h('select', { id: 'borrow', onchange: () => { const t = looks.find(x => x.id === borrow.value); if (t) { setLook(t.design.look); drawLook(); } borrow.value = ''; } }, h('option', { value: '' }, 'Choose a template'), looks.map(t => h('option', { value: t.id }, t.name)));

  const add = h('button', { type: 'button', class: 'add', onclick: () => insert(null) }, icon('plus'), 'Add a block');
  const sizes = [['Computer', false], ['Phone', true]].map(([name, is]) => h('button', { type: 'button', 'aria-pressed': String(is === narrow), onclick: e => { narrow = is; for (const b of sizes) b.setAttribute('aria-pressed', String(b === e.currentTarget)); canvas.classList.toggle('narrow', narrow); for (const p of pieces.values()) p.draw(); } }, name));
  drawFrame(); place(); drawLook();
  return { subject: s => { subject = s; drawTop(); }, look: [looks.length ? h('div', { class: 'field' }, h('label', { for: 'borrow' }, 'Copy the look of'), borrow) : '', lookBox],
    parts: [h('div', { class: 'canvas-top' }, h('p', { class: 'hint' }, 'This is the email. Press any part to change it.'), h('div', { class: 'chips sizes', role: 'group', 'aria-label': 'Show it as on a' }, sizes)), canvas, add, note] };
}
// A blog post as a story: its picture, title, teaser and link.
export function storyOf(p, n = '') {
  const src = BRAND.postPicture?.(blog.site, p.slug) || '';
  return { [`src${n}`]: SRC.test(src) ? src : '', [`alt${n}`]: SRC.test(src) ? `Title card: ${p.title}`.slice(0, 250) : '', [`title${n}`]: p.title.slice(0, 150), [`words${n}`]: p.excerpt, [`label${n}`]: 'Read the whole thing', [`to${n}`]: `/blog/${p.slug}/` };
}
