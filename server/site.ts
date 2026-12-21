// Site settings the admin can change at runtime: contract address, X and GitHub links.
// Saved values are copied onto the shared config, so token tier checks use the same address as the pages.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isAddress } from 'viem';
import { BRAND, TOKEN } from '../src/config.ts';
import { db, one, all, run } from './db.ts';
import { ApiError, bad } from './errors.ts';

db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admin_sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);`);

export type Site = { ca: string; x: string; github: string };
export const site = (): Site => ({ ca: TOKEN.ca, x: BRAND.x, github: BRAND.github });
function apply(s: Partial<Site>) {
  if (s.ca !== undefined) TOKEN.ca = s.ca as typeof TOKEN.ca;
  if (s.x !== undefined) BRAND.x = s.x;
  if (s.github !== undefined) BRAND.github = s.github;
}
apply(Object.fromEntries(all('SELECT key, value FROM settings').map(r => [r.key, r.value])));

function field(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.length > 200) throw bad(`${name} must be text of at most 200 characters.`);
  return v.trim();
}
/** Accepts a profile link, a bare "x.com/name" or "@name". Empty hides the button. */
function profile(v: unknown, name: string, hosts: string[], path: RegExp, current: string): string {
  const s = field(v, name);
  if (!s || s === current) return s; // an untouched placeholder must not block saving the address
  const raw = /^@?[\w-]+$/.test(s) ? `https://${hosts[0]}/${s.replace('@', '')}` : /^https?:\/\//i.test(s) ? s : `https://${s}`;
  let u: URL;
  try { u = new URL(raw); } catch { throw bad(`${name} is not a valid link.`); }
  const p = u.pathname.replace(/\/+$/, '');
  if (!hosts.includes(u.hostname.replace(/^www\./, '')) || u.username || u.port || !path.test(p)) throw bad(`${name} must be a link such as https://${hosts[0]}/name.`);
  return `https://${hosts[0]}${p}`;
}
export function saveSite(b: Record<string, unknown>): Site {
  const ca = field(b.ca, 'Contract address');
  // Mixed-case addresses carry a checksum, so most typing mistakes are caught here.
  if (ca && !isAddress(ca)) throw bad('Contract address must be 0x followed by 40 hex characters, with a valid checksum.');
  const next: Site = {
    ca, x: profile(b.x, 'X', ['x.com', 'twitter.com'], /^\/\w{1,15}$/, BRAND.x),
    github: profile(b.github, 'GitHub', ['github.com'], /^\/[\w-]{1,39}(\/[\w.-]{1,100})?$/, BRAND.github),
  };
  db.exec('BEGIN');
  try {
    for (const [k, v] of Object.entries(next)) run('INSERT INTO settings VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  apply(next);
  return site();
}

/* ---------- password sign-in ---------- */
const TTL = 12 * 36e5;
const password = () => process.env.NOKIO_ADMIN_PASSWORD || '';
const hash = (s: string) => createHash('sha256').update(s).digest();
// The password is part of the digest: changing it ends every admin session.
const digest = (token: string) => hash(`${password()}:${token}`).toString('hex');
export function adminLogin(given: unknown) {
  if (!password()) throw new ApiError(503, 'admin_disabled', 'Set NOKIO_ADMIN_PASSWORD on the server to enable the admin panel.');
  if (typeof given !== 'string' || !timingSafeEqual(hash(given), hash(password()))) throw new ApiError(401, 'wrong_password', 'Wrong password.');
  const token = randomBytes(32).toString('hex'), expires = Date.now() + TTL;
  run('DELETE FROM admin_sessions WHERE expires < ?', Date.now());
  run('INSERT INTO admin_sessions VALUES (?,?)', digest(token), expires);
  return { token, expires };
}
export function requireAdmin(token?: string) {
  if (!password() || !token || !one('SELECT 1 FROM admin_sessions WHERE digest = ? AND expires > ?', digest(token), Date.now())) throw new ApiError(401, 'admin_required', 'Sign in to the admin panel.');
}
export const adminLogout = (token?: string) => { if (token) run('DELETE FROM admin_sessions WHERE digest = ?', digest(token)); };
