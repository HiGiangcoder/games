#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# Uses only Python standard library (no pip install needed).
# Optional overrides:
#   HOST=0.0.0.0 PORT=8080 python3 app.py

python3 app.py
