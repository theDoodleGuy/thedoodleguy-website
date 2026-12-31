// The private blog manager. Cloudflare Access signs the person in before this code runs, and access.mjs checks it.
// Published posts are files in this repository. Drafts and scheduled posts are kept in a private database until they
// go live, because anyone can read this repository. The screen itself is in public/.
import { Buffer } from 'node:buffer';
import { signedIn } from './access.mjs';
import { only, problems, slugOf, isSlug, writePost, readTime } from './public/post.mjs';
import { escapeHtml, picturesIn, toHtml } from './public/markdown.mjs';
import { badTime, day, stamp } from './public/schedule.mjs';
import { desk, letterPreview } from '../newsletter/desk.mjs';
import { first as fromNews } from '../newsletter/store.mjs';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };
const policy = env => ({ ...SAFE, 'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: https:; connect-src 'self' ${env.SITE_URL}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'` });
class Problem extends Error { constructor(message, status) { super(message); this.status = status; } }
const CHANGED = 'This was changed somewhere else since you opened it. Reload the page, then make your change again.';
const PICTURE = /^[a-z0-9-]{1,80}\.(webp|jpg)$/, SHA = /^[0-9a-f]{40}$/;

export default {
  async fetch(request, env) {
    const me = await signedIn(request, env);
    if (!me) return new Response('This screen opens only after signing in through Cloudflare.', { status: 403 });
    const url = new URL(request.url);
    try {
      if (url.pathname === '/preview') return await preview(env, url.searchParams.get('id') || '');
      if (url.pathname === '/letter') return await showLetter(env, url.searchParams.get('id') || '');
      if (!url.pathname.startsWith('/api/')) {
        const r = await env.ASSETS.fetch(request), out = new Response(r.body, r);
        for (const [k, v] of Object.entries(policy(env))) out.headers.set(k, v);
        return out;
      }
      // Another website can't add this header, so it can't save anything through a signed-in browser.
      if (request.method !== 'GET' && request.headers.get('X-Blog-Editor') !== '1') return json({ error: 'Refused' }, 403);
      return await route(request, env, url, me);
    } catch (e) {
      console.error(url.pathname, e.message);
      return json({ error: e instanceof Problem || e.tell ? e.message : 'Something went wrong, and it may not have saved. Try again in a minute.' }, e.status || 502);
    }
  },
  // Cloudflare runs this every five minutes. Nobody can reach it from outside.
  // Posts and newsletters don't depend on each other: trouble with one never stops the other.
  async scheduled(event, env) {
    const jobs = await Promise.allSettled([publishDue(env, stamp(event.scheduledTime)), env.NEWSLETTER?.fetch('https://newsletter.internal/').then(r => { if (!r.ok) throw new Error(`Newsletter timer ${r.status}`); })]);
    for (const j of jobs) if (j.status === 'rejected') console.error('Timer', j.reason?.message);
    if (jobs[0].status === 'rejected') throw jobs[0].reason;
  }
};

async function route(request, env, { pathname, searchParams }, me) {
  const go = `${request.method} ${pathname}`;
  if (go === 'GET /api/posts') return posts(env);
  if (go === 'GET /api/image') return image(env, searchParams.get('name') || '');
  if (go === 'POST /api/picture') return picture(request, env, searchParams.get('name') || '');
  if (go === 'POST /api/save') return json(await save(env, await request.json()));
  if (go === 'POST /api/delete') return json(await remove(env, await request.json()));
  if (/^\/api\/(letter|template|people)/.test(pathname)) {
    const takePicture = async name => (await (await db(env)).prepare('SELECT data FROM pictures WHERE name = ?').bind(name).first())?.data;
    const out = await desk(env, { method: request.method, pathname, searchParams, me, takePicture, body: request.method === 'GET' ? null : await request.json() });
    if (out) return json(out);
  }
  return json({ error: 'Not found' }, 404);
}

// ---------- drafts: the private database ----------
let ready;
async function db(env) {
  await (ready ||= env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, publish_at TEXT, saved_at TEXT NOT NULL, post TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS pictures (name TEXT PRIMARY KEY, data TEXT NOT NULL)')
  ]).catch(e => { ready = null; throw e; }));
  return env.DB;
}
const draftOf = row => ({ ...only(JSON.parse(row.post)), id: row.id, rev: row.rev, publish_at: row.publish_at, saved_at: row.saved_at });
async function one(env, id) { const row = await (await db(env)).prepare('SELECT * FROM drafts WHERE id = ?').bind(id).first(); return row && draftOf(row); }
async function run(env, sql, ...values) { return (await (await db(env)).prepare(sql).bind(...values).run()).meta.changes; }
const newDraft = async (env, post, at) => { const id = crypto.randomUUID(); await run(env, 'INSERT INTO drafts (id, rev, publish_at, saved_at, post) VALUES (?, 1, ?, ?, ?)', id, at, stamp(Date.now()), JSON.stringify(post)); return { id }; };
// Pictures wait here until their post is published. Any that no draft uses are cleared away.
const names = body => [...new Set(picturesIn(body).map(i => /^\/images\/(.+)$/.exec(i.src)?.[1]).filter(n => PICTURE.test(n || '')))];
async function clearPictures(env, body) { for (const n of names(body)) await run(env, 'DELETE FROM pictures WHERE name = ? AND NOT EXISTS (SELECT 1 FROM drafts WHERE instr(post, ?) > 0)', n, `/images/${n}`); }

async function picture(request, env, name) {
  const size = Number(request.headers.get('Content-Length') || Infinity);
  if (!PICTURE.test(name)) throw new Problem('That picture couldn’t be added.', 400);
  if (size > 1_400_000) throw new Problem('That picture is too big. Try a smaller one.', 413);
  const data = Buffer.from(await request.arrayBuffer());
  if (!(name.endsWith('.webp') ? data.toString('latin1', 0, 4) === 'RIFF' : data[0] === 0xff && data[1] === 0xd8)) throw new Problem('That file isn’t a picture.', 400);
  await run(env, 'INSERT OR IGNORE INTO pictures (name, data) VALUES (?, ?)', name, data.toString('base64'));
  return json({ ok: true });
}
async function image(env, name) {
  if (!/^[\w-]+\.(webp|jpe?g|png|gif)$/i.test(name)) return json({ error: 'Not found' }, 404);
  const type = { webp: 'image/webp', png: 'image/png', gif: 'image/gif' }[name.split('.').pop().toLowerCase()] || 'image/jpeg', headers = { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', ...SAFE };
  const row = await (await db(env)).prepare('SELECT data FROM pictures WHERE name = ?').bind(name).first() || await fromNews(env, 'SELECT data FROM pictures WHERE name = ?', name);
  if (row) return new Response(Buffer.from(row.data, 'base64'), { headers });
  const r = await github(env, 'GET', `repos/${env.GITHUB_REPO}/contents/src/images/${name}?ref=${encodeURIComponent(branch(env))}`, undefined, { Accept: 'application/vnd.github.raw+json' });
  return r.ok ? new Response(r.body, { headers }) : json({ error: 'Not found' }, 404);
}

// ---------- published posts: GitHub ----------
async function github(env, method, path, body, headers = {}) {
  if (!env.GITHUB_TOKEN) throw new Problem('The blog manager isn’t connected to GitHub yet.', 503);
  const r = await fetch(`https://api.github.com/${path}`, { method, body, headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'blog-editor', ...headers } });
  if (r.status === 401 || r.status === 403) throw new Problem('GitHub refused the blog manager’s key. It may have expired.', 502);
  return r;
}
async function rest(env, method, path, body) {
  const r = await github(env, method, `repos/${env.GITHUB_REPO}/${path}`, JSON.stringify(body)), data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status} on ${path}: ${data.message}`), { github: r.status });
  return data;
}
const branch = env => env.GITHUB_BRANCH || 'main';
async function graph(env, fields, variables = {}, types = '') {
  const [owner, name] = env.GITHUB_REPO.split('/');
  const r = await github(env, 'POST', 'graphql', JSON.stringify({ query: `query($owner:String!,$name:String!,$ref:String!${types}){repository(owner:$owner,name:$name){ref(qualifiedName:$ref){target{oid ... on Commit{committedDate tree{oid}}}} ${fields}}}`, variables: { owner, name, ref: `refs/heads/${branch(env)}`, ...variables } }));
  const repo = (await r.json().catch(() => ({}))).data?.repository;
  if (!r.ok || !repo?.ref) throw new Error(`GitHub ${r.status}: no answer about the repository`);
  return repo;
}
async function posts(env) {
  const [repo, drafts] = await Promise.all([
    graph(env, 'posts:object(expression:$posts){... on Tree{entries{name oid object{... on Blob{text}}}}}', { posts: `${branch(env)}:src/posts` }, ',$posts:String!'),
    db(env).then(d => d.prepare('SELECT * FROM drafts').all())
  ]);
  const files = (repo.posts?.entries || []).filter(e => e.name.endsWith('.md') && typeof e.object?.text === 'string').map(e => ({ name: e.name, oid: e.oid, text: e.object.text }));
  return json({ site: env.SITE_URL, savedAt: repo.ref.target.committedDate, files, drafts: drafts.results.map(draftOf) });
}
// Changes one post's file, and adds its pictures, in a single commit. `base` is the version it was made from; nothing
// for a new post. `text` makes the new file from the old one, or is null to take the file away.
// This history is public, so it never says who was signed in.
async function commit(env, { slug, base, text, message, pictures = [] }) {
  if (!isSlug(slug)) throw new Problem('That web address can’t be used.', 400);
  const path = `src/posts/${slug}.md`, blobs = [];
  for (const { name, data } of pictures) blobs.push({ path: `src/images/${name}`, mode: '100644', type: 'blob', sha: (await rest(env, 'POST', 'git/blobs', { encoding: 'base64', content: data })).sha });
  for (let attempt = 1; ; attempt++) {
    const repo = await graph(env, 'file:object(expression:$file){oid ... on Blob{text}}', { file: `${branch(env)}:${path}` }, ',$file:String!'), old = repo.file, next = text && text(old?.text);
    if (!base && old && old.text === next) return; // an earlier try got this far
    if (!base && old) throw new Problem('Another post already uses that web address. Change it under “Google and web address”.', 409);
    if (base && old?.oid !== base) throw new Problem(CHANGED, 409);
    const head = repo.ref.target;
    const tree = await rest(env, 'POST', 'git/trees', { base_tree: head.tree.oid, tree: [{ path, mode: '100644', type: 'blob', ...(next ? { content: next } : { sha: null }) }, ...blobs] });
    const made = await rest(env, 'POST', 'git/commits', { message: `${message.replace(/\s+/g, ' ').slice(0, 140)}\n\nSaved from the blog manager`, tree: tree.sha, parents: [head.oid] });
    try { await rest(env, 'PATCH', `git/refs/heads/${branch(env)}`, { sha: made.sha, force: false }); return; } catch (e) {
      if (e.github !== 422 || attempt === 3) throw e; // someone else saved in the same moment, so look again
    }
  }
}
const waiting = async (env, body) => { const out = []; for (const name of names(body)) { const row = await (await db(env)).prepare('SELECT data FROM pictures WHERE name = ?').bind(name).first(); if (row) out.push({ name, data: row.data }); } return out; };

// ---------- saving ----------
// `how` is draft, scheduled or live. `from` is what was open: a draft { id, rev }, a published post { slug, oid }, or nothing.
async function save(env, { how, from, post, publish_at }) {
  const isDraft = typeof from?.id === 'string', isLive = isSlug(from?.slug || '') && SHA.test(from?.oid || '');
  if (!['draft', 'scheduled', 'live'].includes(how) || (from && !isDraft && !isLive) || (isLive && how === 'scheduled')) throw new Problem('Nothing was saved, because the screen sent something unexpected.', 400);
  const p = only(post), at = how === 'scheduled' ? publish_at : null;
  const wrong = [...(at === null ? [] : badTime(at)), ...problems(p, how !== 'draft')];
  if (wrong.length) throw new Problem(wrong.join(' '), 400);

  if (how === 'live') {
    if (isLive) {
      p.slug = from.slug;
      await commit(env, { slug: from.slug, base: from.oid, text: old => writePost(p, old), message: `Update post: ${p.title}`, pictures: await waiting(env, p.body) });
      await clearPictures(env, p.body);
      return { slug: from.slug };
    }
    p.date ||= stamp(Date.now());
    return publish(env, p, from);
  }
  if (isLive) { // taken off the blog: the draft is made first, so the words are always somewhere
    p.slug = from.slug;
    const made = await newDraft(env, p, null);
    try { await commit(env, { slug: from.slug, base: from.oid, text: null, message: `Take down post: ${p.title}` }); } catch (e) { await run(env, 'DELETE FROM drafts WHERE id = ?', made.id); throw e; }
    return made;
  }
  if (!isDraft) return newDraft(env, p, at);
  const before = await one(env, from.id);
  if (!await run(env, 'UPDATE drafts SET rev = rev + 1, publish_at = ?, saved_at = ?, post = ? WHERE id = ? AND rev = ?', at, stamp(Date.now()), JSON.stringify(p), from.id, from.rev)) throw new Problem(CHANGED, 409);
  await clearPictures(env, before.body);
  return { id: from.id };
}
// Puts a draft on the blog. It's claimed first, so nobody can change it halfway through.
async function publish(env, p, draft) {
  if (draft && !await run(env, 'UPDATE drafts SET rev = rev + 1 WHERE id = ? AND rev = ?', draft.id, draft.rev)) throw new Problem(CHANGED, 409);
  const slug = slugOf(p);
  try { await commit(env, { slug, text: () => writePost(p), message: `Publish post: ${p.title}`, pictures: await waiting(env, p.body) }); } catch (e) {
    if (draft) await run(env, 'UPDATE drafts SET rev = rev - 1 WHERE id = ? AND rev = ?', draft.id, draft.rev + 1);
    throw e;
  }
  if (draft) await run(env, 'DELETE FROM drafts WHERE id = ?', draft.id);
  await clearPictures(env, p.body);
  return { slug };
}
async function remove(env, { id, rev }) {
  const p = await one(env, String(id));
  if (!p || !await run(env, 'DELETE FROM drafts WHERE id = ? AND rev = ?', p.id, Number(rev))) throw new Problem(CHANGED, 409);
  await clearPictures(env, p.body);
  return { ok: true };
}
// If anything goes wrong with one, it stays scheduled and is tried again five minutes later.
async function publishDue(env, now) {
  const { results } = await (await db(env)).prepare('SELECT * FROM drafts WHERE publish_at <= ? ORDER BY publish_at').bind(now).all();
  for (const row of results) {
    const { id, rev, publish_at, saved_at, ...p } = draftOf(row);
    try { await publish(env, { ...p, date: publish_at }, { id, rev }); console.log('Put live on schedule:', p.title); } catch (e) { console.error('Not put live', p.title, e.message); }
  }
}

// ---------- preview ----------
// Looks like the post's page on the site, using the site's own styles. Only a signed-in person can open it.
async function preview(env, id) {
  const p = await one(env, id);
  if (!p) return new Response('That draft isn’t here any more. It may have been published or deleted.', { status: 404 });
  const tag = p.pillar.replace(/ /g, '').toLowerCase(), body = toHtml(p.body).replace(/src="\/images\/([\w.-]+)"/g, 'src="/api/image?name=$1"').replace(/href="\//g, `href="${env.SITE_URL}/`);
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview: ${escapeHtml(p.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Archivo+Black&amp;family=Caveat:wght@500;700&amp;family=Karla:ital,wght@0,400;0,700;1,400&amp;family=Space+Mono&amp;display=swap" rel="stylesheet"><link rel="stylesheet" href="${env.SITE_URL}/css/style.css"></head>
<body><main><article class="article"><p class="hand back">Preview. Only you can see this.</p><div class="post-meta mono">${p.pillar ? `<span class="tag tag-${escapeHtml(tag)}">${escapeHtml(p.pillar)}</span>` : ''}<span>${day(p.publish_at || p.date || Date.now())} · ${escapeHtml(p.readTime || readTime(p.body))} read</span></div>
<h1 class="display">${escapeHtml(p.title)}</h1><div class="article-body">${body}</div><div class="article-end"><p class="hand signoff">~ theDoodleGuy ✏️</p></div></article></main></body></html>`,
  { headers: { ...SAFE, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': `default-src 'none'; style-src ${env.SITE_URL} https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } });
}
async function showLetter(env, id) {
  const html = await letterPreview(env, id);
  return new Response(html || 'That newsletter isn’t here any more.', { status: html ? 200 : 404, headers: { ...SAFE, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } });
}
