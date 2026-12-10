# RingPilot

RingPilot displays progress from interactive Codex, Claude Code, and the Antigravity desktop app on an Amazfit T‑Rex 3. When background alerts are enabled, the watch can receive a system notification for a finished turn or an explicit client-reported failure after the watch app closes.

1. Set up the [HTTP or HTTPS relay](./relay-server/README.md) and generate separate publish and read tokens.
2. Start the [desktop adapter and configure project hooks](./desktop-agent/README.md).
3. Run `npm install`, then `npm run preview:zeus -- -t "Amazfit T-Rex 3"`. Sign in to the Zepp Developer platform if prompted. Scan the terminal QR code from the paired watch’s Developer Mode page in Zepp. [Zepp preview guide](https://docs.zepp.com/docs/guides/quick-start/preview/)
4. Enter the relay URL and read token in the RingPilot settings in Zepp, or scan a personal preview with those values preset. Open RingPilot on the watch to verify the connection and enable background alerts in watch settings.

On Linux the desktop agent refreshes open sessions every six seconds. Select a working directory, then a session to see its title, state, update time and activity. The watch initially receives up to five timestamped actions and retains the latest sixteen as updates arrive. Codex and Claude Code provide tool categories and recorded plan counts. Antigravity provides its recorded step count. Recent history has a separate list. The paired phone delivers the updates over Bluetooth. Background delivery requires Zepp to remain available on the phone.

Set `MONITOR_COMMENTARY=true` in `desktop-agent/.env` and restart the agent to sync visible assistant progress messages through the configured relay. Open a session to read its latest three messages with timestamps. Long messages span multiple watch pages and are capped at 320 UTF-16 units per message.

Enable background reminders in the watch settings and grant the system permission. The continuous watch service uses the native minute callback to request updates from the phone after the last page closes. The phone can also deliver live changes while connected. A separate two-minute alarm checks for a stopped service. The settings page shows the last service execution, the last background sync and the notification center’s receipt for the latest task alert. Disabling reminders cancels the alarm. [Zepp App Service guide](https://docs.zepp.com/docs/guides/framework/device/app-service/)

See the [Chinese README](./README.md) for deployment and device checks. Run `npm run dev` to explore the watch interface with demo data in the browser.

[MIT License](./LICENSE)
