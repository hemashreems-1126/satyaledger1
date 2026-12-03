import { useEffect, useRef } from 'react'
import { Sun, Zap, Fuel, Battery, Link2, Database, TrendingDown, RotateCcw, Play, Pause, PlayCircle, ChevronLeft, ChevronRight, Leaf } from 'lucide-react'
import { useApp } from '../store'
import { useHour, useDay, useYear } from './useData'
import { DayChart, Bar } from './charts'
import { C } from '../three/Campus'
import { PROFILES } from '../data/profiles'
import { TARIFF, DIESEL_PRICE, fmtDate } from '../data/engine'

const fmt = (v: number, d = 0) => v.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d })

export function TopBar() {
  const profile = useApp(s => s.profile), setProfile = useApp(s => s.setProfile), uploaded = useApp(s => s.uploaded)
  const setDemo = useApp(s => s.setDemo), open = useApp(s => s.open)
  return (
    <header className="topbar glass">
      <div className="brand">
        <div className="logo"><Leaf size={18} /></div>
        <div><b>SatyaLedger</b><span>by Team ECOLITH · VVCE</span></div>
      </div>
      <div className="tag hide-sm">Campus Carbon Ledger <em>· Every hour. Every unit. Sealed.</em></div>
      <div className="chips">
        <span className="pill hide-sm">Conceptual {profile.short} campus digital twin</span>
        <span className={'pill ' + (uploaded ? 'ok' : 'warn')}>{uploaded ? 'Uploaded meter data' : 'Estimated + demo data'}</span>
        <DbChip />
        <label className="sel"><span className="sr">Campus</span>
          <select value={profile.id} onChange={e => { setProfile(e.target.value); open(null) }} aria-label="Choose campus">
            {PROFILES.map(p => <option key={p.id} value={p.id}>{p.short} · {p.kwp} kWp</option>)}
          </select>
        </label>
        <button className="btn gold" onClick={() => { open(null); setDemo(0) }}><PlayCircle size={16} /> Start live demo</button>
      </div>
    </header>
  )
}

function DbChip() {
  const db = useApp(s => s.db), open = useApp(s => s.open)
  const label = db.status === 'online' ? `Database · ${db.health?.database === 'postgres' ? 'PostgreSQL' : 'SQLite'} · ${db.health?.events ?? 0} sealed rows`
    : db.status === 'waking' ? 'Database waking up…' : db.status === 'connecting' ? 'Connecting database…' : 'Browser-only mode'
  return <button className={'pill db ' + (db.status === 'online' ? 'ok' : db.status === 'offline' ? '' : 'warn')} onClick={() => open('ledger', 'ledger')} title={db.message || label}>
    <i className={'dot ' + db.status} />{label}</button>
}

export function Kpis() {
  const h = useHour(), day = useDay(), year = useYear()
  const hour = useApp(s => s.hour)
  if (!day || !year) return null
  const today = day.soFar
  const share = today.load ? today.solarUsed / today.load : 0
  const cost = today.grid * TARIFF + today.litres * DIESEL_PRICE
  return (
    <aside className="kpis glass">
      <div className="live"><i className={h.outage ? 'red' : ''} /> {h.outage ? 'Grid outage' : 'Live'} · {new Date(h.t).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}</div>
      <div className="kgrid">
        <K l="Consumption" v={fmt(h.load)} u="kW" s={`${fmt(today.load)} kWh today`} c="#eef4f0" />
        <K l="Renewable share" v={fmt(share * 100, 1)} u="%" s={`hour-matched · bill says ${fmt(year.billShare * 100, 1)}% yr`} c={C.save} />
        <K l="Carbon today" v={fmt(today.co2)} u="kg" s={`${h.ef.toFixed(3)} kg/kWh now`} c={C.co2} />
        <K l="Solar output" v={fmt(h.solar, 1)} u="kW" s={h.flag === 'X' ? 'MISSING reading' : h.solar > 0 ? `${fmt(h.export, 1)} kW surplus` : 'after sunset'} c={C.solar} />
        <K l="Grid import" v={h.outage ? '—' : fmt(h.grid)} u={h.outage ? '' : 'kW'} s={`${fmt(today.grid)} kWh today`} c={C.grid} />
        <K l="Diesel today" v={fmt(today.litres, 1)} u="L" s={h.diesel > 0 ? 'DG running now' : 'both DGs on standby'} c={C.diesel} />
        <K l="Energy cost today" v={'₹' + fmt(cost / 1000, 1) + 'K'} u="" s={`₹${TARIFF}/kWh · ₹${DIESEL_PRICE}/L (assumed)`} c="#eef4f0" />
        {year.hiddenT >= 0.5 ? <K l="Hidden by yearly bills" v={fmt(year.hiddenT, 1)} u="t/yr" s="CO₂ missed by averaging" c={C.co2} />
          : <K l={`Hidden at +${year.planKwp} kWp`} v={fmt(year.hiddenPlanT, 1)} u="t/yr" s="if yearly bills were used" c={C.co2} />}
      </div>
      <div className="mixlabel">Supply mix right now</div>
      <Bar parts={[{ v: h.solarUsed, c: C.solar, label: 'Solar' }, { v: h.grid, c: C.grid, label: 'Grid' }, { v: h.diesel, c: C.diesel, label: 'Diesel' }]} />
      <div className="foot">{fmt(year.t.co2 / 1000, 1)} t CO₂ this year · hour {hour % 24}</div>
    </aside>
  )
}
function K({ l, v, u, s, c }: { l: string; v: string; u: string; s: string; c: string }) {
  return <div className="k" style={{ borderLeftColor: c }}><span>{l}</span><b>{v}<i>{u}</i></b><small>{s}</small></div>
}

export function Dock() {
  const open = useApp(s => s.open), panel = useApp(s => s.panel)
  const items: [any, string, any][] = [[Sun, 'Solar', 'solar'], [Zap, 'Grid', 'grid'], [Fuel, 'Diesel', 'diesel'], [Battery, 'Surplus', 'surplus'],
    [Link2, 'Ledger', 'ledger'], [Database, 'Data', 'data'], [TrendingDown, 'Plan', 'plan']]
  return (
    <nav className="dock glass" aria-label="Modules">
      {items.map(([I, l, id]) => <button key={id} className={panel === id ? 'on' : ''} onClick={() => open(panel === id ? null : id)}><I size={16} /><span>{l}</span></button>)}
      <button onClick={() => open(null)} title="Reset view"><RotateCcw size={16} /><span>Reset</span></button>
    </nav>
  )
}

export function Timeline() {
  const day = useDay(), hour = useApp(s => s.hour), setHour = useApp(s => s.setHour), setDay = useApp(s => s.setDay)
  const playing = useApp(s => s.playing), setPlaying = useApp(s => s.setPlaying), out = useApp(s => s.forceOutage), setOutage = useApp(s => s.setOutage)
  const series = useApp(s => s.series)
  const timer = useRef<number>()
  useEffect(() => {
    if (!playing) return
    timer.current = window.setInterval(() => { const st = useApp.getState(); const d0 = Math.floor(st.hour / 24) * 24; st.setHour(d0 + ((st.hour - d0 + 1) % 24)) }, 650)
    return () => clearInterval(timer.current)
  }, [playing])
  if (!day || !series) return null
  const d = Math.floor(hour / 24), hr = hour % 24
  const iso = new Date(series.start + d * 86400000)
  const isoStr = `${iso.getFullYear()}-${String(iso.getMonth() + 1).padStart(2, '0')}-${String(iso.getDate()).padStart(2, '0')}`
  const jump = (h: number) => { setPlaying(false); setHour(d * 24 + h) }
  return (
    <div className="timeline glass">
      <button className="btn green" onClick={() => setPlaying(!playing)}>{playing ? <Pause size={16} /> : <Play size={16} />} {playing ? 'Pause' : 'Play day'}</button>
      <div className="dayp">
        <button aria-label="Previous day" onClick={() => setDay(d - 1)}><ChevronLeft size={16} /></button>
        <input type="date" aria-label="Day" value={isoStr} onChange={e => { const t = new Date(e.target.value + 'T00:00').getTime(); setDay(Math.round((t - series.start) / 86400000)) }} />
        <button aria-label="Next day" onClick={() => setDay(d + 1)}><ChevronRight size={16} /></button>
      </div>
      <div className="tl-chart">
        <DayChart hours={day.hours} now={hr} height={64} onPick={k => jump(k)} />
        <input type="range" min={0} max={23} value={hr} onChange={e => jump(+e.target.value)} aria-label="Hour of day" />
      </div>
      <div className="clock"><b>{String(hr).padStart(2, '0')}:00</b><span>{hr >= 6 && hr < 18 ? 'Day' : 'Night'}</span></div>
      <div className="presets">
        <button onClick={() => jump(7)}>7am</button><button onClick={() => jump(13)}>1pm</button><button onClick={() => jump(20)}>Night</button>
        <button className={out ? 'on red' : ''} onClick={() => setOutage(!out)}>Outage</button>
      </div>
    </div>
  )
}

export function DayTitle() { const s = useApp(x => x.series), h = useApp(x => x.hour); return s ? <>{fmtDate(s.start + Math.floor(h / 24) * 86400000)}</> : null }
