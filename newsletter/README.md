# Newsletter

Sign-ups, the subscriber list, writing and scheduled sending, all in the blog manager. Resend delivers the emails.

## How it fits together

- **`admin/public/brand/` and `wrangler.jsonc`** hold everything about this brand: name, colours, wording and addresses. To use this on another site, copy this folder and `admin/`, then change those.
- **`worker.mjs`** is the public side: joining, confirming, news from Resend and pictures for emails. It also does the sending. It can't see blog drafts and never shows who is on the list.
- **`desk.mjs`** is the private side, used by the blog manager after its sign-in check.
- **`post-office.mjs`** talks to Resend. **`letter.mjs`** finishes the emails, using the design files below. **`store.mjs`** is the database, which is separate from the blog's.

## Templates and the editor

A newsletter is a list of blocks (words, banner, picture, story, two stories, button, coloured box, quote, line) and a look (colours, fonts, edges). A template is the same thing with a name. These files are in `admin/public/`:

- **`design.mjs`** says what each block holds and what a design may contain. The Worker checks everything it's sent with it.
- **`email.mjs`** draws a design. The editor, the little pictures of templates and the real email all use it, so they match.
- **`templates.mjs`** holds the ready-made templates. Their colours are names from the brand's palette, such as `button` or `link-pale`, so they suit any brand. Add another by adding to the list.
- **`blocks.mjs`** is the editor, and **`gallery.mjs`** is the templates screens. The owner's own templates are in the newsletter's database.

Grey prompts (`hints`) show only in the editor. Anything left empty isn't sent. A newsletter keeps its own copy of the design, so changing or deleting a template never changes one that's been written. Newsletters from before templates open as one block of words.

To add a kind of block: describe it in `design.mjs` (`BLOCKS`, `MAIN`, `AS_WORDS`), draw it in `email.mjs` (`DRAW`), and give it an icon in `icons.mjs`. The tests then check it reaches both the designed and the text-only email safely.

## How it behaves

- Nobody joins until they press a button in a confirmation email.
- It checks for something to send every five minutes, prompted by the blog manager's timer (Cloudflare's free plan allows only five timers per account). "Send now" counts down for two minutes first, so it can be cancelled (`HOLD` in `admin/public/letter.mjs`). The screen then sends it straight away. If the screen has been closed, the next check does.
- A newsletter never goes out twice, even if Resend's answer gets lost. A clear refusal turns it back into a draft and says why.
- Unsubscribes, dead addresses and junk complaints take people off the list automatically. Only they can put themselves back.
- Each brand has its own segment and topic at Resend, so leaving one brand's list doesn't touch another's.
- Confirmation emails count towards Resend's daily limit, which is shared by every brand on the account. `DAILY_CONFIRMATIONS` caps them.
- People who leave stay in the database as "left", so they aren't added again by mistake. If someone asks for that to go too, delete their row from `people` and their contact at Resend.

## Switching it on

1. At Resend, add the domain and its DNS records, then make a segment and a topic (default: opt-in, visibility: private) for this brand. Put their numbers in `wrangler.jsonc`.
2. Make a Turnstile widget for the site.
3. Deploy with `npx wrangler deploy -c newsletter/wrangler.jsonc` (it also has its own Workers Build, which does this on every change), then add the secrets listed in that file. `LINK_SECRET` is any long random text.
4. At Resend, add a webhook to `/resend` on this Worker for `contact.updated`, `contact.topics.updated`, `email.bounced` and `email.complained`. Its signing secret is `WEBHOOK_SECRET`.
5. Add `POSTAL_ADDRESS` to the blog manager's Worker. Its Workers Build must also watch `newsletter/*`, and it needs the `NEWSLETTER` service binding.
6. Put the Turnstile site key in `src/_data/site.json` as `newsletter.check`. The site's form uses the old Google Form until then.
7. Before inviting anyone, join with your own address, send a real newsletter to a list of one, and check that it arrives, that the email app shows its own unsubscribe option, and that unsubscribing takes you off the list.

## Checking it

`npm test` covers the rules. `node test/editor/newsletter-phone.mjs` runs the screens in a phone-sized browser. Both use a pretend Resend written from its documentation, so step 7 matters.
