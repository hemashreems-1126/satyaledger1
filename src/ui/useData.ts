import { useMemo } from 'react'
import { useApp } from '../store'
import { computeHour, totals, yearSummary, dailyLimit, type Hour } from '../data/engine'

const NON_ESSENTIAL_KW = 22 // AC in empty rooms 12 + EV charging 5 + pumps 5 (demo values)

export function useHour(): Hour {
  const series = useApp(s => s.series), profile = useApp(s => s.profile), hour = useApp(s => s.hour)
  const out = useApp(s => s.forceOutage), off = useApp(s => s.offLoadsApplied)
  return useMemo(() => series ? computeHour(series, profile, hour, { forceOutage: out, offLoads: off ? NON_ESSENTIAL_KW : 0 })
    : { i: 0, t: Date.now(), solar: 0, solarUsed: 0, export: 0, load: 0, grid: 0, diesel: 0, dieselOld: 0, dieselNew: 0, litresOld: 0, litresNew: 0, ef: 0, co2Grid: 0, co2Diesel: 0, co2: 0, outage: false, flag: 'E' },
  [series, profile, hour, out, off])
}
export function useDay() {
  const series = useApp(s => s.series), profile = useApp(s => s.profile), hour = useApp(s => s.hour)
  const out = useApp(s => s.forceOutage)
  return useMemo(() => {
    if (!series) return null
    const d0 = Math.floor(hour / 24) * 24
    const hours = Array.from({ length: 24 }, (_, k) => computeHour(series, profile, d0 + k, { forceOutage: out && k === hour - d0 }))
    const soFar = totals(series, profile, d0, hour + 1)
    const full = totals(series, profile, d0, d0 + 24)
    const lim = dailyLimit(series, profile, d0 / 24)
    return { d0, hours, soFar, full, lim }
  }, [series, profile, Math.floor(hour / 24), hour, out])
}
export function useYear() {
  const series = useApp(s => s.series), profile = useApp(s => s.profile)
  return useMemo(() => {
    if (!series) return null
    const y = yearSummary(series, profile)
    const planKwp = Math.round(profile.kwp * 2)
    const withPlan = yearSummary(series, profile, { extraKwp: planKwp })
    return { ...y, planKwp, hiddenPlanT: withPlan.hiddenT, billSharePlan: withPlan.billShare, hourlySharePlan: withPlan.hourlyShare }
  }, [series, profile])
}
export { NON_ESSENTIAL_KW }
