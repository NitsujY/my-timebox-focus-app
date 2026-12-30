// ESP32 TaskToRun Cockpit Companion v3 — Agent Fleet HUD + Permission Approval Deck + Timer.
// Design contract: ../docs/firmware-v2.md.
// Driven over USB serial (Web Serial, one JSON object per line @ 115200 baud).
// WiFi stays on for NTP only so it works as a standalone desk clock when the app is closed.
#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <ArduinoJson.h>
#include <Arduino_GFX_Library.h>
#include <Wire.h>
#include <Preferences.h>
#include "config.h"
#include "secrets.h"

// Pins from esp32-drive-orbit dash_35 (dashboard_display.cpp).
// Polling ESP32SPI avoids iram0 overflow on IDF 4.4 prebuilt core.
static Arduino_DataBus *bus = new Arduino_ESP32SPI(27 /*DC*/, 5 /*CS*/, 18 /*SCK*/, 23 /*MOSI*/, 19 /*MISO*/);
static Arduino_GFX *gfx = new Arduino_ST7796(bus, GFX_NOT_DEFINED /*RST via TCA9554*/, 0, true /*ips*/);
static Arduino_Canvas *cv = nullptr;     // PSRAM back buffer: single flush per frame, zero flicker
static Arduino_ST7796 *panel = nullptr;  // panel handle kept for displayOn/displayOff sleep cmds
static bool screenAsleep = false;
static void flush() { if (cv && !screenAsleep) cv->flush(); }

// ---- Theme palette (RGB565, mirrors TaskToRun zinc + orange/sky/emerald/red) ----
#define C565(r, g, b) (uint16_t)((((r) & 0xF8) << 8) | (((g) & 0xFC) << 3) | ((b) >> 3))
static const uint16_t C_BG       = C565(9, 9, 11);
static const uint16_t C_CARD     = C565(20, 20, 24);
static const uint16_t C_BORDER   = C565(45, 45, 52);
static const uint16_t C_TEXT     = C565(244, 244, 245);
static const uint16_t C_MUTED    = C565(130, 130, 142);
static const uint16_t C_DIM      = C565(82, 82, 91);

static const uint16_t C_ACCENT   = C565(249, 115, 22);  // orange-500 (Needs You / Always / Overtime)
static const uint16_t C_ACCENT_BG= C565(42, 18, 6);
static const uint16_t C_SKY      = C565(56, 189, 248);  // sky-400 (Agent Running)
static const uint16_t C_SKY_BG   = C565(8, 30, 44);
static const uint16_t C_GREEN    = C565(52, 211, 153);  // emerald-400 (Review / Allow Once / Online)
static const uint16_t C_GREEN_BG = C565(7, 36, 26);
static const uint16_t C_RED      = C565(248, 113, 113); // red-400 (Reject / Stop / Offline)
static const uint16_t C_RED_BG   = C565(44, 12, 14);
static const uint16_t C_AMBER    = C565(251, 191, 36);  // amber-400 (Focus over cap)

// Adafruit built-in font: size s -> 6*s px wide, 8*s px tall.
static void text(const String& s, int x, int y, uint8_t size, uint16_t fg, uint16_t bg, bool center = false) {
  gfx->setTextSize(size);
  gfx->setTextColor(fg, bg);
  gfx->setCursor(center ? x - (int)s.length() * 6 * size / 2 : x, y);
  gfx->print(s);
}

static void textRight(const String& s, int rightX, int y, uint8_t size, uint16_t fg, uint16_t bg) {
  gfx->setTextSize(size);
  gfx->setTextColor(fg, bg);
  gfx->setCursor(rightX - (int)s.length() * 6 * size, y);
  gfx->print(s);
}

static String clipText(const String& s, int maxChars) {
  if ((int)s.length() <= maxChars) return s;
  if (maxChars <= 3) return s.substring(0, maxChars);
  return s.substring(0, maxChars - 3) + "...";
}

static String formatClockHHMM() {
  struct tm tm;
  if (!getLocalTime(&tm, 0) || tm.tm_year < 124) return "--:--";
  char buf[8];
  strftime(buf, sizeof(buf), "%H:%M", &tm);
  return String(buf);
}

// ---- Timer session state (v2 backwards-compatible) ----
struct Session { String id, taskId, title; long end; int minPlanned; bool paused; long remainS; };
static Session sess;
static bool haveSess = false;
static String ignoredSess;
static uint32_t lastTimerBeacon = 0;
#define BEACON_TIMEOUT_MS 12000
#define EXTEND_S 300

// ---- Cockpit HUD + Permission state (v3) ----
struct HudServer { String id; bool ok; };
struct HudState {
  int needs = 0;
  int running = 0;
  int review = 0;
  int queued = 0;
  int focus = 0;
  int cap = 3;
  String selTitle;
  String selSrv;
  String selSt;
  int srvCount = 0;
  HudServer srvs[4];
  bool hasPerm = false;
  String permId;
  String permSrv;
  String permTask;
  String permAct;
  String permRes;
};
static HudState hud;
static bool haveHud = false;
static String ignoredPermId;
static uint32_t lastHudBeacon = 0;
#define HUD_TIMEOUT_MS 25000

enum Screen { SCR_IDLE, SCR_HUD, SCR_PERM, SCR_TIMER };
static Screen screen = SCR_IDLE;
static int lastMinuteShown = -1;
static long lastShownS = -1;
static int lastHintS = -1;
static uint32_t lastTouchMs = 0;
static uint32_t screenOffMs = SCREEN_OFF_MS;

// Temporary banner feedback (non-blocking feel without freezing serial)
static String flashMsg;
static uint16_t flashColor = C_ACCENT;
static uint32_t flashUntil = 0;

// Hold-to-confirm progress bar tracking (wiped on any full-screen redraw)
static int holdBarLastW = -1;
static int holdBarX = 0, holdBarY = 0, holdBarMaxW = 0;

// ---- Logging ----
static void logLine(const String& s) {
  Serial.println(s);
}
static void sendEvent(const String& evt) {
  Serial.print("EVT ");
  Serial.println(evt);
}

// Forward declarations
static void redrawCurrentScreen();
static void drawIdle();
static void drawHud();
static void drawPerm();
static void drawTimer();
static void drawStatusIcons();
static void syncScreenMode();

// ---- Screen sleep ----
static void wakeScreen() {
  if (!screenAsleep) return;
  screenAsleep = false;
  lastTouchMs = millis();
  panel->displayOn();
  digitalWrite(25, HIGH);
  lastShownS = -1;
  lastMinuteShown = -1;
  redrawCurrentScreen();
  logLine("[SCR] wake");
}

static void sleepScreen() {
  if (screenAsleep) return;
  logLine(String("[SCR] sleep (idle timeout ") + (screenOffMs / 60000) + "m)");
  digitalWrite(25, LOW);
  panel->displayOff();
  screenAsleep = true;
}

static bool shouldStayAwake() {
  if (screen == SCR_TIMER || screen == SCR_PERM) return true;
  if (screen == SCR_HUD && (hud.needs > 0 || hud.running > 0)) return true;
  return false;
}

// ---- Touch: FT6336 single-point ----
static bool touchPresent = true;
static uint32_t touchRetryAt = 0;
static bool readTouch(int16_t &x, int16_t &y) {
  if (!touchPresent) {
    if (millis() < touchRetryAt) return false;
    touchRetryAt = millis() + 2000;
  }
  Wire.beginTransmission(FT_ADDR);
  Wire.write(0x02);
  if (Wire.endTransmission(false) != 0) {
    if (touchPresent) logLine("[TOUCH] FT6336 absent");
    touchPresent = false;
    return false;
  }
  if (Wire.requestFrom((uint8_t)FT_ADDR, (uint8_t)5) != 5) {
    if (touchPresent) logLine("[TOUCH] FT6336 absent");
    touchPresent = false;
    return false;
  }
  if (!touchPresent) logLine("[TOUCH] FT6336 present");
  touchPresent = true;
  uint8_t n = Wire.read() & 0x0F;
  uint8_t xh = Wire.read(), xl = Wire.read(), yh = Wire.read(), yl = Wire.read();
  if (n == 0) return false;
  x = ((xh & 0x0F) << 8) | xl;
  y = ((yh & 0x0F) << 8) | yl;
#if TOUCH_SWAP_XY
  int16_t t = x; x = y; y = t;
#endif
  x = map(x, 0, TOUCH_RAW_H, 0, 480);
  y = map(y, 0, TOUCH_RAW_W, 0, 320);
#if TOUCH_INV_X
  x = 479 - x;
#endif
#if TOUCH_INV_Y
  y = 319 - y;
#endif
  if (x < 0) x = 0; if (x > 479) x = 479;
  if (y < 0) y = 0; if (y > 319) y = 319;
  return true;
}

// ---- Serial protocol handlers ----
static void setClock(long long unixSecs) {
  if (unixSecs < 1700000000LL) return;
  long now = (long)time(NULL);
  if (now > 1700000000L && labs(now - (long)unixSecs) < 5) return;
  struct timeval tv;
  tv.tv_sec = (time_t)unixSecs;
  tv.tv_usec = 0;
  settimeofday(&tv, NULL);
  logLine(String("[TIME] set from app: ") + (long)unixSecs);
  if (!screenAsleep) {
    lastMinuteShown = -1;
    if (screen == SCR_IDLE) drawIdle();
  }
}

static void applyConfigJson(JsonDocument& doc) {
  long minVal = doc["screenOffMin"] | -1L;
  if (minVal < 0) return;
  uint32_t ms = minVal == 0 ? 0 : (uint32_t)minVal * 60000UL;
  if (ms == screenOffMs) return;
  screenOffMs = ms;
  Preferences nvs;
  nvs.begin("tb", false);
  nvs.putUInt("soff", ms);
  nvs.end();
  if (!screenAsleep && screen == SCR_IDLE) { drawStatusIcons(); flush(); }
  else if (!screenAsleep && screen == SCR_HUD) { drawHud(); }
  logLine(String("[CFG] screen off after ") + (minVal ? String(minVal) + "m" : String("never")));
}

static void applyHudJson(JsonDocument& doc) {
  if (doc["off"] | false) {
    haveHud = false;
    hud.hasPerm = false;
    syncScreenMode();
    return;
  }

  HudState prev = hud;
  bool wasHaveHud = haveHud;

  hud.needs   = doc["needs"]   | 0;
  hud.running = doc["running"] | 0;
  hud.review  = doc["review"]  | 0;
  hud.queued  = doc["queued"]  | 0;
  hud.focus   = doc["focus"]   | 0;
  hud.cap     = doc["cap"]     | 3;

  if (doc["sel"].is<JsonObjectConst>()) {
    JsonObjectConst sel = doc["sel"];
    hud.selTitle = (const char*)(sel["title"] | "");
    hud.selSrv   = (const char*)(sel["srv"] | "");
    hud.selSt    = (const char*)(sel["st"] | "");
  } else {
    hud.selTitle = "";
    hud.selSrv = "";
    hud.selSt = "";
  }

  hud.srvCount = 0;
  if (doc["srvs"].is<JsonArrayConst>()) {
    JsonArrayConst arr = doc["srvs"];
    for (JsonObjectConst s : arr) {
      if (hud.srvCount >= 4) break;
      hud.srvs[hud.srvCount].id = (const char*)(s["id"] | "");
      hud.srvs[hud.srvCount].ok = (s["ok"] | 0) != 0;
      hud.srvCount++;
    }
  }

  if (doc["perm"].is<JsonObjectConst>()) {
    JsonObjectConst p = doc["perm"];
    String pid = (const char*)(p["id"] | "");
    if (pid.length() > 0 && pid != ignoredPermId) {
      hud.hasPerm  = true;
      hud.permId   = pid;
      hud.permSrv  = (const char*)(p["srv"] | "");
      hud.permTask = (const char*)(p["task"] | "");
      hud.permAct  = (const char*)(p["act"] | "action");
      hud.permRes  = (const char*)(p["res"] | "");
    } else if (pid.length() == 0) {
      hud.hasPerm = false;
      hud.permId = "";
    }
  } else {
    hud.hasPerm = false;
    hud.permId = "";
    ignoredPermId = "";  // app cleared permission — reset ignore latch
  }

  haveHud = true;
  lastHudBeacon = millis();

  bool changed = !wasHaveHud ||
    hud.needs != prev.needs || hud.running != prev.running || hud.review != prev.review ||
    hud.queued != prev.queued || hud.focus != prev.focus || hud.cap != prev.cap ||
    hud.selTitle != prev.selTitle || hud.selSrv != prev.selSrv || hud.selSt != prev.selSt ||
    hud.hasPerm != prev.hasPerm || hud.permId != prev.permId || hud.permRes != prev.permRes ||
    hud.srvCount != prev.srvCount;
  if (!changed) {
    for (int i = 0; i < hud.srvCount; i++) {
      if (hud.srvs[i].id != prev.srvs[i].id || hud.srvs[i].ok != prev.srvs[i].ok) {
        changed = true;
        break;
      }
    }
  }

  bool urgentWake =
    (hud.hasPerm && (!prev.hasPerm || hud.permId != prev.permId)) ||
    (hud.needs > prev.needs) ||
    (prev.running == 0 && hud.running > 0);
  if (urgentWake && screenAsleep) wakeScreen();

  if (!haveSess) {
    Screen target = hud.hasPerm ? SCR_PERM : SCR_HUD;
    bool screenChanged = (target != screen);
    screen = target;
    if (!screenAsleep && (screenChanged || changed)) {
      if (screen == SCR_PERM) drawPerm();
      else drawHud();
    }
  }
}

static void applyTimerJson(JsonDocument& doc) {
  const char* sid = doc["session"];
  if (!sid || !*sid) {
    if (haveSess) {
      logLine("[STATE] timer stop");
      haveSess = false;
      syncScreenMode();
    }
    return;
  }
  long long endMs = doc["end"] | 0LL;
  if (endMs <= 0) return;
  if (ignoredSess == sid) { lastTimerBeacon = millis(); return; }
  bool isNew = !haveSess || sess.id != sid;
  sess.id = sid;
  sess.taskId = (const char*)(doc["id"] | "");
  sess.title = (const char*)(doc["title"] | "");
  sess.end = (long)(endMs / 1000);
  sess.minPlanned = doc["minutes"] | 0;
  bool pz = doc["paused"] | false;
  if (pz != sess.paused) {
    sess.paused = pz;
    if (pz) sess.remainS = sess.end - (long)time(NULL);
    if (screen == SCR_TIMER) drawTimer();
  }
  haveSess = true;
  lastTimerBeacon = millis();
  if (screenAsleep) wakeScreen();
  if (isNew && screen == SCR_TIMER) drawTimer();
  else if (screen != SCR_TIMER) { screen = SCR_TIMER; drawTimer(); }
}

static void handleLine(char* line) {
  if (!strchr(line, '{')) return;
  JsonDocument doc;
  if (deserializeJson(doc, line)) return;
  if (doc["time"].is<long long>()) setClock(doc["time"]);
  if (doc["screenOffMin"].is<long>()) { applyConfigJson(doc); return; }
  const char* typ = doc["type"] | "";
  if (strcmp(typ, "hud") == 0) { applyHudJson(doc); return; }
  if (doc["session"].is<const char*>() || doc.size() == 0) applyTimerJson(doc);
}

static void serialPoll() {
  static char buf[1024];
  static size_t n = 0;
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      buf[n] = 0;
      if (n) handleLine(buf);
      n = 0;
    } else if (n < sizeof(buf) - 1) buf[n++] = c;
    else n = 0;  // overflow — drop line safely
  }
}

// ---- Drawing primitives ----
static void drawMoonIcon(int x, int y, uint16_t c) {
  gfx->fillCircle(x, y - 4, 5, c);
  gfx->fillCircle(x + 3, y - 6, 4, C_BG);
}

static void drawStatusIcons() {
  gfx->fillRect(0, 268, 480, 20, C_BG);
  drawMoonIcon(228, 282, C_DIM);
  text(screenOffMs ? String(screenOffMs / 60000) : String("*"), 242, 278, 1, C_DIM, C_BG);
}

static void drawFlashOverlayIfActive() {
  if (flashMsg.length() == 0 || millis() >= flashUntil) return;
  gfx->fillRoundRect(60, 128, 360, 56, 10, C_CARD);
  gfx->drawRoundRect(60, 128, 360, 56, 10, flashColor);
  text(flashMsg, 240, 148, 2, flashColor, C_CARD, true);
}

static void showFlash(const String& msg, uint16_t color, uint32_t ms = 1100) {
  flashMsg = msg;
  flashColor = color;
  flashUntil = millis() + ms;
  drawFlashOverlayIfActive();
  flush();
}

// ---- Screen 1: Idle Clock ----
static void drawIdle() {
  gfx->fillScreen(C_BG);
  lastMinuteShown = -1;
  lastHintS = -1;
  holdBarLastW = -1;
  struct tm tm;
  if (getLocalTime(&tm, 0) && tm.tm_year >= 124) {
    char buf[8], dbuf[12];
    strftime(buf, sizeof(buf), "%H:%M", &tm);
    text(buf, 240, 106, 8, C_TEXT, C_BG, true);
    strftime(dbuf, sizeof(dbuf), "%a %b %d", &tm);
    text(dbuf, 240, 186, 2, C_MUTED, C_BG, true);
    lastMinuteShown = tm.tm_min;
  } else {
    text("no clock yet - connect from app", 240, 152, 1, C_MUTED, C_BG, true);
  }
  text("waiting for TaskToRun cockpit...", 240, 292, 1, C_DIM, C_BG, true);
  drawStatusIcons();
  flush();
}

static void drawSleepHint(int secs) {
  int y = (screen == SCR_HUD) ? 296 : 216;
  gfx->fillRect(0, y, 480, 20, C_BG);
  text("screen off in " + String(secs) + "s - tap to stay awake", 240, y + 4, 1, C_MUTED, C_BG, true);
  flush();
}

static void updateClockTick() {
  struct tm tm;
  if (!getLocalTime(&tm, 0) || tm.tm_year < 124 || tm.tm_min == lastMinuteShown) return;
  lastMinuteShown = tm.tm_min;
  char buf[8], dbuf[12];
  strftime(buf, sizeof(buf), "%H:%M", &tm);
  if (screen == SCR_IDLE) {
    gfx->fillRect(0, 96, 480, 80, C_BG);
    text(buf, 240, 106, 8, C_TEXT, C_BG, true);
    strftime(dbuf, sizeof(dbuf), "%a %b %d", &tm);
    gfx->fillRect(0, 182, 480, 24, C_BG);
    text(dbuf, 240, 186, 2, C_MUTED, C_BG, true);
    flush();
  } else if (screen == SCR_HUD) {
    gfx->fillRect(390, 8, 84, 24, C_BG);
    textRight(buf, 468, 12, 2, C_TEXT, C_BG);
    flush();
  } else if (screen == SCR_PERM) {
    gfx->fillRect(396, 8, 78, 24, C_ACCENT_BG);
    textRight(buf, 468, 13, 2, C_TEXT, C_ACCENT_BG);
    flush();
  }
}

// ---- Screen 2: Agent Fleet HUD ----
static void drawLaneCard(int x, int y, int w, int h, int count, const char* label, uint16_t accent, uint16_t tint) {
  bool active = count > 0;
  uint16_t bg = active ? tint : C_CARD;
  uint16_t border = active ? accent : C_BORDER;
  uint16_t numCol = active ? accent : C_DIM;
  uint16_t lblCol = active ? C_TEXT : C_MUTED;
  gfx->fillRoundRect(x, y, w, h, 10, bg);
  gfx->drawRoundRect(x, y, w, h, 10, border);
  if (active) gfx->drawRoundRect(x + 1, y + 1, w - 2, h - 2, 9, border);
  String num = count > 99 ? "99+" : String(count);
  text(num, x + w / 2, y + 22, 7, numCol, bg, true);
  text(label, x + w / 2, y + 96, 2, lblCol, bg, true);
}

static void drawHud() {
  gfx->fillScreen(C_BG);
  lastHintS = -1;
  holdBarLastW = -1;

  // Top bar (y: 0..38)
  text("TASKTORUN", 14, 12, 2, C_MUTED, C_BG);
  String fBadge = String("FOCUS ") + hud.focus + "/" + hud.cap;
  uint16_t fCol = hud.focus > hud.cap ? C_AMBER : C_TEXT;
  text(fBadge, 146, 12, 2, fCol, C_BG);
  textRight(formatClockHHMM(), 468, 12, 2, C_TEXT, C_BG);
  struct tm tm;
  if (getLocalTime(&tm, 0) && tm.tm_year >= 124) lastMinuteShown = tm.tm_min;
  gfx->drawFastHLine(12, 38, 456, C_BORDER);

  // Three lane cards (y: 48..176, h=128)
  drawLaneCard(12,  48, 146, 128, hud.needs,   "NEEDS YOU", C_ACCENT, C_ACCENT_BG);
  drawLaneCard(167, 48, 146, 128, hud.running, "RUNNING",   C_SKY,    C_SKY_BG);
  drawLaneCard(322, 48, 146, 128, hud.review,  "REVIEW",    C_GREEN,  C_GREEN_BG);

  // Selected / active task strip (y: 186..228, h=42)
  gfx->fillRoundRect(12, 186, 456, 42, 8, C_CARD);
  gfx->drawRoundRect(12, 186, 456, 42, 8, C_BORDER);
  if (hud.selTitle.length() > 0) {
    uint16_t dotCol = C_DIM;
    if (hud.selSt == "needs") dotCol = C_ACCENT;
    else if (hud.selSt == "running") dotCol = C_SKY;
    else if (hud.selSt == "review") dotCol = C_GREEN;
    gfx->fillCircle(28, 207, 5, dotCol);
    int tx = 42;
    if (hud.selSrv.length() > 0) {
      String tag = "[" + clipText(hud.selSrv, 8) + "]";
      text(tag, tx, 199, 2, C_MUTED, C_CARD);
      tx += (int)tag.length() * 12 + 8;
    }
    int maxChars = max(6, (456 - tx) / 12);
    text(clipText(hud.selTitle, maxChars), tx, 199, 2, C_TEXT, C_CARD);
  } else {
    text("All clear - no active Focus tasks", 240, 199, 2, C_DIM, C_CARD, true);
  }

  // Quick action bar (y: 238..286, h=48)
  bool canRunQ = hud.queued > 0;
  uint16_t qBg = canRunQ ? C_ACCENT_BG : C_CARD;
  uint16_t qBd = canRunQ ? C_ACCENT : C_BORDER;
  uint16_t qFg = canRunQ ? C_ACCENT : C_DIM;
  gfx->fillRoundRect(12, 238, 222, 48, 8, qBg);
  gfx->drawRoundRect(12, 238, 222, 48, 8, qBd);
  String qLabel = canRunQ ? (String("> RUN QUEUE (") + hud.queued + ")") : "QUEUE EMPTY";
  text(qLabel, 123, 254, 2, qFg, qBg, true);

  bool canStop = hud.running > 0;
  uint16_t sBg = canStop ? C_RED_BG : C_CARD;
  uint16_t sBd = canStop ? C_RED : C_BORDER;
  uint16_t sFg = canStop ? C_RED : C_DIM;
  gfx->fillRoundRect(246, 238, 222, 48, 8, sBg);
  gfx->drawRoundRect(246, 238, 222, 48, 8, sBd);
  text(canStop ? "HOLD: STOP AGENT" : "NO RUNNING AGENT", 357, 254, 2, sFg, sBg, true);

  // Bottom fleet status bar (y: 294..316)
  int sx = 18;
  for (int i = 0; i < hud.srvCount; i++) {
    gfx->fillCircle(sx, 305, 4, hud.srvs[i].ok ? C_GREEN : C_RED);
    String name = clipText(hud.srvs[i].id, 10);
    text(name, sx + 9, 301, 1, hud.srvs[i].ok ? C_MUTED : C_DIM, C_BG);
    sx += 18 + (int)name.length() * 6 + 12;
    if (sx > 410) break;
  }
  drawMoonIcon(444, 309, C_DIM);
  text(screenOffMs ? String(screenOffMs / 60000) : String("*"), 456, 301, 1, C_DIM, C_BG);

  drawFlashOverlayIfActive();
  flush();
}

// ---- Screen 3: Permission Approval Deck ----
static void drawWrappedText(const String& s, int x, int y, int maxCharsPerLine, int maxLines, uint8_t size, uint16_t fg, uint16_t bg) {
  int pos = 0;
  int len = (int)s.length();
  int lineH = 8 * size + 5;
  for (int line = 0; line < maxLines && pos < len; line++) {
    int rem = len - pos;
    int take = min(rem, maxCharsPerLine);
    if (line < maxLines - 1 && rem > maxCharsPerLine) {
      int sp = s.lastIndexOf(' ', pos + take);
      if (sp > pos + maxCharsPerLine / 2) take = sp - pos;
    }
    String chunk = s.substring(pos, pos + take);
    chunk.trim();
    if (line == maxLines - 1 && pos + take < len && (int)chunk.length() > 3) {
      chunk = chunk.substring(0, min((int)chunk.length(), maxCharsPerLine - 3)) + "...";
    }
    text(chunk, x, y + line * lineH, size, fg, bg);
    pos += take;
    while (pos < len && s[pos] == ' ') pos++;
  }
}

static void drawPermButton(int x, int y, int w, int h, const char* title, const char* sub, uint16_t accent, uint16_t bg) {
  gfx->fillRoundRect(x, y, w, h, 10, bg);
  gfx->drawRoundRect(x, y, w, h, 10, accent);
  gfx->drawRoundRect(x + 1, y + 1, w - 2, h - 2, 9, accent);
  text(title, x + w / 2, y + 22, 2, accent, bg, true);
  text(sub,   x + w / 2, y + 52, 1, C_MUTED, bg, true);
}

static void drawPerm() {
  gfx->fillScreen(C_BG);
  lastHintS = -1;
  holdBarLastW = -1;

  // High-contrast orange alert header (y: 0..42)
  gfx->fillRect(0, 0, 480, 42, C_ACCENT_BG);
  gfx->drawFastHLine(0, 42, 480, C_ACCENT);
  text("! PERMISSION", 14, 13, 2, C_ACCENT, C_ACCENT_BG);
  if (hud.permSrv.length() > 0) {
    text("[" + clipText(hud.permSrv, 12) + "]", 186, 13, 2, C_TEXT, C_ACCENT_BG);
  }
  textRight(formatClockHHMM(), 468, 13, 2, C_TEXT, C_ACCENT_BG);
  struct tm tm;
  if (getLocalTime(&tm, 0) && tm.tm_year >= 124) lastMinuteShown = tm.tm_min;

  // Task title + Action line
  text(clipText(hud.permTask, 37), 16, 54, 2, C_MUTED, C_BG);
  String actLine = "Allow " + clipText(hud.permAct, 18);
  text(actLine, 16, 82, 3, C_TEXT, C_BG);

  // Resource / command box (y: 118..194)
  gfx->fillRoundRect(12, 118, 456, 76, 8, C_CARD);
  gfx->drawRoundRect(12, 118, 456, 76, 8, C_BORDER);
  drawWrappedText(hud.permRes, 22, 128, 36, 3, 2, C_TEXT, C_CARD);

  // Three large approval buttons (y: 208..298, h=90)
  drawPermButton(12,  208, 146, 90, "ALLOW",  "tap = once",  C_GREEN,  C_GREEN_BG);
  drawPermButton(167, 208, 146, 90, "ALWAYS", "hold 0.7s",   C_ACCENT, C_ACCENT_BG);
  drawPermButton(322, 208, 146, 90, "REJECT", "hold 0.7s",   C_RED,    C_RED_BG);

  drawFlashOverlayIfActive();
  flush();
}

// ---- Screen 4: Countdown Timer (v2 compatible) ----
static void drawDigits() {
  long left = sess.paused ? sess.remainS : sess.end - (long)time(NULL);
  if (left == lastShownS) return;
  lastShownS = left;
  bool neg = left < 0;
  long s = neg ? -left : left;
  if (s > 5999) s = 5999;
  int mm = (int)(s / 60), ss = (int)(s % 60);
  char buf[8];
  char* p = buf;
  if (neg) *p++ = '+';
  *p++ = char('0' + mm / 10); *p++ = char('0' + mm % 10);
  *p++ = ':';
  *p++ = char('0' + ss / 10); *p++ = char('0' + ss % 10);
  *p = 0;
  gfx->fillRect(20, 96, 440, 112, C_BG);
  text(buf, 240, 104, 12, left < 0 ? C_ACCENT : (sess.paused ? C_MUTED : C_TEXT), C_BG, true);
  flush();
}

static void drawTimer() {
  gfx->fillScreen(C_BG);
  lastShownS = -1;
  holdBarLastW = -1;
  text(clipText(sess.title, 38), 240, 36, 2, C_MUTED, C_BG, true);
  text("hold = log & stop", 120, 294, 1, C_DIM, C_BG, true);
  text("tap +5 / hold = done", 360, 294, 1, C_DIM, C_BG, true);
  if (sess.paused) text("paused", 240, 216, 2, C_DIM, C_BG, true);
  drawDigits();
  flush();
}

// ---- Screen transitions ----
static void redrawCurrentScreen() {
  if (screen == SCR_TIMER) drawTimer();
  else if (screen == SCR_PERM) drawPerm();
  else if (screen == SCR_HUD) drawHud();
  else drawIdle();
}

static void syncScreenMode() {
  Screen next = SCR_IDLE;
  if (haveSess) next = SCR_TIMER;
  else if (haveHud) next = hud.hasPerm ? SCR_PERM : SCR_HUD;
  if (next != screen) {
    screen = next;
    if (!screenAsleep) redrawCurrentScreen();
  }
}

// ---- Progress bar for hold-to-confirm gestures ----
static void clearHoldBar() {
  if (holdBarLastW >= 0) {
    gfx->fillRect(holdBarX, holdBarY, holdBarMaxW, 6, C_BG);
    holdBarLastW = -1;
    flush();
  }
}

static void drawHoldBar(int x, int y, int maxW, float frac, uint16_t color) {
  int w = (int)(maxW * min(1.0f, max(0.0f, frac)));
  if (w == holdBarLastW && x == holdBarX && y == holdBarY) return;
  if (holdBarLastW >= 0 && (x != holdBarX || y != holdBarY)) {
    gfx->fillRect(holdBarX, holdBarY, holdBarMaxW, 6, C_BG);
  }
  holdBarX = x; holdBarY = y; holdBarMaxW = maxW; holdBarLastW = w;
  gfx->fillRect(x, y, maxW, 6, C_BORDER);
  if (w > 0) gfx->fillRect(x, y, w, 6, color);
  flush();
}

// ---- Actions ----
static void doExtend() {
  sess.end += EXTEND_S;
  if (sess.paused) sess.remainS += EXTEND_S;
  sendEvent("extend");
  drawDigits();
}

static void doLogStop() {
  sendEvent("logstop");
  ignoredSess = sess.id;
  haveSess = false;
  showFlash("Logged & stopped", C_ACCENT, 800);
  syncScreenMode();
}

static void doComplete() {
  sendEvent("complete");
  ignoredSess = sess.id;
  haveSess = false;
  showFlash("Marked complete", C_GREEN, 800);
  syncScreenMode();
}

static void doPermReply(const char* decision, const char* label, uint16_t col) {
  if (!hud.hasPerm || hud.permId.length() == 0) return;
  sendEvent("perm:" + hud.permId + ":" + decision);
  ignoredPermId = hud.permId;
  hud.hasPerm = false;
  showFlash(label, col, 1000);
  syncScreenMode();
}

// ---- Touch gesture controller (2D hitboxes + hold progress) ----
static bool wasDown = false;
static uint32_t downAt = 0;
static int16_t downX = 0, downY = 0;
static bool holdFired = false;

static void handleTouch(bool down, int16_t x, int16_t y) {
  if (down) lastTouchMs = millis();

  if (screenAsleep) {
    if (down && !wasDown) wakeScreen();
    wasDown = down;
    return;
  }

  if (down && !wasDown) {
    downAt = millis();
    downX = x;
    downY = y;
    holdFired = false;
    logLine(String("[TOUCH] x=") + x + " y=" + y + " scr=" + (int)screen);
  }

  uint32_t heldMs = down ? (millis() - downAt) : 0;

  if (screen == SCR_TIMER) {
    if (down && !holdFired) {
      drawHoldBar(downX < 240 ? 12 : 246, 308, 222, heldMs / 1000.0f, C_ACCENT);
      if (heldMs >= 1000) {
        holdFired = true;
        clearHoldBar();
        if (downX < 240) doLogStop();
        else doComplete();
      }
    } else if (!down && wasDown) {
      clearHoldBar();
      if (!holdFired && downX >= 240 && (millis() - downAt) < 1000) doExtend();
    }
  } else if (screen == SCR_PERM) {
    if (down && !holdFired && downY >= 198) {
      if (downX >= 162 && downX < 318) {
        drawHoldBar(167, 304, 146, heldMs / 700.0f, C_ACCENT);
        if (heldMs >= 700) {
          holdFired = true;
          clearHoldBar();
          doPermReply("always", "Allowed always", C_ACCENT);
        }
      } else if (downX >= 318) {
        drawHoldBar(322, 304, 146, heldMs / 700.0f, C_RED);
        if (heldMs >= 700) {
          holdFired = true;
          clearHoldBar();
          doPermReply("reject", "Rejected", C_RED);
        }
      }
    } else if (!down && wasDown) {
      clearHoldBar();
      if (!holdFired && downY >= 198 && downX < 162) {
        doPermReply("once", "Approved once", C_GREEN);
      }
    }
  } else if (screen == SCR_HUD) {
    // Quick-action right button: hold 1s to stop running agent
    if (down && !holdFired && downY >= 232 && downY <= 294 && downX >= 240 && hud.running > 0) {
      drawHoldBar(246, 288, 222, heldMs / 1000.0f, C_RED);
      if (heldMs >= 1000) {
        holdFired = true;
        clearHoldBar();
        sendEvent("stop");
        showFlash("Stopping agent...", C_RED, 1100);
      }
    } else if (!down && wasDown) {
      clearHoldBar();
      if (!holdFired) {
        if (downY >= 44 && downY <= 182) {
          if (downX < 162)      { sendEvent("focus:needs");   showFlash("Focus: Needs You", C_ACCENT, 700); }
          else if (downX < 318) { sendEvent("focus:running"); showFlash("Focus: Running",   C_SKY,    700); }
          else                  { sendEvent("focus:review");  showFlash("Focus: Review",    C_GREEN,  700); }
        } else if (downY >= 232 && downY <= 294 && downX < 240 && hud.queued > 0) {
          sendEvent("runqueue");
          showFlash("Running queue...", C_ACCENT, 900);
        }
      }
    }
  } else if (!down && wasDown) {
    clearHoldBar();
  }

  wasDown = down;
}

// ---- Hardware init (TCA9554 reset + ST7796 + FT6336) ----
static void lcdReset() {
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.beginTransmission(0x20); Wire.write(0x03); Wire.write(0xFE); Wire.endTransmission();
  for (uint8_t v : {0xFF, 0xFE, 0xFF}) {
    Wire.beginTransmission(0x20); Wire.write(0x01); Wire.write(v); Wire.endTransmission();
    delay(v == 0xFE ? 10 : 200);
  }
}

void setup() {
  Serial.setRxBufferSize(1024);
  Serial.begin(115200);
  delay(300);
  Serial.printf("[BOOT] v3 HUD psramFound=%d freeHeap=%u freePsram=%u\n",
    psramFound(), (unsigned)ESP.getFreeHeap(), (unsigned)ESP.getFreePsram());

  Preferences nvs;
  nvs.begin("tb", true);
  screenOffMs = nvs.getUInt("soff", SCREEN_OFF_MS);
  nvs.end();
  logLine(String("[CFG] screen off after ") + (screenOffMs ? String(screenOffMs / 60000) + "m" : String("never")));

  lcdReset();
  // Release FT6336 touch chip from reset on TCA9554 expander
  Wire.beginTransmission(0x20); Wire.write(0x03); Wire.write(0x00); Wire.endTransmission();
  Wire.beginTransmission(0x20); Wire.write(0x01); Wire.write(0xFF); Wire.endTransmission();
  delay(50);

  if (!gfx->begin(40000000)) Serial.println("[LCD] panel begin failed");
  panel = (Arduino_ST7796 *)gfx;
  gfx->setRotation(1);
  pinMode(25, OUTPUT);
  digitalWrite(25, HIGH);

  cv = new Arduino_Canvas(480, 320, gfx);
  if (cv->begin(GFX_SKIP_OUTPUT_BEGIN)) {
    gfx = cv;
    Serial.printf("[LCD] canvas OK, freePsram=%u\n", (unsigned)ESP.getFreePsram());
  } else {
    delete cv; cv = nullptr;
    Serial.println("[LCD] canvas FAILED (direct draw)");
  }

  gfx->fillScreen(C_BG);
  text("TaskToRun Companion v3...", 240, 152, 2, C_MUTED, C_BG, true);
  flush();

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  WiFi.setSleep(false);
  configTzTime(TZ_POSIX, "pool.ntp.org", "time.nist.gov");
  MDNS.begin("timebox");

  lastTouchMs = millis();
  logLine("[SER] ready - waiting for TaskToRun over USB serial");
  drawIdle();
}

void loop() {
  serialPoll();

  if (WiFi.status() != WL_CONNECTED) {
    static uint32_t lastTry = 0;
    if (millis() - lastTry > 15000) {
      lastTry = millis();
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASS);
    }
  }

  int16_t tx = 0, ty = 0;
  handleTouch(readTouch(tx, ty), tx, ty);

  // Clear expired flash overlay cleanly
  if (flashMsg.length() > 0 && millis() >= flashUntil) {
    flashMsg = "";
    if (!screenAsleep) redrawCurrentScreen();
  }

  // Heartbeat timeouts
  if (haveSess && millis() - lastTimerBeacon > BEACON_TIMEOUT_MS) {
    logLine("[STATE] timer heartbeat timeout");
    haveSess = false;
    syncScreenMode();
  }
  if (haveHud && millis() - lastHudBeacon > HUD_TIMEOUT_MS) {
    logLine("[STATE] hud heartbeat timeout -> idle clock");
    haveHud = false;
    hud.hasPerm = false;
    syncScreenMode();
  }

  // Periodic screen updates
  if (screen == SCR_TIMER) {
    drawDigits();
  } else {
    updateClockTick();
  }

  // Screen sleep when idle (disconnected clock, or quiet HUD with no running/waiting agents)
  if (screenOffMs && !screenAsleep && !shouldStayAwake()) {
    uint32_t idle = millis() - lastTouchMs;
    if (idle >= screenOffMs) {
      sleepScreen();
      lastHintS = -1;
    } else if (idle >= screenOffMs - 5000) {
      int s = (int)((screenOffMs - idle + 999) / 1000);
      if (s != lastHintS) { lastHintS = s; drawSleepHint(s); }
    } else if (lastHintS >= 0) {
      lastHintS = -1;
      redrawCurrentScreen();
    }
  }

  delay(20);
}
