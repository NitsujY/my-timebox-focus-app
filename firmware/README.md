# ESP32 TaskToRun Cockpit Companion — firmware v3

Live **Agent Fleet HUD**, **Permission Approval Deck**, and **Countdown Timer** display for TaskToRun over **USB serial (Web Serial)** at 115200 baud.

- Design & protocol contract: [`../docs/firmware-v2.md`](../docs/firmware-v2.md)
- Interactive 480×320 browser preview: [`esp-preview.html`](./esp-preview.html)
- Hardware notes: [`SPEC.md`](./SPEC.md)

## Features

1. **Agent Fleet HUD** (default when TaskToRun is open):
   - Live count cards for **Needs You** (orange), **Running** (sky), and **Review** (emerald) — tap any card to jump to that lane in the web app.
   - Selected task strip with server tag & status indicator.
   - Quick actions: **tap `> RUN QUEUE`** to start queued tasks; **hold `STOP AGENT` (1s)** to interrupt the active agent.
   - Bottom server health dots (`local` / `devbox` / `homelab`) + Focus cap badge (`FOCUS X/Y`).
2. **Permission Approval Deck** (auto-takeover on pending OpenCode permissions):
   - Wakes screen automatically and displays task, server, action, and wrapped command/file details.
   - **Tap `ALLOW`** = once · **Hold `ALWAYS` (0.7s)** = always · **Hold `REJECT` (0.7s)** = reject.
3. **Countdown Timer** (v2 compatible):
   - Automatically activates when you start a `TimerView` session in the app (`tap right = +5m`, `hold right = done`, `hold left = log & stop`).
4. **Standalone NTP Desk Clock**:
   - Falls back to idle clock when disconnected, with configurable `screenOffMin` sleep.

## Setup, Build & Flash

1. Install [PlatformIO](https://platformio.org/) (`brew install platformio` or VS Code extension).
2. `cp src/secrets.example.h src/secrets.h` and fill in `WIFI_SSID` / `WIFI_PASS` (used for NTP only).
3. Check timezone `TZ_POSIX` in `src/config.h` (default `"CST-8"`).
4. Flash:

```sh
cd firmware
pio run                # build
pio run -t upload      # flash via USB
pio device monitor     # serial logs @ 115200 baud (close TaskToRun tab first)
```

## Connect in TaskToRun

1. Open TaskToRun in Chrome or Edge (`https://tasktorun.online` or `npm run dev`).
2. Go to **Settings → Hardware & Sync → ESP32 Cockpit Companion Display**.
3. Enable **Drive display over USB Serial** and pick the device's USB serial port (or click **Connect USB**).
4. Click **Test permission** to verify the Permission Approval Deck and touch responses immediately.
