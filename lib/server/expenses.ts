import 'server-only';
import { q, one, audit } from './db';
import { todayIST } from '../booking-rules';
import type { Session } from './auth';
import { BookingError } from './bookings';

export interface ExpenseInput { spent_on: string; branch_id: number; name: string; amount: number }

/** Admins change anything. Staff change only what they added themselves, and only on the day they added it (India time). */
export function canChangeExpense(s: Pick<Session, 'id' | 'role'>, e: { created_by_id: number | null; created_day: string }, today = todayIST()): boolean {
  if (s.role === 'admin') return true;
  return e.created_by_id === s.id && e.created_day === today;
}

/** A staff account tied to one branch can only record that branch's expenses. */
export function branchFor(s: Pick<Session, 'role' | 'branch_id'>, wanted: number): number {
  return s.role !== 'admin' && s.branch_id ? s.branch_id : wanted;
}

const SELECT = `SELECT ex.id, to_char(ex.spent_on, 'YYYY-MM-DD') AS spent_on, ex.branch_id, br.name AS branch, ex.name, ex.amount, ex.created_by,
       ex.created_by_id, to_char((ex.created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS created_day, ex.created_at
  FROM expenses ex LEFT JOIN branches br ON br.id = ex.branch_id`;

/** Admins see every expense; staff see only their own. */
export async function listExpenses(s: Session, from: string, to: string, branch?: number) {
  const params: unknown[] = [from, to];
  let where = 'ex.spent_on BETWEEN $1 AND $2';
  if (branch) { params.push(branch); where += ` AND ex.branch_id = $${params.length}`; }
  if (s.role !== 'admin') { params.push(s.id); where += ` AND ex.created_by_id = $${params.length}`; }
  const rows = await q<any>(`${SELECT} WHERE ${where} ORDER BY ex.spent_on DESC, ex.id DESC`, params);
  const today = todayIST();
  const list = rows.map((r) => ({ ...r, can_change: canChangeExpense(s, r, today) }));
  const branches = await q<{ id: number; name: string }>('SELECT id, name FROM branches WHERE is_active ORDER BY sort_order, id');
  return {
    rows: list, total: list.reduce((a, r) => a + r.amount, 0), branches,
    me: { name: s.name, role: s.role, branch_id: s.role !== 'admin' ? s.branch_id : null },
  };
}

async function checkBranch(id: number) {
  const b = await one('SELECT id FROM branches WHERE id=$1', [id]);
  if (!b) throw new BookingError('Choose a branch');
}

export async function addExpense(s: Session, input: ExpenseInput) {
  const branch = branchFor(s, input.branch_id);
  await checkBranch(branch);
  const row = await one<any>(
    'INSERT INTO expenses (spent_on, branch_id, name, amount, created_by, created_by_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [input.spent_on, branch, input.name, Math.round(input.amount), s.name, s.id]);
  await audit(s.name, 'expense_added', 'expense', row.id, { name: input.name, amount: input.amount, branch_id: branch, spent_on: input.spent_on });
  return row.id as number;
}

async function loadChangeable(s: Session, id: number) {
  const e = await one<any>(`${SELECT} WHERE ex.id = $1`, [id]);
  if (!e) throw new BookingError('Expense not found', 404);
  if (!canChangeExpense(s, e)) throw new BookingError('You can change your own expenses only on the day you added them', 403);
  return e;
}

export async function updateExpense(s: Session, id: number, input: ExpenseInput) {
  const was = await loadChangeable(s, id);
  const branch = branchFor(s, input.branch_id);
  await checkBranch(branch);
  await q('UPDATE expenses SET spent_on=$2, branch_id=$3, name=$4, amount=$5, updated_at=now() WHERE id=$1',
    [id, input.spent_on, branch, input.name, Math.round(input.amount)]);
  await audit(s.name, 'expense_edited', 'expense', id, {
    was: { name: was.name, amount: was.amount, spent_on: was.spent_on, branch_id: was.branch_id },
    now: { name: input.name, amount: input.amount, spent_on: input.spent_on, branch_id: branch },
  });
}

export async function deleteExpense(s: Session, id: number) {
  const was = await loadChangeable(s, id);
  await q('DELETE FROM expenses WHERE id=$1', [id]);
  await audit(s.name, 'expense_deleted', 'expense', id, { name: was.name, amount: was.amount, spent_on: was.spent_on, branch_id: was.branch_id });
}
