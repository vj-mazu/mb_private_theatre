import 'server-only';
import crypto from 'crypto';

/**
 * Ticket numbers are now 1, 2, 3... per branch (MBEC-01, MBEC-02), so anyone could guess the next one.
 * The public ticket link therefore carries a private key (?k=...) made from the number and JWT_SECRET.
 * Older random numbers (MBEC-LKDPNC) are not guessable, so their old links keep working without a key.
 */
export const isSequentialRef = (ref: string) => /^MB[A-Z0-9]{1,3}-\d{2,5}$/.test(String(ref).toUpperCase());

export function ticketKey(ref: string): string {
  const secret = process.env.JWT_SECRET?.trim() || '';
  return crypto.createHmac('sha256', secret).update(String(ref).toUpperCase()).digest('base64url').slice(0, 12);
}

export function ticketKeyOk(ref: string, key?: string | null): boolean {
  if (!isSequentialRef(ref)) return true;
  const want = Buffer.from(ticketKey(ref));
  const got = Buffer.from(String(key || ''));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** Path to a ticket page, including the key when the number needs one. */
export function ticketPath(ref: string): string {
  return isSequentialRef(ref) ? `/ticket/${ref}?k=${ticketKey(ref)}` : `/ticket/${ref}`;
}
