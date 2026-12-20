import 'server-only';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { cookies } from 'next/headers';
import { one } from './db';

export const SESSION_COOKIE = 'mb_admin_token';

export interface Session {
  id: number;
  name: string;
  username: string;
  /** manager: staff permissions, bookings for every branch. */
  role: 'admin' | 'staff' | 'manager';
  branch_id: number | null;
}

function secret(): string {
  const s = process.env.JWT_SECRET?.trim();
  if (!s || s.length < 16) throw new Error('JWT_SECRET must be set (at least 16 characters)');
  return s;
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const isRole = (r: unknown): r is Session['role'] => r === 'admin' || r === 'staff' || r === 'manager';

/** Revenue (the Revenue page and Excel totals): admins and managers. */
export const canSeeRevenue = (role: string) => role === 'admin' || role === 'manager';

export const checkPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function signSession(s: Session): string {
  return jwt.sign(s, secret(), { expiresIn: '12h' });
}

type Row = { name: string; username: string; role: Session['role']; branch_id: number | null; valid_after: number | null };
const seen = new Map<number, { at: number; row: Row | null }>();
const SESSION_RECHECK_MS = 10_000;

/** Forget the cached account check (call after changing a user's role, branch, password or active state). */
export function forgetSession(id?: number) {
  if (id === undefined) seen.clear(); else seen.delete(id);
}

async function account(id: number): Promise<Row | null> {
  const hit = seen.get(id);
  if (hit && Date.now() - hit.at < SESSION_RECHECK_MS) return hit.row;
  const row = await one<Row>(
    `SELECT name, username, role, branch_id, floor(extract(epoch FROM sessions_valid_after))::bigint AS valid_after
     FROM users WHERE id=$1 AND is_active`, [id]);
  if (seen.size > 500) seen.clear();
  seen.set(id, { at: Date.now(), row: row ?? null });
  return row ?? null;
}

/** The signed-in staff member, re-checked against the database (at most every 10 s per account and server). */
export async function getSession(): Promise<Session | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  let p: Session & { iat?: number };
  try {
    p = jwt.verify(token, secret()) as Session & { iat?: number };
  } catch {
    return null;
  }
  // Tokens from the previous system (no username / old role names) are not valid sessions.
  if (!p.id || !p.username || !isRole(p.role)) return null;
  // A deactivated or deleted account, or one whose password changed after this sign-in, is signed out at once;
  // role and branch always come from the database, so a demotion applies immediately.
  const u = await account(p.id);
  if (!u || !isRole(u.role)) return null;
  if (u.valid_after && (p.iat ?? 0) < Number(u.valid_after)) return null;
  return { id: p.id, name: u.name, username: u.username, role: u.role, branch_id: u.role === 'staff' ? u.branch_id ?? null : null };
}
