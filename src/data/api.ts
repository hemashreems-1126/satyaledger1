// Connection to the SatyaLedger API (append-only, hash-chained database).
// The website still works without it (browser-only demo mode), and says so.
const env = (import.meta as any).env || {}
export const API: string = (env.VITE_API_URL as string) ||
  (typeof location !== 'undefined' && /localhost|127\.0\.0\.1/.test(location.hostname) ? 'http://localhost:8000' : 'https://satyaledger-api.onrender.com')

export interface DbEvent { id: number; campus: string; kind: string; payload: any; created_at: string; prev_hash: string; hash: string }
export interface Health { ok: boolean; database: string; events: number; files: number; locked: boolean; chain: { ok: boolean; broken_at: number | null; checked: number; last_hash?: string } }

async function call<T>(path: string, init?: RequestInit, ms = 12000): Promise<T> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(API + path, { ...init, signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } })
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
    return await r.json() as T
  } finally { clearTimeout(t) }
}

export const api = {
  health: (ms?: number) => call<Health>('/api/health', undefined, ms),
  events: (campus: string, kind?: string) => call<DbEvent[]>(`/api/events?campus=${encodeURIComponent(campus)}${kind ? '&kind=' + kind : ''}`),
  add: (campus: string, kind: string, payload: any) => call<DbEvent>('/api/events', { method: 'POST', body: JSON.stringify({ campus, kind, payload }) }),
  addFile: (campus: string, kind: string, filename: string, content: string, batch: string) =>
    call<{ file_id: number; sha256: string; event: DbEvent }>('/api/files', { method: 'POST', body: JSON.stringify({ campus, kind, filename, content, batch }) }, 60000),
  file: (id: number) => call<{ id: number; kind: string; filename: string; sha256: string; content: string }>(`/api/files/${id}`, undefined, 60000),
  verify: () => call<Health['chain']>('/api/verify'),
  tryEdit: (id: number) => call<{ blocked: boolean; message: string }>(`/api/try-edit/${id}`, { method: 'POST' }),
}

/** Free hosting sleeps when idle: keep trying for ~90 s while it wakes up. */
export async function waitForApi(onTry?: (n: number) => void): Promise<Health | null> {
  for (let n = 0; n < 9; n++) {
    onTry?.(n)
    try { return await api.health(15000) } catch { await new Promise(r => setTimeout(r, 4000)) }
  }
  return null
}
