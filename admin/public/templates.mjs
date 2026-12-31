// The templates that come ready-made. Their colours are names from the brand's palette, so they suit whichever brand is in
// brand/. The words in `hints` are grey prompts: they show in the editor and are never sent.
import { cleanDesign, newBlock as block } from './design.mjs';

const make = (id, name, about, look, ...blocks) => ({ id, name, about, design: cleanDesign({ look, blocks }) });
const story = (title, words, more = {}) => block('story', { side: 'beside', link: 'words', label: 'Read it', hints: { title, words }, ...more });

export const READY = [
  make('letter', 'Plain letter', 'Just you, writing to people. Good for most weeks.', {},
    block('words', { hints: { md: 'Hello. Start the way you’d start an email to one person you like, then tell them the one thing you came to say.' } })),
  make('post', 'New blog post', 'Tells people about something you’ve published.', { back: 'button-pale', header: 'centre', title: 'no', head: 'display' },
    block('story', { label: 'Read the whole thing', hints: { title: 'The title of your post', words: 'Why you wrote it, or the line that makes someone want the rest.' } }),
    block('words', { hints: { md: 'Anything else to add? A question for people to reply to works well here.' } })),
  make('roundup', 'Round-up', 'A few good things in one go, such as a month of posts.', { header: 'band', head: 'display', back: 'card' },
    block('words', { hints: { md: 'One or two sentences on what’s been going on.' } }),
    story('The best thing first', 'What it is and why it’s worth a look.'), block('line'), story('The second thing', 'Keep each one short.'), block('line'), story('And a third', 'Three is plenty.')),
  make('news', 'Big news', 'One announcement, said loudly.', { back: 'ink', card: 'card', header: 'left', title: 'no', head: 'display', frame: 'none' },
    block('banner', { hints: { small: 'It’s here', title: 'Say the news in six words' } }),
    block('words', { hints: { md: 'What’s new, who it’s for and why you made it.' } }),
    block('picture', { wide: 'no', hints: { src: 'A picture of it' } }),
    block('button', { label: 'Take a look', align: 'centre' })),
  make('tip', 'One useful tip', 'Teach one thing people can use today.', { back: 'link-pale', accent: 'link', header: 'left', title: 'yes', frame: 'none' },
    block('words', { hints: { md: 'The problem, in a sentence people will nod at.' } }),
    block('box', { tone: 'pale', hints: { title: 'Try this', md: 'The tip itself, in steps short enough to follow on a phone.' } }),
    block('words', { hints: { md: 'What happened when you tried it.' } }),
    block('quote', { hints: { words: 'The one line you’d want them to remember.', who: 'Who said it' } })),
  make('pictures', 'Behind the scenes', 'Lets the pictures do most of the talking.', { header: 'centre', title: 'no', head: 'serif', text: 'serif', frame: 'none', corners: 'square', back: 'card' },
    block('picture', { hints: { src: 'Your best picture' } }),
    block('banner', { tone: 'pale', hints: { small: 'From the desk', title: 'What you’ve been making' } }),
    block('words', { hints: { md: 'The story behind it. What went wrong is usually the good bit.' } }),
    block('pair', { hints: { title: 'A close-up', words: 'What to look for.', title2: 'Another view', words2: 'Or the one that didn’t make it.' } }))
];
export const blank = () => make('blank', '', '', {}, block('words'));
