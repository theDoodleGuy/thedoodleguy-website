// Runs the real blog manager against a throwaway git copy of this repository and a throwaway database, so tests can
// write and publish without any account. Never deployed.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pass, accessKeys, ACCESS } from './sign-in.mjs';
import worker from '../../admin/worker.mjs';
import news from '../../newsletter/worker.mjs';
import { pretendResend } from './resend.mjs';

const root = new URL('../..', import.meta.url).pathname;
// Behaves like Cloudflare's D1.
export function database() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, values = []) => ({ bind: (...v) => prepare(sql, v), first: async () => db.prepare(sql).get(...values) ?? null, all: async () => ({ results: db.prepare(sql).all(...values) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }) });
  return { prepare, batch: async list => { for (const s of list) await s.run(); }, rows: sql => db.prepare(sql).all() };
}
export async function start({ signedIn = true } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'blog-'));
  const git = (args, input) => execFileSync('git', ['-C', repo, ...args], { input, maxBuffer: 1e9, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' } });
  const line = (...a) => git(a).toString().trim();
  execFileSync('git', ['clone', '-q', '--shared', root, repo]); line('checkout', '-qB', 'main');
  const oid = e => { try { return line('rev-parse', '--verify', '-q', e); } catch { return null; } };
  const text = e => { try { return git(['show', e]).toString(); } catch { return null; } };
  const state = { up: null, race: null, down: false }, DB = database(), NEWS = database(), post = pretendResend();
  const versions = () => Object.fromEntries(line('ls-tree', 'main:src/posts').split('\n').map(l => l.split(/\s+/)).filter(l => l[3].endsWith('.md')).map(l => [l[3].slice(0, -3), l[2]]));
  state.up = versions();

  function github(method, path, body) {
    if (state.down) return [500, {}];
    const p = path.replace('repos/o/r/', '');
    if (path === 'graphql') {
      const { variables: v } = JSON.parse(body), out = { ref: { target: { oid: oid('main'), committedDate: new Date().toISOString(), tree: { oid: oid('main^{tree}') } } } };
      if (v.posts) out.posts = { entries: line('ls-tree', '--name-only', v.posts).split('\n').map(name => ({ name, oid: oid(`${v.posts}/${name}`), object: { text: text(`${v.posts}/${name}`) } })) };
      if (v.file) out.file = oid(v.file) && { oid: oid(v.file), text: text(v.file) };
      return [200, { data: { repository: out } }];
    }
    if (method === 'POST' && p === 'git/blobs') return [201, { sha: git(['hash-object', '-w', '--stdin'], Buffer.from(JSON.parse(body).content, 'base64')).toString().trim() }];
    if (method === 'POST' && p === 'git/trees') {
      const { base_tree, tree } = JSON.parse(body); line('read-tree', base_tree);
      for (const f of tree) if (f.sha === null) line('update-index', '--force-remove', f.path); else line('update-index', '--add', '--cacheinfo', `100644,${f.sha || git(['hash-object', '-w', '--stdin'], f.content).toString().trim()},${f.path}`);
      return [201, { sha: line('write-tree') }];
    }
    if (method === 'POST' && p === 'git/commits') { const c = JSON.parse(body), sha = git(['commit-tree', c.tree, '-p', c.parents[0], '-F', '-'], c.message).toString().trim(); if (state.race) { state.race(); state.race = null; } return [201, { sha }]; }
    if (method === 'PATCH') { const { sha } = JSON.parse(body); if (line('rev-parse', `${sha}^`) !== oid('main')) return [422, { message: 'not a fast forward' }]; line('update-ref', 'refs/heads/main', sha); return [200, {}]; }
    const image = /^contents\/(src\/images\/.+)/.exec(p);
    if (image && oid(`main:${image[1]}`)) return [200, git(['show', `main:${image[1]}`])];
    return [404, {}];
  }
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.host === 'team.example') return Response.json(accessKeys);
    if (u.host === 'api.resend.com') return post.answer(u, init);
    if (u.host !== 'api.github.com') return new Response('', { status: 599 });
    const [status, out] = github(init.method || 'GET', u.pathname.slice(1), init.body);
    return Buffer.isBuffer(out) ? new Response(out) : Response.json(out, { status });
  };
  // A pretend site that says which versions it was built from. Tests call built() to finish a rebuild.
  const front = createServer((req, res) => { const css = req.url.startsWith('/css/'), saved = req.url.startsWith('/saved.json'); res.writeHead(css || saved ? 200 : 404, { 'Access-Control-Allow-Origin': '*', 'Content-Type': css ? 'text/css' : 'application/json' }); res.end(css ? readFileSync(join(root, 'src/css/style.css')) : saved ? JSON.stringify(state.up) : ''); });
  await new Promise(ok => front.listen(0, ok));
  const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', mjs: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2' };
  const env = { ...ACCESS, DB, NEWS, NEWSLETTER: { fetch: (u, i) => (new URL(u).pathname === '/test' ? news.fetch(new Request(u, i), env) : Promise.resolve(new Response('Done'))) }, RESEND_API_KEY: 'r', FROM: 'Me <me@brand.example>', MEDIA_URL: 'https://media.example', GITHUB_TOKEN: 'g', GITHUB_REPO: 'o/r', GITHUB_BRANCH: 'main', SITE_URL: `http://localhost:${front.address().port}`, ASSETS: { fetch: r => { let f = new URL(r.url).pathname; if (f === '/') f = '/index.html'; const file = join(root, 'admin/public', f); return existsSync(file) ? new Response(readFileSync(file), { headers: { 'Content-Type': TYPES[f.split('.').pop()] } }) : new Response('', { status: 404 }); } } };
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: { ...req.headers, ...(signedIn && { 'Cf-Access-Jwt-Assertion': pass() }) }, body: chunks.length ? Buffer.concat(chunks) : undefined, duplex: 'half' }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise(ok => server.listen(0, ok));
  const call = async (path, body, headers = { 'X-Blog-Editor': '1' }) => { const r = await worker.fetch(new Request(`http://x${path}`, { ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }), headers: { 'Cf-Access-Jwt-Assertion': pass(), ...headers } }), env); return { status: r.status, ...(await r.json()) }; };
  return { repo, state, env, DB, NEWS, post, git: line, call, file: s => text(`main:src/posts/${s}.md`), log: () => line('log', '-1', '--format=%B', 'main'), built: () => { state.up = versions(); }, tick: at => worker.scheduled({ scheduledTime: Date.parse(at) }, env), url: `http://localhost:${server.address().port}`, stop: () => { for (const x of [front, server]) { x.close(); x.closeAllConnections(); } globalThis.fetch = realFetch; } };
}
