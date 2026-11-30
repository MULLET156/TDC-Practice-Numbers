# Practice Numbers on TrueNAS (the office server)

Practice Numbers runs **inside the office**, on the TrueNAS box, next to the gateway and the Dental Dashboard (PLAN.md, "Where it runs"). It reads the real Open Dental only through the gateway on the same box, listens only on the NAS itself (`127.0.0.1:3104`), and updates itself from GitHub.

**For the practice, the install is the one-file `tdc-office.yaml` (TDC-Office-Installer).** It sets up everything on this page for you. This page is for running Practice Numbers **on its own** while the suite is being built.

```
Office browsers ──► Dashboard (TrueNAS)
                        │ 127.0.0.1:3104, signed requests only
                   Practice Numbers (this app)
                        │ 127.0.0.1:8787, the "numbers" key
                   gateway ──► Open Dental
```

- Staff only ever open the **Dashboard**, and only owners and admins see Practice Numbers. It answers only requests the Dashboard has signed. **Never point a tunnel or a port forward at 3104.**
- Read only. Open Dental totals stay in memory for up to 5 minutes, never on disk. Lists with patient names (A/R by family, claims) load only when tapped and aren't kept at all.
- **Every key is entered in the Dashboard** (CONTRACT §8). Nobody edits a settings file. The Dashboard writes Practice Numbers' `module.env` (its secret and gateway key). Practice Numbers checks it every 30 seconds, so a new key works within a minute, with no restart.

## 1. The folders

Practice Numbers uses the suite's data folder (PLAN.md, "The data folder"). At Toledo Dental Care that's **`/mnt/<pool>/tdc-office`**: its own TrueNAS dataset named `tdc-office`, preset **Apps**, with encryption on. If the Dashboard or the Daysheet is already installed, it's there.

Inside it, Practice Numbers needs two folders (create them in **System → Shell** if they aren't there yet; `<pool>` is your pool's name):

```sh
sudo mkdir -p /mnt/<pool>/tdc-office/numbers /mnt/<pool>/tdc-office/module-settings/numbers
sudo chown 568:568 /mnt/<pool>/tdc-office/numbers /mnt/<pool>/tdc-office/module-settings/numbers
```

- `numbers`: Practice Numbers' own folder (downloaded versions, update state). Never Open Dental data.
- `module-settings/numbers`: the Dashboard writes Practice Numbers' keys here (`module.env`), and the Updates page talks to it (`update.json`, `version.json`).

These are the same folders the one-file install (`tdc-office.yaml`) uses, so nothing moves when you switch to it.

## 2. Install the app

**Apps → Discover Apps → ⋮ (top right) → Install via YAML**. Name it `tdc-numbers` and paste [`truenas/compose.yaml`](../truenas/compose.yaml):

```yaml
services:
  tdc-numbers:
    image: ghcr.io/mullet156/tdc-practice-numbers:latest
    restart: unless-stopped
    network_mode: host
    user: "568:568"
    environment:
      TZ: America/Los_Angeles
      TDC_STAGE: live
      GATEWAY_URL: http://127.0.0.1:8787
      UPDATE_HOUR: "3"
    volumes:
      - /mnt/<pool>/tdc-office/numbers:/config
      - /mnt/<pool>/tdc-office/module-settings/numbers:/config/shared
```

Replace `<pool>` with your pool's name, then click **Save**. It starts even before it has its keys. Its log says `"moduleEnv":"not yet"`, and `/health` says `"settings":"waiting"`.

## 3. Enter the key in the Dashboard

**Dashboard → Settings → Modules → Practice Numbers**:
- address `http://127.0.0.1:3104`
- **Gateway key**: the `numbers` key (in the one-file install the gateway fills it in by itself)

The Dashboard makes the module secret itself and never shows it. Within a minute Practice Numbers' log shows `"event":"settings_changed"` (key names only, never the values), then a line with `"event":"stage_ok"`, `"stage":"live"` and `"key_ok":true`.

## 4. Check it

In **System → Shell**:

```sh
curl http://127.0.0.1:3104/health
```

answers `{"ok":true,"version":"…","contract":1}`, with no `"settings":"waiting"`. In the Dashboard, as an owner or admin, the **Production MTD** tile is on the home page and **Practice Numbers** is in the menu.

The optional settings go in the YAML's `environment:` (then restart the app):
- `COUNT_CODES`: the procedure codes counted in "Procedures I watch" on the Production page (default `D2740,D6058,D6065,D6010,D2950`).
- `PATIENT_LISTS: "off"`: hides the A/R lists with names.
- The office's time zone comes from Dashboard → Settings → Office (`TDC_TZ` is only a fallback for when there's no Dashboard).

## Updates

Nothing to do. Merging a new version into `main` on GitHub publishes a release (after the tests pass). At 3 am (`UPDATE_HOUR`) Practice Numbers checks for a newer **regular release**, downloads it into `code/<version>` in its folder, checks it against the release's checksums, switches over, and confirms it answers within a minute. If anything fails it goes back to the version that was working and never tries that version again. A restart also checks after two minutes.

**From the Dashboard's Updates page** (CONTRACT §10), through `modules/numbers/update.json`:
- **Auto-update** on or off.
- **Pin** to one version: it installs that version and stays on it.
- **Update now**: checks and installs right away, even with auto-update off.
- **Roll back**: goes back to the version before, and won't reinstall the one it left. A newer release still installs as usual.

Practice Numbers checks `update.json` every 30 seconds, then clears the request and writes `version.json` (running, previous, last check, result) for the Dashboard to show. The shared folder is mounted read-write for this (CONTRACT §10); Practice Numbers never writes `module.env`. If it's mounted read-only by mistake, it still does each request once and remembers it, but the Dashboard won't see the version.

**Settings in the YAML win over the Dashboard:** `AUTO_UPDATE: "off"` means it never updates (and ignores Update now and Roll back). `UPDATE_PIN: "0.3.0"` keeps it on that version. To roll back by hand: set the image to a version (for example `ghcr.io/mullet156/tdc-practice-numbers:0.3.0`) with `AUTO_UPDATE: "off"`, and delete the `code` folder.

## Troubleshooting

| What you see | What to do |
|---|---|
| `/health` says `"settings":"off"`, the page says **switched off** | It's switched off in the Dashboard (Settings → Modules). Switch it on; it starts working within a minute. |
| `/health` says `"settings":"waiting"`, the page says it **doesn't have its gateway key yet** | Enter the key in Dashboard → Settings → Modules (step 3). Check the `modules/numbers` folder is mounted at `/config/shared`. |
| Log: `Practice Numbers can't start: TDC_STAGE …` | The YAML needs `TDC_STAGE: live`. |
| Log: `"event":"stage_failed","reason":"unreachable"` | Is the gateway app running? `curl http://127.0.0.1:8787/health` |
| Log: `"key_ok":false` | Enter the `numbers` key again in the Dashboard. If you made new gateway keys, every module needs its new one. |
| Log `"reason":"stage"`, or the page says **Numbers are paused** | The gateway's `/health` must say `"stage":"live"`; Practice Numbers' YAML says `TDC_STAGE: live`. |
| A card says **Not available yet** | The gateway doesn't answer that report. Check the gateway is up to date (it updates itself at night). |
| Dashboard says the module is down | The address must be `http://127.0.0.1:3104`. |
| Log: `can't write …version.json` | The shared folder is mounted read-only: remove `:ro` from its volumes line. Updates still work meanwhile. |
| Log: `update check failed` | Usually a short GitHub problem; it tries again the next night. The running version keeps working. |
