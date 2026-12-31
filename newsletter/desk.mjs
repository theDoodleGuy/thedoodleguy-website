// The private side: what the newsletter screens ask for. The blog manager's Worker checks the sign-in before calling this.
import { HOLD, letterProblems, onlyLetter, onlyTemplate, templateProblems } from '../admin/public/letter.mjs';
import { picturesIn } from '../admin/public/markdown.mjs';
import { badTime } from '../admin/public/schedule.mjs';
import { newsletter } from './letter.mjs';
import { all, cleanEmail, first, now, run, validEmail } from './store.mjs';

const CHANGED = 'This was changed or sent since you opened it. Reload the page to see how it is now.';
const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status, tell: true }); };
const DAY = 86400e3, count = env => first(env, "SELECT COALESCE(SUM(state = 'active'), 0) AS active, COALESCE(SUM(state = 'left'), 0) AS gone, COALESCE(SUM(state = 'active' AND agreed_at > ?), 0) AS recent, COALESCE(SUM(state = 'active' AND synced = 0), 0) AS waiting FROM people", now(Date.now() - 30 * DAY));
// Pictures nothing uses any more are cleared away.
const clearPictures = async (env, body) => { for (const n of imageNames(body)) await run(env, 'DELETE FROM pictures WHERE name = ?1 AND NOT EXISTS (SELECT 1 FROM letters WHERE instr(body, ?2) > 0) AND NOT EXISTS (SELECT 1 FROM templates WHERE instr(body, ?2) > 0)', n, `/images/${n}`); };
// Until sending starts, it can still be stopped.
const STOPPABLE = "(state = 'scheduled' OR (state = 'sending' AND broadcast IS NULL AND claimed_at IS NULL))";
const imageNames = body => picturesIn(body).map(i => /^\/images\/([\w.-]+)$/.exec(i.src)?.[1]).filter(Boolean);

export async function desk(env, { method, pathname, searchParams, body, me, takePicture }) {
  const go = `${method} ${pathname}`;
  if (go === 'GET /api/letters') return { letters: await all(env, 'SELECT * FROM letters'), templates: await all(env, 'SELECT * FROM templates ORDER BY saved_at DESC'), address: env.POSTAL_ADDRESS || '', people: await count(env), me, time: Date.now(), ready: { sending: !!(env.NEWSLETTER && env.FROM), address: !!env.POSTAL_ADDRESS }, from: env.FROM || '' };
  if (go === 'POST /api/letter/save') return saveLetter(env, body, takePicture);
  if (go === 'POST /api/letter/delete') {
    const l = await first(env, 'SELECT body FROM letters WHERE id = ?', String(body.id));
    if (!await run(env, "DELETE FROM letters WHERE id = ? AND rev = ? AND state IN ('draft', 'scheduled')", String(body.id), Number(body.rev))) refuse(CHANGED, 409);
    await clearPictures(env, l.body);
    return { ok: true };
  }
  if (go === 'POST /api/template/save') return saveTemplate(env, body, takePicture);
  if (go === 'POST /api/template/delete') {
    const t = await first(env, 'SELECT body FROM templates WHERE id = ?', String(body.id));
    if (!await run(env, 'DELETE FROM templates WHERE id = ? AND rev = ?', String(body.id), Number(body.rev))) refuse(CHANGED, 409);
    await clearPictures(env, t.body);
    return { ok: true };
  }
  if (go === 'POST /api/letter/cancel') {
    if (!await run(env, `UPDATE letters SET rev = rev + 1, state = 'draft', send_at = NULL, problem = NULL WHERE id = ? AND ${STOPPABLE}`, String(body.id))) refuse('It’s too late to cancel. This one is already going out.', 409);
    return { ok: true };
  }
  // The screen calls this when its countdown ends, so nobody waits for the timer. If the screen is closed, the timer sends it.
  if (go === 'POST /api/letter/go') {
    const find = () => first(env, 'SELECT * FROM letters WHERE id = ?', String(body.id)), l = await find();
    if (l && env.NEWSLETTER && (l.state === 'sending' || (l.state === 'scheduled' && l.send_at <= now()))) await env.NEWSLETTER.fetch('https://newsletter.internal/').catch(e => console.error('Not prompted', e.message));
    return { letter: await find(), time: Date.now() };
  }
  if (go === 'POST /api/letter/test') {
    if (!env.NEWSLETTER || !env.FROM) refuse('Sending isn’t set up yet.', 503);
    const l = onlyLetter(body.letter), wrong = letterProblems(l, false); if (wrong.length) refuse(wrong.join(' '));
    await keepPictures(env, l.body, takePicture);
    const sent = await env.NEWSLETTER.fetch('https://newsletter.internal/test', { method: 'POST', body: JSON.stringify({ to: me, subject: `[Test] ${l.subject}`, ...newsletter(l, { site: env.SITE_URL, media: env.MEDIA_URL, address: env.POSTAL_ADDRESS, unsubscribe: null }) }) });
    if (!sent.ok) refuse('The test didn’t go. Try again in a few minutes.', 502);
    return { to: me };
  }
  if (go === 'GET /api/people') {
    const q = `%${cleanEmail(searchParams.get('q')).replace(/[%_\\]/g, '\\$&')}%`;
    return { counts: await count(env), people: await all(env, "SELECT email, state, why, source, agreed_at, changed_at FROM people WHERE email LIKE ? ESCAPE '\\' ORDER BY changed_at DESC, email LIMIT 100", q) };
  }
  if (go === 'POST /api/people/add') return addPeople(env, body);
  if (go === 'POST /api/people/remove') {
    if (!await run(env, "UPDATE people SET state = 'left', why = 'removed', changed_at = ?, synced = 0, tries = 0 WHERE email = ? AND state = 'active'", now(), cleanEmail(body.email))) refuse('They’re not on the list any more.', 409);
    return { ok: true };
  }
  if (go === 'GET /api/people/export') return { csv: [['email', 'status', 'how they joined', 'agreed', 'last change'], ...(await all(env, 'SELECT * FROM people ORDER BY agreed_at')).map(p => [p.email, p.state === 'active' ? 'on the list' : p.why, p.source, p.agreed_at, p.changed_at])].map(r => r.map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n') };
  return null;
}

async function keepPictures(env, md, takePicture) {
  for (const name of imageNames(md)) { const data = await takePicture(name); if (data) await run(env, 'INSERT OR IGNORE INTO pictures (name, data) VALUES (?, ?)', name, data); }
}
// Newsletters keep their own copy of a design, so changing a template never changes one that's written or sent.
async function saveTemplate(env, { from, template }, takePicture) {
  const t = onlyTemplate(template), wrong = templateProblems(t), design = JSON.stringify(t.design); if (wrong.length) refuse(wrong.join(' '));
  await keepPictures(env, t.body, takePicture);
  if (!from) { const id = crypto.randomUUID(); await run(env, 'INSERT INTO templates (id, rev, saved_at, name, design, body) VALUES (?, 1, ?, ?, ?, ?)', id, now(), t.name, design, t.body); return { id }; }
  if (!await run(env, 'UPDATE templates SET rev = rev + 1, saved_at = ?, name = ?, design = ?, body = ? WHERE id = ? AND rev = ?', now(), t.name, design, t.body, String(from.id), Number(from.rev))) refuse(CHANGED, 409);
  return { id: from.id };
}
// `how` is draft, scheduled or now. "Now" means once the time to cancel is up.
async function saveLetter(env, { how, from, letter, send_at }, takePicture) {
  if (!['draft', 'scheduled', 'now'].includes(how)) refuse('Nothing was saved, because the screen sent something unexpected.');
  const l = onlyLetter(letter), at = how === 'scheduled' ? send_at : how === 'now' ? now(Date.now() + HOLD) : null;
  const wrong = [...(how === 'scheduled' ? badTime(at).map(w => w.replace('goes live', 'goes out')) : []), ...letterProblems(l, how !== 'draft')];
  if (wrong.length) refuse(wrong.join(' '));
  if (how !== 'draft' && !(env.NEWSLETTER && env.FROM)) refuse('Sending isn’t set up yet, so save it as a draft for now.', 503);
  await keepPictures(env, l.body, takePicture);
  if (how !== 'draft') for (const n of imageNames(l.body)) if (!await first(env, 'SELECT 1 AS yes FROM pictures WHERE name = ?', n)) refuse('One of the pictures didn’t arrive. Remove it, then add it again.');
  const state = how === 'draft' ? 'draft' : 'scheduled';
  if (!from) { const id = crypto.randomUUID(); await run(env, 'INSERT INTO letters (id, rev, state, send_at, saved_at, subject, preview, body, design) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)', id, state, at, now(), l.subject, l.preview, l.body, JSON.stringify(l.design)); return { id }; }
  if (!await run(env, "UPDATE letters SET rev = rev + 1, state = ?, send_at = ?, saved_at = ?, subject = ?, preview = ?, body = ?, design = ?, problem = NULL WHERE id = ? AND rev = ? AND (state IN ('draft', 'scheduled') OR (state = 'sending' AND broadcast IS NULL AND claimed_at IS NULL))", state, at, now(), l.subject, l.preview, l.body, JSON.stringify(l.design), String(from.id), Number(from.rev))) refuse(CHANGED, 409);
  return { id: from.id };
}
// For people who said yes somewhere else. Anyone who has left stays off: only they can bring themselves back.
async function addPeople(env, { text, agreed }) {
  if (agreed !== true) refuse('Tick the box to say these people agreed to get it.');
  const found = [...new Set(String(text || '').slice(0, 500_000).split(/[\s,;"<>()]+/).map(cleanEmail).filter(x => x.includes('@')))], good = found.filter(validEmail);
  if (!good.length) refuse('There are no email addresses in there.');
  if (good.length > 1000) refuse('Add up to 1,000 people at a time.');
  let added = 0, left = 0;
  for (let i = 0; i < good.length; i += 30) {
    const some = good.slice(i, i + 30), marks = some.map(() => '?').join();
    left += (await first(env, `SELECT COUNT(*) AS n FROM people WHERE state = 'left' AND email IN (${marks})`, ...some)).n;
    const t = now(); added += await run(env, `INSERT OR IGNORE INTO people (email, state, source, agreed_at, changed_at) VALUES ${some.map(() => "(?, 'active', 'added', ?, ?)").join()}`, ...some.flatMap(e => [e, t, t]));
  }
  return { added, left, already: good.length - added - left, odd: found.length - good.length };
}

export const letterPreview = async (env, id) => {
  const l = await first(env, 'SELECT * FROM letters WHERE id = ?', id);
  return l && newsletter(l, { site: env.SITE_URL, media: '/letter-image', address: env.POSTAL_ADDRESS, unsubscribe: null }).html.replaceAll('/letter-image/images/', '/api/image?name=');
};
