#!/usr/bin/env bash
# The upstream helper previously targeted the original repository and uploaded secrets.
# On this fork, use the cross-platform public-key configuration helper instead.
set -euo pipefail
echo "For this fork follow docs/fork-updater.md."
echo "Generate your own key outside the repo with the pinned Tauri CLI."
echo "Then run node scripts/configure-fork-updater.mjs /path/to/your.key.pub"
echo "Store the private key only in the fork's protected release environment."
exit 1
