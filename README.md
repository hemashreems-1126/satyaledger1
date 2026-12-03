# SatyaLedger · ECOLITH Command Centre

## 🌐 Open the live website
### 👉 **[satyaledger.onrender.com](https://satyaledger.onrender.com)** — main link (Render)
Database API: [satyaledger-api.onrender.com/api/health](https://satyaledger-api.onrender.com/api/health) · Backup site: [hemashreems-1126.github.io/satyaledger1](https://hemashreems-1126.github.io/satyaledger1/)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/hemashreems-1126/satyaledger1)

> The free database server sleeps when idle — open the website ~1 minute before a demo; the top bar shows **Database · PostgreSQL · N sealed rows** when connected.

**Team ECOLITH · Vidyavardhaka College of Engineering (VVCE), Mysuru · SustainIQ 2026 · CE-05 Campus Carbon Ledger**

> A campus carbon ledger that can't be faked — measured every hour, approved by humans, sealed so no one can change it.

## Run on your laptop (VS Code)
```bash
npm install        # once
npm run dev        # opens http://localhost:5173
npm test           # 11 checks: energy balance, CO2 formulas, outage, limits, gaps, tamper detection, uploads
npm run build      # production files in dist/
```

## Architecture
```
Browser (React + Three.js)            Render web service (FastAPI)          Render PostgreSQL
 hourly ledger, SHA-256 per hour  ──►  /api/events  /api/files  /api/verify ──► events, files tables
 Approve / Reject, uploads, seals ◄──  /api/try-edit (demo: DB refuses)        INSERT only — UPDATE/DELETE
                                                                               blocked by triggers;
                                                                               each row = sha256(prev + row)
```
- **What is saved:** every Approve / Reject click, every uploaded meter file (original text + SHA-256), every monthly seal.
- **After a refresh** the website reloads the decisions and seals from the database.
- **Outside seal:** the month-end fingerprints are stored in the locked database, so a chain rebuilt inside the browser no longer matches.
- **Locked rows:** the database itself refuses edits (`LOCKED: events rows cannot be changed`). Even if triggers were removed, `/api/verify` finds the changed row through the hash chain.
- **Offline:** if the API is unreachable, the site keeps working in browser-only mode and says so.

### Run the backend locally
```bash
cd server
pip install -r requirements.txt
uvicorn app:app --port 8000      # SQLite file server/satyaledger.db
python -m pytest -q tests        # 5 checks: chain, locked rows, raw-tamper detection, files, bad input
```
The website on `localhost` talks to `http://localhost:8000` automatically.

## Deploy on Render (main website)
1. Click **Deploy to Render** above and sign in with GitHub.
2. Render reads `render.yaml`: static site + FastAPI web service + free PostgreSQL. Click **Deploy Blueprint**.
3. Every push to `main` redeploys automatically.

## Publish on GitHub Pages (backup)
1. In VS Code: **Source Control → Publish to GitHub → public repository `satyaledger`**.
2. On GitHub: **Settings → Pages → Source: GitHub Actions**, then **Actions → Deploy backup site → Run workflow**.
3. Every push to `main` builds and deploys automatically (`.github/workflows/deploy.yml`).
   Link: `https://<your-github-username>.github.io/satyaledger/`

## What's inside
| Module | What it does |
|---|---|
| 3D Campus | Conceptual VVCE digital twin. Gold = solar, blue = grid, orange = diesel particles, sized by kW. 24-hour slider, day/night, grid-outage mode. Click buildings, grid tower, generators. |
| Solar | Hour-matched solar share vs yearly-bill share (hidden carbon), solar health vs Mysuru benchmark (1645 kWh/kWp). |
| Grid | Daily smart limit = usual weekday use − 10 %. 80 % alert, 100 % relay signal to non-essential loads only. Yearly CO₂ cap. |
| Diesel | Old vs new generator: kWh, litres, hours, L/kWh, CO₂. "Run new first" saving. Configurable load curve. |
| Surplus | Allocate noon surplus (pumps, washing, water heating, EV, chilled-water). Why no seasonal battery. |
| Ledger | Saved in a locked PostgreSQL database. SHA-256 hash chain of every hour, click a record for its calculation and provenance. Tamper demo, attacker-rebuild demo caught by the monthly seal kept outside. Approve / Reject only gap review (3 AI tries → honest range). |
| Data | Upload CSV meter files (any interval; kWh, kW or running totals; many inverters; DG run log). MEASURED / ESTIMATED / MISSING / RANGE labels. CSV templates. |
| Plan | Efficiency, load shifting, extra solar, new-DG-first → before/after CO₂ and ₹, recommendation cards. |
| Live demo | 7 guided, skippable steps. |

## Works for any campus
A campus is a **profile** (`src/data/profiles.ts`: name, location, kWp, generators, buildings) plus its **meter files**. The selector includes VVCE and the other Mysuru sites from Table 2 of the VVCE study.

## Data (labelled in the app)
| Data | Status | Source |
|---|---|---|
| VVCE solar size & location (82.9 kWp, Plant 2) | Real | Raghavendra D. & B. Sadashive Gowda, Engineering Review 2025, doi 10.30765/er.2796 (Table 2); coordinates match VVCE AICTE disclosure |
| Hourly sunshine | Real (NASA POWER Mysuru cell) | https://power.larc.nasa.gov/data-access-viewer/ |
| Monthly solar & load totals | Real Mysuru campus | JSS AHER energy audit |
| Grid factor | CEA CO₂ Baseline v19 (0.7167 kg/kWh) shaped hourly by Grid-India mix (our method) | https://cea.nic.in |
| VVCE load & diesel | **DEMO** until the CESC bill and DG logbook are uploaded | — |
| Generator rates 0.29 / 0.24 L/kWh | Placeholders until fuel meters report | — |

Diesel CO₂ = litres × 2.68 kg. Grid CO₂ = kWh × hourly factor. Solar = 0 at use (panel manufacturing reported separately).
A hash proves a record was not changed after sealing; it does not prove the meter was accurate.

## Stack
React 18 · TypeScript · Vite · Three.js · React Three Fiber · Drei · Framer Motion · Zustand · Web Crypto SHA-256 · FastAPI · PostgreSQL (SQLite locally).
