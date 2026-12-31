// The public side of the newsletter: joining, confirming, news from Resend, and pictures for emails. It also does the
// sending, whenever the blog manager's five-minute timer prompts it. It can't see blog drafts, and it never shows anyone who is on the list.
import { Buffer } from 'node:buffer';
import { confirmation } from './letter.mjs';
import { post, sendDue, sync } from './post-office.mjs';
import { cleanEmail, first, join, leave, now, run, validEmail } from './store.mjs';

const enc = new TextEncoder();
const hmac = async (key, text) => Buffer.from(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(text)));
const same = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;
const WEEK = 7 * 86400e3, THANKS = 'Nearly there. Check your inbox for an email with a button to press. It can take a few minutes, and sometimes lands in junk.';

export default {
  async fetch(request, env) {
    const { pathname, host } = new URL(request.url), go = `${request.method} ${pathname}`;
    // The blog manager calls these: its timer every five minutes, its screen when a countdown ends, and a test email when asked for one. Only our own
    // Workers can use that name, so nobody outside can.
    if (host === 'newsletter.internal') {
      if (go === 'POST /test') { const mail = await request.json(); return post(env, mail).then(() => new Response('Sent'), e => { console.error('Test not sent', e.message); return new Response('Not sent', { status: 502 }); }); }
      await this.scheduled({ scheduledTime: Date.now() }, env); return new Response('Done');
    }
    const headers = { 'Access-Control-Allow-Origin': env.SITE_URL, Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };
    const say = (status, body) => Response.json(body, { status, headers });
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
      if (go === 'POST /resend') return await news(request, env);
      if (request.method === 'GET' && pathname.startsWith('/images/')) return await picture(env, pathname.slice(8));
      if (go !== 'POST /join' && go !== 'POST /confirm') return say(404, { error: 'Not found' });
      if (Number(request.headers.get('Content-Length') || 0) > 10_000) return say(413, { error: 'That’s too long.' });
      if (env.FORM_LIMIT && !(await env.FORM_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || '?' })).success) return say(429, { error: 'That was a lot of tries at once. Wait a minute, then have another go.' });
      const f = await request.json().catch(() => null) || {};
      return say(...await (go === 'POST /join' ? ask : confirm)(env, f, request));
    } catch (e) { console.error(pathname, e.message); return say(502, { error: 'That didn’t work. Try again in a few minutes.' }); }
  },
  async scheduled(event, env) {
    await run(env, 'DELETE FROM asks WHERE at < ?', now(event.scheduledTime - 86400e3));
    if (!env.RESEND_API_KEY || !env.SEGMENT_ID || !env.TOPIC_ID) return;
    await sync(env); await sendDue(env, event.scheduledTime);
  }
};

// ---------- joining ----------
async function ask(env, f, request) {
  if (f.website) return [200, { message: THANKS }]; // people never see that box, so only a robot fills it in
  const email = cleanEmail(f.email);
  if (!validEmail(email)) return [400, { error: 'That email address doesn’t look right. Check it and try again.' }];
  if (!env.TURNSTILE_SECRET || !env.LINK_SECRET || !env.RESEND_API_KEY) return [503, { error: 'Sign-ups aren’t switched on yet.' }];
  const check = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: String(f.check || ''), remoteip: request.headers.get('cf-connecting-ip') || undefined }) })).json();
  if (!check.success) return [400, { error: 'I couldn’t check that you’re a person. Reload the page and try again.' }];
  // The same answer whether or not they're on the list already, so the form can't be used to find out.
  if (await first(env, "SELECT 1 AS yes FROM people WHERE email = ? AND state = 'active'", email)) return [200, { message: THANKS }];
  const who = (await hmac(enc.encode(env.LINK_SECRET), `ask:${email}`)).toString('base64url'), since = now(Date.now() - 86400e3);
  const { mine, total } = await first(env, 'SELECT COALESCE(SUM(who = ?), 0) AS mine, COUNT(*) AS total FROM asks WHERE at > ?', who, since);
  if (mine >= 3) return [200, { message: THANKS }];
  if (total >= Number(env.DAILY_CONFIRMATIONS || 50)) { console.error('Daily limit of confirmation emails reached'); return [429, { error: 'Lots of people are joining today. Try again tomorrow.' }]; }
  await run(env, 'INSERT INTO asks (who, at) VALUES (?, ?)', who, now());
  const pass = Buffer.from(JSON.stringify({ e: email, x: Date.now() + WEEK })).toString('base64url'), mark = (await hmac(enc.encode(env.LINK_SECRET), `join:${pass}`)).toString('base64url');
  await post(env, { to: email, ...confirmation(`${env.SITE_URL}/newsletter/#${pass}.${mark}`, env.SITE_URL) });
  return [200, { message: THANKS }];
}
// Opening the link isn't enough, because some email apps open every link to check it. The page has a button to press.
async function confirm(env, f) {
  const [pass, mark] = String(f.token || '').split('.');
  if (!env.LINK_SECRET || !pass || !mark || !same(Buffer.from(mark, 'base64url'), await hmac(enc.encode(env.LINK_SECRET), `join:${pass}`))) return [400, { error: 'That link isn’t complete. Open it again from the email.' }];
  const { e, x } = JSON.parse(Buffer.from(pass, 'base64url').toString());
  if (x < Date.now()) return [410, { error: 'That link has run out. Join again and I’ll send a new one.' }];
  // An old link can't undo leaving: it only counts if it was made after they left.
  const was = await first(env, 'SELECT state, changed_at FROM people WHERE email = ?', e);
  if (was?.state === 'left' && Date.parse(was.changed_at) > x - WEEK) return [410, { error: 'That link has been used. Join again and I’ll send a new one.' }];
  await join(env, e, 'form');
  return [200, { message: 'You’re on the list.' }];
}

// ---------- news from Resend: people leaving, dead addresses and complaints ----------
async function news(request, env) {
  const text = await request.text(), id = request.headers.get('svix-id'), t = request.headers.get('svix-timestamp'), signs = (request.headers.get('svix-signature') || '').split(' ');
  const secret = Buffer.from((env.WEBHOOK_SECRET || '').replace(/^whsec_/, ''), 'base64');
  if (!secret.length || !id || !(Math.abs(Date.now() / 1000 - Number(t)) < 300)) return new Response('Refused', { status: 401 });
  const real = await hmac(secret, `${id}.${t}.${text}`);
  if (!signs.some(s => s.startsWith('v1,') && same(Buffer.from(s.slice(3), 'base64'), real))) return new Response('Refused', { status: 401 });
  const { type, created_at, data = {} } = JSON.parse(text), at = Date.parse(created_at) ? now(Date.parse(created_at)) : now(), who = [data.to, data.email].flat().filter(Boolean).map(cleanEmail);
  const ours = String(data.from || '').toLowerCase().includes(`@${/@([^>]+)/.exec(env.FROM || '')?.[1]?.toLowerCase()}`);
  const why = type === 'contact.updated' && data.unsubscribed === true ? 'unsubscribed'
    : type === 'contact.topics.updated' && (data.topics || []).some(x => x.id === env.TOPIC_ID && x.subscription === 'opt_out') ? 'unsubscribed'
      : type === 'email.bounced' && data.bounce?.type === 'Permanent' ? 'bounced' : type === 'email.complained' && ours ? 'complained' : null;
  if (why) for (const e of who) await leave(env, e, why, at);
  return new Response('Thanks');
}

// ---------- pictures ----------
async function picture(env, name) {
  if (!/^[\w-]+\.(jpe?g|png|webp|gif)$/i.test(name)) return new Response('Not found', { status: 404 });
  const row = await first(env, 'SELECT data FROM pictures WHERE name = ?', name);
  if (!row) return Response.redirect(`${env.SITE_URL}/images/${name}`, 302);
  return new Response(Buffer.from(row.data, 'base64'), { headers: { 'Content-Type': name.endsWith('.webp') ? 'image/webp' : 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
}
