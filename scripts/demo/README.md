# AirAlly demo video tooling

Records the **live deployed site** (no mocks) and cuts it into the LinkedIn demo. Output goes to `out/` (git-ignored).

```bash
cd scripts/demo
npm install
npx playwright install chromium      # one-time, ~150 MB
npm run record                       # drives the live site at 1920x1080 -> out/raw/recording.webm (+ audit/ screenshots)
npm run build                        # needs ffmpeg -> out/demo-16x9.mp4 and out/demo-1x1.mp4
```

- `record.ts` wakes the Render backend first (free tier sleeps), then plays the flow with human-paced typing.
  Override with `DEMO_URL`, `DEMO_API`, `DEMO_CITY`, `DEMO_QUESTION`; `DEMO_HEADED=1` to watch it.
- `build.mjs` speeds up the "waiting for AI" stretches, burns in captions (Plus Jakarta Sans, the site's lime/ink palette)
  and reads the outro stack from `package.json`, `render.yaml`, the server sources and the git remote.
- `audit/` holds one screenshot per scene and `timings.json` (how long each AI call really took).
- No API keys or secrets are used anywhere in this folder.
