#!/usr/bin/env bash
# Builds docs/system/systembeskrivning.pdf from the markdown master (optional pandoc).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MD="$ROOT/docs/system/systembeskrivning.md"
OUT="$ROOT/docs/system/systembeskrivning.pdf"

if [[ ! -f "$MD" ]]; then
  echo "Missing $MD" >&2
  exit 1
fi
if ! command -v pandoc >/dev/null; then
  echo "pandoc not installed; skip PDF (HTML + markdown still shipped). On Ubuntu: sudo apt install pandoc texlive-xetex" >&2
  exit 0
fi
if command -v xelatex >/dev/null || command -v pdflatex >/dev/null; then
  ENGINE=xelatex
  command -v xelatex >/dev/null || ENGINE=pdflatex
  pandoc "$MD" -o "$OUT" --pdf-engine="$ENGINE" -V geometry:margin=2.2cm -V fontsize=11pt
  echo "Wrote $OUT"
  exit 0
fi
# Fallback: HTML + Chromium headless (e.g. Windows dev without TeX)
PRINT_HTML="$ROOT/docs/system/_print.html"
pandoc "$MD" -o "$PRINT_HTML" -s --metadata title="Systembeskrivning T3K PiPedal" --css=system.css
for CHROME in google-chrome google-chrome-stable chromium chromium-browser msedge microsoft-edge; do
  if command -v "$CHROME" >/dev/null; then
  "$CHROME" --headless --disable-gpu --no-pdf-header-footer --print-to-pdf="$OUT" "file://$PRINT_HTML"
  rm -f "$PRINT_HTML"
  echo "Wrote $OUT (via $CHROME)"
  exit 0
  fi
done
rm -f "$PRINT_HTML"
echo "No PDF engine (install texlive-xetex or Chromium). Markdown and HTML still shipped." >&2
exit 0