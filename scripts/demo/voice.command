#!/bin/bash
# Generates voiceover clips with macOS "say" -> ../../out/voice/*.aiff
cd "$(dirname "$0")"
mkdir -p ../../out/voice
VOICE="${VOICE:-Rishi}"
say -v "$VOICE" "test" -o /tmp/vtest.aiff 2>/dev/null || VOICE="Samantha"
echo "voice: $VOICE"
python3 - "$VOICE" <<'PY'
import json,subprocess,sys
v=sys.argv[1]
for k,t in json.load(open('voiceover.json')).items():
    subprocess.run(['say','-v',v,'-r','170','-o',f'../../out/voice/{k}.aiff',t],check=True)
    print('✔',k)
PY
echo "Finished. You can close this window."; sleep 3
