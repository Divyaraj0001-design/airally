#!/bin/bash
# Double-click to run the demo recording (opens Terminal).
cd "$(dirname "$0")" || exit 1
npm run record 2>&1 | tee /tmp/airally-record.log
echo; echo "Finished. You can close this window."; sleep 5
