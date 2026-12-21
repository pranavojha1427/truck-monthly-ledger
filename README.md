# Truck Monthly Ledger (FleetLedger)

A web application for managing monthly truck trips, pending Bhada billing, fuel (`Tel`) & mileage, `Maal ka price`, 10-day driver **Hissab** settlements (Cash/UPI split & carry-forward Baki), driver wages, monthly **kharcha**, and on-demand printable PDF / Excel (`.xlsx`) / CSV reports.

## Live Hosting (GitHub Pages) vs. Local Desktop Mode

- **GitHub Pages (Static Web App)**: Deploy anytime with `npm run deploy:pages` (pushes the static build to the `gh-pages` branch). Stores your data locally in your browser (`localStorage`) and supports full JSON **Backup / Restore** in *Manage Trucks & Data Backup*, plus client-side `.xlsx` / `.csv` / PDF exports.
- **Local Windows / Node Mode (SQLite)**: Stores data in `data/truck_ledger.db` on disk.

## Quick Start (Local Windows)

Double-click `start.bat`, or run:

```powershell
npm install
npm run build
npm start
```

Then open [http://127.0.0.1:3456](http://127.0.0.1:3456).

## Running Tests

```powershell
npm test
```
