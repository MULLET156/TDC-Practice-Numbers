# Practice Numbers — notes for agents

Read the shared plan first: **MULLET156/TDC-Office-Plan** (README, PLAN, CONTRACT, DESIGN, SITE-OUTLINE, STATUS) and the kickoff `prompts/6-practice-numbers.md`. Follow CONTRACT.md exactly; propose changes as an issue there titled `Contract change: ...`.

Module id `numbers`, port 3104, accent Bronze. **Read only. Owner and admin only.**

## Rules
- Node.js 20+ built-ins only. No npm dependencies.
- Pull `main` and check open PRs first. Short branch → PR → **merge it yourself** when CI is green (Windows and Linux) and `scripts/check-module.js` (in TDC-Dental-Dashboard) passes. Bump the version in `package.json` to publish: merging a new version to `main` publishes a release and the image `ghcr.io/mullet156/tdc-practice-numbers`, which the office TrueNAS installs by itself at night (rolls back if it doesn't start). Check the release workflow went green. Contract changes need Ryan's OK first.
- **Where it runs** (Ryan, 2026-11-27): only in the office on TrueNAS, demo or real Open Dental (whichever the gateway is connected to; `TDC_DEMO_ONLY` unset). No Hostinger. Build and test against the shared demo Open Dental (`opendental-demo`, PLAN.md) with `TDC_DEMO_ONLY=on`, and with invented data in `test/helpers.js`. **Never pull real patient details into your chat**: check the office setup with `/health`, totals, or test patient PatNum 8133.
- **Folders** (PLAN.md "The data folder"): `/mnt/<pool>/dental-office-suite/numbers` → `/config`, `/mnt/<pool>/dental-office-suite/module-settings/numbers` → `/config/shared` (read-write). The practice installs with `tdc-office.yaml` (TDC-Office-Installer); `truenas/compose.yaml` is for running it alone.
- Office settings (time zone, clinic days, closed dates, provider colours) come from the `X-TDC-Office` header (CONTRACT §3, `officeFromHeaders`), with `.env` only as a fallback. No `GATEWAY_KEY` in `module.env` = switched off in the Dashboard: a friendly "switched off" page.
- Open Dental only through the gateway with this module's key, using `vendor/opendental-core/` (never edit it; update with `node scripts/sync-core.js <version>`). Need a report? Open `Report request: <name>` in opendental-claude.
- **Real numbers only** (Ryan, 2026-11-17): no sample or made-up numbers on the pages. A report the gateway doesn't answer shows "Not available yet". Tests use invented data only.
- Open Dental data stays in memory (5-minute cache for totals); patient lists (`/api/list/*`) are never cached, never logged, and only load after a tap. No patient names on totals pages or the tile.
- No patient data in code, tests, issues, logs or screenshots. Never print or commit secrets.
- Follow DESIGN.md; use the shared `.tdc-*` classes. `public/numbers.css` holds only what the kit lacks (number cards, charts), with `--tdc-*` colours only.
- README and PR descriptions in plain language, Windows first, with "How to test". Update only the Practice Numbers row in TDC-Office-Plan/STATUS.md.

## Map
- `server.js` — starts the app; `--check` checks settings. `lib/settings.js` — `.env`, then the environment, then `/config/shared/module.env` from the Dashboard (wins, re-read every 30 s; CONTRACT §8), and the `recheck` file there (the Dashboard switched Open Dental: clear the cache, re-check demo/real, delete it). `lib/client.js` — the gateway client, rebuilt when the key changes.
- `scripts/runner.js` — the updater (from the Daysheet/gateway), plus the Dashboard's `update.json`/`version.json` in `/config/shared` (CONTRACT §10; that folder is read-write, the module never writes `module.env`); `scripts/init.js` makes the office `.env`; `scripts/build.js` the release download; `scripts/demo-check.js` checks every page, tile and list against the demo Open Dental (CI job `demo`). `Dockerfile`, `truenas/compose.yaml`, `.github/workflows/release.yml`.
- `lib/app.js` — routes, signature + role check, demo/real check (CONTRACT §1, every 5 min; old `TDC_STAGE` accepted), tile, manifest, logs.
- `lib/data.js` — every report call, the in-memory cache (fresh 5 min; after that the day's last answer is served at once and refreshed in the background, issue #24), totals and comparisons. `lib/app.js` sends *Loading…* cards when a page isn't ready in 1.5 s; `numbers.js` waits with `?_wait=1` and reloads.
- `lib/workdays.js` — per doctor day (Ryan, 2026-11-30): a doctor day = a day any non-hygienist provider (Open Dental IsSecondary off) completed production; hygiene-only days separate. `data.dayStats` = `production_by_day` for the office + one per doctor.
- Hygiene page (Ryan, 2026-12-02): `data.hygiene` = production_by_provider (hygienists = IsSecondary) + procedure_counts for the codes in `HYG` + production_by_day per hygienist. Rates change in points, not percent.
- Goal, recall, staff hours (opendental-claude 0.36): `data.goal` (goals_by_day, current month; never red), `data.recall` (recall_totals + reappointment_rate), `data.staffHours` (staff_hours) → production and collections per staff hour. An older gateway without a report answers 404 → "Not available yet".
- opendental-claude 0.36.3 (issue 82): `data.staffCost` (staff_hours_by_employee × rate per job title; owner only, never fetched for admins), `data.acceptance` (case_acceptance, Production), `data.sources` + `data.visits` (new_patients_by_source, visit_counts; Patients tab).
- `lib/health.js` — Practice health scorecard (Ryan, 2026-12-11): vital signs over the last 90 days (`window90`; case acceptance 30 days earlier), healthy ranges (sources in README), `band` → Healthy/Watch/Off, `changes` → What changed. Drawn by `pages.healthSection` at the top of At a glance.
- `lib/targets.js` — owner settings in `$TDC_CONFIG/targets.json` (Ryan, 2026-12-02): hourly cost per job title, employee → job title, typical targets. `/settings`, owner role only; values never logged. Overhead: Ryan chose to leave it out.
- `lib/periods.js` — date ranges and what each is compared with. `lib/pages.js` — HTML. `lib/charts.js` — SVG charts. `lib/fmt.js` — money, %, arrows.
- `public/numbers.js` — Chart/Table switch, range picker, patient lists. `public/numbers.css`.
- `test/` — `node --test` with a made-up gateway (`test/helpers.js`). CI also runs the module against opendental-claude `npm run demo` (job `demo`).
