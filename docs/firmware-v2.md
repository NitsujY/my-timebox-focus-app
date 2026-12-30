# ESP32 Companion Protocol — Firmware v3 (Cockpit HUD + Permission Deck + v2 Timer)

Design contract shared by the web app (`src/lib/hardware/`, `src/hooks/useDeviceCockpit.ts`) and the ESP32 firmware (`firmware/src/main.cpp`). Both sides implement this doc; keep them in sync when updating the USB Serial JSON protocol.

## Concept

TaskToRun has evolved from a single-task Pomodoro timer into a **multi-agent OpenCode execution cockpit**. Firmware v3 upgrades the 480×320 touch display (`dash_35`: ESP32 + ST7796 + FT6336) into a **live desk companion**:

1. **Agent Fleet HUD (`SCR_HUD`)** — Ambient overview whenever the TaskToRun tab is open: big live counters for **Needs You**, **Running**, and **Review**, active task strip, quick actions (**Run Queue**, **Hold: Stop Agent**), Focus cap (`FOCUS X/Y`), clock, and multi-server health dots (`local`, `devbox`, `homelab`).
2. **Permission Approval Deck (`SCR_PERM`)** — Automatically takes over and wakes the display whenever any OpenCode session asks for permission (`OpenCodePermissionRequest`). Displays task, server, action, wrapped command/resource details, and three large touch buttons (**ALLOW once**, **ALWAYS**, **REJECT**).
3. **Countdown Timer (`SCR_TIMER`, v2 compatible)** — Still activates whenever you launch `TimerView` in the web app.
4. **Idle Clock (`SCR_IDLE`)** — Standalone NTP desk clock when the app tab is closed or the USB cable is unplugged.

## Transport — USB Serial (Web Serial @ 115200 baud)

One compact JSON object per `\n`-terminated line (max ~500 bytes, ESP32 RX buffer 1024 bytes). No BLE, no local relay, no on-device TLS; WiFi remains on solely for NTP clock sync (`timebox.local`). Chrome/Edge only.

### App → ESP32 messages

```text
1. Cockpit HUD + Permission Deck (v3, pushed on state change + 10s heartbeat):
   {
     "type": "hud",
     "time": 1735560000,
     "needs": 1,
     "running": 2,
     "review": 1,
     "queued": 2,
     "focus": 3,
     "cap": 3,
     "sel": { "id": "t1", "title": "Fix OAuth race", "srv": "devbox", "st": "running" },
     "srvs": [{ "id": "local", "ok": 1 }, { "id": "devbox", "ok": 1 }],
     "perm": {
       "id": "perm_123",
       "sid": "ses_abc",
       "srv": "devbox",
       "task": "Fix OAuth race",
       "act": "bash",
       "res": "npm test tests/auth.test.mjs"
     }
   }

   To exit HUD immediately (when toggling display off):
   { "type": "hud", "off": true }

2. Countdown Timer (v2 compatible, takes priority while TimerView is mounted):
   { "session": "...", "id": "...", "title": "...", "minutes": 25, "end": 1735561500000, "time": 1735560000, "paused": false }
   {}                                          // timer stopped → returns to HUD or Idle

3. Runtime config / clock sync:
   { "screenOffMin": 5 }                       // idle sleep minutes (0 = never), persisted in NVS
   { "time": 1735560000 }                      // backup unix seconds when WiFi/NTP is unavailable
```

All text fields sent by the app are ASCII-sanitized (`sanitizeDeviceText`) because Adafruit GFX's built-in bitmap font renders printable ASCII (`0x20..0x7E`).

### ESP32 → App events (`EVT <command>`)

Plain lines prefixed with `EVT ` amid normal serial logs:

| Serial line | Trigger screen & gesture | App action (`useDeviceCockpit` / `TimerView`) |
|---|---|---|
| `EVT perm:<id>:once` | `SCR_PERM` left button, **tap** | Approve OpenCode permission once |
| `EVT perm:<id>:always` | `SCR_PERM` middle button, **hold 0.7s** | Approve OpenCode permission always |
| `EVT perm:<id>:reject` | `SCR_PERM` right button, **hold 0.7s** | Reject OpenCode permission |
| `EVT focus:needs` | `SCR_HUD` left card, **tap** | Switch to Focus view & select first `Needs your answer` task |
| `EVT focus:running` | `SCR_HUD` middle card, **tap** | Switch to Focus view & select first `Agent running` task |
| `EVT focus:review` | `SCR_HUD` right card, **tap** | Switch to Focus view & select first `Ready for review` task |
| `EVT runqueue` | `SCR_HUD` bottom-left button, **tap** | Trigger `oc.runQueuedTasks()` when queued > 0 |
| `EVT stop` | `SCR_HUD` bottom-right button, **hold 1.0s** | Interrupt active running OpenCode agent (`oc.stopTaskSession`) |
| `EVT extend` | `SCR_TIMER` right half, **tap** | Extend countdown timer by `+5 min` |
| `EVT logstop` | `SCR_TIMER` left half, **hold 1.0s** | Log & stop timer session |
| `EVT complete` | `SCR_TIMER` right half, **hold 1.0s** | Log & mark task complete |

## Sleep & Wake Behavior

- **Stays awake automatically** while `SCR_TIMER`, `SCR_PERM`, or `SCR_HUD` with `needs > 0 || running > 0`.
- **Auto-wakes** immediately when a new permission arrives, `needs` increases, an agent starts running (`0 → >0`), or a timer starts.
- **Sleeps after `screenOffMin`** (with 5-second warning banner) when on `SCR_IDLE` or when `SCR_HUD` is quiet (`needs == 0 && running == 0 && !perm`).
- **Heartbeat timeouts**: Timer returns to HUD/Idle after **12 s** without heartbeat; HUD returns to Idle Clock after **25 s** without heartbeat.

## Preview & Diagnostics

- Open `firmware/esp-preview.html` in any browser to preview all four 480×320 screens before flashing.
- In the web app: **Settings → Hardware & Sync → ESP32 Cockpit Companion Display** provides live USB connection status, a **Connect USB / Switch port** button, and a **Test permission** button (`__test_perm__`) to verify touch approvals without waiting for a real agent prompt.
