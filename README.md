> **Moved (2026-12-12):** this repo is now the folder [`modules/numbers/`](https://github.com/MULLET156/dental-office-suite/tree/main/modules/numbers) in **[MULLET156/dental-office-suite](https://github.com/MULLET156/dental-office-suite)**, with its full history. This repo is archived (read-only); its issues stay readable here. New work, issues and releases go there.

<p><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MULLET156/TDC-Office-Plan/main/brand/suite/logo-horizontal-dark.svg"><img src="https://raw.githubusercontent.com/MULLET156/TDC-Office-Plan/main/brand/suite/logo-horizontal.svg" alt="Dental Office Suite" height="56"></picture></p>

# Practice Numbers

The owner's view of how the practice is doing: production, collections, A/R and trends, straight from Open Dental. It's one module of Dental Office Suite and opens inside the Dental Dashboard at `/m/numbers/`. **Owners and admins only. It never changes anything in Open Dental.**

## What's on it

| Page | What you see |
|---|---|
| **At a glance** | Gross production, collections, net production, adjustments and write-offs, new patients and the collection rate, each compared with the period before and with last year (green arrow = good news, red = worth a look). Then the rest of this month: what's scheduled from tomorrow to month end, and "done plus scheduled" against all of last month. A 13-month production chart.. **This month's goal**: produced so far, then scheduled from tomorrow, against the goal (each provider's hourly goal in Open Dental × scheduled hours, as on the Daysheet), "projected x% of goal", doctor and hygiene rows, and what each doctor day left needs to average. **Production per staff hour** from Open Dental's time clock. **Staff cost** (owner only): hours from the time clock × your hourly cost per job title, and staff cost as a % of collections. |
| **Production** | By provider, by day (by week or month for long ranges) and by procedure code, plus a short list of codes you watch (crowns, implants…). **Case acceptance**: treatment planned in the dates, how much is done or scheduled, and what is still unscheduled (ready to schedule or to discuss), by provider. |
| **Per doctor day** | Production per doctor day: production on the days a doctor worked, divided by those days. Hygiene-only days are a separate number. By month against the same month a year earlier, by week against the same week a year earlier (52 weeks back, so Thanksgiving week lines up), and by weekday. At a glance shows it too, with where the month will land at this pace. |
| **Hygiene** | What the hygienists produce (and their share of the office), production per hygiene visit and per hygienist day, by hygienist. How often visits include perio care (perio maintenance or D4346), fluoride and an exam, SRP quadrants, and a count of each hygiene code. A hygienist is a provider marked "Is Secondary (hygienist)" in Open Dental; a visit is counted from the prophy, D4346 and perio maintenance codes. **Recall and reappointment**: how many hygiene patients left with their next visit booked, recall patients due with no appointment, and the share of recall patients booked ahead. Owner only: hygiene production ÷ hygienist cost (typical about 3×). |
| **Patients** | New patients and where they came from (their first "referred from" in Open Dental, with what they have produced since; patients who referred show as "Patient referral", none entered as "Unknown"), completed visits, production per visit, and visits by provider. Also: patients seen and visits per patient; **new patients: treatment accepted** (planned in their first 30 days, done or scheduled); **do new patients stay** (back for hygiene or any visit within 6 months, booked ahead); new patients by month (13 months, split by the top sources); new patients by first-visit provider with first-visit production. These appear once the gateway has the reports (opendental-claude #95). **Patients coming and leaving** (the 2027 focus): active patients (seen in the last 18 months) by month for 13 months, with new, came back, lost and the net change, and the year so far. |
| **Targets and staff costs** (owner only) | An average hourly cost for each job title (front desk, assistant, hygienist, other; no one's own pay) for labour cost, and the faint "typical" marks: hygiene 25–33% of production, collection rate 98%+, staff cost 25–30% of collections, hygienist 3× their cost. Saved in Practice Numbers' own folder (`targets.json`), never in Open Dental. Also the goals for the collection rate (98% of net production) and A/R over 90 days (under $20,000). |
| **Collections** | Patient and insurance payments, by provider, and the collection rate (collections ÷ net production). Collections per staff hour. |
| **A/R** | Aging (0–30, 31–60, 61–90, over 90 days), outstanding claims by how long they've been out, and unsent claims. Lists with patient names open only when you tap a button, and are never saved. Over 90 days is shown against a goal in dollars (default under $20,000, from the 2027 plan) and the typical share (under 15%). |

Every page has a date picker: **This month, Last month, Quarter, Year to date, Custom**. Every chart has a **Chart | Table** switch, prints its numbers on the chart (nothing hides behind hover on a tablet), and works on phones.

The Dashboard home gets one tile, **Production MTD**: month to date against last month to date. It shows no patients.

**Numbers come only from Open Dental**, through the office gateway. If the gateway doesn't answer a report, that card says **Not available yet** instead of showing a made-up number, and a note at the top lists what's missing.


## Practice health (top of At a glance)

The vital signs that dental practice advisers watch most, over the **last 90 days**, each against a healthy range (shaded), with a status (Healthy, Watch, Off), the 90 days before and a year ago, and a 12-month line where Open Dental gives the number by month. A "What changed" box names the three biggest moves.

| Vital sign | Healthy range | Where the range comes from |
|---|---|---|
| Collections ÷ net production | your goal (98%+) | Dental Economics: 98–99% of adjusted production, under 96% means billing or follow-up problems; Levin Group: 99% |
| Case acceptance (dollars), planned 1–4 months ago | solid 60%+, top practices 75% | Henry Schein One Catalyst Index 2026: average about 45%, top 10% 75% |
| Hygiene share of production | 30–35% | Dental Economics: about 35%; Michigan Dental Association: 65% doctor, 35% hygiene |
| Hygiene reappointment | 90%+ | ADA, "Measuring Success" |
| Production per doctor day | $3,500+ | Dental Economics |
| Production per hygienist day | about $1,000 | Dental Economics; Aldrich Advisors |
| Active patients, past year | holding or growing | Aldrich Advisors: at least as many new patients as are lost |
| A/R over 90 days | your goal (at most $20,000) | 2027 plan |
| Staff cost ÷ collections (owner only) | 25–30% | common overhead benchmarks (staff 25–30% of collections) |
| Overhead ÷ collections (owner only, QuickBooks) | 55–65% | ADA: average 60–65% of collections; Dental Economics (dental CPA): about 60% |
| Profit before doctor pay (owner only, QuickBooks) | 35%+ | what is left when overhead is 65% or less |

The owner can change any range in **Targets and staff costs**.

## Overhead and profit (QuickBooks Online, owner only)

With QuickBooks connected, **At a glance** gets a **Where the money goes** section (last 3 full months), and the scorecard gets **Overhead ÷ collections** and **Profit before doctor pay**. Practice Numbers reads only the monthly **Profit and Loss**; it never changes the books. Admins never see it, and their visits never call QuickBooks.

- **Overhead** is every cost of running the practice except the doctor's own pay, ÷ Open Dental collections for the same months.
- Each QuickBooks expense account goes in one group: Staff, Dental supplies, Lab and milling, Facility and equipment, Marketing, Office and other, or **Not overhead** (doctor pay, loan payments and interest, depreciation, owner perks). Practice Numbers guesses from the account name; the owner fixes any guess under **Targets and staff costs → QuickBooks accounts**.

| Group | Healthy share of collections | Source |
|---|---|---|
| Staff | 25–30% (your staff cost targets) | Burkhart Dental overhead analysis: 26–31% |
| Dental supplies | 5–7% | Dental Economics: budget 6% |
| Lab and milling | 7–10% | Dental Economics: budget 8%, and CAD/CAM blocks belong in lab fees |
| Facility and equipment | 7–10% | Dental Economics: about 10%, rent about half of it |
| Marketing | 2–5% | Dental Economics 1–2%; other advisers 3–5% |
| Office and other | up to 9% | Dental Economics: 11% for business costs including marketing |

**Set it up once (Windows or any computer):**

1. Go to **developer.intuit.com**, sign in with the practice's Intuit login, and choose **Create an app** → **QuickBooks Online and Payments**. Name it "TDC Practice Numbers". Pick the **Accounting** scope only.
2. Open the app's **Keys & credentials** → **Production**. Intuit asks a short questionnaire (it's an app for your own company; answer for one company, no app store listing). Under **Redirect URIs** add the office address followed by `/m/numbers/qbo/callback`, for example `https://<office name>:<port>/m/numbers/qbo/callback`. If you also open the Dashboard by its away address, add that one too.
3. Copy the **Client ID** and **Client Secret** into the Dashboard: **Settings → Connections → QuickBooks Online** (owner password). Practice Numbers picks them up within a minute.
4. In Practice Numbers, open **Targets and staff costs** → **Connect QuickBooks** → **Continue to QuickBooks**, sign in, pick the practice's company and tap **Connect**. You come back to the same page with "Connected".
5. Check the **QuickBooks accounts** list: put each account in the right group and tap **Save**.

The connection (company id and sign-in token) is kept in the module's own folder (`quickbooks.json`, owner-readable only); the keys stay in the Dashboard. **Disconnect** on the same page forgets it and tells QuickBooks. QuickBooks asks you to sign in again if the connection isn't used for about 100 days; Practice Numbers then shows **Reconnect QuickBooks**. For a test company, set `QBO_SANDBOX=on` and use the app's Development keys. If the office address can't be worked out, set `QBO_REDIRECT_URI` to the exact Redirect URI.
## Where it runs

**In the office, in Docker** (the TrueNAS box at TDC), next to the gateway and the Dashboard, with the real Open Dental (PLAN.md, "Where it runs"). It's a Docker image that updates itself from GitHub releases. **Setup: "Run it with Docker" below.**

- It listens only on the NAS itself (`127.0.0.1:3104`) and answers only requests signed by the Dashboard.
- It reaches Open Dental only through the gateway (`127.0.0.1:8787`) with its own `numbers` key.
- **Every key is entered in the Dashboard** (Settings → Modules). The Dashboard writes Practice Numbers' `module.env`; Practice Numbers checks it every 30 seconds, so a new key works without a restart. Nobody edits a settings file in the office.
- Updates can be driven from the Dashboard's Updates page too (auto-update on/off, pin a version, Update now, Roll back).
- It works with the **demo** or the **real** Open Dental, whichever the gateway is connected to (the Dashboard shows a **Demo data** badge for the demo). With `TDC_DEMO_ONLY=on` (laptops, tests) it refuses anything but the demo and shows **Numbers are paused**.
- Nothing from Open Dental is written to disk. Totals stay in memory for 5 minutes; patient lists aren't kept at all.
- Merging a new version to `main` publishes a release and the image `ghcr.io/mullet156/tdc-practice-numbers`. The office copy installs it by itself at 3 am, and goes back to the last good version if the new one doesn't start.
- **To install it for the practice, use the one-file `tdc-office.yaml` in [TDC-Office-Installer](https://github.com/MULLET156/TDC-Office-Installer)**: it installs the gateway, the Dashboard and every module, with an on/off switch for each. "Run it with Docker" below is for running Practice Numbers on its own, in the same folders.
- Switched off in the Dashboard, it shows a friendly "switched off" page instead of numbers.
- The office's time zone, clinic days and closed dates come from Dashboard → Settings → Office.

## Run it with Docker

Practice Numbers is published as a **Docker image**: **`ghcr.io/mullet156/tdc-practice-numbers`**. It's public, tagged `latest` and with each version (for example `:1.2.3`). It runs on any machine with Docker:
- a Linux server;
- a NAS (TrueNAS SCALE, Synology, Unraid and others);
- Docker Desktop on Windows or Mac, for trying it out.

> **For a practice, use the one-file install.** `tdc-office.yaml` in [TDC-Office-Installer](https://github.com/MULLET156/TDC-Office-Installer) runs the gateway, the Dental Dashboard and every module together, with an on/off switch for each module in the Dashboard. The steps below run Practice Numbers on its own, in the same folders, so it can join the one-file install later without moving anything.

### What it needs

| | |
|---|---|
| Image | `ghcr.io/mullet156/tdc-practice-numbers:latest` |
| Network | `network_mode: host`. It listens only on `127.0.0.1:3104`; owners and admins reach it through the Dental Dashboard. |
| User | `568:568`, which must own its folders |

**Folders** (`${TDC_DATA}` is the one data folder for the whole suite):

| On the host | In the container | What's in it |
|---|---|---|
| `${TDC_DATA}/numbers` | `/config` | Its own files (no Open Dental data is ever stored) |
| `${TDC_DATA}/module-settings/numbers` | `/config/shared` | Its keys (`module.env`, written by the Dashboard), `update.json`, `version.json` |

**Settings** (environment variables):

| Variable | |
|---|---|
| `TZ` | Time zone, for example `America/Los_Angeles` |
| `GATEWAY_URL` | The gateway, `http://127.0.0.1:8787` |
| `UPDATE_HOUR` | Hour of the nightly update check (default `3`) |

### With Docker Compose (any machine)

1. Pick the data folder for the suite, for example `/srv/dental-office-suite`. Create Practice Numbers's folders and give them to user 568:
   ```bash
   sudo mkdir -p /srv/dental-office-suite/module-settings/numbers /srv/dental-office-suite/numbers
   sudo chown -R 568:568 /srv/dental-office-suite
   ```
2. Save this as `compose.yaml`. It's the same as [`truenas/compose.yaml`](truenas/compose.yaml), with a different folder:
   ```yaml
   services:
     tdc-numbers:
       image: ghcr.io/mullet156/tdc-practice-numbers:latest
       restart: unless-stopped
       network_mode: host
       user: "568:568"
       environment:
         TZ: America/Los_Angeles
         GATEWAY_URL: http://127.0.0.1:8787
         UPDATE_HOUR: "3"
       volumes:
         - /srv/dental-office-suite/numbers:/config
         - /srv/dental-office-suite/module-settings/numbers:/config/shared
   ```
3. Start it: `docker compose up -d`.
4. Check it: `curl http://127.0.0.1:3104/health` should answer `{"ok":true,…}`. If it doesn't, `docker compose logs` shows why.
5. In the Dental Dashboard, go to **Settings → Modules** and switch Practice Numbers on (address `http://127.0.0.1:3104`). The Dashboard writes its keys, and Practice Numbers picks them up within 30 seconds. Nobody edits a settings file.

**Docker Desktop (Windows or Mac):** turn on host networking first (**Settings → Resources → Network → Enable host networking**), and use a folder like `C:\dental-office-suite` instead of `/srv/dental-office-suite`. This is good for trying it out. For the office, use a Linux Docker host or NAS, or wait for the Windows install.

### On TrueNAS SCALE

1. **Once for the whole suite:** create a dataset named `dental-office-suite` with preset **Apps** and **Encryption: Key** (Datasets → Add Dataset). Its path is `/mnt/<pool>/dental-office-suite`.
   Then, in **System → Shell**, create this part's folders and give them to the apps user: the same `mkdir` and `chown` lines as in step 1 of the Docker Compose steps, with `/mnt/<pool>/dental-office-suite` in place of `/srv/dental-office-suite`. If you skip this, Docker creates the folders owned by the wrong user and the app can't save anything.
2. **Apps → Discover Apps → ⋮ → Install via YAML.** Name the app, then paste [`truenas/compose.yaml`](truenas/compose.yaml) with `<pool>` replaced by your pool's name. Click **Save**.
3. **Check it:** **Apps →** your app **→ Logs** shows it starting. In **System → Shell**, `curl http://127.0.0.1:3104/health` answers `{"ok":true,…}`.
4. In the Dental Dashboard, go to **Settings → Modules** and switch Practice Numbers on (address `http://127.0.0.1:3104`). The Dashboard writes its keys, and Practice Numbers picks them up within 30 seconds. Nobody edits a settings file.

What to expect and troubleshooting: **[docs/truenas.md](docs/truenas.md)**.

### Updates

Each container checks GitHub for a new release every night (`UPDATE_HOUR`, default 3 am). It checks the download, switches to it, and goes back to the last good version by itself if the new one doesn't start. In the suite, **Dashboard → Settings → Updates** can switch automatic updates off, pin a version, update now or roll back. To pin by hand, change `:latest` to a version, for example `:1.2.3`.

## Try it on your own computer (Windows, demo data)

For building and testing only. It uses the shared **demo Open Dental** (one invented practice), never the office database.

You need **Node.js 20 or newer**: in **Command Prompt**, `node -v` should say v20 or higher. If not, install the LTS version from [nodejs.org](https://nodejs.org).

1. Download **opendental-claude** and **TDC-Practice-Numbers** from GitHub (**Code → Download ZIP**, then **Extract All**).
2. Start the **demo Open Dental** and the gateway in front of it: in the opendental-claude folder, double-click **start-demo.cmd** (or run `npm run demo`). It prints the test keys; the `numbers` key is `odg_test_numbers_key_0004`. The gateway's `/health` (`http://127.0.0.1:8787/health`) should say `"opendental":"demo"`.
3. In the Practice Numbers folder, copy **.env.example** to **.env**. It already has `TDC_DEMO_ONLY=on`, so Practice Numbers refuses to show anything if the gateway is ever connected to a real Open Dental. Fill in `MODULE_SECRET` (from your test Dashboard: **Settings → Modules**, id `numbers`, address `http://127.0.0.1:3104`) and `GATEWAY_KEY`.
4. Double-click **start.cmd**. You should see `Practice Numbers … (demo only) listening on http://127.0.0.1:3104/`.

## How to test

**The automatic tests** (made-up data only): in the folder, open Command Prompt and run `npm test`. The summary should say `fail 0`.

**Against the demo Open Dental** (after the laptop steps above): run `node scripts/demo-check.js http://127.0.0.1:3104 <your MODULE_SECRET>`. Every page, the tile and the three name lists should say `ok`, ending with "Everything answers from the demo Open Dental." CI does the same on every pull request.

**In the office, after installing it ("Run it with Docker"):**

1. After switching it on in the Dashboard, the app log has a line with `"event":"opendental_ok"`, `"opendental":"real"` (or `"demo"`) and `"key_ok":true` within a minute.
2. In **System → Shell**: `curl http://127.0.0.1:3104/health` answers `{"ok":true,…}`.
3. Log in to the Dashboard as an owner. Open **Practice Numbers**. You should see four big tabs: At a glance, Production, Collections, A/R.
4. **At a glance:** the number cards show this month so far, each with an arrow line "vs Oct 1 – 17" and "vs last year". Check one number against Open Dental (for example **Reports → Production and Income** for the same dates).
5. Tap **Last month**, then **Year to date**, then **Custom**, pick two dates and tap **Show**. The banner's dates and the "Compared with…" line should change each time.
6. On any chart, tap **Table**: the same numbers as a table. Tap **Chart** to go back. It remembers your choice.
7. **A/R:** tap **Families with a balance**. A list with names appears. Tap **Hide**, or leave the page, and it's gone.
8. **On a phone:** the tabs move to the bottom of the screen; charts turn into sideways bars.
9. Log in as someone who is **not** an owner or admin: Practice Numbers isn't in their apps, and its address says "Practice Numbers is for owners and admins".
10. **Dashboard tile:** the home page shows **Production MTD** with last month to date under it.
11. **QuickBooks (owner):** after the setup steps above, **At a glance** shows **Where the money goes** with overhead, overhead ÷ collections and profit before doctor pay, and the scorecard shows the same two percentages. Check the overhead total against QuickBooks **Reports → Profit and Loss** for the same 3 months, less the accounts in **Not overhead**. Log in as an admin: none of it shows.

**Contract check (for agents):** on the NAS, with the module running, from a copy of TDC-Dental-Dashboard:
```
node scripts/check-module.js http://127.0.0.1:3104 --env /mnt/<pool>/dental-office-suite/module-settings/numbers/module.env
```

## Next

## License

Copyright © 2026 Ryan A. Millet. **All rights reserved.** The code is public so it can be read, but it may not be copied, changed, sold or used without written permission. See [LICENSE](LICENSE).
