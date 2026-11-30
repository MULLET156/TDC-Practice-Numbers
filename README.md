# Practice Numbers

The owner's view of how Toledo Dental Care is doing: production, collections, A/R and trends, straight from Open Dental. It's one module of the TDC Office suite and opens inside the Dental Dashboard at `/m/numbers/`. **Owners and admins only. It never changes anything in Open Dental.**

## What's on it

| Page | What you see |
|---|---|
| **At a glance** | Gross production, collections, net production, adjustments and write-offs, new patients and the collection rate, each compared with the period before and with last year (green arrow = good news, red = worth a look). Then the rest of this month: what's scheduled from tomorrow to month end, and "done plus scheduled" against all of last month. A 13-month production chart. |
| **Production** | By provider, by day (by week or month for long ranges) and by procedure code, plus a short list of codes you watch (crowns, implants…). |
| **Collections** | Patient and insurance payments, by provider, and the collection rate (collections ÷ net production). |
| **A/R** | Aging (0–30, 31–60, 61–90, over 90 days), outstanding claims by how long they've been out, and unsent claims. Lists with patient names open only when you tap a button, and are never saved. |

Every page has a date picker: **This month, Last month, Quarter, Year to date, Custom**. Every chart has a **Chart | Table** switch, prints its numbers on the chart (nothing hides behind hover on a tablet), and works on phones.

The Dashboard home gets one tile, **Production MTD**: month to date against last month to date. It shows no patients.

**Numbers come only from Open Dental**, through the office gateway. If the gateway doesn't answer a report, that card says **Not available yet** instead of showing a made-up number, and a note at the top lists what's missing.

## Where it runs

**In the office, on the TrueNAS box**, next to the gateway and the Dashboard, with the real Open Dental (PLAN.md, "Where it runs"). It's a container that updates itself from GitHub releases. **Step-by-step setup: [docs/truenas.md](docs/truenas.md).**

- It listens only on the NAS itself (`127.0.0.1:3104`) and answers only requests signed by the Dashboard.
- It reaches Open Dental only through the gateway (`127.0.0.1:8787`) with its own `numbers` key.
- **Every key is entered in the Dashboard** (Settings → Modules). The Dashboard writes Practice Numbers' `module.env`; Practice Numbers checks it every 30 seconds, so a new key works without a restart. Nobody edits a settings file in the office.
- Updates can be driven from the Dashboard's Updates page too (auto-update on/off, pin a version, Update now, Roll back).
- It checks every 5 minutes that the gateway's stage matches its own (`TDC_STAGE=live` in the office). If not, it shows **Numbers are paused** instead of numbers.
- Nothing from Open Dental is written to disk. Totals stay in memory for 5 minutes; patient lists aren't kept at all.
- Merging a new version to `main` publishes a release and the image `ghcr.io/mullet156/tdc-practice-numbers`. The office copy installs it by itself at 3 am, and goes back to the last good version if the new one doesn't start.
- **To install it for the practice, use the one-file `tdc-office.yaml` in [TDC-Office-Installer](https://github.com/MULLET156/TDC-Office-Installer)**: it installs the gateway, the Dashboard and every module, with an on/off switch for each. [docs/truenas.md](docs/truenas.md) is for running Practice Numbers on its own, in the same folders.
- Switched off in the Dashboard, it shows a friendly "switched off" page instead of numbers.
- The office's time zone, clinic days and closed dates come from Dashboard → Settings → Office.

## Try it on your own computer (Windows, fake data)

For building and testing only. It uses the demo gateway's **fake** data, never the office database.

You need **Node.js 20 or newer**: in **Command Prompt**, `node -v` should say v20 or higher. If not, install the LTS version from [nodejs.org](https://nodejs.org).

1. Download **opendental-claude** and **TDC-Practice-Numbers** from GitHub (**Code → Download ZIP**, then **Extract All**).
2. In the opendental-claude folder, open Command Prompt and run `npm run dev`. That's the demo gateway on `http://127.0.0.1:8787`.
3. In the Practice Numbers folder, copy **.env.example** to **.env** and fill in `MODULE_SECRET` (from your test Dashboard: **Settings → Modules → Add a module**, id `numbers`, address `http://127.0.0.1:3104`) and `GATEWAY_KEY=odg_test_numbers_key_0004`.
4. Double-click **start.cmd**. You should see `Practice Numbers … (design stage) listening on http://127.0.0.1:3104/`.

The demo gateway answers only some reports with fake data, so some cards say **Not available yet** there.

## How to test

**The automatic tests** (made-up data only): in the folder, open Command Prompt and run `npm test`. The summary should say `fail 0`.

**In the office, after [docs/truenas.md](docs/truenas.md):**

1. After entering the key in the Dashboard, the app log has a line with `"event":"stage_ok"`, `"stage":"live"` and `"key_ok":true` within a minute.
2. In **System → Shell**: `curl http://127.0.0.1:3104/health` answers `{"ok":true,…}`.
3. Log in to the Dashboard as an owner. Open **Practice Numbers**. You should see four big tabs: At a glance, Production, Collections, A/R.
4. **At a glance:** the number cards show this month so far, each with an arrow line "vs Oct 1 – 17" and "vs last year". Check one number against Open Dental (for example **Reports → Production and Income** for the same dates).
5. Tap **Last month**, then **Year to date**, then **Custom**, pick two dates and tap **Show**. The banner's dates and the "Compared with…" line should change each time.
6. On any chart, tap **Table**: the same numbers as a table. Tap **Chart** to go back. It remembers your choice.
7. **A/R:** tap **Families with a balance**. A list with names appears. Tap **Hide**, or leave the page, and it's gone.
8. **On a phone:** the tabs move to the bottom of the screen; charts turn into sideways bars.
9. Log in as someone who is **not** an owner or admin: Practice Numbers isn't in their apps, and its address says "Practice Numbers is for owners and admins".
10. **Dashboard tile:** the home page shows **Production MTD** with last month to date under it.

**Contract check (for agents):** on the NAS, with the module running, from a copy of TDC-Dental-Dashboard:
```
node scripts/check-module.js http://127.0.0.1:3104 --env /mnt/<pool>/tdc-office/module-settings/numbers/module.env
```

## Next

- Use the gateway's `collections_by_month` (opendental-claude 0.13.0 and later) so the 13-month chart can show collections too.
