'use client';

import { createContext, useContext, useEffect, useState } from 'react';

type ManagerRequest = (query: string, signal: AbortSignal) => Promise<Response>;
export const ManagerContext = createContext<ManagerRequest | null>(null);

export function managerRequest(query: string, passcode: string, signal: AbortSignal) {
  return fetch(`/api/manager-data?${query}`, {
    headers: { 'x-manager-passcode': passcode },
    cache: 'no-store',
    redirect: 'error',
    mode: 'same-origin',
    signal,
  });
}

async function readFile(request: ManagerRequest, file: string, signal: AbortSignal) {
  const chunks: ArrayBuffer[] = [];
  let parts = 1;
  for (let part = 0; part < parts; part++) {
    const response = await request(`file=${encodeURIComponent(file)}&part=${part}`, signal);
    const total = Number(response.headers.get('X-Parts'));
    if (response.status !== 200 || !Number.isSafeInteger(total) || total < 1 ||
        (part > 0 && parts !== total)) {
      throw new Error('Invalid manager data response');
    }
    parts = total;
    chunks.push(await response.arrayBuffer());
  }
  const stream = new Blob(chunks).stream().pipeThrough(new DecompressionStream('gzip'), { signal });
  return new Response(stream).json();
}

// Only retain the current file in the mounted, unlocked subtree.
export function useManagerData<T>(file: string | null) {
  const request = useContext(ManagerContext);
  const [result, setResult] = useState<{ file: string; data: T | null } | null>(null);

  useEffect(() => {
    setResult(null);
    if (!request || !file) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    let active = true;
    readFile(request, file, controller.signal)
      .then(data => { if (active) setResult({ file, data }); })
      .catch(() => { if (active) setResult({ file, data: null }); })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [request, file]);

  const loading = Boolean(request && file && result?.file !== file);
  const data = request && result?.file === file ? result.data : null;
  return { data, loading };
}
