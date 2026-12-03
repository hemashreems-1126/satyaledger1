import { create } from 'zustand'
import { PROFILES, type Profile } from './data/profiles'
import { type Base, type Series, type LedgerRec, seriesFromProfile, buildLedger, monthSeals, verifyLedger, sha256, recText, gapMethods, type Flag } from './data/engine'
import type { ParseReport } from './data/upload'

export type PanelId = 'solar' | 'grid' | 'diesel' | 'surplus' | 'ledger' | 'data' | 'plan' | null
export interface Seal { month: number; label: string; hash: string; lastIndex: number }
export interface Decision { i: number; action: 'approve' | 'reject' | 'unresolved'; method: string; value: number; by: string; at: number; hash: string }

interface State {
  base: Base | null
  profile: Profile
  series: Series | null
  hour: number                 // absolute hour index in the series
  playing: boolean
  forceOutage: boolean
  panel: PanelId
  focus: string | null
  ledger: LedgerRec[]
  seals: Seal[]
  auditorCopy: Seal[]          // monthly seals "sent outside" (to principal & auditor)
  ledgerState: 'building' | 'ok' | 'broken' | 'unverified' | 'outsideMismatch'
  brokenAt: number
  verifying: boolean
  decisions: Decision[]
  reviewTry: Record<number, number>
  reports: ParseReport[]
  uploaded: boolean
  offLoadsApplied: boolean
  demoStep: number             // -1 = off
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
  loadSeries: (s: Series, reports: ParseReport[]) => Promise<void>
  setOffLoads: (v: boolean) => void
  setDemo: (n: number) => void
}

const firstDaylight = 3 * 24 + 13 // a sunny-ish default hour (Jan 4, 13:00)

export const useApp = create<State>((set, get) => ({
  base: null, profile: PROFILES[0], series: null, hour: 73 * 24 + 13, playing: false, forceOutage: false,
  panel: null, focus: null, ledger: [], seals: [], auditorCopy: [], ledgerState: 'building', brokenAt: -1, verifying: false,
  decisions: [], reviewTry: {}, reports: [], uploaded: false, offLoadsApplied: false, demoStep: -1,

  setBase: async (b) => { set({ base: b, series: seriesFromProfile(get().profile, b) }); await get().rebuildLedger() },
  setProfile: async (id) => {
    const p = PROFILES.find(x => x.id === id) || PROFILES[0]; const b = get().base; if (!b) return
    set({ profile: { ...p }, series: seriesFromProfile(p, b), uploaded: false, reports: [], decisions: [], reviewTry: {} })
    await get().rebuildLedger()
  },
  setKwp: async (kwp) => {
    const b = get().base; if (!b) return; const p = { ...get().profile, kwp }
    set({ profile: p, series: seriesFromProfile(p, b), decisions: [], reviewTry: {} }); await get().rebuildLedger()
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
    set({ ledger: recs, seals, auditorCopy: seals.map(x => ({ ...x })), ledgerState: 'ok', brokenAt: -1 })
  },
  verify: async () => {
    set({ verifying: true })
    const recs = get().ledger
    const bad = await verifyLedger(recs)
    if (bad >= 0) { set({ ledgerState: 'broken', brokenAt: bad, verifying: false }); return }
    // chain is internally consistent — now compare with the seals kept outside the system
    const now = monthSeals(recs); const outside = get().auditorCopy
    const mism = now.findIndex((x, k) => outside[k] && outside[k].hash !== x.hash)
    if (mism >= 0) set({ ledgerState: 'outsideMismatch', brokenAt: now[mism].lastIndex, seals: now, verifying: false })
    else set({ ledgerState: 'ok', brokenAt: -1, seals: now, verifying: false })
  },
  tamper: () => {
    // Someone with database access lowers grid use of one sealed hour (to look greener). No approve screen involved.
    const recs = get().ledger.slice(); if (!recs.length) return
    let target = 73 * 24 + 19 // 15 Mar, 19:00
    if (!recs[target] || recs[target].grid <= 0) target = recs.findIndex((r, k) => k > 24 * 70 && r.grid > 20)
    const r = { ...recs[target] }; r.grid = r.grid * 0.6; r.co2 = r.co2 * 0.6
    recs[target] = r
    set({ ledger: recs, ledgerState: 'unverified', brokenAt: target })
  },
  rebuildHashesAsAttacker: async () => {
    // The attacker recomputes every fingerprint after the edit, so the chain looks valid again.
    const recs = get().ledger.map(r => ({ ...r })); let prev = 'GENESIS'
    for (const r of recs) { r.prev = prev; r.hash = await sha256(recText(r)); prev = r.hash }
    set({ ledger: recs, ledgerState: 'unverified' })
  },
  resetLedger: async () => { await get().rebuildLedger() },

  review: async (i, action) => {
    const { series, profile, base, reviewTry } = get(); if (!series || !base) return
    const g = gapMethods(series, profile, base, i)
    const k = reviewTry[i] || 0
    const m = g.methods[Math.min(k, 2)]
    const s: Series = { ...series, solar: series.solar.slice(), solarFlag: series.solarFlag.slice() as Flag[], range: { ...series.range } }
    let act: Decision['action'] = action
    if (action === 'approve') { s.solar[i] = m.value; s.solarFlag[i] = 'E' }
    else if (k >= 2) { s.solarFlag[i] = 'R'; s.range[i] = g.range; act = 'unresolved' }
    const prevHash = get().decisions.length ? get().decisions[get().decisions.length - 1].hash : 'GENESIS'
    const d = { i, action: act, method: m.name, value: act === 'unresolved' ? (g.range[0] + g.range[1]) / 2 : m.value, by: 'reviewer@vvce', at: Date.now() }
    const hash = await sha256(JSON.stringify(d) + prevHash)
    set({ series: s, decisions: [...get().decisions, { ...d, hash }], reviewTry: { ...reviewTry, [i]: action === 'reject' ? k + 1 : k } })
    if (action === 'approve' || act === 'unresolved') await get().rebuildLedger()
  },
  loadSeries: async (s, reports) => {
    set({ series: s, reports, uploaded: true, decisions: [], reviewTry: {}, hour: Math.min(get().hour, s.n - 1) })
    await get().rebuildLedger()
  },
  setOffLoads: (v) => set({ offLoadsApplied: v }),
  setDemo: (n) => set({ demoStep: n }),
}))
