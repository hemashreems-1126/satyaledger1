import { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useApp } from '../store'
import { useYear } from './useData'

type Step = { title: string; text: string; run: () => void }

export function Demo() {
  const step = useApp(s => s.demoStep), setDemo = useApp(s => s.setDemo)
  const year = useYear()
  const st = useApp.getState
  const day = (doy: number, h: number) => st().setHour(doy * 24 + h)
  const steps: Step[] = [
    { title: '1 · The campus, live', text: 'Gold = solar, blue = grid, orange = diesel. Every particle and number comes from the hourly ledger.', run: () => { st().setOutage(false); st().setOffLoads(false); day(73, 13); st().open(null) } },
    { title: '2 · Yearly bills hide carbon', text: !year ? '' : year.hiddenT >= 0.5
        ? `Solar share looks like ${(year.billShare * 100).toFixed(1)}% on the bill, but only ${(year.hourlyShare * 100).toFixed(1)}% hour by hour. ${year.hiddenT.toFixed(1)} t CO₂ a year disappears in yearly averages.`
        : `Today's ${(year.hourlyShare * 100).toFixed(1)}% solar is honest because the panels never out-produce the campus. Add the planned +${year.planKwp} kWp and a yearly bill would claim ${(year.billSharePlan * 100).toFixed(1)}% while only ${(year.hourlySharePlan * 100).toFixed(1)}% is real hour by hour — ${year.hiddenPlanT.toFixed(1)} t CO₂ a year hidden. SatyaLedger counts hour by hour.`,
      run: () => { day(73, 13); st().open('solar') } },
    { title: '3 · Honest gaps', text: 'The solar meter was offline at 10:00. AI proposes a value — the reviewer can only Approve or Reject. After 3 rejects it is shown as a range. No edit box exists.', run: () => { day(73, 10); st().open('ledger', 'ledger') } },
    { title: '4 · Fair daily limit', text: 'Tonight the grid is dirtier. At 80% the admin is alerted; at 100% only non-essential loads (AC in empty rooms, EV, pumps) are switched off.', run: () => { day(73, 20); st().open('grid') } },
    { title: '5 · Grid outage → old vs new generator', text: 'The grid fails. Diesel takes over. The new generator burns fewer litres per kWh, so it should run first.', run: () => { day(73, 20); st().setOutage(true); st().open('diesel') } },
    { title: '6 · Someone edits a sealed number', text: 'Grid use for one March hour is quietly lowered in the database. Press Verify — the chain breaks at that exact hour. Even if the attacker rebuilds every hash, the monthly seal stored in the locked database no longer matches — and the database itself refuses any edit of a stored row.', run: async () => { st().setOutage(false); st().open('ledger', 'ledger'); await st().resetLedger(); st().tamper(); await st().verify() } },
    { title: '7 · The plan', text: 'Efficiency, moving flexible loads to sunny hours, more rooftop solar and running the new generator first — before and after, from the same ledger.', run: () => { st().open('plan'); day(73, 13) } },
  ]
  useEffect(() => { if (step >= 0 && steps[step]) steps[step].run() }, [step])
  return <AnimatePresence>
    {step >= 0 && steps[step] && <motion.div className="demo glass" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} key={step} role="dialog" aria-label="Guided demo">
      <div className="dots">{steps.map((_, k) => <i key={k} className={k === step ? 'on' : k < step ? 'done' : ''} />)}</div>
      <b>{steps[step].title}</b><p>{steps[step].text}</p>
      <div className="btnrow">
        <button className="btn ghost" onClick={() => setDemo(-1)}>Skip</button>
        <button className="btn ghost" disabled={step === 0} onClick={() => setDemo(step - 1)}>Back</button>
        {step < steps.length - 1 ? <button className="btn gold" onClick={() => setDemo(step + 1)}>Next</button>
          : <button className="btn gold" onClick={() => { setDemo(-1); st().open(null); st().resetLedger() }}>Finish</button>}
      </div>
    </motion.div>}
  </AnimatePresence>
}
