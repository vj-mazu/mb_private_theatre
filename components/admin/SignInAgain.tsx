'use client';

import { useState } from 'react';
import { Button, Field, Input, Modal, api } from '@/components/ui';

/**
 * Sign in without leaving the page, so whatever was typed (a half-made booking) is kept.
 * Shown when a save comes back "Please sign in again".
 */
export function SignInAgain({ open, onDone, onClose }: { open: boolean; onDone: () => void; onClose: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/admin/login', { method: 'POST', json: { username, password } });
      setPassword('');
      onDone();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Sign in again" size="sm">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-navy-soft">You were signed out. Sign in here: the details you typed stay on the page.</p>
        <Field label="Username"><Input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button type="submit" className="w-full" loading={busy}>Sign in</Button>
      </form>
    </Modal>
  );
}
