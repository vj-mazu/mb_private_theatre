import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/server/auth';

/**
 * Signs out this device only. Branch teams share logins across phones, so signing out one phone
 * must not sign out the others mid-booking. A password change still signs out every device.
 */
export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
