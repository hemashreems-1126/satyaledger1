import { create } from 'zustand'
import { PROFILES, type Profile } from './data/profiles'
import { type Base, type Series, type LedgerRec, seriesFromProfile, buildLedger, monthSeals, verifyLedger, sha256, recText, gapMethods, type Flag } from './data/engine'
import type { ParseReport } from './data/upload'
import { api, waitForApi, type Health } from './data/api'

export type PanelId = 'solar' | 'grid' | 'diesel' | 'surplus' | 'ledger' | 'data' | 'plan' | null
export interface Seal { month: number; label: string; hash: string; lastIndex: number }
export interface Decision { i: number; action: 'approve' | 'reject' | 'unresolved'; method: string; value: number; by: string; at: number; hash: string; dbId?: number }
export type DbStatus = 'connecting' | 'waking' | 'online' | 'offline'

interface State {
  base: Base | null
  profile: Profile
  series: Series | null
  dataKey: string              // identifies the dataset (campus + size + source) for the database
  hour: number
  playing: boolean
  forceOutage: boolean
  panel: PanelId
  focus: string | null
  ledger: LedgerRec[]
  seals: Seal[]
  auditorCopy: Seal[]          // monthly seals kept OUTSIDE the browser: stored in the append-only database
  auditorSource: 'database' | 'browser'
  ledgerState: 'building' | 'ok' | 'broken' | 'unverified' | 'outsideMismatch'
  brokenAt: number
  verifying: boolean
  decisions: Decision[]
  reviewTry: Record<number, number>
  reports: ParseReport[]
  uploaded: boolean
  offLoadsApplied: boolean
  demoStep: number
  db: { status: DbStatus; health: Health | null; lastEventId: number | null; message: string }
  setBase: (b: Base) => Promise<void>
  setProfile: (id: string) => Promise<void>
  setKwp: (kwp: number) => Promise<void>
  setHour: (h: number) => void
  setDay: (d: number) => void
  setPlaying: (p: boolean) => void
  setOutage: (o: boolean) => void
  open: (p: PanelId, focus?: string | null) => void
  rebuildLedger: () => Promise<void>
  verify: () => Promise<void>
  tamper: () => void
  rebuildHashesAsAttacker: () => Promise<void>
  resetLedger: () => Promise<void>
  review: (i: number, action: 'approve' | 'reject') => Promise<void>
  loadSeries: (s: Series, reports: ParseReport[], key: string) => Promise<void>
  setOffLoads: (v: boolean) => void
  setDemo: (n: number) => void
  connectDb: () => Promise<void>
  refreshHealth: () => Promise<void>
  tryDbEdit: () => Promise<void>
}

const demoKey = (p: Profile) => `${p.id}|kwp${p.kwp}|demo-v1`

/** Apply one Approve / Reject to a series. Shared by live clicks and by replay from the database. */
function applyDecision(series: Series, profile: Profile, base: Base, tries: Record<number, number>, i: number, action: 'approve' | 'reject') {
  const g = gapMethods(series, profile, base, i)
  const k = tries[i] || 0
  const m = g.methods[Math.min(k, 2)]
  const s: Series = { ...series, solar: series.solar.slice(), solarFlag: series.solarFlag.slice() as Flag[], range: { ...series.range } }
  let act: Decision['action'] = action
  if (action === 'approve') { s.solar[i] = m.value; s.solarFlag[i] = 'E' }
  else if (k >= 2) { s.solarFlag[i] = 'R'; s.range[i] = g.range; act = 'unresolved' }
  const value = act === 'unresolved' ? (g.range[0] + g.range[1]) / 2 : m.value
  return { s, act, method: m.name, value, tries: { ...tries, [i]: action === 'reject' ? k + 1 : k } }
}

export const useApp = create<State>((set, get) => ({
  base: null, profile: PROFILES[0], series: null, dataKey: demoKey(PROFILES[0]), hour: 73 * 24 + 13, playing: false, forceOutage: false,
  panel: null, focus: null, ledger: [], seals: [], auditorCopy: [], auditorSource: 'browser', ledgerState: 'building', brokenAt: -1, verifying: false,
  decisions: [], reviewTry: {}, reports: [], uploaded: false, offLoadsApplied: false, demoStep: -1,
  db: { status: 'connecting', health: null, lastEventId: null, message: '' },

  setBase: async (b) => {
    const p = get().profile
    set({ base: b, series: seriesFromProfile(p, b), dataKey: demoKey(p) })
    await get().rebuildLedger()
    get().connectDb()
  },
  setProfile: async (id) => {
    const p = PROFILES.find(x => x.id === id) || PROFILES[0]; const b = get().base; if (!b) return
    set({ profile: { ...p }, series: seriesFromProfile(p, b), dataKey: demoKey(p), uploaded: false, reports: [], decisions: [], reviewTry: {} })
    await replayFromDb(); await get().rebuildLedger()
  },
  setKwp: async (kwp) => {
    const b = get().base; if (!b) return; const p = { ...get().profile, kwp }
    set({ profile: p, series: seriesFromProfile(p, b), dataKey: demoKey(p), decisions: [], reviewTry: {} })
    await replayFromDb(); await get().rebuildLedger()
  },
  setHour: (h) => { const s = get().series; if (!s) return; set({ hour: Math.max(0, Math.min(s.n - 1, Math.round(h))) }) },
  setDay: (d) => { const s = get().series; if (!s) return; const hr = get().hour % 24; set({ hour: Math.max(0, Math.min(s.n / 24 - 1, d)) * 24 + hr }) },
  setPlaying: (p) => set({ playing: p }),
  setOutage: (o) => set({ forceOutage: o }),
  open: (p, focus = null) => set({ panel: p, focus: focus ?? (p === 'solar' ? 'solar' : p === 'grid' ? 'grid' : p === 'diesel' ? 'diesel' : null) }),

  rebuildLedger: async () => {
    const { series, profile } = get(); if (!series) return
    set({ ledgerState: 'building' })
    const recs = await buildLedger(series, profile)
    const seals = monthSeals(recs)
    set({ ledger: recs, seals, auditorCopy: seals.map(x => ({ ...x })), auditorSource: 'browser', ledgerState: 'ok', brokenAt: -1 })
    await syncSeals()
  },
  verify: async () => {
    set({ verifying: true })
    const recs = get().ledger
    const bad = await verifyLedger(recs)
    if (bad >= 0) { set({ ledgerState: 'broken', brokenAt: bad, verifying: false }); return }
    const now = monthSeals(recs); const outside = get().auditorCopy
    const mism = now.findIndex((x, k) => outside[k] && outside[k].hash !== x.hash)
    if (mism >= 0) set({ ledgerState: 'outsideMismatch', brokenAt: now[mism].lastIndex, seals: now, verifying: false })
    else set({ ledgerState: 'ok', brokenAt: -1, seals: now, verifying: false })
  },
  tamper: () => {
    const recs = get().ledger.slice(); if (!recs.length) return
    let target = 73 * 24 + 19
    if (!recs[target] || recs[target].grid <= 0) target = recs.findIndex((r, k) => k > 24 * 70 && r.grid > 20)
    const r = { ...recs[target] }; r.grid = r.grid * 0.6; r.co2 = r.co2 * 0.6
    recs[target] = r
    set({ ledger: recs, ledgerState: 'unverified', brokenAt: target })
  },
  rebuildHashesAsAttacker: async () => {
    const recs = get().ledger.map(r => ({ ...r })); let prev = 'GENESIS'
    for (const r of recs) { r.prev = prev; r.hash = await sha256(recText(r)); prev = r.hash }
    set({ ledger: recs, ledgerState: 'unverified' })
  },
  resetLedger: async () => { await get().rebuildLedger() },

  review: async (i, action) => {
    const { series, profile, base, reviewTry } = get(); if (!series || !base) return
    const r = applyDecision(series, profile, base, reviewTry, i, action)
    const prevHash = get().decisions.length ? get().decisions[get().decisions.length - 1].hash : 'GENESIS'
    const d = { i, action: r.act, method: r.method, value: r.value, by: 'reviewer@vvce', at: Date.now() }
    const hash = await sha256(JSON.stringify(d) + prevHash)
    let dbId: number | undefined
    if (get().db.status === 'online') {
      try { const ev = await api.add(profile.id, 'decision', { key: get().dataKey, i, click: action, action: r.act, method: r.method, value: r.value, by: d.by }); dbId = ev.id; set({ db: { ...get().db, lastEventId: ev.id } }) }
      catch { set({ db: { ...get().db, status: 'offline', message: 'Could not save — working in browser only' } }) }
    }
    set({ series: r.s, decisions: [...get().decisions, { ...d, hash, dbId }], reviewTry: r.tries })
    if (action === 'approve' || r.act === 'unresolved') await get().rebuildLedger()
    get().refreshHealth()
  },
  loadSeries: async (s, reports, key) => {
    set({ series: s, reports, uploaded: true, dataKey: key, decisions: [], reviewTry: {}, hour: Math.min(get().hour, s.n - 1) })
    await replayFromDb(); await get().rebuildLedger()
  },
  setOffLoads: (v) => set({ offLoadsApplied: v }),
  setDemo: (n) => set({ demoStep: n }),

  connectDb: async () => {
    set({ db: { ...get().db, status: 'connecting', message: '' } })
    const h = await waitForApi(n => { if (n === 1) set({ db: { ...get().db, status: 'waking', message: 'Database server is waking up (free hosting)…' } }) })
    if (!h) { set({ db: { status: 'offline', health: null, lastEventId: null, message: 'Database not reachable — browser-only demo mode' } }); return }
    set({ db: { status: 'online', health: h, lastEventId: get().db.lastEventId, message: '' } })
    await replayFromDb(); await get().rebuildLedger()
  },
  refreshHealth: async () => {
    if (get().db.status !== 'online') return
    try { const h = await api.health(); set({ db: { ...get().db, health: h } }) } catch { /* keep last */ }
  },
  tryDbEdit: async () => {
    const id = get().db.lastEventId; if (get().db.status !== 'online' || !id) return
    try { const r = await api.tryEdit(id); set({ db: { ...get().db, message: r.blocked ? `Database refused the edit of row #${id}: ${r.message}` : r.message } }) }
    catch (e: any) { set({ db: { ...get().db, message: String(e.message || e) } }) }
  },
}))

/** Store this dataset's monthly seals in the database the first time; afterwards the database copy is the "outside" copy. */
async function syncSeals() {
  const st = useApp.getState(); if (st.db.status !== 'online' || !st.seals.length) return
  const key = `${st.dataKey}|d${st.decisions.length}`
  try {
    const evs = await api.events(st.profile.id, 'seal')
    const found = evs.find(e => e.payload?.key === key)
    let stored = found?.payload?.seals as { label: string; hash: string; month: number; lastIndex: number }[] | undefined
    let id = found?.id
    if (!stored) {
      const ev = await api.add(st.profile.id, 'seal', { key, records: st.ledger.length, seals: st.seals.map(x => ({ month: x.month, label: x.label, hash: x.hash, lastIndex: x.lastIndex })) })
      stored = ev.payload.seals; id = ev.id
    }
    useApp.setState({ auditorCopy: stored!.map(x => ({ ...x })), auditorSource: 'database', db: { ...useApp.getState().db, lastEventId: id ?? null } })
    // compare right away: if the browser's data differs from the stored seals, show it
    const mism = st.seals.findIndex((x, k) => stored![k] && stored![k].hash !== x.hash)
    if (mism >= 0) useApp.setState({ ledgerState: 'outsideMismatch', brokenAt: st.seals[mism].lastIndex })
    useApp.getState().refreshHealth()
  } catch { /* offline: keep browser copy */ }
}

/** After a refresh, re-apply the Approve / Reject decisions saved in the database. */
async function replayFromDb() {
  const st = useApp.getState(); if (st.db.status !== 'online' || !st.series || !st.base) return
  try {
    const evs = (await api.events(st.profile.id, 'decision')).filter(e => e.payload?.key === st.dataKey)
    if (!evs.length) return
    let s = st.series, tries: Record<number, number> = {}; const decisions: Decision[] = []; let prev = 'GENESIS'
    for (const e of evs) {
      const p = e.payload; if (s.solarFlag[p.i] !== 'X') continue
      const r = applyDecision(s, st.profile, st.base, tries, p.i, p.click)
      s = r.s; tries = r.tries
      const d = { i: p.i, action: r.act, method: r.method, value: r.value, by: p.by, at: Date.parse(e.created_at) }
      const hash = await sha256(JSON.stringify(d) + prev); prev = hash
      decisions.push({ ...d, hash, dbId: e.id })
    }
    useApp.setState({ series: s, reviewTry: tries, decisions })
  } catch { /* offline */ }
}
