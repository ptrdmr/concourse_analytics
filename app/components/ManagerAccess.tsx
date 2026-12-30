'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ManagerContext, managerRequest } from '@/hooks/useManagerData';

const IDLE_MS = 15 * 60_000;

export function ManagerAccess({ title, children }: { title: string; children: ReactNode }) {
  const passcode = useRef('');
  const pending = useRef<AbortController | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const lock = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    passcode.current = '';
    setChecking(false);
    setUnlocked(false);
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', lock);
    return () => {
      window.removeEventListener('pagehide', lock);
      lock();
    };
  }, [lock]);

  useEffect(() => {
    if (!unlocked) return;
    let deadline = Date.now() + IDLE_MS;
    let timer = window.setTimeout(lock, IDLE_MS);
    function activity() {
      if (Date.now() >= deadline) return lock();
      deadline = Date.now() + IDLE_MS;
      window.clearTimeout(timer);
      timer = window.setTimeout(lock, IDLE_MS);
    }
    function checkExpiry() {
      if (Date.now() >= deadline) lock();
    }
    const events = ['keydown', 'pointerdown', 'scroll'];
    events.forEach(event => window.addEventListener(event, activity, true));
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      window.clearTimeout(timer);
      events.forEach(event => window.removeEventListener(event, activity, true));
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [unlocked, lock]);

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const input = event.currentTarget.querySelector('input')!;
    const code = input.value;
    input.value = '';
    const controller = new AbortController();
    pending.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15_000);
    setChecking(true);
    setError('');
    try {
      const response = await managerRequest('check=1', code, controller.signal);
      if (pending.current !== controller) return;
      if (response.status !== 200 || response.headers.get('content-type')?.includes('text/html')) {
        setError('Access denied or manager data unavailable.');
        return;
      }
      passcode.current = code;
      setUnlocked(true);
    } catch {
      if (pending.current === controller) setError('Could not verify access. Please try again.');
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        setChecking(false);
      }
    }
  }

  const request = useCallback(async (query: string, signal: AbortSignal) => {
    if (!passcode.current) throw new Error('Locked');
    const response = await managerRequest(query, passcode.current, signal);
    if (!signal.aborted && (response.status === 401 || response.status === 403)) lock();
    return response;
  }, [lock]);

  if (unlocked) return (
    <ManagerContext.Provider value={request}>
      <div className="max-w-7xl mx-auto px-4 py-3 flex justify-between items-center text-sm">
        <span className="text-secondary">Manager · Read only</span>
        <button type="button" className="text-accent font-semibold" onClick={lock}>Lock {title}</button>
      </div>
      {children}
    </ManagerContext.Provider>
  );

  return (
    <form onSubmit={unlock} autoComplete="off" className="card max-w-md mx-auto my-8 p-6 space-y-4">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-sm text-secondary">Read-only manager access. Locks after 15 minutes of inactivity.</p>
      <label className="block text-sm">Tip worksheet passcode
        <input type="password" required autoComplete="off" disabled={checking}
          className="block w-full mt-2 rounded-lg border border-border bg-card px-3 py-2" />
      </label>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <button type="submit" disabled={checking} className="rounded-lg bg-accent text-accent-foreground px-4 py-2">
        {checking ? 'Checking…' : 'Unlock'}
      </button>
    </form>
  );
}
