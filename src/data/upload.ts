import type { Series, Flag } from './engine'

// Reads real meter exports (CSV). Handles: any interval (5/15/60 min), energy (kWh), power (kW),
// running meter totals, several inverters/meters in one file, and a diesel run log.
export interface ParseReport { kind: string; rows: number; hours: number; duplicates: number; missing: number; negatives: number; unit: string; note: string }

const H = 3600_000
/** Floor to the local clock hour (IST is +5:30, so UTC flooring would split hours). */
const hourKey = (t: number) => { const d = new Date(t); d.setMinutes(0, 0, 0); return d.getTime() }

export function parseCSV(text: string): string[][] {
  const rows: string[][] = []; let cur = '', row: string[] = [], q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c }
    else if (c === '"') q = true
    else if (c === ',' || c === ';' || c === '\t') { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = [] }
    else cur += c
  }
  row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row)
  return rows
}

export function parseTime(v: string): number | null {
  if (!v) return null
  const s = v.trim()
  let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})[ T]?(\d{1,2})?:?(\d{2})?/) // dd-mm-yyyy hh:mm
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime()
  m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T]?(\d{1,2})?:?(\d{2})?/)       // yyyy-mm-dd hh:mm
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime()
  const t = Date.parse(s); return isNaN(t) ? null : t
}
const num = (v: string) => { const x = parseFloat(String(v).replace(/[,\s₹]/g, '')); return isFinite(x) ? x : NaN }
const find = (hd: string[], pats: RegExp[], not?: RegExp) => {
  for (const p of pats) { const k = hd.findIndex(h => p.test(h) && !(not && not.test(h))); if (k >= 0) return k }
  return -1
}

/** Turn a meter file into kWh per hour, keyed by hour epoch. */
export function hourlyFromMeter(text: string, kind: 'solar' | 'grid'): { map: Map<number, number>; rep: ParseReport } {
  const rows = parseCSV(text); const hd = rows[0].map(h => h.toLowerCase().trim())
  const tc = find(hd, [/date.?time|timestamp|^time$|^date$|reading.?time|datetime/, /date|time/])
  const idc = find(hd, [/source.?key|inverter.?(id|no|name)|meter.?(id|no)|device.?id|serial|^inverter$|^meter$|^device$/], /kwh|reading|power|energy|yield/)
  let vc = kind === 'solar'
    ? find(hd, [/ac.?power|ac.?kw/, /energy|kwh|yield|generation/, /power|kw/], /dc|daily|total.?yield/)
    : find(hd, [/import|kwh.?imp/, /energy|kwh|consumption|units/, /reading/, /power|kw/], /export/)
  if (vc < 0) vc = hd.findIndex((_, k) => k !== tc && k !== idc && !isNaN(num(rows[1]?.[k])))
  const expC = kind === 'grid' ? find(hd, [/export/]) : -1
  const name = hd[vc] || ''
  const isPower = /power|\bkw\b|kw\)|\(kw|_kw$/.test(name) && !/kwh/.test(name)
  const groups = new Map<string, [number, number, number][]>()
  let negatives = 0
  for (const r of rows.slice(1)) {
    const t = parseTime(r[tc]); const v = num(r[vc]); if (t == null || isNaN(v)) continue
    if (v < 0) negatives++
    const g = idc >= 0 ? r[idc] : '_'; if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push([t, v, expC >= 0 ? num(r[expC]) || 0 : 0])
  }
  const map = new Map<number, number>(); let dup = 0, unit = isPower ? 'kW (power) → kWh' : 'kWh'
  for (const pts of groups.values()) {
    pts.sort((a, b) => a[0] - b[0])
    const seen = new Set<number>(); const clean = pts.filter(p => (seen.has(p[0]) ? (dup++, false) : (seen.add(p[0]), true)))
    const step = clean.length > 1 ? median(clean.slice(1, 200).map((p, k) => p[0] - clean[k][0])) : H
    const mono = clean.length > 3 && clean.every((p, k) => k === 0 || p[1] >= clean[k - 1][1] - 1e-9) && clean[clean.length - 1][1] > 50
    if (mono && !isPower) unit = 'running total → kWh'
    clean.forEach((p, k) => {
      let e: number
      if (mono && !isPower) e = k === 0 ? 0 : p[1] - clean[k - 1][1]
      else if (isPower) e = p[1] * (step / H)
      else e = p[1]
      e -= p[2] // net out exports in an import/export grid file
      const hk = hourKey(p[0])
      map.set(hk, (map.get(hk) || 0) + Math.max(0, e))
    })
  }
  const keys = [...map.keys()].sort((a, b) => a - b)
  const span = keys.length ? (keys[keys.length - 1] - keys[0]) / H + 1 : 0
  return { map, rep: { kind, rows: rows.length - 1, hours: map.size, duplicates: dup, missing: Math.max(0, span - map.size), negatives, unit,
    note: `${groups.size} meter${groups.size > 1 ? 's' : ''} · column "${hd[vc]}"` } }
}

/** Diesel: an event log (Generator, Start, Stop, Litres, kWh) or an hourly file. Returns kWh and litres by hour. */
export function dieselFromLog(text: string) {
  const rows = parseCSV(text); const hd = rows[0].map(h => h.toLowerCase().trim())
  const sc = find(hd, [/^start|start.?time/]), ec = find(hd, [/^stop|stop.?time|^end/])
  const kc = find(hd, [/kwh|energy|units/]), lc = find(hd, [/litre|liter|fuel|^l$/])
  const gc = find(hd, [/gen|dg|set/], /kwh|litre/)
  const dc = find(hd, [/^date$|^day$|run.?date/])
  const tm = (r: string[], c: number) => { const v = (r[c] || '').trim(); return /^\d{1,2}:\d{2}/.test(v) && dc >= 0 ? parseTime(r[dc] + ' ' + v) : parseTime(v) }
  const kwh = new Map<number, number>(); const litres = new Map<number, number>(); const per: Record<string, { kwh: number; l: number; hrs: number }> = {}
  for (const r of rows.slice(1)) {
    const s = tm(r, sc); let e = tm(r, ec); if (s == null || e == null) continue
    if (e <= s) e += 86400000 // run past midnight
    const k = num(r[kc]) || 0, l = num(r[lc]) || 0, hrs = (e - s) / H
    const g = (gc >= 0 ? r[gc] : 'DG').trim(); per[g] = per[g] || { kwh: 0, l: 0, hrs: 0 }; per[g].kwh += k; per[g].l += l; per[g].hrs += hrs
    for (let t = hourKey(s); t < e; t += H) {
      const ov = (Math.min(e, t + H) - Math.max(s, t)) / (e - s)
      kwh.set(t, (kwh.get(t) || 0) + k * ov); litres.set(t, (litres.get(t) || 0) + l * ov)
    }
  }
  return { kwh, litres, per, rep: { kind: 'diesel', rows: rows.length - 1, hours: kwh.size, duplicates: 0, missing: 0, negatives: 0, unit: 'run log → kWh', note: `${Object.keys(per).length} generators` } as ParseReport }
}

const median = (a: number[]) => { const b = a.filter(x => x > 0).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : H }

/** Apply uploaded data onto a series. Uploaded hours become MEASURED, gaps become MISSING (never silently filled). */
export function applyUpload(s: Series, solar?: Map<number, number>, grid?: Map<number, number>, diesel?: Map<number, number>): Series {
  const all = [solar, grid, diesel].filter(Boolean) as Map<number, number>[]
  let lo = Infinity, hi = -Infinity
  for (const m of all) for (const k of m.keys()) { lo = Math.min(lo, k); hi = Math.max(hi, k) }
  if (!isFinite(lo)) return s
  const start = new Date(lo); start.setHours(0, 0, 0, 0)
  const N = Math.min(2 * 8784, (Math.floor((hi - start.getTime()) / H / 24) + 1) * 24)
  // map base shapes by day-of-year + hour
  const pick = (arr: number[], t: number) => { const d = new Date(t); const j = new Date(d.getFullYear(), 0, 1).getTime(); const idx = Math.floor((t - j) / H) % s.n; return arr[(idx + s.n) % s.n] }
  const ns: Series = { start: start.getTime(), n: N, solar: [], load: [], ef: [], outage: [], dieselIn: [], solarFlag: [], loadFlag: [], range: {},
    source: { solar: solar ? 'Uploaded meter file' : s.source.solar, load: grid ? 'Uploaded grid file (load = grid + solar used)' : s.source.load, diesel: diesel ? 'Uploaded DG log' : s.source.diesel } }
  for (let i = 0; i < N; i++) {
    const t = start.getTime() + i * H
    let sv = pick(s.solar, t), sf: Flag = 'E'
    if (solar) { if (solar.has(t)) { sv = solar.get(t)!; sf = 'M' } else { const hr = new Date(t).getHours(); if (hr >= 7 && hr <= 17) { sv = 0; sf = 'X' } else { sv = 0; sf = 'M' } } }
    const dv = diesel ? (diesel.get(t) || 0) : null
    let lv = pick(s.load, t), lf: Flag = 'S'
    if (grid && grid.has(t)) { lv = grid.get(t)! + sv + (dv || 0); lf = 'M' }
    ns.solar.push(sv); ns.solarFlag.push(sf); ns.load.push(lv); ns.loadFlag.push(lf)
    ns.ef.push(pick(s.ef, t)); ns.outage.push(diesel ? ((dv || 0) > 0 ? 1 : 0) : pick(s.outage, t)); ns.dieselIn.push(dv)
  }
  return ns
}
