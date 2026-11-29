# 🌿 AirAlly — Urban Air Quality Assistant

> **PromptWars Virtual Challenge 6** · *"GenAI-powered assistant for families navigating severe winter smog and urban air pollution"*

AirAlly turns live air quality data into personalised, actionable guidance. Every number on screen comes from a **live API call or a documented deterministic formula** applied to it. No mock data, no hardcoded values, no "coming soon" buttons — if a source fails, you get a real error state with a retry button.

[![Deployed on Vercel](https://img.shields.io/badge/Frontend-Vercel-black?logo=vercel)](https://client-iota-coral.vercel.app)
[![Backend on Render](https://img.shields.io/badge/Backend-Render-46E3B7?logo=render)](https://airally-api.onrender.com/api/health)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## Table of Contents

1. [Problem Statement](#problem-statement)
2. [Architecture](#architecture)
3. [Features](#features)
4. [Impact Engine — Formulas & Assumptions](#impact-engine--formulas--assumptions)
5. [Data Sources & Attribution](#data-sources--attribution)
6. [Project Structure](#project-structure)
7. [Environment Variables](#environment-variables)
8. [Local Setup](#local-setup)
9. [Testing](#testing)
10. [Deployment](#deployment)
11. [API Reference](#api-reference)
12. [Safety & Trust](#safety--trust)
13. [Screenshots](#screenshots)

---

## Problem Statement

Millions of families in Indian cities (and globally) face severe winter smog episodes with PM2.5 often exceeding **10–20× the WHO 24-hour guideline** of 15 µg/m³. People lack:

- Real-time, hyper-local air quality data in a friendly format
- Personalised, hour-by-hour guidance that accounts for their specific household (kids, seniors, asthmatics)
- Honest exposure math: *how much pollution are you actually inhaling* based on your commute mode, mask, and windows?
- Sustainable, locally-grounded alternatives (name the actual metro station 400 m away)

AirAlly addresses all four using live APIs + a deterministic Impact Engine explained by an LLM in plain language.

---

## Architecture

```mermaid
flowchart LR
  U["React + Vite PWA<br/>Tailwind · Framer Motion · Recharts · Leaflet"] -->|REST + SSE| API["Express proxy<br/>cache · rate-limit · zod · helmet"]

  API --> OM[("Open-Meteo<br/>air quality + weather")]
  API --> OV[("Overpass / OSM<br/>parks · transit · clinics")]
  API --> NM[("Nominatim + Open-Meteo geocoding")]
  API --> WQ[("WAQI ground station — optional")]
  API --> G[("Groq · Llama 3.3-70b<br/>JSON mode · streaming · function calling")]
  API --> IE["Impact Engine<br/>deterministic formulas"]

  G -. "tools: fetch_city_aqi<br/>fetch_forecast" .-> API
```

**Key design decisions:**

| Decision | Rationale |
|---|---|
| **API keys server-only** | Keys never reach the browser; Express acts as a secure proxy |
| **In-memory cache (5–10 min per lat/lon rounded to 2 dp)** | Respects Open-Meteo & Nominatim fair-use; reduces latency |
| **Deterministic Impact Engine first, LLM second** | Numbers come from published formulas; LLM only explains them in plain language — it cannot change the values |
| **localStorage for profile** | Server never stores or logs health data; received subset per AI request is minimal and ephemeral |
| **Zod validation + 1 retry** | Guards against occasional malformed JSON from LLM structured output |

---

## Features

### A · Onboarding (3-step, ~60 seconds)

| Step | What it captures |
|---|---|
| **Location** | Auto-detect (browser Geolocation → Nominatim reverse geocode) or city search (Open-Meteo Geocoding API). Save up to 5 locations (Home, Office, School, …) |
| **Household** | Member age groups (infant / toddler / child / teen / adult / senior) + health sensitivities (asthma/respiratory, heart conditions, pregnancy) |
| **Lifestyle** | Commute mode & distance, WFH days, cooking fuel, AC/purifier/mask, window type, smokers at home, pets, vehicle type, exercise habits, school-kid pickup time, budget level, room area for CADR calc |

Language toggle (English / हिंदी) persists and propagates to all AI responses.

### B · Live Air Dashboard

- **Big AQI gauge** — animated SVG arc, US AQI (0–500) + India CPCB NAQI computed from live PM2.5/PM10 using the official sub-index formula. Category colour, dominant pollutant, last-updated timestamp.
- **Pollutant cards** — PM2.5, PM10, NO₂, O₃, SO₂, CO with WHO 2021 24 h guideline comparison (e.g., *"PM2.5 is 6.2× WHO limit of 15 µg/m³"*).
- **24 h history + 5-day hourly forecast chart** (Recharts) with shaded "good air" bands (PM2.5 < 55 µg/m³).
- **Weather context** — temperature, humidity, wind, boundary-layer height; AI one-liner explaining *why* smog is bad right now, referencing the actual boundary-layer height and wind speed.
- **Interactive map** (Leaflet + OpenStreetMap) — your location + nearest parks, metro/bus stops, cycle rentals, clinics from Overpass.
- **WAQI ground station card** — shown only when `WAQI_TOKEN` is set; labelled "Ground Station" vs Open-Meteo "Model Data" so users understand the difference.

### C · AI Daily Routine Planner (Groq, structured JSON)

Groq Llama 3.3-70b receives: live PM2.5 + hourly forecast + boundary-layer height + user profile + nearby places. Returns a **zod-validated** `DailyPlan` JSON (retried once on parse failure):

- Hour-by-hour plan covering 6 AM – 10 PM for **today and tomorrow**
- Each slot: activity label, specific advice, **exact PM2.5 reference value from the forecast**, mask needed (Y/N + type)
- Best outdoor windows (hours where forecast PM2.5 is lowest)
- Best ventilation windows (open windows when indoor air gets worse than outdoor)
- Per-member advice for every sensitive group present (infants, seniors, asthmatics, pregnant)

> Every recommendation cites the real number: *"Open windows 1–3 PM — forecast PM2.5 drops to 48 µg/m³"*

### D · Indoor Air Quality Hacks (personalised)

Based on cooking fuel, purifier availability, window type, and budget:

- **Ranked action list** — impact × effort × cost matrix; skip-list explaining what *doesn't* help and why
- **Corsi-Rosenthal cube** (DIY box-fan HEPA filter) — step-by-step instructions
- **CADR room calculator** — user enters room area → recommended CADR (m³/h) = area × 2.7 m ceiling × 5 ACH (ASHRAE/RESET Air standard)
- **HEPA filter life tracker**, plant myths vs facts (scientifically honest)
- **Cooking tips** specific to their fuel type

### E · Sustainable Alternatives Engine

- Groq suggests alternatives referencing **named real places** found by Overpass (e.g., *"Rajiv Chowk Metro — 380 m from your location"*)
- Honest cost/time tradeoffs (extra minutes, INR saved/day)
- Community actions: reporting burning, school anti-idling, tree planting, carpooling
- CO₂ and PM saved per day shown for each alternative

### F · Impact Explainer (the differentiator)

**Deterministic engine in `server/src/routes/impact.ts`** — LLM cannot touch these numbers:

| Input | Output |
|---|---|
| PM2.5 (live µg/m³), age group, location, indoor config, commute mode, hours, mask | Exposure dose (µg), effective concentration, inhalation rate |
| Current vs alternative commute mode, distance (km) | CO₂ saved (g/trip, kg/week, kg/year), PM saved (mg/trip) |

UI shows before/after exposure bars, weekly "Exposure Saved" score, cumulative CO₂ from choices marked done. Expandable **"How we calculated this"** panel with every source citation.

Groq then explains the numbers in plain, friendly language — explicitly told it may not change or add values.

### G · Conversational AI Assistant

- **Streaming chat** (Groq SSE) with live AQ data + minimal profile as context
- **Function calling** — assistant can call `fetch_city_aqi` or `fetch_forecast` for any city mentioned mid-conversation
- **Suggested question chips** generated from current conditions
- **Voice input** (Web Speech API) + **read-aloud** (SpeechSynthesis) — buttons hidden if browser doesn't support
- Input sanitised (strip scripts/inline JS, 2000-char limit) before reaching the LLM

### H · Alerts & Community

- **In-app alert banner** when AQI crosses user-chosen threshold
- **Browser notifications** (while app is open) with Notification API — clearly disclosed as "while app is open only"
- **Report card image** (html-to-image) — today's AQI, safe windows, top 3 actions; share via Web Share API (WhatsApp, etc.)
- **City comparison** — compare live AQI of up to 4 cities side by side

### I · PWA + Accessibility + Performance

- **Installable PWA** — web manifest + Workbox service worker (app-shell caching, OSM tile caching)
- **WCAG AA** contrast, keyboard navigation, aria-labels throughout
- **Colour-blind-safe** AQI palette — text labels on every colour indicator, never colour-only
- **Dark mode** (default) / light mode; **reduced-motion** respected
- Mobile-first responsive layout with sticky bottom nav on small screens

---

## Impact Engine — Formulas & Assumptions

All constants are compiled from peer-reviewed literature. The LLM is told it may only *explain* these numbers, not change them.

### Exposure Dose

```
Dose (µg) = C_eff (µg/m³) × IR (m³/h) × T (h)

C_eff = C_ambient × location_factor × (1 − mask_efficiency)

location_factor:
  outdoor  → commute_mode_factor
  indoor   → infiltration_factor
```

### Inhalation Rates (m³/h)
*Source: WHO EHC 237 (2005) Table 4.1; US EPA Exposure Factors Handbook (2011)*

| Age group | m³/h |
|---|---|
| Infant (0–1 yr) | 0.21 |
| Toddler (1–3 yr) | 0.29 |
| Child (3–12 yr) | 0.42 |
| Teen (12–18 yr) | 0.58 |
| Adult (18–65 yr) | 0.63 |
| Adult (moderate exercise) | 1.25 |
| Senior (65+ yr) | 0.54 |

### Indoor/Outdoor Infiltration Factors
*Source: Chen & Zhao (2011) Indoor Air; Lunden et al. (2003) Environ Sci Technol; WHO Housing & Health Guidelines (2018)*

| Scenario | Factor |
|---|---|
| Windows open, no purifier | 0.75 |
| Windows closed, no purifier | 0.50 |
| Windows closed + HEPA purifier | 0.15 |
| Windows open + HEPA purifier | 0.40 |

### Commute Exposure Factors (× ambient outdoor)
*Source: Rank et al. (2001) Environ Sci Technol; Zuurbier et al. (2010) Epidemiology; HEI Research Report 155*

| Mode | Factor | Reason |
|---|---|---|
| Walk | 1.0 | Reference |
| Bike | 1.3 | Elevated breathing rate + near traffic |
| Bus | 0.9 | Some in-vehicle filtering |
| Metro | 0.5 | Enclosed, filtered air in modern systems |
| Car (AC recirculation) | 0.4 | Recirculation reduces fresh-air intake |
| Car (windows open) | 0.8 | Direct traffic exposure |
| Two-wheeler / scooter | 1.5 | No cabin, near-road concentration |

### Mask Filtration Efficiency
*Source: NIOSH 42 CFR Part 84; CDC respirator guidance; Cherrie et al. (2018) Ann Work Expo Health*

| Mask | Efficiency |
|---|---|
| None | 0% |
| Cloth/fabric | ~50% (variable; Clase & Bharat 2021) |
| Surgical/medical | ~70% (unfitted) |
| N95 / FFP2 | 95% (properly fitted, NIOSH-certified) |

### CO₂ & PM Emission Factors (per km)
*Source: IPCC AR6 WGIII Transport Ch.10 Table 10.A.1 (2022); CEA India Grid 2022-23; MoHUA Metro Report 2022; CPCB Vehicular Emission Inventory 2019*

| Mode | CO₂ (g/km) | PM (mg/km) |
|---|---|---|
| Walk / Bike | 0 | 0 |
| E-bike | 8 | 0 |
| Metro | 25 | 0.5 |
| Bus (BS-VI) | 68 | 15 |
| Car petrol | 170 | 2 |
| Car diesel | 155 | 12 |
| Car EV | 46 | 0.5 |
| Car CNG | 130 | 1 |
| Two-wheeler petrol | 68 | 50 |
| Two-wheeler EV | 25 | 0.5 |

> Non-exhaust PM (tyre/brake wear) included for EVs. CO₂ for EVs and metro uses India grid average 0.82 kgCO₂/kWh (CEA 2022-23).

### CADR Formula
```
CADR (m³/h) = Room area (m²) × ceiling height (2.7 m) × ACH (5)
```
*Source: ASHRAE 62.1; RESET Air Standard — 5 ACH recommended for unhealthy air*

### India NAQI
CPCB sub-index formula applied to current PM2.5 and PM10 (official uses 24-hour averages; AirAlly clearly labels this as "indicative" based on current hourly values). Breakpoints from CPCB document "National Air Quality Index (2014)".

---

## Data Sources & Attribution

| Source | Used for | Terms |
|---|---|---|
| [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) | PM2.5, PM10, NO₂, O₃, SO₂, CO, US AQI, European AQI, dust, UV, 5-day forecast, 24 h history | CC BY 4.0, free, no key |
| [Open-Meteo Forecast API](https://open-meteo.com/en/docs) | Temperature, humidity, wind, boundary-layer height, precipitation | CC BY 4.0, free, no key |
| [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api) | City search worldwide | CC BY 4.0, free |
| [Nominatim (OSM)](https://nominatim.org/) | Reverse geocoding (browser lat/lon → city name) | ODbL, 1 req/s, User-Agent header required |
| [Overpass API (OSM)](https://overpass-api.de/) | Parks, metro/bus stops, bike rentals, clinics within radius | ODbL, fair use |
| [WAQI](https://aqicn.org/data-platform/token/) | Optional nearest ground-station reading | Free token required |
| [Groq](https://groq.com/) | LLM (Llama 3.3-70b) — daily plans, indoor hacks, alternatives, impact explanation, streaming chat | Free tier |

---

## Project Structure

```
airally/
├── client/                      # React + Vite + TypeScript frontend
│   ├── public/                  # Static assets, PWA icons
│   ├── src/
│   │   ├── components/
│   │   │   ├── onboarding/      # 3-step onboarding flow
│   │   │   ├── dashboard/       # AQI gauge, pollutant cards, charts, map
│   │   │   ├── planner/         # AI daily plan view
│   │   │   ├── indoor/          # Indoor hacks + CADR calculator
│   │   │   ├── alternatives/    # Sustainable alternatives engine
│   │   │   ├── impact/          # Impact explainer + before/after bars
│   │   │   ├── chat/            # Streaming AI chat + voice
│   │   │   ├── community/       # Share card + city comparison
│   │   │   └── ui/              # Shared: GlassCard, AQIGauge, BottomNav, etc.
│   │   ├── hooks/               # useAirData, useGeolocation
│   │   ├── i18n/                # English + Hindi translations
│   │   ├── lib/                 # api.ts, aqi.ts (client-side helpers)
│   │   ├── store/               # Zustand: profileStore, dataStore, aiStore
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   └── index.css
│   ├── index.html
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── tsconfig.json
│   └── package.json
│
├── server/                      # Node.js + Express + TypeScript backend
│   ├── src/
│   │   ├── routes/
│   │   │   ├── airQuality.ts    # GET /api/air-quality?lat=&lon=
│   │   │   ├── weather.ts       # GET /api/weather?lat=&lon=
│   │   │   ├── geocode.ts       # GET /api/geocode/search, /reverse
│   │   │   ├── overpass.ts      # GET /api/overpass/nearby
│   │   │   ├── waqi.ts          # GET /api/waqi/station
│   │   │   ├── ai.ts            # POST /api/ai/* (daily-plan, chat, etc.)
│   │   │   └── impact.ts        # POST /api/impact/exposure, /emissions
│   │   ├── lib/
│   │   │   ├── aqi.ts           # CPCB NAQI + WHO guideline logic
│   │   │   ├── cache.ts         # NodeCache instances
│   │   │   ├── ai.ts            # Groq client helpers + schemas
│   │   │   ├── liveData.ts      # Open-Meteo fetch helpers
│   │   │   └── windows.ts       # Best-window detector from hourly data
│   │   └── index.ts             # Express app + middleware
│   ├── tsconfig.json
│   ├── .env.example
│   └── package.json
│
├── shared/
│   └── types.ts                 # Shared TypeScript interfaces
│
└── README.md
```

---

## Environment Variables

### `server/.env`

```env
# Required — free key at https://console.groq.com/keys
GROQ_API_KEY=gsk_...

# Model to use (default shown)
GROQ_MODEL=llama-3.3-70b-versatile

# Fallback models tried in order if primary is rate-limited
GROQ_FALLBACK_MODELS=llama-3.1-8b-instant

# Optional — enables the WAQI ground-station card
# Get a free token at https://aqicn.org/data-platform/token/
WAQI_TOKEN=

# Your Vercel frontend URL (all *.vercel.app origins are also allowed)
CLIENT_ORIGIN=http://localhost:5173

PORT=3001
NODE_ENV=development
```

### `client/.env`

```env
VITE_API_BASE_URL=http://localhost:3001
```

### `client/.env.production`

```env
VITE_API_BASE_URL=https://your-render-service.onrender.com
```

---

## Local Setup

### Prerequisites

- Node.js ≥ 18
- npm ≥ 9
- A free [Groq API key](https://console.groq.com/keys)

### 1 · Clone & install

```bash
git clone https://github.com/Divyaraj0001-design/airally.git
cd airally

# Install server dependencies
cd server
npm install

# Install client dependencies
cd ../client
npm install
```

### 2 · Configure environment

```bash
# Server
cd server
cp .env.example .env
# → Open .env and add your GROQ_API_KEY
# → Optionally add WAQI_TOKEN

# Client
cd ../client
cp .env.example .env   # already set to http://localhost:3001
```

### 3 · Run locally

Open **two terminals**:

```bash
# Terminal 1 — backend
cd server
npm run dev
# → http://localhost:3001/api/health should return { status: "ok" }
```

```bash
# Terminal 2 — frontend
cd client
npm run dev
# → http://localhost:5173
```

### 4 · Verify live data

```bash
# Health check
curl http://localhost:3001/api/health

# Live Delhi AQI
curl "http://localhost:3001/api/air-quality?lat=28.65&lon=77.23"

# Weather
curl "http://localhost:3001/api/weather?lat=28.65&lon=77.23"

# Nearby places
curl "http://localhost:3001/api/overpass/nearby?lat=28.65&lon=77.23&radius=3000"

# City search
curl "http://localhost:3001/api/geocode/search?q=Mumbai"
```

---

## Testing

Server unit tests use Node's built-in test runner (no extra dependencies):

```bash
cd server
npm test
```

They cover the deterministic parts that the AI never touches: CPCB NAQI sub-index and category maths, US AQI categories, the best-window finder over hourly forecasts, cache-key rounding, and the output cleanup layer that strips leaked field names from model text. CI (`.github/workflows/ci.yml`) runs typecheck + tests for the server and a production build for the client on every push.

## Deployment

### Backend → Render (free tier)

1. Go to [render.com](https://render.com) → **New → Web Service**
2. Connect your GitHub repo; set **Root Directory** = `server`
3. Build command: `npm install && npm run build`
4. Start command: `node dist/index.js`
5. Add environment variables:
   - `GROQ_API_KEY` = your Groq key
   - `WAQI_TOKEN` = your WAQI token (optional)
   - `CLIENT_ORIGIN` = `https://your-app.vercel.app`
   - `NODE_ENV` = `production`
6. Health check path: `/api/health`

> ⚠️ Render's free tier **sleeps after 15 min of inactivity**. The first request after sleep takes ~20–30 s to wake up. This is disclosed in the app's UI.

### Frontend → Vercel (free tier)

1. Go to [vercel.com](https://vercel.com) → **New Project** → import GitHub repo
2. Set **Root Directory** = `client`
3. Framework preset: **Vite**
4. Add environment variable:
   - `VITE_API_BASE_URL` = `https://your-render-service.onrender.com`
5. Deploy

---

## API Reference

All endpoints return JSON. Errors include `{ error: string, retryable: boolean }`.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Health check; lists active API integrations |
| `GET` | `/api/air-quality?lat=&lon=` | PM2.5/PM10/NO₂/O₃/SO₂/CO, US AQI, India NAQI, WHO ratios, 5-day hourly forecast |
| `GET` | `/api/weather?lat=&lon=` | Temperature, humidity, wind, boundary-layer height, 5-day forecast |
| `GET` | `/api/geocode/search?q=&language=` | City search (Open-Meteo Geocoding) |
| `GET` | `/api/geocode/reverse?lat=&lon=` | Reverse geocode (Nominatim) |
| `GET` | `/api/overpass/nearby?lat=&lon=&radius=` | Parks, transit, bike rentals, clinics within radius (default 3000 m) |
| `GET` | `/api/waqi/station?lat=&lon=` | Nearest WAQI ground station (requires `WAQI_TOKEN`) |
| `POST` | `/api/ai/daily-plan` | Groq structured JSON daily plan (zod-validated) |
| `POST` | `/api/ai/indoor-hacks` | Groq personalised indoor action list |
| `POST` | `/api/ai/alternatives` | Groq sustainable alternatives with real nearby places |
| `POST` | `/api/ai/explain-impact` | Groq plain-language explanation of Impact Engine numbers |
| `POST` | `/api/ai/why-smog` | Groq one-liner: why is AQ bad today (from real weather values) |
| `POST` | `/api/ai/suggested-questions` | Groq 5 context-aware chat chips |
| `POST` | `/api/ai/chat` | Streaming SSE chat with function calling |
| `POST` | `/api/impact/exposure` | Deterministic exposure dose calculation |
| `POST` | `/api/impact/emissions` | Deterministic CO₂/PM emission comparison |
| `GET` | `/api/impact/emission-factors` | All emission factors + methodology citations |

**Rate limits:** 120 req/min global; AI endpoints additionally limited to 30 req/min per IP.

---

## Safety & Trust

- **Not medical advice** — displayed prominently throughout; chat always directs symptoms to a doctor
- **Prompt injection guard** — user chat input is length-limited (2000 chars), HTML/script-stripped, and injected as data (not instructions) into the system prompt
- **No health data on server** — profile stays in `localStorage`; server receives only a minimal, ephemeral subset per AI request and never logs it
- **API keys server-only** — never sent to the browser; all third-party calls are proxied
- **Rate limiting** — global 120 req/min; AI endpoints 30 req/min per IP (`express-rate-limit`)
- **Input validation** — all query params validated before use; Zod schemas on all AI response bodies
- **Transparent methodology** — every formula, assumption, and citation is shown in an expandable "How we calculated this" panel in the Impact section

---

## Screenshots

> Add screenshots to `docs/` after deployment and update these links.

| Dashboard | Daily Plan | Impact Explainer |
|---|---|---|
| *(add screenshot)* | *(add screenshot)* | *(add screenshot)* |

| Indoor Hacks | AI Chat | Community Share |
|---|---|---|
| *(add screenshot)* | *(add screenshot)* | *(add screenshot)* |

---

## Contributing

PRs welcome! Please open an issue first for large changes.

```bash
npm run typecheck   # check both client and server
```

---

## License

MIT © 2024 AirAlly

---

*Data: Open-Meteo (CC BY 4.0) · © OpenStreetMap contributors (ODbL) · AI: Groq / Llama 3.3 · WAQI (optional)*
