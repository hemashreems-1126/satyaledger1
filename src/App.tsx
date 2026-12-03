import { useEffect, useState } from 'react'
import { useApp } from './store'
import Campus from './three/Campus'
import { TopBar, Kpis, Dock, Timeline } from './ui/Shell'
import { PanelHost } from './ui/Panels'
import { Demo } from './ui/Demo'
import type { Base } from './data/engine'

export default function App() {
  const series = useApp(s => s.series), setBase = useApp(s => s.setBase)
  const [err, setErr] = useState('')
  useEffect(() => {
    fetch('data/base2022.json').then(r => { if (!r.ok) throw new Error('Could not load dataset'); return r.json() })
      .then((b: Base) => setBase(b)).catch(e => setErr(String(e.message || e)))
  }, [])
  if (err) return <div className="loading">⚠ {err}</div>
  if (!series) return <div className="loading"><div className="spin" />Loading VVCE campus ledger…</div>
  return (
    <div className="app">
      <div className="scene"><Campus /></div>
      <TopBar />
      <Kpis />
      <PanelHost />
      <Dock />
      <Timeline />
      <Demo />
      <div className="badge">Conceptual digital twin · estimated + demo data · labelled</div>
    </div>
  )
}
