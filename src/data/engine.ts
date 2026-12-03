import type { Profile } from './profiles'

export const DIESEL_KG_PER_L = 2.68          // IPCC default for diesel, kg CO2 per litre
export const CEA_ANNUAL_EF = 0.7167          // CEA CO2 Baseline v19, FY2022-23, kg/kWh
export const TARIFF = 8.5                    // ₹ per grid kWh (assumption)
export const DIESEL_PRICE = 95               // ₹ per litre (assumption)

// M measured · E estimated (approved) · S simulated/demo · X missing · R unresolved range
export type Flag = 'M' | 'E' | 'S' | 'X' | 'R'

export interface Base { start: string; solarPerKwp: number[]; loadShape: number[]; gridEf: number[]; outage: number[] }

export interface Series {
  start: number            // epoch ms of hour 0 (local time)
  n: number
  solar: number[]          // kWh per hour (0 where missing)
  load: number[]           // kWh per hour
  ef: number[]             // kg CO2 / kWh grid
  outage: number[]         // 1 = grid down
  dieselIn: (number | null)[] // measured diesel kWh, or null = derive from outage
  solarFlag: Flag[]
  loadFlag: Flag[]
  range: Record<number, [number, number]> // unresolved hours: [low, high]
  source: { solar: string; load: string; diesel: string }
}

export interface Hour {
  i: number; t: number; solar: number; solarUsed: number; export: number; load: number
  grid: number; diesel: number; dieselOld: number; dieselNew: number; litresOld: number; litresNew: number
  ef: number; co2Grid: number; co2Diesel: number; co2: number; outage: boolean; flag: Flag
}

export type DgStrategy = 'split' | 'newFirst' | 'oldFirst'

export interface Options { efficiency?: number; shift?: number; extraKwp?: number; dg?: DgStrategy; offLoads?: number; forceOutage?: boolean }

const H = 3600_000
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
export const fmtHour = (t: number) => String(new Date(t).getHours()).padStart(2, '0') + ':00'

/** Build an hourly series for a campus profile from the shared real/estimated base shapes. */
export function seriesFromProfile(p: Profile, b: Base): Series {
  const n = b.solarPerKwp.length
  const solar = b.solarPerKwp.map(v => v * p.kwp * (p.health / 0.874))
  const load = b.loadShape.map(v => v * p.avgLoadKw)
  const solarFlag: Flag[] = new Array(n).fill('E')
  const s: Series = {
    start: new Date(b.start).getTime(), n, solar, load, ef: b.gridEf.slice(), outage: b.outage.slice(),
    dieselIn: new Array(n).fill(null), solarFlag, loadFlag: new Array(n).fill('S'), range: {},
    source: { solar: 'Estimated · NASA POWER sunshine × kWp', load: 'Demo load', diesel: 'Demo · from outage hours' },
  }
  // A few real-world style gaps so the honest-gap workflow can be shown (meter offline hours).
  for (const [doy, hrs] of [[73, [10, 11, 12]], [188, [13]], [306, [9, 10]]] as [number, number[]][]) {
    for (const hr of hrs) { const i = doy * 24 + hr; if (i < n) { s.solarFlag[i] = 'X'; s.solar[i] = 0 } }
  }
  return s
}

/** Core hourly calculation. Every number on screen comes from here. */
export function computeHour(s: Series, p: Profile, i: number, o: Options = {}): Hour {
  const kwpScale = 1 + (o.extraKwp || 0) / p.kwp
  let solar = s.solar[i] * kwpScale
  if (s.solarFlag[i] === 'R' && s.range[i]) solar = (s.range[i][0] + s.range[i][1]) / 2 * kwpScale
  let load = s.load[i] * (1 - (o.efficiency || 0))
  const hr = new Date(s.start + i * H).getHours()
  const shift = o.shift || 0
  if (shift) { // move a share of evening flexible load (18–22h) into sunny hours (11–15h), same total energy
    const dayStart = i - hr
    if (hr >= 18 && hr <= 22) load -= s.load[i] * shift
    if (hr >= 11 && hr <= 15) { let moved = 0; for (let k = 18; k <= 22; k++) moved += (s.load[dayStart + k] || 0) * shift; load += moved / 5 }
  }
  load = Math.max(0, load - (o.offLoads || 0))
  const solarUsed = Math.min(solar, load)
  const exp = solar - solarUsed
  const need = load - solarUsed
  const out = !!o.forceOutage || s.outage[i] === 1
  let diesel = s.dieselIn[i] ?? (out ? need : 0)
  diesel = Math.min(diesel, need)
  const grid = out ? 0 : Math.max(need - diesel, 0)
  // Split diesel between generators
  const [g0, g1] = p.gens
  let dOld = 0, dNew = 0
  const strat = o.dg || 'split'
  if (strat === 'split') { dOld = diesel * g0.share; dNew = diesel * g1.share }
  else {
    const capNew = g1.kva * 0.8, capOld = g0.kva * 0.8
    if (strat === 'newFirst') { dNew = Math.min(diesel, capNew); dOld = diesel - dNew }
    else { dOld = Math.min(diesel, capOld); dNew = diesel - dOld }
  }
  const litresOld = dOld * g0.lpk, litresNew = dNew * g1.lpk
  const co2Grid = grid * s.ef[i]
  const co2Diesel = (litresOld + litresNew) * DIESEL_KG_PER_L
  return { i, t: s.start + i * H, solar, solarUsed, export: exp, load, grid, diesel, dieselOld: dOld, dieselNew: dNew,
    litresOld, litresNew, ef: s.ef[i], co2Grid, co2Diesel, co2: co2Grid + co2Diesel, outage: out, flag: s.solarFlag[i] }
}

export interface Totals { solar: number; solarUsed: number; export: number; load: number; grid: number; diesel: number
  litres: number; litresOld: number; litresNew: number; dieselOld: number; dieselNew: number; co2: number; co2Grid: number; co2Diesel: number; hours: number }
export const zero = (): Totals => ({ solar: 0, solarUsed: 0, export: 0, load: 0, grid: 0, diesel: 0, litres: 0, litresOld: 0, litresNew: 0, dieselOld: 0, dieselNew: 0, co2: 0, co2Grid: 0, co2Diesel: 0, hours: 0 })
export function add(t: Totals, h: Hour) {
  t.solar += h.solar; t.solarUsed += h.solarUsed; t.export += h.export; t.load += h.load; t.grid += h.grid; t.diesel += h.diesel
  t.litresOld += h.litresOld; t.litresNew += h.litresNew; t.litres += h.litresOld + h.litresNew
  t.dieselOld += h.dieselOld; t.dieselNew += h.dieselNew
  t.co2 += h.co2; t.co2Grid += h.co2Grid; t.co2Diesel += h.co2Diesel; t.hours++
}
export function totals(s: Series, p: Profile, from = 0, to = s.n, o: Options = {}): Totals {
  const t = zero(); for (let i = from; i < Math.min(to, s.n); i++) add(t, computeHour(s, p, i, o)); return t
}

/** Year summary incl. the "hidden carbon" of yearly averaging. */
export function yearSummary(s: Series, p: Profile, o: Options = {}) {
  const t = totals(s, p, 0, s.n, o)
  const billShare = Math.min(t.solar, t.load) / t.load      // yearly bill view: all solar counted against all load
  const hourlyShare = t.solarUsed / t.load                   // honest: only solar used in the same hour
  const avgEf = t.co2Grid / Math.max(t.grid, 1)
  const hiddenT = (billShare - hourlyShare) * t.load * avgEf / 1000
  const missing = s.solarFlag.filter(f => f === 'X').length
  const unresolved = s.solarFlag.filter(f => f === 'R').length
  return { t, billShare, hourlyShare, hiddenT, avgEf, missing, unresolved }
}

export function dayIndex(s: Series, i: number) { return Math.floor(i / 24) }

/** Daily smart limit: usual grid use for the same weekday in the same month, minus 10 %. */
export function dailyLimit(s: Series, p: Profile, day: number, cut = 0.10) {
  const d0 = new Date(s.start + day * 24 * H)
  let kwh = 0, co2 = 0, c = 0
  for (let d = 0; d < s.n / 24; d++) {
    if (d === day) continue
    const dt = new Date(s.start + d * 24 * H)
    if (dt.getDay() === d0.getDay() && dt.getMonth() === d0.getMonth()) {
      const t = totals(s, p, d * 24, d * 24 + 24); kwh += t.grid; co2 += t.co2; c++
    }
  }
  c = Math.max(c, 1)
  return { kwh: kwh / c * (1 - cut), co2: co2 / c * (1 - cut), usualKwh: kwh / c, usualCo2: co2 / c }
}

/** Gap-filling methods for the Approve / Reject loop. No method can be typed in by a person. */
export function gapMethods(s: Series, p: Profile, b: Base, i: number) {
  const hr = i % 24
  const near: number[] = []
  for (let k = -7; k <= 7; k++) { const j = i + k * 24; if (k && j >= 0 && j < s.n && (s.solarFlag[j] === 'M' || s.solarFlag[j] === 'E')) near.push(s.solar[j]) }
  const m1 = near.length ? near.reduce((a, v) => a + v, 0) / near.length : 0
  const m2 = (b.solarPerKwp[i] || 0) * p.kwp * (p.health / 0.874)
  // Pattern model: same-day ratio of measured to weather-expected, applied to this hour
  let num = 0, den = 0
  const d0 = i - hr
  for (let k = 7; k <= 17; k++) { const j = d0 + k; if (j !== i && s.solarFlag[j] !== 'X' && s.solarFlag[j] !== 'R') { num += s.solar[j]; den += (b.solarPerKwp[j] || 0) * p.kwp * (p.health / 0.874) } }
  const ratio = den > 0 ? num / den : 1
  const m3 = m2 * ratio
  const vals = [m1, m2, m3]
  return {
    methods: [
      { name: 'Same hour, nearby days', value: m1 },
      { name: 'Weather model · NASA sunshine × kWp', value: m2 },
      { name: 'Pattern model · same-day ratio', value: m3 },
    ],
    range: [Math.min(...vals) * 0.9, Math.max(...vals) * 1.1] as [number, number],
  }
}

// ---------- SHA-256 ledger ----------
export interface LedgerRec { i: number; t: number; solar: number; solarUsed: number; grid: number; export: number; diesel: number; litres: number; co2: number; renew: number; flag: Flag; hash: string; prev: string }

export async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}
export const recText = (r: Omit<LedgerRec, 'hash'>) =>
  [r.i, r.t, r.solar.toFixed(3), r.solarUsed.toFixed(3), r.grid.toFixed(3), r.export.toFixed(3), r.diesel.toFixed(3), r.litres.toFixed(3), r.co2.toFixed(3), r.flag, r.prev].join('|')

export async function buildLedger(s: Series, p: Profile): Promise<LedgerRec[]> {
  const out: LedgerRec[] = []
  let prev = 'GENESIS'
  for (let i = 0; i < s.n; i++) {
    const h = computeHour(s, p, i)
    const base = { i, t: h.t, solar: h.solar, solarUsed: h.solarUsed, grid: h.grid, export: h.export, diesel: h.diesel,
      litres: h.litresOld + h.litresNew, co2: h.co2, renew: h.load ? h.solarUsed / h.load : 0, flag: h.flag, prev }
    const hash = await sha256(recText(base))
    out.push({ ...base, hash }); prev = hash
  }
  return out
}
/** Returns index of first record whose hash no longer matches, or -1. */
export async function verifyLedger(recs: LedgerRec[]): Promise<number> {
  let prev = 'GENESIS'
  for (const r of recs) {
    if (r.prev !== prev) return r.i
    const h = await sha256(recText(r))
    if (h !== r.hash) return r.i
    prev = r.hash
  }
  return -1
}
export function monthSeals(recs: LedgerRec[]) {
  const seals: { month: number; label: string; hash: string; lastIndex: number }[] = []
  for (let k = 0; k < recs.length; k++) {
    const m = new Date(recs[k].t).getMonth(), nm = k + 1 < recs.length ? new Date(recs[k + 1].t).getMonth() : -1
    if (m !== nm) seals.push({ month: m, label: new Date(recs[k].t).toLocaleString('en-IN', { month: 'short' }), hash: recs[k].hash, lastIndex: k })
  }
  return seals
}
