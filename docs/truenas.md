# Practice Numbers in the office (TrueNAS)

**To install it for the practice, follow [INSTALL.md in TDC-Office-Installer](https://github.com/MULLET156/TDC-Office-Installer/blob/main/INSTALL.md).** The one-file `tdc-office.yaml` installs the gateway, the Dashboard and every module together. Practice Numbers is in it as `tdc-numbers`; you switch it on in **Dashboard → Settings → Modules**.

To run Practice Numbers **on its own** (same folders, so it can join the one-file install later), see **"Run it with Docker"** in the [README](../README.md#run-it-with-docker) and [`truenas/compose.yaml`](../truenas/compose.yaml).

## What to expect

- It listens only on `127.0.0.1:3104`; owners and admins reach it through the Dashboard. **Never point a tunnel or a port forward at 3104.**
- Its keys come from the Dashboard (`module-settings/numbers/module.env`), checked every 30 seconds, so switching it on works within a minute with no restart.
- It works with the **demo** or the **real** Open Dental, whichever the gateway is connected to. The Dashboard shows a **Demo data** badge for the demo.
- Read only. Open Dental totals stay in memory for 5 minutes, never on disk. Lists with patient names load only when tapped and aren't kept.
- It updates itself at night and goes back to the last good version if a new one doesn't start. **Dashboard → Settings → Updates** can switch that off, pin a version, update now or roll back. `AUTO_UPDATE: "off"` or `UPDATE_PIN: "x.y.z"` in the YAML win over the Dashboard.

## Check it

- In **System → Shell**: `curl http://127.0.0.1:3104/health` answers `{"ok":true,"version":"…","contract":1}`.
- Its log has a line with `"event":"opendental_ok"`, `"opendental":"real"` (or `"demo"`) and `"key_ok":true`.

## Troubleshooting

| What you see | What to do |
|---|---|
| The page says **switched off**; `/health` says `"settings":"off"` | Switch it on in Dashboard → Settings → Modules. It starts working within a minute. |
| `/health` says `"settings":"waiting"` | The Dashboard hasn't written its keys yet. Check the `module-settings/numbers` folder is mounted at `/config/shared`. |
| **Numbers are paused**: "isn't connected to Open Dental yet" | Connect the gateway in Dashboard → Settings → Connections (demo or real). |
| **Numbers are paused**: "TDC_DEMO_ONLY is on" | That setting is for laptops and tests. Remove it from the office YAML. |
| Log: `"event":"opendental_failed","reason":"unreachable"` | Is the gateway running? `curl http://127.0.0.1:8787/health` |
| Log: `"key_ok":false` | Switch the module off and on again in the Dashboard, so the gateway writes a new key. |
| A card says **Not available yet** | The gateway doesn't answer that report. It updates itself at night. |
| Log: `can't write …version.json` | The `module-settings/numbers` folder is read-only. Remove `:ro` from its volumes line. |
| Log: `update check failed` | Usually a short GitHub problem; it tries again the next night. The running version keeps working. |
