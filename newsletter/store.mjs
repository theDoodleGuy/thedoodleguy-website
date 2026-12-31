// The newsletter's private database: who is on the list, the newsletters themselves, and their pictures.
let ready = new WeakMap();
export async function db(env) {
  const D = env.NEWS;
  if (!ready.has(D)) ready.set(D, D.batch([
    // state: active, or left. `why` is how they left. synced is 0 until Resend has been told. changed_at settles which news is newer.
    'CREATE TABLE IF NOT EXISTS people (email TEXT PRIMARY KEY, state TEXT NOT NULL, why TEXT, source TEXT NOT NULL, agreed_at TEXT NOT NULL, changed_at TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0)',
    'CREATE INDEX IF NOT EXISTS people_unsynced ON people (synced, state)',
    // state: draft, scheduled, sending, sent. `problem` is why the last try to send didn't work.
    'CREATE TABLE IF NOT EXISTS letters (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL, send_at TEXT, saved_at TEXT NOT NULL, subject TEXT NOT NULL, preview TEXT NOT NULL, body TEXT NOT NULL, broadcast TEXT, claimed_at TEXT, sent_at TEXT, people INTEGER, problem TEXT)',
    // The owner's own templates. The ready-made ones are in admin/public/templates.mjs. `body` is the design's words, as for letters.
    'CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, saved_at TEXT NOT NULL, name TEXT NOT NULL, design TEXT NOT NULL, body TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS pictures (name TEXT PRIMARY KEY, data TEXT NOT NULL)',
    // Confirmation emails sent in the last day, so nobody can use the form to pester people. Addresses are scrambled.
    'CREATE TABLE IF NOT EXISTS asks (who TEXT NOT NULL, at TEXT NOT NULL)'
  ].map(q => D.prepare(q)))
    // Newsletters from before there were designs have none, and show as plain words.
    .then(() => D.prepare('ALTER TABLE letters ADD COLUMN design TEXT').bind().run()).catch(e => { if (!/duplicate column/i.test(e.message)) throw e; }).catch(e => { ready.delete(D); throw e; }));
  await ready.get(D);
  return D;
}
export const now = (t = Date.now()) => new Date(t).toISOString().replace(/\.\d+/, '');
export const all = async (env, sql, ...v) => (await (await db(env)).prepare(sql).bind(...v).all()).results;
export const first = async (env, sql, ...v) => (await db(env)).prepare(sql).bind(...v).first();
export const run = async (env, sql, ...v) => (await (await db(env)).prepare(sql).bind(...v).run()).meta.changes;

export const cleanEmail = s => String(s ?? '').trim().toLowerCase();
export const validEmail = s => s.length <= 254 && /^[a-z0-9][a-z0-9._%+'-]*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(s) && !/\.\.|\.@/.test(s);
// The person said yes themselves, so this also brings back someone who left before.
export const join = (env, email, source) => run(env, `INSERT INTO people (email, state, source, agreed_at, changed_at) VALUES (?1, 'active', ?2, ?3, ?3)
  ON CONFLICT (email) DO UPDATE SET state = 'active', why = NULL, source = ?2, agreed_at = ?3, changed_at = ?3, synced = 0, tries = 0 WHERE state <> 'active'`, email, source, now());
export const leave = (env, email, why, at = now()) => run(env, "UPDATE people SET state = 'left', why = ?, changed_at = ?, synced = 0, tries = 0 WHERE email = ? AND state = 'active' AND changed_at <= ?", why, at, email, at);
