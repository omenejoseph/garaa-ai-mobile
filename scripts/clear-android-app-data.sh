#!/usr/bin/env bash
# Clears all app data on a connected Android device/emulator (debug build).
# Equivalent to Settings → Apps → Garaa → Clear storage. Useful when testing first-run flows.
set -euo pipefail
PACKAGE="${1:-com.runoomene.garaaai}"
adb shell pm clear "$PACKAGE"
