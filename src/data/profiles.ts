// Campus profiles. Nothing in the engine is VVCE-specific: a campus is a profile + its meter files.
// Solar size and coordinates of the 7 sites are from Table 2 of
// Raghavendra D. & B. Sadashive Gowda, Engineering Review 2025, doi 10.30765/er.2796.

export type BuildingKind = 'academic' | 'hostel' | 'lab' | 'admin' | 'library' | 'workshop' | 'canteen' | 'utility'

export interface Building {
  id: string; name: string; kind: BuildingKind
  x: number; z: number; w: number; d: number; floors: number
  roofSolar: boolean; share: number // share of campus load
}
export interface Generator { id: 'old' | 'new'; name: string; kva: number; lpk: number; note: string; share: number }
export interface Profile {
  id: string; name: string; short: string; type: 'Academic' | 'Manufacturing industry'
  lat: number; lon: number; kwp: number
  health: number          // actual / expected solar output (modelled until real meter data is uploaded)
  benchmark: number       // expected kWh per kWp per year (Mysuru)
  avgLoadKw: number       // DEMO until a grid bill / meter file is uploaded
  gens: Generator[]
  buildings: Building[]
  sourceNote: string
}

const GENS: Generator[] = [
  { id: 'old', name: 'Old DG', kva: 250, lpk: 0.29, note: 'pre-CPCB IV+ · placeholder rate', share: 0.55 },
  { id: 'new', name: 'New DG', kva: 160, lpk: 0.24, note: 'CPCB IV+ · placeholder rate', share: 0.45 },
]

// Conceptual layout. Real geometry is not public; replace with surveyed footprints when available.
const VVCE_BUILDINGS: Building[] = [
  { id: 'admin', name: 'Admin Block', kind: 'admin', x: -1, z: 4.2, w: 3.2, d: 2, floors: 3, roofSolar: false, share: 0.08 },
  { id: 'blockA', name: 'Block A · CSE/ISE', kind: 'academic', x: -4.6, z: -1.6, w: 3.4, d: 2.4, floors: 4, roofSolar: true, share: 0.16 },
  { id: 'blockB', name: 'Block B · ECE/EEE', kind: 'academic', x: 3.6, z: -2.4, w: 3.4, d: 2.4, floors: 4, roofSolar: true, share: 0.15 },
  { id: 'mech', name: 'Mechanical Block', kind: 'academic', x: 5.4, z: 2.8, w: 2.8, d: 2.2, floors: 3, roofSolar: true, share: 0.10 },
  { id: 'library', name: 'Library', kind: 'library', x: -0.6, z: -4.6, w: 2.6, d: 2, floors: 3, roofSolar: true, share: 0.06 },
  { id: 'labs', name: 'Labs & Workshop', kind: 'workshop', x: -5.6, z: 3.6, w: 3, d: 2.2, floors: 2, roofSolar: false, share: 0.12 },
  { id: 'hostelB', name: 'Boys Hostel', kind: 'hostel', x: -8.6, z: -5.4, w: 2.4, d: 3.6, floors: 5, roofSolar: false, share: 0.13 },
  { id: 'hostelG', name: 'Girls Hostel', kind: 'hostel', x: 8.4, z: -5.6, w: 2.4, d: 3.4, floors: 5, roofSolar: false, share: 0.12 },
  { id: 'canteen', name: 'Canteen', kind: 'canteen', x: 1.8, z: 6.8, w: 2.2, d: 1.4, floors: 1, roofSolar: false, share: 0.04 },
  { id: 'pump', name: 'Water Pumps', kind: 'utility', x: 8.6, z: 4.6, w: 1.4, d: 1.4, floors: 1, roofSolar: false, share: 0.04 },
]

const base = (o: Partial<Profile> & Pick<Profile, 'id' | 'name' | 'short' | 'type' | 'lat' | 'lon' | 'kwp'>): Profile => ({
  health: 0.874, benchmark: 1645, avgLoadKw: 90, gens: GENS, buildings: VVCE_BUILDINGS,
  sourceNote: 'Solar size and location: Table 2, doi 10.30765/er.2796. Buildings: conceptual. Load and diesel: DEMO.',
  ...o,
})

export const PROFILES: Profile[] = [
  base({ id: 'vvce', name: 'VVCE Mysuru', short: 'VVCE', type: 'Academic', lat: 12.3712, lon: 76.5849, kwp: 82.9,
    sourceNote: 'VVCE = Plant 2 of the paper (82.9 kWp; its coordinates match VVCE\'s AICTE disclosure, N 12.371108 E 76.585361). Change kwp if the roof size differs. Buildings conceptual; load and diesel DEMO until the CESC bill and DG logbook are uploaded.' }),
  base({ id: 'site1', name: 'Mysuru Academic Site 1', short: 'Site 1', type: 'Academic', lat: 12.3363, lon: 76.6189, kwp: 170, avgLoadKw: 150 }),
  base({ id: 'site3', name: 'Mysuru Academic Site 3', short: 'Site 3', type: 'Academic', lat: 12.2838, lon: 76.6412, kwp: 180, avgLoadKw: 160 }),
  base({ id: 'site4', name: 'Mysuru Academic Site 4', short: 'Site 4', type: 'Academic', lat: 12.3618, lon: 76.6289, kwp: 198, avgLoadKw: 170 }),
  base({ id: 'site5', name: 'Mysuru Academic Site 5', short: 'Site 5', type: 'Academic', lat: 12.3145, lon: 76.7705, kwp: 94.5, avgLoadKw: 95 }),
  base({ id: 'site6', name: 'Mysuru Industry Site 6', short: 'Site 6', type: 'Manufacturing industry', lat: 12.3540, lon: 76.5946, kwp: 47.8, avgLoadKw: 70 }),
  base({ id: 'site7', name: 'Mysuru Industry Site 7', short: 'Site 7', type: 'Manufacturing industry', lat: 12.3651, lon: 76.6346, kwp: 198, avgLoadKw: 210 }),
]
