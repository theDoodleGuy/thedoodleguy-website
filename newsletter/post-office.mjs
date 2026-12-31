// Everything that talks to Resend, which holds a copy of the list and does the actual sending.
import { newsletter } from './letter.mjs';
import { all, first, now, run } from './store.mjs';

const pause = 'Resend is busy';
export async function resend(env, method, path, body, headers = {}) {
  const r = await fetch(`https://api.resend.com/${path}`, { method, headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'User-Agent': 'newsletter', ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(r.status === 429 ? pause : `Resend ${r.status}: ${String(data.message || '').slice(0, 200)}`), { status: r.status });
  return data;
}
export const post = (env, mail, once) => resend(env, 'POST', 'emails', { from: env.FROM, reply_to: env.REPLY_TO || undefined, ...mail }, once ? { 'Idempotency-Key': once } : {});

// ---------- the list ----------
// Each brand on the Resend account has its own segment (who gets it) and topic (who has opted out), so leaving one
// brand's list never touches another's.
const at = email => `contacts/${encodeURIComponent(email)}`;
const missing = e => { if (e.status !== 404) throw e; return null; };
async function tell(env, person) {
  const { email, state, source } = person, segment = { id: env.SEGMENT_ID }, topic = on => [{ id: env.TOPIC_ID, subscription: on ? 'opt_in' : 'opt_out' }];
  const known = await resend(env, 'GET', at(email)).catch(missing);
  if (state === 'active') {
    if (!known) return void await resend(env, 'POST', 'contacts', { email, unsubscribed: false, segments: [segment], topics: topic(true) });
    if (known.unsubscribed) {
      // They've told Resend to stop everything. Only their own fresh yes on our form undoes that.
      if (source !== 'form') { await run(env, "UPDATE people SET state = 'left', why = 'unsubscribed', changed_at = ? WHERE email = ?", now(), email); return; }
      await resend(env, 'PATCH', at(email), { unsubscribed: false });
    }
    await resend(env, 'PATCH', `${at(email)}/topics`, topic(true));
    await resend(env, 'POST', `${at(email)}/segments/${env.SEGMENT_ID}`);
  } else if (known) {
    await resend(env, 'PATCH', `${at(email)}/topics`, topic(false));
    await resend(env, 'DELETE', `${at(email)}/segments/${env.SEGMENT_ID}`).catch(missing);
  }
}
// People who left go first. Cloudflare's free plan allows 50 outside requests a run, so a long list takes a few runs.
export async function sync(env, most = 10) {
  for (const p of await all(env, "SELECT * FROM people WHERE synced = 0 AND (state = 'left' OR tries < 5) ORDER BY state = 'active', tries, changed_at LIMIT ?", most)) {
    try { await tell(env, p); } catch (e) {
      if (e.message === pause) return;
      console.error('Resend wasn’t told about someone', e.message);
      await run(env, 'UPDATE people SET tries = tries + 1 WHERE email = ?', p.email); continue;
    }
    // If they joined or left in the meantime, this one waits for the next run.
    await run(env, 'UPDATE people SET synced = 1, tries = 0 WHERE email = ? AND changed_at = ? AND state = ?', p.email, p.changed_at, p.state);
  }
}

// ---------- sending ----------
// A newsletter must never go out twice. So it's made at Resend as a draft first, its number is kept here, and it's only
// ever sent by that number. If the answer to "send" gets lost, the next run asks Resend what happened instead of guessing.
const STALE = 4 * 60e3;
export async function sendDue(env, time = Date.now()) {
  await run(env, "UPDATE letters SET state = 'sending', rev = rev + 1, claimed_at = NULL WHERE state = 'scheduled' AND send_at <= ?", now(time));
  for (const { id } of await all(env, "SELECT id FROM letters WHERE state = 'sending' ORDER BY send_at LIMIT 3")) {
    if (!await run(env, "UPDATE letters SET claimed_at = ? WHERE id = ? AND state = 'sending' AND (claimed_at IS NULL OR claimed_at < ?)", now(time), id, now(time - STALE))) continue;
    const l = await first(env, 'SELECT * FROM letters WHERE id = ?', id);
    try { await send(env, l); } catch (e) {
      if (e.refused) { console.error('Newsletter refused', e.message); await back(env, id, `${words(e)} It’s a draft again.`); continue; }
      console.error('Newsletter not sent', l.subject, e.message); await run(env, 'UPDATE letters SET claimed_at = NULL, problem = ? WHERE id = ?', words(e), id); }
  }
}
// A clear "no" from Resend means nothing went out, so the newsletter can safely be changed and sent again.
const ask = (...a) => resend(...a).catch(e => { throw Object.assign(e, { refused: e.status >= 400 && e.status < 500 && ![408, 409, 429].includes(e.status) }); });
const words = e => (e.status === 422 || e.status === 400 ? 'Resend wouldn’t accept it.' : e.status === 403 || e.status === 401 ? 'Resend refused. The list may be bigger than the plan allows, or the key may have changed.' : e.status === 429 ? 'Resend was busy.' : e.own ? e.message : 'Resend couldn’t be reached.');
const own = m => Object.assign(new Error(m), { own: true });
const back = (env, id, problem) => run(env, "UPDATE letters SET state = 'draft', rev = rev + 1, send_at = NULL, broadcast = NULL, claimed_at = NULL, problem = ? WHERE id = ?", problem, id);

async function send(env, l) {
  let { broadcast } = l;
  if (!broadcast) {
    if (!env.SEGMENT_ID || !env.TOPIC_ID || !env.RESEND_API_KEY) return void await back(env, l.id, 'Sending isn’t set up yet.');
    const { left, waiting } = await first(env, "SELECT COALESCE(SUM(state = 'left' AND synced = 0), 0) AS left, COALESCE(SUM(state = 'active' AND synced = 0 AND tries < 5), 0) AS waiting FROM people");
    if (left || waiting) throw own(`Getting the list ready. ${left + waiting} still to go.`);
    const { n } = await first(env, "SELECT COUNT(*) AS n FROM people WHERE state = 'active' AND synced = 1");
    if (!n) return void await back(env, l.id, 'There’s nobody on the list yet, so it’s a draft again.');
    broadcast = (await ask(env, 'POST', 'broadcasts', { segment_id: env.SEGMENT_ID, topic_id: env.TOPIC_ID, from: env.FROM, reply_to: env.REPLY_TO || undefined, name: l.subject, subject: l.subject, ...newsletter(l, { site: env.SITE_URL, media: env.MEDIA_URL, address: env.POSTAL_ADDRESS }) })).id;
    if (!broadcast) throw new Error('no broadcast number');
    await run(env, 'UPDATE letters SET broadcast = ?, people = ? WHERE id = ?', broadcast, n, l.id);
  }
  const { status } = await resend(env, 'GET', `broadcasts/${broadcast}`);
  if (status === 'canceled') return void await back(env, l.id, 'It was cancelled at Resend, so it’s a draft again. Some people may have had it.');
  if (status === 'draft') await ask(env, 'POST', `broadcasts/${broadcast}/send`, {});
  await run(env, "UPDATE letters SET state = 'sent', sent_at = ?, problem = NULL, claimed_at = NULL WHERE id = ?", now(), l.id);
}
