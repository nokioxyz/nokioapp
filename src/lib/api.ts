// Browser client for the API server (server/). A static-only deployment has no API: calls then
// throw ApiOffline and the in-browser research tools keep working.
import { useCallback, useEffect, useState } from 'react';

export class ApiOffline extends Error { constructor() { super('The API server is not reachable. Research tools in this browser still work.'); } }
export class ApiFailure extends Error {
  status: number; code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

export type Agent = { id: string; name: string; description: string; createdAt: number };
export type ApiKey = { id: string; agentId: string; name: string; prefix: string; scopes: string[]; perJob: number; daily: number; createdAt: number; lastUsed: number | null; revoked: boolean };
export type ServerJob = { id: string; kind: string; status: string; tier: string; costUsdg: number; keyId: string | null; error: string | null; createdAt: number; durationMs: number | null };

const slot = (address: string) => `nokio.api.${address.toLowerCase()}`;
export const setToken = (address: string, token: string | null) => (token ? localStorage.setItem(slot(address), token) : localStorage.removeItem(slot(address)));

export async function api<T>(path: string, opts: { method?: string; body?: unknown; address?: string | null; headers?: Record<string, string> } = {}): Promise<T> {
  const token = opts.address ? localStorage.getItem(slot(opts.address)) : null;
  let r: Response, j: any;
  try {
    r = await fetch(`/api/v1${path}`, {
      method: opts.method ?? 'GET',
      headers: { ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...opts.headers },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    j = await r.json(); // a static host answers with HTML, which fails here
  } catch { throw new ApiOffline(); }
  if (!r.ok || !j.ok) {
    if (typeof j?.error?.code !== 'string') throw new ApiOffline();
    throw new ApiFailure(r.status, j.error.code, j.error.message);
  }
  return j.data as T;
}

/** Loads one API resource for the signed-in wallet. */
export function useApi<T>(path: string, address: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let on = true;
    setError(null);
    if (!address) { setData(null); return; }
    api<T>(path, { address }).then(d => on && setData(d)).catch(e => { if (on) { setData(null); setError(e); } });
    return () => { on = false; };
  }, [path, address, tick]);
  return { data, error, reload: useCallback(() => setTick(t => t + 1), []) };
}
