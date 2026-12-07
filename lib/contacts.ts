export interface BranchCall { name: string; phone: string; href: string }

/** One "call" entry per branch that has a number (set in Admin → Catalog → Branches); else the business number. */
export function branchCalls(branches: { name: string; phone?: string }[], fallback = ''): BranchCall[] {
  const call = (name: string, phone: string): BranchCall => ({ name, phone, href: `tel:${phone.replace(/[^\d+]/g, '')}` });
  const list = branches.filter((b) => b.phone?.trim()).map((b) => call(b.name, b.phone!.trim()));
  return list.length ? list : fallback.trim() ? [call('Movie Bash', fallback.trim())] : [];
}
