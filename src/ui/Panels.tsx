import { useEffect, useMemo, useState } from 'react'
import { X, ShieldCheck, ShieldAlert, Upload, Check, XCircle, FileDown, Lock, Info, Database } from 'lucide-react'
import { useApp } from '../store'
import { useHour, useDay, useYear, NON_ESSENTIAL_KW } from './useData'
import { DayChart, Gauge, Bar } from './charts'
import { C } from '../three/Campus'
import { totals, computeHour, gapMethods, fmtDate, fmtHour, sha256, seriesFromProfile, DIESEL_KG_PER_L, TARIFF, DIESEL_PRICE, CEA_ANNUAL_EF, type Options } from '../data/engine'
import { hourlyFromMeter, dieselFromLog, applyUpload } from '../data/upload'
import { api, type DbEvent } from '../data/api'

const fmt = (v: number, d = 0) => (isFinite(v) ? v : 0).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d })
const TITLES: Record<string, [string, string]> = {
  solar: ['Solar Intelligence', 'Hour-matched solar share · health vs Mysuru benchmark'],
  grid: ['Grid Control', 'Daily smart limit · only non-essential loads switch off'],
  diesel: ['Diesel Intelligence', 'Old vs new generator · own fuel + energy meter each'],
  surplus: ['Solar Surplus', 'Use noon surplus on campus · no seasonal battery'],
  ledger: ['Carbon Ledger', 'Approve / Reject only · SHA-256 chain · outside seal'],
  data: ['Data Centre', 'Upload real meter files · every number recalculates'],
  plan: ['Action Centre', 'Reduction plan · before and after'],
}

export function PanelHost() {
  const panel = useApp(s => s.panel), open = useApp(s => s.open)
  if (!panel) return null
  const [t, sub] = TITLES[panel]
  return (
    <section className="panel glass" aria-label={t}>
      <div className="ph"><div><h2>{t}</h2><p>{sub}</p></div><button className="icon" aria-label="Close panel" onClick={() => open(null)}><X size={18} /></button></div>
      <div className="pb">
        {panel === 'solar' && <SolarP />}{panel === 'grid' && <GridP />}{panel === 'diesel' && <DieselP />}
        {panel === 'surplus' && <SurplusP />}{panel === 'ledger' && <LedgerP />}{panel === 'data' && <DataP />}{panel === 'plan' && <PlanP />}
      </div>
    </section>
  )
}

const Stat = ({ l, v, s, c }: { l: string; v: string; s?: string; c?: string }) => <div className="stat"><span>{l}</span><b style={{ color: c }}>{v}</b>{s && <small>{s}</small>}</div>

/* ---------------- SOLAR ---------------- */
function SolarP() {
  const profile = useApp(s => s.profile), day = useDay(), year = useYear(), hour = useApp(s => s.hour)
  if (!day || !year) return null
  const expected = profile.kwp * profile.benchmark
  const actual = year.t.solar
  const health = actual / expected
  const blocks = Math.round(health * 10)
  return <>
    <div className="row2">
      <Stat l="Solar share · hour by hour" v={fmt(year.hourlyShare * 100, 1) + '%'} s="solar used in the same hour" c={C.save} />
      <Stat l="Solar share · yearly bill" v={fmt(year.billShare * 100, 1) + '%'} s={`hides ${fmt(year.hiddenT, 1)} t CO₂ / yr`} c={C.co2} />
    </div>
    {year.hiddenT < 0.5 && <p className="note"><Info size={13} />Today solar never exceeds campus load, so yearly and hourly views agree. With the planned +{year.planKwp} kWp, a yearly bill would claim <b>{fmt(year.billSharePlan * 100, 1)}%</b> solar but only <b>{fmt(year.hourlySharePlan * 100, 1)}%</b> is real hour by hour — <b>{fmt(year.hiddenPlanT, 1)} t CO₂</b> a year would be hidden.</p>}
    <h3>Solar health · {profile.kwp} kWp</h3>
    <div className="blocks" role="img" aria-label={`${blocks} of 10 expected units generated`}>
      {Array.from({ length: 10 }).map((_, k) => <i key={k} className={k < blocks ? 'on' : 'gap'} />)}
    </div>
    <div className="row3">
      <Stat l="Expected / yr" v={fmt(expected / 1000, 1) + ' MWh'} s={`${profile.benchmark} kWh/kWp · VVCE study`} />
      <Stat l="Actual / yr" v={fmt(actual / 1000, 1) + ' MWh'} s="estimated until meter upload" />
      <Stat l="Health" v={fmt(health * 100, 1) + '%'} s={health < 0.8 ? 'below 80% → inspect' : 'above 80% · OK'} c={health < 0.8 ? C.co2 : C.save} />
    </div>
    <p className="note"><Info size={13} /> A shortfall against the benchmark is energy that was <b>never generated</b> (weather, dust, heat, shade), not energy lost after generation.</p>
    <h3>Today · solar vs load</h3>
    <DayChart hours={day.hours} now={hour % 24} />
    <div className="legend"><span style={{ ['--c' as any]: C.solar }}>Solar used</span><span style={{ ['--c' as any]: C.grid }}>Grid</span><span style={{ ['--c' as any]: C.diesel }}>Diesel</span><span style={{ ['--c' as any]: '#eef4f0' }}>Load</span></div>
    <div className="row3">
      <Stat l="Generated today" v={fmt(day.full.solar, 0) + ' kWh'} c={C.solar} />
      <Stat l="Used on campus" v={fmt(day.full.solarUsed, 0) + ' kWh'} />
      <Stat l="Surplus" v={fmt(day.full.export, 0) + ' kWh'} c={C.save} />
    </div>
    <p className="cite">Benchmark: Raghavendra D. & B. Sadashive Gowda, VVCE, Engineering Review 2025 (doi 10.30765/er.2796). Supporting: 1 kW rooftop PV feasibility for Mysuru, J. Thermal Eng. 2025.</p>
  </>
}

/* ---------------- GRID ---------------- */
function GridP() {
  const day = useDay(), year = useYear(), series = useApp(s => s.series), profile = useApp(s => s.profile)
  const off = useApp(s => s.offLoadsApplied), setOff = useApp(s => s.setOffLoads), h = useHour()
  const [cap, setCap] = useState<number | null>(null)
  const capT = cap ?? Math.round((year?.t.co2 || 0) / 1000 * 0.8)
  const capDate = useMemo(() => {
    if (!series) return null; let c = 0
    for (let i = 0; i < series.n; i++) { c += computeHour(series, profile, i).co2; if (c / 1000 >= capT) return series.start + i * 3600000 }
    return null
  }, [series, profile, capT])
  const overDays = useMemo(() => {
    if (!series || !day) return 0; const m = new Date(series.start + day.d0 * 3600000).getMonth(); let n = 0
    for (let d = 0; d < series.n / 24; d++) { const t = series.start + d * 86400000; if (new Date(t).getMonth() !== m) continue; if (totals(series, profile, d * 24, d * 24 + 24).grid > day.lim.kwh) n++ }
    return n
  }, [series, profile, day?.d0, day?.lim.kwh])
  if (!day || !year) return null
  const f = day.soFar.grid / day.lim.kwh
  const status = f >= 1 ? 'Limit reached · relay signal sent (simulated)' : f >= 0.8 ? '80% · alert sent to admin' : 'Within today\'s limit'
  return <>
    <div className="gauges">
      <Gauge value={day.soFar.grid} max={day.lim.kwh} label="Grid today" unit="kWh" />
      <Gauge value={day.soFar.co2} max={day.lim.co2} label="CO₂ today" unit="kg" />
    </div>
    <div className={'status ' + (f >= 1 ? 'red' : f >= 0.8 ? 'amber' : 'green')}>{status}</div>
    <p className="small">Limit = usual use for this weekday and month ({fmt(day.lim.usualKwh)} kWh) − 10%. Evening grid power is dirtier ({fmt(h.ef, 2)} kg/kWh now), so the CO₂ limit runs out faster at night.</p>
    <h3>Loads at 100%</h3>
    <ul className="loads">
      {[['AC in empty rooms', 12, false], ['EV charging', 5, false], ['Water pumps', 5, false], ['Labs & servers', 0, true], ['Lifts & fire safety', 0, true], ['Hostel lights', 0, true]].map(([n, kw, ess]) =>
        <li key={n as string} className={ess ? 'ess' : off ? 'offd' : ''}><span>{ess ? <Lock size={13} /> : null}{n as string}</span><b>{ess ? 'never cut' : off ? 'OFF' : `${kw} kW`}</b></li>)}
    </ul>
    <div className="btnrow">
      <button className="btn" onClick={() => setOff(!off)}>{off ? 'Restore loads' : `Send relay signal (−${NON_ESSENTIAL_KW} kW)`}</button>
    </div>
    <p className="small">Physical switching needs smart relays (phase 2). Here it is simulated; essential loads are never touched. Overrides are sealed with who and why.</p>
    <h3>Yearly cap</h3>
    <label className="slider"><span>CO₂ cap <b>{capT} t</b></span><input type="range" min={Math.round(year.t.co2 / 2000)} max={Math.round(year.t.co2 / 1000 * 1.1)} value={capT} onChange={e => setCap(+e.target.value)} /></label>
    <div className="row3">
      <Stat l="This year" v={fmt(year.t.co2 / 1000, 1) + ' t'} c={C.co2} />
      <Stat l="Cap reached" v={capDate ? fmtDate(capDate) : 'not reached'} c={capDate ? C.solar : C.save} />
      <Stat l="Days over limit" v={String(overDays)} s="this month" />
    </div>
  </>
}

/* ---------------- DIESEL ---------------- */
function DieselP() {
  const series = useApp(s => s.series), profile = useApp(s => s.profile)
  const [load, setLoad] = useState(60)
  const res = useMemo(() => {
    if (!series) return null
    const split = totals(series, profile, 0, series.n, { dg: 'split' }), nf = totals(series, profile, 0, series.n, { dg: 'newFirst' })
    let hOld = 0, hNew = 0; for (let i = 0; i < series.n; i++) { const h = computeHour(series, profile, i); if (h.dieselOld > 0) hOld++; if (h.dieselNew > 0) hNew++ }
    return { split, nf, hOld, hNew }
  }, [series, profile])
  if (!res) return null
  const [g0, g1] = profile.gens
  const curve = (lpk: number) => lpk * (1 + 0.6 * Math.pow(1 - load / 100, 2)) // configured curve: worse at low load
  const save = res.split.litres - res.nf.litres
  return <>
    <div className="gens">
      {[{ g: g0, kwh: res.split.dieselOld, l: res.split.litresOld, h: res.hOld, c: '#b5835c' }, { g: g1, kwh: res.split.dieselNew, l: res.split.litresNew, h: res.hNew, c: '#5fa07f' }].map(({ g, kwh, l, h, c }) =>
        <div className="gen" key={g.id} style={{ borderColor: c }}>
          <b>{g.name} · {g.kva} kVA</b><small>{g.note}</small>
          <div className="fuel"><i style={{ height: Math.min(100, l / Math.max(res.split.litresOld, 1) * 100) + '%', background: c }} /></div>
          <dl><dt>Energy</dt><dd>{fmt(kwh)} kWh</dd><dt>Diesel</dt><dd>{fmt(l)} L</dd><dt>Run hours</dt><dd>{h}</dd>
            <dt>L / kWh</dt><dd>{g.lpk.toFixed(2)}</dd><dt>CO₂</dt><dd>{fmt(l * DIESEL_KG_PER_L)} kg</dd><dt>CO₂ / kWh</dt><dd>{(g.lpk * DIESEL_KG_PER_L).toFixed(2)} kg</dd></dl>
        </div>)}
    </div>
    <div className="status green">Run the new generator first → −{fmt(save)} L and −{fmt(save * DIESEL_KG_PER_L)} kg CO₂ a year</div>
    <label className="slider"><span>Operating load <b>{load}%</b></span><input type="range" min={20} max={100} value={load} onChange={e => setLoad(+e.target.value)} /></label>
    <div className="row2">
      <Stat l={g0.name + ' at this load'} v={curve(g0.lpk).toFixed(3) + ' L/kWh'} c={C.diesel} />
      <Stat l={g1.name + ' at this load'} v={curve(g1.lpk).toFixed(3) + ' L/kWh'} c={C.save} />
    </div>
    <p className="small">CO₂ = litres × {DIESEL_KG_PER_L} kg (same per litre for both; the new set burns fewer litres per kWh). Rates and the load curve are <b>configured placeholders</b> until each generator's fuel-flow and energy meters report. Emission particles in 3D show calculated, not measured, exhaust. CPCB IV+ applies to new gensets; KSPCB 2023 asks older sets to retrofit.</p>
  </>
}

/* ---------------- SURPLUS ---------------- */
function SurplusP() {
  const dayBase = useDay(), series = useApp(s => s.series), profile = useApp(s => s.profile), hour = useApp(s => s.hour)
  const [planned, setPlanned] = useState(true)
  const extra = planned ? Math.round(profile.kwp * 2) : 0
  const day = useMemo(() => {
    if (!series || !dayBase) return null
    const full = totals(series, profile, dayBase.d0, dayBase.d0 + 24, { extraKwp: extra })
    return { ...dayBase, full }
  }, [series, profile, dayBase, extra])
  const caps = [['Water pumps', 30], ['Hostel washing machines', 15], ['Hostel water heating', 25], ['EV charging', 12], ['Ice / chilled-water storage', 40]] as [string, number][]
  const [alloc, setAlloc] = useState<number[]>(caps.map(() => 0))
  const seasonal = useMemo(() => {
    if (!series) return 0; let e = 0
    for (let i = 0; i < series.n; i++) { const m = new Date(series.start + i * 3600000).getMonth(); if (m >= 2 && m <= 4) e += computeHour(series, profile, i, { extraKwp: extra }).export }
    return e
  }, [series, profile, extra])
  if (!day) return null
  const surplus = day.full.export
  const used = alloc.reduce((a, v) => a + v, 0)
  const set = (k: number, v: number) => { const next = alloc.slice(); const others = used - alloc[k]; next[k] = Math.min(v, caps[k][1], Math.max(0, surplus - others)); setAlloc(next) }
  const exportKwh = Math.max(0, surplus - used)
  return <>
    <label className="check"><input type="checkbox" checked={planned} onChange={e => { setPlanned(e.target.checked); setAlloc(caps.map(() => 0)) }} /> With planned +{Math.round(profile.kwp * 2)} kWp rooftop solar ({profile.kwp} kWp today rarely exceeds load)</label>
    <div className="row3">
      <Stat l="Generated today" v={fmt(day.full.solar) + ' kWh'} c={C.solar} />
      <Stat l="Used directly" v={fmt(day.full.solarUsed) + ' kWh'} />
      <Stat l="Surplus" v={fmt(surplus, 1) + ' kWh'} c={C.save} />
    </div>
    <div className="tank"><i style={{ width: (surplus ? exportKwh / surplus * 100 : 0) + '%' }} /><span>{fmt(exportKwh, 1)} kWh left · goes to grid export (approved)</span></div>
    {caps.map(([n, cap], k) => <label key={n} className="slider"><span>{n} <b>{fmt(alloc[k], 1)} / {cap} kWh</b></span>
      <input type="range" min={0} max={cap} step={0.5} value={alloc[k]} onChange={e => set(k, +e.target.value)} disabled={surplus <= 0} /></label>)}
    <div className="status green">{fmt(used, 1)} kWh moved on campus → saves ≈ {fmt(used * CEA_ANNUAL_EF, 1)} kg CO₂ that evening grid power would emit</div>
    {surplus <= 0 && <p className="small">No surplus on this day — pick a sunny holiday or weekend in the timeline.</p>}
    <h3>Why no seasonal battery?</h3>
    <div className="row2">
      <Stat l="Mar–May surplus to carry to winter" v={fmt(seasonal / 1000, 1) + ' MWh'} />
      <Stat l="Battery cost at ₹19,700/kWh" v={'₹' + fmt(seasonal * 19700 / 1e7, 2) + ' cr'} s="charged once a year" c={C.co2} />
    </div>
    <p className="small">Over 90% of storage built worldwide is 4 hours or less (NREL). A daily battery or thermal storage fits; a seasonal one does not.</p>
  </>
}

/* ---------------- LEDGER ---------------- */
function LedgerP() {
  const [tab, setTab] = useState<'chain' | 'review' | 'seals'>('chain')
  return <>
    <div className="tabs" role="tablist">
      {(['chain', 'review', 'seals'] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'chain' ? 'Hourly chain' : t === 'review' ? 'Review gaps' : 'Outside seals'}</button>)}
    </div>
    {tab === 'chain' && <Chain />}{tab === 'review' && <Review />}{tab === 'seals' && <Seals />}
  </>
}
function Chain() {
  const ledger = useApp(s => s.ledger), hour = useApp(s => s.hour), st = useApp(s => s.ledgerState), brokenAt = useApp(s => s.brokenAt)
  const verify = useApp(s => s.verify), tamper = useApp(s => s.tamper), rebuild = useApp(s => s.rebuildHashesAsAttacker), reset = useApp(s => s.resetLedger), verifying = useApp(s => s.verifying)
  const series = useApp(s => s.series), setHour = useApp(s => s.setHour)
  const [sel, setSel] = useState<number | null>(null)
  if (!ledger.length || !series) return <p className="small">Sealing {series?.n || ''} hourly records…</p>
  const showDay = brokenAt >= 0 && st !== 'ok' ? Math.floor(brokenAt / 24) : Math.floor(hour / 24)
  const recs = ledger.slice(showDay * 24, showDay * 24 + 24)
  const r = sel != null ? ledger[sel] : null
  const banner = st === 'ok' ? ['green', <><ShieldCheck size={16} /> All {ledger.length.toLocaleString('en-IN')} hourly records verified · matches outside seals</>]
    : st === 'broken' ? ['red', <><ShieldAlert size={16} /> Chain broken at {fmtDate(ledger[brokenAt].t)} {fmtHour(ledger[brokenAt].t)} — a sealed number was changed. Every later record is untrusted.</>]
    : st === 'outsideMismatch' ? ['red', <><ShieldAlert size={16} /> Chain looks valid, but the {new Date(ledger[brokenAt].t).toLocaleString('en-IN', { month: 'long' })} seal does not match the copy stored outside the browser (locked database) → the hashes were rebuilt.</>]
    : st === 'building' ? ['amber', <>Sealing records…</>] : ['amber', <>Records changed since the last check — press Verify</>]
  return <>
    <div className={'status ' + banner[0]}>{banner[1] as any}</div>
    <div className="btnrow">
      <button className="btn green" onClick={verify} disabled={verifying}>{verifying ? 'Verifying…' : 'Verify ledger integrity'}</button>
      <button className="btn red" onClick={() => { tamper(); setSel(null) }}>Simulate unauthorised edit</button>
      <button className="btn" onClick={rebuild} title="Attacker recomputes every fingerprint after the edit">Attacker rebuilds hashes</button>
      <button className="btn ghost" onClick={() => { reset(); setSel(null) }}>Reset</button>
    </div>
    <DbBox />
    <div className="small">{fmtDate(series.start + showDay * 86400000)} · click a block for its calculation and provenance</div>
    <div className="chain">
      {recs.map(x => {
        const bad = (st === 'broken' || st === 'outsideMismatch' || st === 'unverified') && brokenAt >= 0 && x.i >= brokenAt
        return <button key={x.i} className={'blk ' + (x.i === brokenAt && st !== 'ok' ? 'hit ' : '') + (bad && st !== 'unverified' ? 'bad ' : '') + (x.flag === 'X' ? 'miss ' : x.flag === 'R' ? 'rng ' : '') + (sel === x.i ? 'sel' : '')}
          onClick={() => { setSel(x.i); setHour(x.i) }} aria-label={`Record ${fmtHour(x.t)}`}>
          <span>{fmtHour(x.t)}</span><b>{fmt(x.co2, 0)}</b><i style={{ height: Math.min(100, x.renew * 100) + '%' }} />
        </button>
      })}
    </div>
    {r && <div className="rec">
      <div className="rh"><b>{fmtDate(r.t)} · {fmtHour(r.t)}</b><span className={'q q' + r.flag}>{{ M: 'MEASURED', E: 'ESTIMATED', S: 'SIMULATED', X: 'MISSING', R: 'RANGE' }[r.flag]}</span></div>
      <dl>
        <dt>Solar generated</dt><dd>{fmt(r.solar, 2)} kWh</dd><dt>Solar used on site</dt><dd>{fmt(r.solarUsed, 2)} kWh</dd>
        <dt>Grid import</dt><dd>{fmt(r.grid, 2)} kWh</dd><dt>Export / surplus</dt><dd>{fmt(r.export, 2)} kWh</dd>
        <dt>Diesel</dt><dd>{fmt(r.diesel, 2)} kWh · {fmt(r.litres, 2)} L</dd><dt>Renewable share</dt><dd>{fmt(r.renew * 100, 1)}%</dd>
        <dt>Grid CO₂</dt><dd>{fmt(r.grid, 2)} × {series.ef[r.i].toFixed(3)} = {fmt(r.grid * series.ef[r.i], 2)} kg</dd>
        <dt>Diesel CO₂</dt><dd>{fmt(r.litres, 2)} L × {DIESEL_KG_PER_L} = {fmt(r.litres * DIESEL_KG_PER_L, 2)} kg</dd>
        <dt>Total</dt><dd><b>{fmt(r.co2, 2)} kg CO₂</b></dd>
        <dt>Sources</dt><dd>Solar: {series.source.solar} · Load: {series.source.load} · Grid factor: CEA v19 × Grid-India hourly mix (our method)</dd>
        <dt>Previous hash</dt><dd className="mono">{r.prev.slice(0, 24)}…</dd><dt>This hash</dt><dd className="mono">{r.hash.slice(0, 24)}…</dd>
      </dl>
      <p className="small">A hash proves a record was not changed after sealing. It does not prove the meter reading itself was accurate.</p>
    </div>}
  </>
}
function DbBox() {
  const db = useApp(s => s.db), tryEdit = useApp(s => s.tryDbEdit), connect = useApp(s => s.connectDb), src = useApp(s => s.auditorSource)
  const h = db.health
  return <div className="dbbox">
    {db.status === 'online' && h ? <>
      <b><Database size={14} style={{ verticalAlign: -2 }} /> Saved in {h.database === 'postgres' ? 'PostgreSQL' : 'SQLite'} · {h.events} rows · {h.chain.ok ? 'chain verified ✓' : `chain broken at row ${h.chain.broken_at}`}</b>
      <div>Rows are <b>locked by the database</b> — insert only, no update, no delete. Each row carries the SHA-256 of the one before. Monthly seals: {src === 'database' ? 'stored in the database (outside the browser)' : 'browser copy'}.</div>
      {h.chain.last_hash && <span className="mono">last row hash {h.chain.last_hash.slice(0, 24)}…</span>}
      <div className="btnrow"><button className="btn red sm" onClick={tryEdit} disabled={!db.lastEventId}>Try to edit a stored row in the database</button></div>
    </> : <>
      <b>{db.status === 'offline' ? 'Database not reachable' : 'Connecting to the database…'}</b>
      <div>{db.message || 'The free server sleeps when idle and takes up to a minute to wake.'} Everything still works in the browser; nothing is saved until it connects.</div>
      {db.status === 'offline' && <div className="btnrow"><button className="btn sm" onClick={connect}>Retry connection</button></div>}
    </>}
    {db.status === 'online' && db.message && <div className="status red" style={{ marginTop: 8 }}>{db.message}</div>}
  </div>
}

function Review() {
  const series = useApp(s => s.series), profile = useApp(s => s.profile), base = useApp(s => s.base), tries = useApp(s => s.reviewTry)
  const review = useApp(s => s.review), decisions = useApp(s => s.decisions), setHour = useApp(s => s.setHour)
  if (!series || !base) return null
  const queue = series.solarFlag.map((f, i) => f === 'X' ? i : -1).filter(i => i >= 0)
  const ranges = Object.entries(series.range)
  return <>
    <p className="small">Missing meter hours are <b>never filled silently</b>. AI proposes a value; a person can only Approve or Reject — there is no edit box. After 3 rejected methods the hour is reported as an honest range.</p>
    {queue.length === 0 && <div className="status green">No missing hours waiting for review</div>}
    {queue.slice(0, 4).map(i => {
      const g = gapMethods(series, profile, base, i); const k = tries[i] || 0; const m = g.methods[Math.min(k, 2)]
      return <div className="review" key={i}>
        <div className="rh"><b>{fmtDate(series.start + i * 3600000)} · {fmtHour(series.start + i * 3600000)}</b><span className="q qX">MISSING · solar meter offline</span></div>
        <div className="big">{fmt(m.value, 1)} <i>kWh</i></div>
        <div className="small">AI try {k + 1} of 3 · {m.name}</div>
        <div className="steps">{[0, 1, 2].map(j => <i key={j} className={j < k ? 'on' : ''} />)}</div>
        <div className="btnrow">
          <button className="btn green" onClick={() => { setHour(i); review(i, 'approve') }}><Check size={15} /> Approve</button>
          <button className="btn red" onClick={() => { setHour(i); review(i, 'reject') }}><XCircle size={15} /> Reject{k >= 2 ? ' → range' : ''}</button>
        </div>
      </div>
    })}
    {ranges.length > 0 && <><h3>Reported as ranges</h3>{ranges.map(([i, r]) => <div className="small" key={i}>{fmtDate(series.start + +i * 3600000)} {fmtHour(series.start + +i * 3600000)} · {fmt(r[0], 1)}–{fmt(r[1], 1)} kWh</div>)}</>}
    {decisions.length > 0 && <><h3>Sealed decisions</h3>
      <ul className="log">{decisions.slice().reverse().map(d => <li key={d.hash}><b className={d.action}>{d.action}</b> {fmtHour(series.start + d.i * 3600000)} · {d.method} · {fmt(d.value, 1)} kWh · {d.by}{d.dbId ? <b className="approve"> · saved row #{d.dbId}</b> : <i> · browser only</i>}<span className="mono">{d.hash.slice(0, 12)}…</span></li>)}</ul></>}
  </>
}
function Seals() {
  const seals = useApp(s => s.seals), outside = useApp(s => s.auditorCopy), st = useApp(s => s.ledgerState), src = useApp(s => s.auditorSource)
  return <>
    <p className="small">At each month end the final fingerprint is kept <b>outside the browser</b>: {src === 'database' ? <>stored in the append-only database (row-locked)</> : <>in a separate copy (database offline)</>}, and in production also emailed to the principal and auditor and printed in the monthly report. If anyone rebuilds the chain, these copies stop matching.</p>
    <div className="seals">{outside.map((o, k) => { const cur = seals[k]; const ok = !cur || cur.hash === o.hash || st === 'unverified'
      return <div key={o.label} className={'seal ' + (ok ? '' : 'bad')}><b>{o.label}</b><span className="mono">{o.hash.slice(0, 10)}</span><i>{ok ? '✓' : '✕'}</i></div> })}</div>
  </>
}

/* ---------------- DATA ---------------- */
function DataP() {
  const series = useApp(s => s.series), profile = useApp(s => s.profile), reports = useApp(s => s.reports), loadSeries = useApp(s => s.loadSeries)
  const setKwp = useApp(s => s.setKwp), setProfile = useApp(s => s.setProfile)
  const [files, setFiles] = useState<{ solar?: File; grid?: File; diesel?: File }>({})
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [saved, setSaved] = useState('')
  const db = useApp(s => s.db), base = useApp(s => s.base)
  const [uploads, setUploads] = useState<DbEvent[]>([])
  useEffect(() => { if (db.status === 'online') api.events(profile.id, 'upload').then(setUploads).catch(() => {}) }, [db.status, profile.id, saved])
  if (!series) return null
  const count = (f: string) => series.solarFlag.filter(x => x === f).length
  const q = { M: count('M'), E: count('E'), X: count('X'), R: count('R') }
  const run = async () => {
    setBusy(true); setErr(''); setSaved('')
    try {
      const texts: Partial<Record<'solar' | 'grid' | 'diesel', string>> = {}
      for (const k of ['solar', 'grid', 'diesel'] as const) if (files[k]) texts[k] = await files[k]!.text()
      if (!Object.keys(texts).length) throw new Error('Choose at least one file')
      const batch = (await sha256(Object.values(texts).join('\n--\n'))).slice(0, 16)
      const { s: ns, reps } = buildFromTexts(texts)
      if (db.status === 'online') {
        try {
          for (const k of Object.keys(texts) as ('solar' | 'grid' | 'diesel')[]) await api.addFile(profile.id, k, files[k]!.name, texts[k]!, batch)
          setSaved('Original files saved in the database (locked, with SHA-256 fingerprints).')
        } catch { setSaved('Could not save files to the database — using them in the browser only.') }
      }
      await loadSeries(ns, reps, `${profile.id}|upload|${batch}`)
    } catch (e: any) { setErr(e.message || String(e)) }
    setBusy(false)
  }
  const buildFromTexts = (texts: Partial<Record<'solar' | 'grid' | 'diesel', string>>) => {
    const reps = []; let sm, gm, dm
    if (texts.solar) { const r = hourlyFromMeter(texts.solar, 'solar'); sm = r.map; reps.push(r.rep) }
    if (texts.grid) { const r = hourlyFromMeter(texts.grid, 'grid'); gm = r.map; reps.push(r.rep) }
    if (texts.diesel) { const r = dieselFromLog(texts.diesel); dm = r.kwh; reps.push(r.rep) }
    return { s: applyUpload(seriesFromProfile(profile, base!), sm, gm, dm), reps }
  }
  const loadBatch = async (batch: string) => {
    setBusy(true); setErr('')
    try {
      const evs = uploads.filter(e => e.payload.batch === batch)
      const texts: Partial<Record<'solar' | 'grid' | 'diesel', string>> = {}
      for (const e of evs) texts[e.payload.kind as 'solar'] = (await api.file(e.payload.file_id)).content
      const { s: ns, reps } = buildFromTexts(texts)
      await loadSeries(ns, reps, `${profile.id}|upload|${batch}`)
      setSaved(`Loaded saved upload ${batch.slice(0, 8)} from the database.`)
    } catch (e: any) { setErr(e.message || String(e)) }
    setBusy(false)
  }
  return <>
    <div className="drops">
      {(['solar', 'grid', 'diesel'] as const).map(k => <label key={k} className={'drop ' + (files[k] ? 'has' : '')}>
        <Upload size={16} /><b>{k === 'solar' ? 'Solar meter / inverter' : k === 'grid' ? 'Grid meter (import)' : 'DG run log'}</b>
        <small>{files[k]?.name || 'CSV · any interval · kWh, kW or running total'}</small>
        <input type="file" accept=".csv,.txt" onChange={e => setFiles({ ...files, [k]: e.target.files?.[0] })} />
      </label>)}
    </div>
    <div className="btnrow">
      <button className="btn green" onClick={run} disabled={busy}>{busy ? 'Processing…' : 'Validate & build ledger'}</button>
      <button className="btn ghost" onClick={() => setProfile(profile.id)}>Back to demo data</button>
    </div>
    {err && <div className="status red">{err}</div>}
    {saved && <div className="status green">{saved}</div>}
    {uploads.length > 0 && <><h3>Saved uploads (database)</h3>
      {[...new Set(uploads.map(e => e.payload.batch).filter(Boolean))].reverse().slice(0, 5).map(b => {
        const fs = uploads.filter(e => e.payload.batch === b)
        return <div className="reco" key={b}><div><b>{fs.map(e => e.payload.filename).join(' + ')}</b><small>{new Date(fs[0].created_at).toLocaleString('en-IN')} · row #{fs[0].id} · sha {fs[0].payload.sha256.slice(0, 10)}…</small></div>
          <button className="btn ghost sm" onClick={() => loadBatch(b)} disabled={busy}>Load</button></div>
      })}</>}
    <div className="pipeline">{['Validate types', 'Normalise units', 'Align to hours', 'Find gaps', 'Find duplicates', 'Check balance', 'Seal'].map(s => <span key={s}>{s}</span>)}</div>
    {reports.map(r => <div key={r.kind} className="small">✓ {r.kind}: {r.rows} rows → {r.hours} hours · {r.unit} · {r.note} · {r.duplicates} duplicates removed · {r.missing} missing hours flagged</div>)}
    <h3>Data quality · solar hours</h3>
    <Bar parts={[{ v: q.M, c: C.save, label: 'Measured' }, { v: q.E, c: C.solar, label: 'Estimated' }, { v: q.R, c: '#a78bfa', label: 'Range' }, { v: q.X, c: C.co2, label: 'Missing' }]} />
    <div className="legend"><span style={{ ['--c' as any]: C.save }}>MEASURED {q.M}</span><span style={{ ['--c' as any]: C.solar }}>ESTIMATED {q.E}</span><span style={{ ['--c' as any]: C.co2 }}>MISSING {q.X}</span><span style={{ ['--c' as any]: '#a78bfa' }}>RANGE {q.R}</span></div>
    <p className="small">Load is <b>{series.source.load}</b>. Diesel: <b>{series.source.diesel}</b>. Original files are never changed; processed hours are kept separately. No live VVCE meters are connected in this demo.</p>
    <h3>Campus profile</h3>
    <label className="slider"><span>Rooftop solar <b>{profile.kwp} kWp</b></span><input type="number" min={1} max={5000} step={0.1} defaultValue={profile.kwp} onBlur={e => { const v = +e.target.value; if (v > 0 && v !== profile.kwp) setKwp(v) }} aria-label="Solar size kWp" /></label>
    <p className="small">{profile.sourceNote}</p>
    <div className="btnrow">
      <a className="btn ghost" href="templates/solar_meter_template.csv" download><FileDown size={14} /> Solar template</a>
      <a className="btn ghost" href="templates/grid_meter_template.csv" download><FileDown size={14} /> Grid template</a>
      <a className="btn ghost" href="templates/dg_log_template.csv" download><FileDown size={14} /> DG log template</a>
    </div>
  </>
}

/* ---------------- PLAN / ACTION CENTRE ---------------- */
function PlanP() {
  const series = useApp(s => s.series), profile = useApp(s => s.profile)
  const [o, setO] = useState<Options>({ efficiency: 0.12, shift: 0.3, extraKwp: Math.round(profile.kwp * 0.8), dg: 'newFirst' })
  const [status, setStatus] = useState<Record<string, string>>({})
  const r = useMemo(() => {
    if (!series) return null
    const a = totals(series, profile), b = totals(series, profile, 0, series.n, o)
    const costA = a.grid * TARIFF + a.litres * DIESEL_PRICE, costB = b.grid * TARIFF + b.litres * DIESEL_PRICE
    const capex = (o.extraKwp || 0) * 45000 + (o.efficiency || 0) * 4e6
    return { a, b, costA, costB, capex }
  }, [series, profile, o])
  if (!r) return null
  const cut = 1 - r.b.co2 / r.a.co2, saving = r.costA - r.costB
  const recs = [
    ['Shift flexible pumping & EV charging to 11:00–15:00', 'Evening grid is ~0.83 kg/kWh vs ~0.56 at noon', 'High'],
    ['Run the new generator first during outages', 'Old set uses 0.29 L/kWh vs 0.24 (placeholder rates)', 'Medium'],
    ['Inspect solar if health drops below 80%', 'Benchmark from VVCE Mysuru study', 'Medium'],
    ['Use noon surplus on campus before exporting', 'Surplus only appears on light-load sunny days', 'Low'],
  ]
  return <>
    <div className="row3">
      <Stat l="CO₂ now" v={fmt(r.a.co2 / 1000, 1) + ' t'} c={C.co2} />
      <Stat l="CO₂ with plan" v={fmt(r.b.co2 / 1000, 1) + ' t'} c={C.save} />
      <Stat l="Cut" v={'−' + fmt(cut * 100, 0) + '%'} s={`₹${fmt(saving / 1e5, 1)} L saved / yr`} c={C.save} />
    </div>
    <div className="compare"><div><i style={{ width: '100%', background: C.co2 }} /><span>Before</span></div><div><i style={{ width: (1 - cut) * 100 + '%', background: C.save }} /><span>After</span></div></div>
    <label className="slider"><span>Efficiency (LED, efficient AC) <b>{Math.round((o.efficiency || 0) * 100)}%</b></span><input type="range" min={0} max={0.3} step={0.01} value={o.efficiency} onChange={e => setO({ ...o, efficiency: +e.target.value })} /></label>
    <label className="slider"><span>Shift evening flexible load to noon <b>{Math.round((o.shift || 0) * 100)}%</b></span><input type="range" min={0} max={0.5} step={0.01} value={o.shift} onChange={e => setO({ ...o, shift: +e.target.value })} /></label>
    <label className="slider"><span>Extra rooftop solar <b>{o.extraKwp} kWp</b></span><input type="range" min={0} max={Math.round(profile.kwp * 3)} value={o.extraKwp} onChange={e => setO({ ...o, extraKwp: +e.target.value })} /></label>
    <label className="check"><input type="checkbox" checked={o.dg === 'newFirst'} onChange={e => setO({ ...o, dg: e.target.checked ? 'newFirst' : 'split' })} /> Run new generator first</label>
    <p className="small">Payback ≈ {saving > 0 ? fmt(r.capex / saving, 1) : '—'} years (₹45,000/kWp solar and ₹4 lakh per 10% efficiency gain, assumed). Savings count only where solar actually replaces grid or diesel use.</p>
    <h3>Recommendations</h3>
    {recs.map(([t, why, pr]) => <div className="reco" key={t}>
      <div><b>{t}</b><small>{why} · priority {pr}</small></div>
      <span className="q">{status[t] || 'open'}</span>
      <div className="btnrow">
        {['Simulate', 'Accept', 'Track', 'Dismiss'].map(a => <button key={a} className="btn ghost sm" onClick={() => {
          if (a === 'Simulate') { if (t.startsWith('Shift')) setO({ ...o, shift: 0.4 }); if (t.startsWith('Run')) setO({ ...o, dg: 'newFirst' }); if (t.startsWith('Use')) setO({ ...o, shift: Math.max(o.shift || 0, 0.2) }) }
          setStatus({ ...status, [t]: a === 'Simulate' ? 'simulated' : a === 'Accept' ? 'accepted' : a === 'Track' ? 'tracking' : 'dismissed' })
        }}>{a}</button>)}
      </div>
    </div>)}
  </>
}
