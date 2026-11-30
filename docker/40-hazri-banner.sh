#!/bin/sh
# Friendly startup banner. Must never fail the container, so always exit 0.
PORT="${HAZRI_PUBLIC_PORT:-3000}"
cat <<BANNER

  ┌──────────────────────────────────────────────┐
  │  hazri · हाज़री                               │
  │  बोलिए, हाज़री लग गई।                          │
  └──────────────────────────────────────────────┘
  Ledger tayyar hai  ->  http://localhost:${PORT}
  No API key needed.     Health check: /healthz

BANNER
exit 0
