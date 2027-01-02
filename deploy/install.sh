#!/usr/bin/env bash
# Installs the TONE3000 downloader on a PiPedal machine (Raspberry Pi OS / Ubuntu).
# Run from the project directory after `npm run build`:  sudo ./deploy/install.sh
set -euo pipefail

INSTALL_DIR=/opt/t3k-downloader
CONFIG_DIR=/etc/t3k-downloader
DATA_DIR=/var/lib/t3k-downloader
SERVICE=t3k-downloader

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo $0" >&2
  exit 1
fi
if ! id pipedal_d >/dev/null 2>&1; then
  echo "User pipedal_d not found. Is PiPedal installed?" >&2
  exit 1
fi
if ! command -v node >/dev/null; then
  echo "Node.js 18.17+ is required: sudo apt install nodejs npm" >&2
  exit 1
fi
if [[ ! -f dist/server/index.js ]]; then
  echo "Build first: npm install && npm run build" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR" "$CONFIG_DIR" "$DATA_DIR"
rm -rf "$INSTALL_DIR/dist"
cp -r dist package.json package-lock.json "$INSTALL_DIR/"
(cd "$INSTALL_DIR" && npm ci --omit=dev --no-audit --no-fund)

if [[ ! -f "$CONFIG_DIR/config.json" ]]; then
  cp deploy/config.example.json "$CONFIG_DIR/config.json"
  echo "Created $CONFIG_DIR/config.json. Add your TONE3000 publishable key to it."
fi

INSTALL_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -d "$INSTALL_ROOT/docs/system" ]]; then
  if [[ -f "$INSTALL_ROOT/scripts/build-manual-html.mjs" ]]; then
    node "$INSTALL_ROOT/scripts/build-manual-html.mjs" || true
  fi
  mkdir -p "$CONFIG_DIR/docs"
  cp -r "$INSTALL_ROOT/docs/system/"* "$CONFIG_DIR/docs/"
  if [[ -d "$INSTALL_ROOT/docs/images" ]]; then
    cp -r "$INSTALL_ROOT/docs/images" "$CONFIG_DIR/docs/"
  fi
  if [[ -x "$INSTALL_ROOT/deploy/build-system-pdf.sh" ]]; then
    bash "$INSTALL_ROOT/deploy/build-system-pdf.sh" || true
    [[ -f "$INSTALL_ROOT/docs/system/systembeskrivning.pdf" ]] && cp "$INSTALL_ROOT/docs/system/systembeskrivning.pdf" "$CONFIG_DIR/docs/"
  fi
  chmod -R a+rX "$CONFIG_DIR/docs"
  echo "Installed system documentation in $CONFIG_DIR/docs/ (open /docs/system/ in the app)."
fi
chown root:pipedal_d "$CONFIG_DIR/config.json"
chmod 640 "$CONFIG_DIR/config.json"

# Self-signed certificate: browsers only allow the NAM player and guitar input over HTTPS (or on localhost).
if [[ ! -f "$CONFIG_DIR/key.pem" ]] && command -v openssl >/dev/null; then
  HOST=$(hostname)
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$HOST.local" \
    -addext "subjectAltName=DNS:$HOST.local,DNS:$HOST,DNS:localhost,IP:127.0.0.1" \
    -keyout "$CONFIG_DIR/key.pem" -out "$CONFIG_DIR/cert.pem" 2>/dev/null
  echo "Created a self-signed HTTPS certificate in $CONFIG_DIR."
fi
if [[ -f "$CONFIG_DIR/key.pem" ]]; then
  chown root:pipedal_d "$CONFIG_DIR/key.pem" "$CONFIG_DIR/cert.pem"
  chmod 640 "$CONFIG_DIR/key.pem"
  chmod 644 "$CONFIG_DIR/cert.pem"
fi
chown -R pipedal_d:pipedal_d "$DATA_DIR"
chmod 700 "$DATA_DIR"

cp deploy/t3k-downloader.service /etc/systemd/system/$SERVICE.service
systemctl daemon-reload
systemctl enable --now $SERVICE
systemctl restart $SERVICE

# Play's Listen here: the T3K Stream tap LV2 plugin, built on this machine (a Pi or a PC) into a temporary folder and
# installed where PiPedal looks for plugins. PiPedal only finds new plugins when it starts, so it restarts when the
# plugin changed.
TAP_SRC="$INSTALL_ROOT/lv2/t3k-stream-tap"
TAP_DIR=/usr/local/lib/lv2/t3k-stream-tap.lv2
if [[ -d "$TAP_SRC" ]]; then
  if command -v make >/dev/null && command -v cc >/dev/null && [[ -f /usr/include/lv2/core/lv2.h ]]; then
    TAP_BUILD=$(mktemp -d)
    if make -s -C "$TAP_SRC" BUNDLE="$TAP_BUILD/t3k-stream-tap.lv2" >/dev/null; then
      if ! diff -rq "$TAP_BUILD/t3k-stream-tap.lv2" "$TAP_DIR" >/dev/null 2>&1; then
        mkdir -p "$TAP_DIR"
        cp "$TAP_BUILD/t3k-stream-tap.lv2/"* "$TAP_DIR/"
        chmod -R a+rX "$TAP_DIR"
        systemctl restart pipedald || true
        echo "Installed the T3K Stream tap plugin for Play's Listen here in $TAP_DIR, and restarted PiPedal to load it."
      fi
    else
      echo "Note: building the T3K Stream tap plugin failed, so Play's Listen here is unavailable."
    fi
    rm -rf "$TAP_BUILD"
  else
    echo
    echo "Note: Play's Listen here needs the T3K Stream tap plugin, built here. Install the tools, then run this again:"
    echo "  sudo apt install build-essential lv2-dev"
  fi
fi

PORT=$(node -e "try{console.log(require('$CONFIG_DIR/config.json').port||8095)}catch{console.log(8095)}")
SCHEME=$(node -e "try{const c=require('$CONFIG_DIR/config.json');console.log(c.tlsCert&&c.tlsKey?'https':'http')}catch{console.log('http')}")
echo
echo "Installed. Open $SCHEME://$(hostname).local:$PORT/ in a browser."
echo "Logs: journalctl -u $SERVICE -f"

# ▶ Rig's sample tracks play through PiPedal's TooB File Player, which needs both of these.
if ! command -v ffmpeg >/dev/null; then
  echo
  echo "Note: ffmpeg is missing, so ▶ Rig can't play sample tracks. Install it: sudo apt install ffmpeg"
fi
if [[ "$(systemctl show -p LimitNICE --value pipedald 2>/dev/null)" != "40" ]]; then
  echo
  echo "Note: pipedald may not raise thread priorities, so ▶ Rig's sample tracks won't finish loading. Allow it:"
  echo "  sudo mkdir -p /etc/systemd/system/pipedald.service.d"
  echo "  printf '[Service]\\nLimitNICE=-20\\n' | sudo tee /etc/systemd/system/pipedald.service.d/nice.conf"
  echo "  sudo systemctl daemon-reload && sudo systemctl restart pipedald"
fi
if ! command -v yt-dlp >/dev/null; then
  echo
  echo "Note: yt-dlp is missing, so Backing tracks can't download from YouTube. Install it:"
  echo "  sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp"
  echo "  sudo chmod a+rx /usr/local/bin/yt-dlp"
fi
