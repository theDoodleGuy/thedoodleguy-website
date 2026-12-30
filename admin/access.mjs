// Checks who is signed in. Cloudflare Access asks for the sign-in before this site is reached and adds a signed pass to
// every request. A Worker that also serves files isn't told about it any other way, so the pass is checked here:
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const parse = s => JSON.parse(new TextDecoder().decode(bytes(s)));
let keys = {}, fetched = 0, asking = null;

async function fetchKeys(team) {
  const r = await fetch(`${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`Access keys ${r.status}`);
  keys = Object.fromEntries((await r.json()).keys.map(k => [k.kid, k]));
  fetched = Date.now();
}
async function key(team, kid) {
  // Access changes its keys every few weeks. An unknown one is looked up at most once a minute. A page asks for several
  // files at once, so they all wait for the same answer: this starts empty after every restart, and every save restarts it.
  if (!keys[kid] && (asking || Date.now() - fetched > 60e3)) await (asking ||= fetchKeys(team).finally(() => { asking = null; }));
  return keys[kid] && crypto.subtle.importKey('jwk', keys[kid], { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

// Gives the signed-in person's email address, or null for anyone else.
export async function signedIn(request, env) {
  const { ACCESS_TEAM: team, ACCESS_AUD: aud } = env, pass = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!team || !aud || !pass) return null;
  try {
    const [head, body, signature, extra] = pass.split('.'), { alg, kid } = parse(head);
    if (alg !== 'RS256' || extra !== undefined) return null;
    const k = await key(team, kid);
    if (!k || !await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, bytes(signature), new TextEncoder().encode(`${head}.${body}`))) return null;
    const claims = parse(body), now = Date.now() / 1000;
    if (claims.iss !== team || ![].concat(claims.aud).includes(aud) || !(claims.exp > now) || claims.nbf > now + 60) return null;
    return claims.email || null;
  } catch (e) { console.error('Sign-in check', e.message); return null; }
}
