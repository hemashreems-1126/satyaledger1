// Run: npm test   (bundles the TypeScript engine with esbuild, then checks the maths)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const root = path.dirname(path.dirname(url.fileURLToPath(import.meta.url)))
const out = path.join(root, 'node_modules', '.tmp-test.mjs')
fs.writeFileSync(path.join(root, 'node_modules', '.tmp-entry.ts'),
  `export * from '${root}/src/data/engine'; export * from '${root}/src/data/upload'; export { PROFILES } from '${root}/src/data/profiles'`)
await build({ entryPoints: [path.join(root, 'node_modules', '.tmp-entry.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const E = await import(out)
const base = JSON.parse(fs.readFileSync(path.join(root, 'public/data/base2022.json'), 'utf8'))
const P = E.PROFILES[0]
const S = E.seriesFromProfile(P, base)

test('energy balance holds every hour: load = solar used + grid + diesel', () => {
  for (let i = 0; i < S.n; i += 7) {
    const h = E.computeHour(S, P, i)
    assert.ok(Math.abs(h.load - (h.solarUsed + h.grid + h.diesel)) < 1e-6, 'hour ' + i)
    assert.ok(h.export >= 0 && h.grid >= 0 && h.diesel >= 0)
  }
})
test('emission formulas', () => {
  const i = 4000, h = E.computeHour(S, P, i)
  assert.ok(Math.abs(h.co2Grid - h.grid * S.ef[i]) < 1e-9)
  assert.ok(Math.abs(h.co2Diesel - (h.litresOld + h.litresNew) * 2.68) < 1e-9)
})
test('grid outage moves supply to diesel and grid stops', () => {
  const h = E.computeHour(S, P, 73 * 24 + 20, { forceOutage: true })
  assert.equal(h.grid, 0); assert.ok(h.diesel > 0)
})
test('VVCE solar health ≈ 87% of the 1645 kWh/kWp benchmark', () => {
  const y = E.yearSummary(S, P)
  const health = y.t.solar / (P.kwp * P.benchmark)
  assert.ok(health > 0.85 && health < 0.9, String(health))
})
test('hourly share never exceeds bill share', () => {
  const y = E.yearSummary(S, P, { extraKwp: 300 })
  assert.ok(y.hourlyShare <= y.billShare + 1e-9); assert.ok(y.hiddenT > 0)
})
test('load shifting keeps total energy the same', () => {
  const a = E.totals(S, P), b = E.totals(S, P, 0, S.n, { shift: 0.3 })
  assert.ok(Math.abs(a.load - b.load) / a.load < 0.002)
})
test('daily limit = usual same-weekday use − 10 %', () => {
  const l = E.dailyLimit(S, P, 73)
  assert.ok(Math.abs(l.kwh - l.usualKwh * 0.9) < 1e-6)
})
test('missing hours are flagged, not silently filled', () => {
  assert.equal(S.solarFlag.filter(f => f === 'X').length, 6)
  const g = E.gapMethods(S, P, base, 73 * 24 + 11)
  assert.equal(g.methods.length, 3); assert.ok(g.range[0] <= g.range[1])
})
test('ledger detects a changed record and the exact hour', async () => {
  const small = { ...S, n: 200 }
  const recs = await E.buildLedger(small, P)
  assert.equal(await E.verifyLedger(recs), -1)
  recs[120] = { ...recs[120], grid: recs[120].grid * 0.6 }
  assert.equal(await E.verifyLedger(recs), 120)
})
test('upload: 15-min kW from several inverters, duplicates, IST hours, gaps', () => {
  let csv = 'DATE_TIME,SOURCE_KEY,AC_POWER\n'
  for (const inv of ['A', 'B']) for (let m = 0; m < 24 * 4; m++) {
    if (m === 70) continue // a gap (17:30)
    const hh = String(Math.floor(m / 4)).padStart(2, '0'), mm = String((m % 4) * 15).padStart(2, '0')
    csv += `01-03-2026 ${hh}:${mm},${inv},10\n`
    if (m === 10) csv += `01-03-2026 ${hh}:${mm},${inv},10\n` // duplicate
  }
  const r = E.hourlyFromMeter(csv, 'solar')
  assert.equal(r.rep.duplicates, 2)
  const noon = new Date(2026, 2, 1, 12).getTime()
  assert.ok(Math.abs(r.map.get(noon) - 20) < 1e-9) // 2 inverters × 10 kW × 1 h
  for (const k of r.map.keys()) assert.equal(new Date(k).getMinutes(), 0)
})
test('diesel log with separate date and time columns', () => {
  const r = E.dieselFromLog('Generator,Date,Start,Stop,Litres,kWh\nOld DG,04-03-2026,19:00,21:00,60,200\n')
  assert.equal(r.per['Old DG'].hrs, 2)
  const t = new Date(2026, 2, 4, 19).getTime(); assert.ok(Math.abs(r.kwh.get(t) - 100) < 1e-9)
})
