import type { Hour } from '../data/engine'
import { C } from '../three/Campus'

/** 24-hour stacked area: solar used, grid, diesel; dashed load line; "now" marker. */
export function DayChart({ hours, now, height = 150, onPick }: { hours: Hour[]; now: number; height?: number; onPick?: (k: number) => void }) {
  const W = 480, Hh = height, pad = 18
  const max = Math.max(1, ...hours.map(h => Math.max(h.load, h.solar))) * 1.1
  const x = (k: number) => pad + (k / 23) * (W - pad * 2)
  const y = (v: number) => Hh - 16 - (v / max) * (Hh - 26)
  const area = (lo: (h: Hour) => number, hi: (h: Hour) => number) =>
    'M' + hours.map((h, k) => `${x(k)},${y(hi(h))}`).join('L') + 'L' + hours.slice().reverse().map((h, k) => `${x(23 - k)},${y(lo(h))}`).join('L') + 'Z'
  const sol = (h: Hour) => h.solarUsed, grd = (h: Hour) => h.solarUsed + h.grid, dsl = (h: Hour) => h.solarUsed + h.grid + h.diesel
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} className="chart" role="img" aria-label="Today's supply by source, hour by hour"
      onClick={onPick ? (e) => { const r = (e.target as SVGElement).closest('svg')!.getBoundingClientRect(); const k = Math.round(((e.clientX - r.left) / r.width * W - pad) / (W - pad * 2) * 23); onPick(Math.max(0, Math.min(23, k))) } : undefined}>
      {[0.25, 0.5, 0.75, 1].map(f => <line key={f} x1={pad} x2={W - pad} y1={y(max * f / 1.1)} y2={y(max * f / 1.1)} stroke="rgba(255,255,255,.06)" />)}
      <path d={area(() => 0, sol)} fill={C.solar} opacity={0.85} />
      <path d={area(sol, grd)} fill={C.grid} opacity={0.75} />
      <path d={area(grd, dsl)} fill={C.diesel} opacity={0.9} />
      <path d={'M' + hours.map((h, k) => `${x(k)},${y(h.solar)}`).join('L')} fill="none" stroke={C.solar} strokeDasharray="3 3" strokeWidth={1.2} />
      <path d={'M' + hours.map((h, k) => `${x(k)},${y(h.load)}`).join('L')} fill="none" stroke="#eef4f0" strokeWidth={1.4} />
      <line x1={x(now)} x2={x(now)} y1={6} y2={Hh - 14} stroke="#fff" strokeDasharray="2 3" />
      {[0, 6, 12, 18, 23].map(k => <text key={k} x={x(k)} y={Hh - 2} fill="#8aa197" fontSize="10" textAnchor="middle">{String(k).padStart(2, '0')}</text>)}
    </svg>
  )
}

export function Gauge({ value, max, label, unit, size = 150, warnAt = 0.8 }: { value: number; max: number; label: string; unit: string; size?: number; warnAt?: number }) {
  const f = Math.min(1.25, value / Math.max(max, 1e-9))
  const col = f >= 1 ? C.co2 : f >= warnAt ? C.solar : C.save
  const r = 54, L = Math.PI * r * 1.5
  return (
    <svg viewBox="0 0 140 120" width={size} role="img" aria-label={`${label}: ${Math.round(f * 100)} percent of limit`}>
      <path d="M 22 104 A 54 54 0 1 1 118 104" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="12" strokeLinecap="round" />
      <path d="M 22 104 A 54 54 0 1 1 118 104" fill="none" stroke={col} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${Math.min(f, 1) * L} ${L}`} style={{ transition: 'stroke-dasharray .6s, stroke .4s' }} />
      <text x="70" y="66" textAnchor="middle" fill="#eef4f0" fontSize="24" fontWeight="700">{Math.round(f * 100)}%</text>
      <text x="70" y="84" textAnchor="middle" fill="#8aa197" fontSize="9">{value.toFixed(0)} / {max.toFixed(0)} {unit}</text>
      <text x="70" y="116" textAnchor="middle" fill="#8aa197" fontSize="9">{label}</text>
    </svg>
  )
}

export function Bar({ parts }: { parts: { v: number; c: string; label?: string }[] }) {
  const tot = parts.reduce((a, p) => a + p.v, 0) || 1
  return <div className="mixbar">{parts.map((p, k) => <i key={k} title={p.label} style={{ width: (p.v / tot * 100) + '%', background: p.c }} />)}</div>
}
