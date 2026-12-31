// What a newsletter or a template is made of: a list of blocks, and a look. No screens here, so the Worker checks designs
// with the same rules the editor uses.
import { LINK, SRC, linkMarkdown, pictureMarkdown, plainMarkdown, wordsOf } from './markdown.mjs';

const TONES = { accent: 'Main colour', pale: 'Pale', dark: 'Dark' };
const story = (n = '', nth = '') => ({
  [`title${n}`]: ['line', `${nth}Heading`, 'A heading', 150], [`words${n}`]: ['long', `${nth}Words`, 'A sentence or two about it.', 1500], [`label${n}`]: ['line', `${nth}Link words`, '', 60], [`to${n}`]: ['link', `Where the ${nth.toLowerCase()}link goes`],
  [`src${n}`]: ['picture', `${nth}Picture`, 'A picture'], [`alt${n}`]: ['line', `What the ${nth.toLowerCase()}picture shows`, '', 250]
});
// Each field is [kind, label, grey prompt, longest]. For a choice, the third part is what can be chosen.
export const BLOCKS = {
  words: { name: 'Words', icon: 'post', about: 'Writing, headings, lists and links', fields: { md: ['rich', 'Words', 'Write something here.', 60_000] } },
  banner: { name: 'Banner', icon: 'banner', about: 'A big line on a band of colour', fields: { small: ['line', 'Small line above', 'A small line', 80], title: ['line', 'Big line', 'Your big line', 120], words: ['long', 'Words under it', '', 600], tone: ['choice', 'Colour', TONES] } },
  picture: { name: 'Picture', icon: 'picture', about: 'One picture, full width', fields: { src: ['picture', 'Picture', 'A picture'], alt: ['line', 'What the picture shows', '', 250], caption: ['line', 'Caption', '', 200], to: ['link', 'Where pressing it goes (optional)'], wide: ['choice', 'Width', { yes: 'Edge to edge', no: 'In line with the words' }] } },
  story: { name: 'Story', icon: 'story', about: 'Picture, heading, words and a link', fields: { ...story(), side: ['choice', 'Layout', { top: 'Picture on top', beside: 'Picture beside the words' }], link: ['choice', 'Show the link as', { button: 'A button', words: 'Underlined words' }] } },
  pair: { name: 'Two stories', icon: 'pair', about: 'Two stories, side by side', fields: { ...story('', 'First '), ...story('2', 'Second ') } },
  button: { name: 'Button', icon: 'button', about: 'One big thing to press', fields: { label: ['line', 'Words on it', 'Press me', 60], to: ['link', 'Where it goes'], align: ['choice', 'Position', { left: 'Left', centre: 'Middle' }] } },
  box: { name: 'Coloured box', icon: 'box', about: 'Makes a tip or an offer stand out', fields: { title: ['line', 'Heading', 'A heading', 150], md: ['rich', 'Words', 'The words in the box.', 10_000], tone: ['choice', 'Colour', TONES] } },
  quote: { name: 'Quote', icon: 'quote', about: 'Someone’s words, large', fields: { words: ['long', 'What they said', 'Something worth repeating.', 600], who: ['line', 'Who said it', 'Their name', 120] } },
  line: { name: 'Line', icon: 'line', about: 'A break between two parts', fields: {} }
};
export const LOOK = {
  header: ['Name at the top', { left: 'Left', centre: 'Middle', band: 'On a band of colour', none: 'Leave it out' }],
  title: ['Subject as a heading', { yes: 'Show it at the top', no: 'Leave it out' }],
  head: ['Font for headings', { brand: 'Same as the words', display: 'Bold and chunky', serif: 'Classic', mono: 'Typewriter' }],
  text: ['Font for the words', { brand: 'Your usual', plain: 'Plain', serif: 'Classic', mono: 'Typewriter' }],
  frame: ['Edges', { line: 'Outlined', none: 'No outline' }],
  corners: ['Corners', { round: 'Rounded', square: 'Square' }]
};
// Colours are kept by name where possible, so a template takes on whichever brand it's used with.
export const COLOURS = { back: 'Behind the newsletter', card: 'The newsletter', accent: 'Buttons and bands' };
export const SWATCHES = ['card', 'back', 'button', 'button-pale', 'link', 'link-pale', 'ink'];
const usualLook = { back: 'back', card: 'card', accent: 'button', header: 'left', title: 'yes', head: 'brand', text: 'brand', frame: 'line', corners: 'round' };
export const MOST = 60;

const line = s => s.replace(/\s+/g, ' ').trim(), string = v => (typeof v === 'string' ? v : '');
export const newBlock = (type, more = {}) => ({ type, ...Object.fromEntries(Object.entries(BLOCKS[type].fields).map(([k, [kind, , options]]) => [k, kind === 'choice' ? Object.keys(options)[0] : ''])), hints: {}, ...more });
// Only what a design can hold gets through, whatever was sent. A newsletter from before designs is one block of words.
export function cleanDesign(d, body = '') {
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  if (!d || !Array.isArray(d.blocks)) d = { blocks: [{ type: 'words', md: body }] };
  const look = { ...usualLook };
  for (const k of Object.keys(COLOURS)) if (SWATCHES.includes(d.look?.[k]) || /^#[0-9a-f]{6}$/i.test(d.look?.[k])) look[k] = d.look[k];
  for (const [k, [, options]] of Object.entries(LOOK)) if (Object.hasOwn(options, string(d.look?.[k]))) look[k] = d.look[k];
  const blocks = d.blocks.filter(b => Object.hasOwn(BLOCKS, string(b?.type))).slice(0, MOST).map(b => {
    const out = newBlock(b.type);
    for (const [k, [kind, , options, most]] of Object.entries(BLOCKS[b.type].fields)) {
      const v = string(b[k]);
      if (kind === 'choice') { if (Object.hasOwn(options, v)) out[k] = v; } else if (kind === 'picture') out[k] = SRC.test(v) ? v : ''; else if (kind === 'link') out[k] = LINK.test(v) ? v : '';
      else out[k] = (kind === 'line' ? line(v) : v).slice(0, most);
      const hint = line(string(b.hints?.[k])).slice(0, 300); if (hint && kind !== 'choice') out.hints[k] = hint;
    }
    return out;
  });
  return { look, blocks };
}

// A block nobody has filled in is left out of the email.
const MAIN = { words: ['md'], banner: ['small', 'title', 'words'], picture: ['src'], story: ['src', 'title', 'words'], pair: ['src', 'title', 'words', 'src2', 'title2', 'words2'], button: ['to'], box: ['title', 'md'], quote: ['words'], line: null };
export const isEmpty = b => !!MAIN[b.type] && MAIN[b.type].every(k => (k === 'md' ? !wordsOf(b.md) && !/!\[/.test(b.md) : !b[k].trim()));
// A line only goes between two things.
export const filled = blocks => { const all = blocks.filter(b => !isEmpty(b)); return all.filter((b, i) => b.type !== 'line' || (i && i < all.length - 1 && all[i - 1].type !== 'line')); };

const storyWords = (b, n = '') => [pictureMarkdown(b[`alt${n}`], b[`src${n}`]), b[`title${n}`] && `### ${plainMarkdown(b[`title${n}`])}`, plainMarkdown(b[`words${n}`]), b[`label${n}`] && b[`to${n}`] && linkMarkdown(b[`label${n}`], b[`to${n}`])];
const AS_WORDS = {
  words: b => [b.md], banner: b => [plainMarkdown(b.small), b.title && `## ${plainMarkdown(b.title)}`, plainMarkdown(b.words)],
  picture: b => [pictureMarkdown(b.alt, b.src), plainMarkdown(b.caption), b.to && linkMarkdown(b.alt || 'Open this', b.to)],
  story: b => storyWords(b), pair: b => [...storyWords(b), ...storyWords(b, '2')], button: b => [linkMarkdown(b.label, b.to)],
  box: b => [b.title && `### ${plainMarkdown(b.title)}`, b.md], quote: b => [[plainMarkdown(b.words), plainMarkdown(b.who)].filter(Boolean).join('\n\n').replace(/^/gm, '> ').replace(/ +$/gm, '')], line: () => ['---']
};
// The whole thing as plain Markdown: for the text-only email, for finding its pictures, and for checking it.
export const wordsIn = design => filled(design.blocks).flatMap(b => AS_WORDS[b.type](b)).filter(x => x && x.trim()).join('\n\n');

export function designProblems({ blocks }) {
  const out = [], called = b => `the “${BLOCKS[b.type].name}” block${b.title ? ` called “${b.title.slice(0, 40)}”` : ''}`;
  for (const b of blocks) {
    if (b.type === 'button' && !!b.label !== !!b.to) out.push(b.to ? 'Say what the button should read.' : `Say where the “${b.label}” button goes, or remove it.`);
    if ((b.type === 'story' || b.type === 'pair') && !isEmpty(b)) for (const n of b.type === 'pair' ? ['', '2'] : ['']) if (b[`title${n}`] + b[`words${n}`] + b[`src${n}`] && !!b[`label${n}`] !== !!b[`to${n}`]) out.push(b[`to${n}`] ? `Write the link words in ${called(b)}.` : `Say where “${b[`label${n}`]}” goes in ${called(b)}, or clear those words.`);
  }
  return [...new Set(out)];
}
