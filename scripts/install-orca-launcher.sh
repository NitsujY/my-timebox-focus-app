#!/usr/bin/env bash
# Builds and registers a tiny macOS URL-scheme launcher (tasktorun-orca://start)
# so TaskToRun can kick-start the local Orca CLI bridge on demand without launchd.
# Contract: docs/orca-bridge.md

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRIDGE_SCRIPT="$REPO_DIR/scripts/orca-bridge.mjs"
NODE_BIN="$(command -v node)"
PORT="${ORCA_BRIDGE_PORT:-49375}"
APP_DIR="$HOME/Applications/TaskToRunOrcaLauncher.app"
CONTENTS="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS/MacOS"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This launcher installer is macOS-only. Run 'npm run orca:bridge' directly on other platforms." >&2
  exit 1
fi

mkdir -p "$MACOS_DIR"

cat > "$CONTENTS/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>TaskToRunOrcaLauncher</string>
  <key>CFBundleDisplayName</key>
  <string>TaskToRun Orca Launcher</string>
  <key>CFBundleIdentifier</key>
  <string>online.tasktorun.orca-launcher</string>
  <key>CFBundleVersion</key>
  <string>1.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>LSUIElement</key>
  <true/>
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLName</key>
      <string>TaskToRun Orca Bridge</string>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>tasktorun-orca</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
PLIST

cat > "$MACOS_DIR/launcher" <<EOF
#!/usr/bin/env bash
export PATH="/opt/homebrew/bin:/usr/local/bin:/Applications/Orca.app/Contents/Resources/bin:\$PATH"
PORT="$PORT"
LOG="/tmp/tasktorun-orca-bridge.log"

# Start bridge if not already listening
if ! curl -fsS --max-time 1 "http://127.0.0.1:\$PORT/api/health" >/dev/null 2>&1; then
  nohup "$NODE_BIN" "$BRIDGE_SCRIPT" >>"\$LOG" 2>&1 </dev/null &
fi

# Wake Orca desktop runtime in background if installed and not reachable
if command -v orca >/dev/null 2>&1; then
  orca status --json >/dev/null 2>&1 || nohup orca open >>"\$LOG" 2>&1 </dev/null &
fi
EOF

chmod +x "$MACOS_DIR/launcher"

LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
if [[ -x "$LSREGISTER" ]]; then
  "$LSREGISTER" -f "$APP_DIR"
fi

echo "✓ Installed $APP_DIR"
echo "  URL scheme: tasktorun-orca://start"
echo "  Bridge:     $BRIDGE_SCRIPT (http://127.0.0.1:$PORT/api)"
echo "  Test now:   open 'tasktorun-orca://start'"
