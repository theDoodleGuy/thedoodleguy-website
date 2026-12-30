// Pretend Cloudflare Access: makes signed passes like the real ones, for tests only.
import { generateKeyPairSync, sign } from 'node:crypto';
const real = generateKeyPairSync('rsa', { modulusLength: 2048 }), other = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const ACCESS = { ACCESS_TEAM: 'https://team.example', ACCESS_AUD: 'editor' };
export const accessKeys = { keys: [{ ...real.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] };
const part = o => Buffer.from(JSON.stringify(o)).toString('base64url');
export function pass(claims = {}, { forged = false, alg = 'RS256' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg, kid: 'k1' })}.${part({ iss: ACCESS.ACCESS_TEAM, aud: [ACCESS.ACCESS_AUD], email: 'owner@example.com', iat: now, nbf: now, exp: now + 600, ...claims })}`;
  return `${body}.${alg === 'none' ? '' : sign('sha256', Buffer.from(body), (forged ? other : real).privateKey).toString('base64url')}`;
}
