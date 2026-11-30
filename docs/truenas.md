# Practice Numbers on TrueNAS (the office server)

Practice Numbers runs **inside the office**, on the TrueNAS box, next to the gateway and the Dental Dashboard (PLAN.md, "Where it runs"). It reads the real Open Dental only through the gateway on the same box, listens only on the NAS itself (`127.0.0.1:3104`), and updates itself from GitHub. It's set up the same way as the gateway and the Daysheet.

```
Office browsers ──► Dashboard (TrueNAS)
                        │ 127.0.0.1:3104, signed requests only
                   Practice Numbers (this app)
                        │ 127.0.0.1:8787, the "numbers" key
                   gateway ──► Open Dental
```

- Staff only ever open the **Dashboard**, and only owners and admins see Practice Numbers. It can't be reached from any other computer, and it answers only requests the Dashboard has signed.
- **Never point a tunnel or a port forward at 3104.**
- Read only. It keeps Open Dental totals in memory for up to 5 minutes, never on disk. Lists with patient names (A/R by family, claims) load only when tapped and aren't kept at all.

You need:
- The **gateway on TrueNAS** already running (opendental-claude `docs/truenas.md`), and the `numbers` key from its `module-keys.txt`.
- For you to see the pages: the **Dashboard on TrueNAS** too. Until then you can still install Practice Numbers and check it reaches Open Dental (step 4).

## 1. A folder for Practice Numbers

In TrueNAS: **Datasets** → your apps pool → **Add Dataset**.
- Name: `tdc-numbers`
- Dataset Preset: **Apps**

Note its path, for example `/mnt/tank/apps/tdc-numbers`. Below, `/mnt/POOL/...` means that path.

## 2. Make the settings

In **System → Shell** (one line, with your path):

```sh
sudo docker run --rm --user 568:568 -v /mnt/POOL/apps/tdc-numbers:/config ghcr.io/mullet156/tdc-practice-numbers:latest node scripts/init.js /config
```

This writes `.env` in the folder: live stage, port 3104, the gateway at `http://127.0.0.1:8787`, and a new random `MODULE_SECRET`. Only the owner can read it.

Paste the Practice Numbers gateway key into it:

```sh
sudo cat /mnt/POOL/apps/opendental-gateway/module-keys.txt
sudo nano /mnt/POOL/apps/tdc-numbers/.env
```

Put the `numbers` key after `GATEWAY_KEY=`. Save with **Ctrl+O, Enter**, exit with **Ctrl+X**.

The same file has three optional settings you can change any time (then restart the app):
- `COUNT_CODES`: the procedure codes counted in "Procedures I watch" on the Production page.
- `PATIENT_LISTS=off`: hides the A/R lists with names.
- `TDC_TZ`: the office's time zone.

## 3. Install the app

**Apps → Discover Apps → ⋮ (top right) → Install via YAML**. Name it `tdc-numbers` and paste [`truenas/compose.yaml`](../truenas/compose.yaml) with the `volumes` line changed to your folder:

```yaml
services:
  tdc-numbers:
    image: ghcr.io/mullet156/tdc-practice-numbers:latest
    restart: unless-stopped
    network_mode: host
    user: "568:568"
    environment:
      TZ: America/Los_Angeles
      AUTO_UPDATE: "on"
      UPDATE_HOUR: "3"
    volumes:
      - /mnt/POOL/apps/tdc-numbers:/config
```

Click **Save**. If TrueNAS says it can't download the image, make the package public once: **github.com/MULLET156?tab=packages → tdc-practice-numbers → Package settings → Change visibility → Public** (the image holds code only, no settings or patient data).

## 4. Check it

Open the app's **logs**. You should see:
- `listening on http://127.0.0.1:3104/`, and
- a line with `"event":"stage_ok"`, `"stage":"live"`, `"fake":false` and `"key_ok":true`: it reached the real gateway and its key works.

In **System → Shell**:

```sh
curl http://127.0.0.1:3104/health
```

answers `{"ok":true,"version":"…","contract":1}`.

## 5. Add it to the Dashboard

When the Dashboard runs on TrueNAS: **Settings → Modules → Add a module**
- id `numbers`
- address `http://127.0.0.1:3104`
- **Secret**: the `MODULE_SECRET` from Practice Numbers' `.env` (`sudo cat /mnt/POOL/apps/tdc-numbers/.env`)

Then open the Dashboard as an owner or admin: the **Production MTD** tile appears on the home page, and **Practice Numbers** is in the menu.

To change the secret later: run step 2 again with `--force` at the end (that replaces the whole `.env`, so paste the gateway key again), restart the app, and enter the new secret in the Dashboard.

## Updates

Nothing to do. Merging a new version into `main` on GitHub publishes a release (after the tests pass). At 3 am (`UPDATE_HOUR`) Practice Numbers checks for a newer **regular release**, downloads it into `code/<version>` in your folder, checks it against the release's checksums and your settings, switches over, and confirms it answers within a minute. If anything fails it goes back to the version that was working and never tries that version again. The app log says what happened. A restart also checks after two minutes.

To stay on one version, set `AUTO_UPDATE` to `"off"`. To roll back by hand, set the image to a version (for example `ghcr.io/mullet156/tdc-practice-numbers:0.2.0`) with `AUTO_UPDATE: "off"`, and delete the `code` folder.

## Troubleshooting

| What you see | What to do |
|---|---|
| Log: `Practice Numbers can't start: …` | Check `.env` (step 2): `TDC_STAGE=live`, a `MODULE_SECRET`, and the `numbers` `GATEWAY_KEY`. |
| Log: `"event":"stage_failed","reason":"unreachable"` | Is the gateway app running? `curl http://127.0.0.1:8787/health` |
| Log: `"key_ok":false` | Paste the `numbers` key again (step 2). If you made new gateway keys with `--force`, every module needs its new one. |
| Log `"reason":"stage"`, or the page says **Numbers are paused** | The gateway's `/health` must say `"stage":"live"`; Practice Numbers' `.env` says `TDC_STAGE=live`. |
| A card says **Not available yet** | The gateway doesn't answer that report. Check the gateway is up to date (it updates itself at night). |
| Dashboard says the module is down | The address must be `http://127.0.0.1:3104`, and the secret the same in both places. |
| Log: `update check failed` | Usually a short GitHub problem; it tries again the next night. The running version keeps working. |
