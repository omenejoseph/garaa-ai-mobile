#!/usr/bin/env bash
# Runs on EAS Build before install/prebuild. Recreates Firebase native config files that are gitignored.
#
# Option A (recommended): EAS file environment variables — Expo passes the path to the uploaded file:
#   eas env:create --name GOOGLE_SERVICE_INFO_PLIST --type file --scope project --environment production --visibility plaintext --value ./GoogleService-Info.plist
#   eas env:create --name GOOGLE_SERVICES_JSON --type file --scope project --environment preview --visibility plaintext --value ./google-services.json
# Link the same vars to development/preview profiles if needed.
#
# Option B: Plaintext base64 (if you cannot use file type):
#   GOOGLE_SERVICE_INFO_PLIST_BASE64, GOOGLE_SERVICES_JSON_BASE64
#
set -euo pipefail

DEST_DIR="credentials/firebase"
mkdir -p "$DEST_DIR"

PLIST_DEST="$DEST_DIR/GoogleService-Info.plist"
JSON_DEST="$DEST_DIR/google-services.json"

if [[ -n "${GOOGLE_SERVICE_INFO_PLIST_BASE64:-}" ]]; then
  echo "[eas-copy-firebase-config] Decoding GOOGLE_SERVICE_INFO_PLIST_BASE64 → $PLIST_DEST"
  printf '%s' "$GOOGLE_SERVICE_INFO_PLIST_BASE64" | base64 -d > "$PLIST_DEST"
elif [[ -n "${GOOGLE_SERVICE_INFO_PLIST:-}" ]] && [[ -f "$GOOGLE_SERVICE_INFO_PLIST" ]]; then
  echo "[eas-copy-firebase-config] Copying EAS file env GOOGLE_SERVICE_INFO_PLIST → $PLIST_DEST"
  cp "$GOOGLE_SERVICE_INFO_PLIST" "$PLIST_DEST"
fi

if [[ -n "${GOOGLE_SERVICES_JSON_BASE64:-}" ]]; then
  echo "[eas-copy-firebase-config] Decoding GOOGLE_SERVICES_JSON_BASE64 → $JSON_DEST"
  printf '%s' "$GOOGLE_SERVICES_JSON_BASE64" | base64 -d > "$JSON_DEST"
elif [[ -n "${GOOGLE_SERVICES_JSON:-}" ]] && [[ -f "$GOOGLE_SERVICES_JSON" ]]; then
  echo "[eas-copy-firebase-config] Copying EAS file env GOOGLE_SERVICES_JSON → $JSON_DEST"
  cp "$GOOGLE_SERVICES_JSON" "$JSON_DEST"
fi

PLATFORM="${EAS_BUILD_PLATFORM:-}"

if [[ "$PLATFORM" == "ios" ]] && [[ ! -f "$PLIST_DEST" ]]; then
  echo "ERROR: $PLIST_DEST is missing after eas-copy-firebase-config."
  echo "Add an EAS env var GOOGLE_SERVICE_INFO_PLIST (type: file) or GOOGLE_SERVICE_INFO_PLIST_BASE64, or commit the plist (not recommended)."
  exit 1
fi

if [[ "$PLATFORM" == "android" ]] && [[ ! -f "$JSON_DEST" ]]; then
  echo "ERROR: $JSON_DEST is missing after eas-copy-firebase-config."
  echo "Add GOOGLE_SERVICES_JSON (type: file) or GOOGLE_SERVICES_JSON_BASE64, or commit google-services.json."
  exit 1
fi

echo "[eas-copy-firebase-config] Done (platform=$PLATFORM)."
