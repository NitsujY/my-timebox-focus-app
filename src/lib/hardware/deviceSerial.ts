// USB-serial bridge to the ESP32 companion display — see docs/firmware-v2.md.
// The app drives the device over Web Serial (one JSON object per line,
// 115200 baud). No relay, no LAN, and no radios on the device — BLE + WiFi
// starved IRAM/heap and made the display flicker; the cable replaced them.
// Web Serial is a permissioned browser API, so it works from the HTTPS deploy
// (tasktorun.online). Chrome/Edge only (Safari/Firefox have no Web Serial).
//
// Fire-and-forget: if the device is unplugged or the user never picks its
// port in the browser dialog, the app behaves exactly as before and the
// display stays on its idle clock. The whole bridge is inert while disabled
// (Settings → Hardware & Sync → ESP32 Companion Desk Display).

import {
  parseDeviceEventLine,
  sanitizeDeviceText,
  type DeviceEvent,
  type DeviceHudPayload,
} from "./cockpitProtocol.ts";

export type { DeviceEvent, DeviceHudPayload };

// Minimal Web Serial typings.
interface SerialPortLike {
  open(o: { baudRate: number }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

const nav2 = navigator as Navigator & {
  serial?: {
    requestPort(o?: { filters: { usbVendorId: number }[] }): Promise<SerialPortLike>;
    getPorts(): Promise<SerialPortLike[]>;
    addEventListener(type: "connect", listener: () => void): void;
  };
};

let enabled = false;
let session = "";
let current: { id: string; title: string; minutes: number } | null = null;
let paused = false; // mirrors the app's pause; rides every state line so the 10s heartbeat can't thaw the device

let port: SerialPortLike | null = null;
let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
let connecting: Promise<void> | null = null;
const timerEventQueue: DeviceEvent[] = []; // drained by deviceEvents() for TimerView
const eventListeners = new Set<(e: DeviceEvent) => void>();
const statusListeners = new Set<(connected: boolean) => void>();

const enc = new TextEncoder();

function emitStatus(connected: boolean) {
  for (const fn of statusListeners) {
    try {
      fn(connected);
    } catch {
      /* ignore listener errors */
    }
  }
}

function emitEvent(evt: DeviceEvent) {
  if (evt.type === "extend" || evt.type === "logstop" || evt.type === "complete") {
    timerEventQueue.push(evt);
  }
  for (const fn of eventListeners) {
    try {
      fn(evt);
    } catch {
      /* ignore listener errors */
    }
  }
}

export function deviceSerialSupported(): boolean {
  return !!nav2.serial;
}

export function deviceIsConnected(): boolean {
  return Boolean(port && writer);
}

export function onDeviceStatus(fn: (connected: boolean) => void): () => void {
  statusListeners.add(fn);
  return () => {
    statusListeners.delete(fn);
  };
}

export function onDeviceEvent(fn: (e: DeviceEvent) => void): () => void {
  eventListeners.add(fn);
  return () => {
    eventListeners.delete(fn);
  };
}

// After the one-time grant, Chrome fires "connect" for a replugged granted
// port with no gesture needed — reconnect silently in the background.
nav2.serial?.addEventListener("connect", () => {
  if (enabled) void ensure(false);
});

// device → app: the firmware logs freely; only "EVT <name>" lines are events.
async function readLoop(p: SerialPortLike, r: ReadableStreamDefaultReader<Uint8Array>) {
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const evt = parseDeviceEventLine(line, session);
        if (evt) emitEvent(evt);
      }
    }
  } catch {
    // unplugged mid-read — the next write reconnects
  } finally {
    r.releaseLock();
    if (port === p) {
      port = null;
      writer = null;
      emitStatus(false);
    }
  }
}

// Open the port and push the time — the device may have no NTP if WiFi is
// down; we are its backup clock. allowPicker: only user-gestured actions
// (Settings toggle / Reconnect button) may pop the port dialog.
async function ensure(allowPicker: boolean, forcePicker = false): Promise<boolean> {
  if (!enabled || !deviceSerialSupported()) return false;
  if (!forcePicker && port && writer) return true;
  if (connecting) return connecting.then(() => Boolean(port && writer));
  connecting = (async () => {
    try {
      const granted = forcePicker ? [] : await nav2.serial!.getPorts();
      const nextPort =
        granted[0] ??
        (allowPicker
          ? await nav2.serial!.requestPort({ filters: [{ usbVendorId: 0x1a86 }] }) // CH343 (WCH)
          : null);
      if (!nextPort) return;
      if (nextPort !== port) {
        port = nextPort;
        await port.open({ baudRate: 115200 });
        writer = port.writable!.getWriter();
        void readLoop(port, port.readable!.getReader());
        await write({ time: Math.floor(Date.now() / 1000) });
        emitStatus(true);
      }
    } catch {
      // user cancelled the picker, device unplugged, etc. — fine
      if (!writer) {
        port = null;
        emitStatus(false);
      }
    } finally {
      connecting = null;
    }
  })();
  return connecting.then(() => Boolean(port && writer));
}

async function write(body: object): Promise<void> {
  if (!writer) return;
  try {
    await writer.write(enc.encode(JSON.stringify(body) + "\n"));
  } catch {
    port = null;
    writer = null; // dropped mid-write; reconnect next time
    emitStatus(false);
  }
}

// State lines carry `time` too — keeps the device clock honest against drift.
// The bare {} stop line is exempt: {} must stay empty so the device reads it
// as "session over" instead of a clock sync.
async function writeState(body: object): Promise<void> {
  if (!(await ensure(false))) return; // never pop the picker from background paths
  await write(Object.keys(body).length ? { time: Math.floor(Date.now() / 1000), ...body } : body);
}

export function deviceSetEnabled(on: boolean) {
  enabled = on;
  if (!on) {
    deviceStop();
    if (writer) void write({ type: "hud", off: true });
    return;
  }
  const gestured = !!(navigator as Navigator & { userActivation?: { isActive: boolean } })
    .userActivation?.isActive;
  void ensure(gestured);
}

/** Explicit user-triggered connect/picker from Settings → Hardware & Sync. */
export async function deviceReconnect(): Promise<boolean> {
  if (!enabled || !deviceSerialSupported()) return false;
  return ensure(true, !deviceIsConnected());
}

/** Push Agent Fleet HUD + optional Permission Deck state over USB serial (v3). */
export function deviceSendHud(payload: DeviceHudPayload) {
  if (!enabled) return;
  void writeState({ type: "hud", ...payload });
}

export function deviceStart(task: { id: string; content: string }, minutes: number, endMs: number) {
  if (!enabled) return;
  session = `${Date.now()}`;
  paused = false;
  current = { id: task.id, title: sanitizeDeviceText(task.content, 44), minutes };
  void writeState({ session, ...current, end: endMs });
}

// heartbeat + extend share this: re-post the current wall-clock end
export function deviceUpdate(endMs: number) {
  if (!enabled || !session || !current) return;
  void writeState({ session, ...current, end: endMs, ...(paused ? { paused: true } : {}) });
}

// pause freezes the device's digits at (end − now); resume sends the
// already-shifted end and clears the flag
export function deviceSetPaused(on: boolean, endMs: number) {
  paused = on;
  deviceUpdate(endMs);
}

export function deviceStop() {
  if (!session) return;
  session = "";
  current = null;
  paused = false;
  void ensure(false).then(() => write({})); // {} = session over
}

// push device-config prefs (screen-off timeout etc.) — the device applies +
// persists them (docs/firmware-v2.md)
export function deviceConfig(screenOffMin: number) {
  if (!enabled) return;
  void (async () => {
    if (await ensure(false)) await write({ screenOffMin });
  })();
}

// Timer events arrive as "EVT <name>" serial lines into timerEventQueue;
// deviceEvents() drains it for TimerView backwards compatibility.
export async function deviceEvents(): Promise<DeviceEvent[]> {
  if (!enabled || !session) return [];
  return timerEventQueue.splice(0).filter((e) => !("session" in e) || !e.session || e.session === session);
}
