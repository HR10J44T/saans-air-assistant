# Saans — Urban Air Quality Assistant

> *Saans* (साँस) means "breath" in Hindi.

Saans is a GenAI-powered assistant that helps families and communities get through severe winter smog. It reads **live pollution data and the 24-hour forecast** for your exact location, combines it with **who lives in your home and how you live**, and produces:

- a **low-exposure daily routine** (when to stay in, when to air the house, when to exercise),
- **prioritised recommendations** for health, indoor air, activity, commute and community, and
- an **explanation of the impact** of each choice: inhaled-dose reduction, modelled indoor PM2.5, CO₂ and tailpipe PM2.5 saved.

A grounded **Ask Saans** chat answers follow-up questions using the same analysis.

---

## Chosen vertical

**Challenge 6: Urban Air Quality Assistant.** The persona is a household in a smog-affected city (the defaults lean toward North India: India NAQI, CNG autos, coal *angithi* heaters). Typical members are children, older adults and people with asthma.

## Problem statement

Every winter, temperature inversions trap vehicle exhaust, burning smoke and dust close to the ground in cities like Delhi-NCR, Lahore and Dhaka. Families get an AQI number but little guidance on **what to change today** or **how much it matters**. Saans turns the number into decisions and shows the payoff of each one.

## Features

| Area | What it does |
|---|---|
| Live data | Current PM2.5, PM10, NO₂, O₃, SO₂, CO and a 48-hour forecast from the Open-Meteo Air Quality API (Copernicus CAMS). |
| Two AQI scales | US EPA AQI (2024 PM2.5 breakpoints) and India National AQI (CPCB). |
| Forecast windows | Finds the **cleanest** and **worst** 2-hour daytime windows in the next 24 h. |
| Personalised logic | Sensitive household members, commute mode and distance, cooking fuel, heating, purifier ownership, indoor smoking, bedroom size, usual exercise time. |
| Impact explanations | Inhaled-dose maths, a steady-state indoor PM2.5 model, purifier sizing (CADR), commute CO₂ and PM comparisons, WHO-guideline multiple, cigarette equivalent. |
| Sustainable alternatives | Context-aware mode switch (it avoids recommending cycling in heavy smog), carpooling, work-from-home on severe days, clean cooking and heating, no open burning. |
| GenAI layer | **Google Gemini** writes the personalised summary and routine from the engine's grounded context and answers chat questions. |
| Two deployment modes | A static GitHub Pages build that runs entirely in the browser, and a Node server for Cloud Run or Docker. |
| Always works | If Gemini is not configured or fails, a deterministic planner and keyword-matched answers take over, and the UI labels which one produced the plan. |
| Accessible UI | Semantic landmarks, labelled fieldsets, live regions, keyboard support, a visible focus ring, focus moved to results, a table alternative to the chart, text labels (not colour alone), AA contrast, reduced-motion support, print styles. |

## Architecture

```
Browser (vanilla JS, no framework)
   │  fetch /api/*  (same origin, strict CSP)
   ▼
Node.js HTTP server (zero runtime dependencies)
   ├─ http/      security headers · JSON body limits · rate limiting · static assets (preloaded, gzip, ETag)
   ├─ services/  airQuality (Open-Meteo + TTL cache) · geocoding · advisor (orchestration)
   ├─ domain/    aqi · exposure · emissions · forecast · assessment · recommendations · routine · validation
   └─ ai/        gemini (REST client) · prompts (grounding + injection defences)
```

**Request flow for `POST /api/plan`:**

1. Validate the profile against a whitelist schema. The server returns 400 with field-level errors.
2. Fetch air data (cached for 10 min per ~1 km cell, with concurrent requests de-duplicated).
3. **Deterministic engine:** compute the AQI, forecast windows, recommendations with impact numbers and a baseline routine.
4. **Gemini:** receive that analysis as JSON context and return a structured JSON summary and routine (`responseSchema`). The server validates the output strictly. Anything malformed falls back to the rule-based plan.
5. Return a gzip-compressed response that the UI renders with `textContent` only.

### Why a hybrid of rules and LLM?

All numbers come from transparent, unit-tested formulas, so the model **cannot hallucinate pollution values or impacts**. Gemini adds what rules are bad at: weaving many factors into a natural, household-specific narrative and answering open questions.

## Technology stack

- **Runtime:** Node.js ≥ 22 (ESM), built-in `http`, `fetch`, `zlib`, `crypto`, `node:test`. **No runtime npm dependencies.**
- **Quality tooling (dev only):** ESLint (flat config, built-in rules), Prettier, and TypeScript **strict-mode** type-checking of JSDoc-annotated JavaScript (`checkJs`, shared types in `src/types.js`) for both the server and the browser bundle.
- **Frontend:** HTML, CSS and vanilla ES modules (no build step, no third-party scripts or fonts).
- **GenAI:** Google Gemini API (`generateContent`, default model `gemini-2.5-flash`).
- **Data:** Open-Meteo Air Quality and Geocoding APIs (free, no key).
- **Ops:** Docker (non-root, healthcheck), GitHub Actions CI, Google Cloud Run.

## Repository structure

```
├── server.js                 # entry point: config, listen, graceful shutdown
├── src/
│   ├── app.js                # HTTP wiring: security headers, rate limits, API vs static dispatch
│   ├── routes.js             # API route table (validate → service → respond)
│   ├── types.js              # shared JSDoc types (Profile, AirData, Recommendation, …)
│   ├── config.js             # validated env configuration
│   ├── ai/                   # Gemini client, prompt construction, strict AI-output parser
│   ├── domain/               # pure, tested business logic (AQI, exposure, emissions, routine)
│   │   └── rules/            # recommendation rules, one module per category
│   ├── http/                 # security headers, body parser, rate limiter, JSON/error responses, static files
│   ├── services/             # upstream clients + advisor orchestration
│   └── utils/                # cache, logger, errors
├── public/                   # index.html, styles.css, js/ (main, api, local-api, location,
│                             #   profileForm, render, chart, chat, dom, storage)
├── test/                     # node:test unit + HTTP integration tests (mocked upstreams)
├── scripts/check.mjs         # syntax check, lint rules, secret scan
├── scripts/build-pages.mjs   # static GitHub Pages build → dist/
├── Dockerfile, .dockerignore
├── .github/workflows/        # ci.yml (lint, types, tests, Docker), pages.yml (deploy), codeql.yml
├── eslint.config.js, .prettierrc.json, tsconfig.json, tsconfig.web.json, .editorconfig, .nvmrc
├── SECURITY.md, CONTRIBUTING.md
└── .env.example
```

## Getting started

**Prerequisites:** Node.js 22 or newer. The app has no runtime dependencies, so it runs straight after cloning. `npm ci` installs only the pinned dev tooling (lint, format, type check) from `package-lock.json`.

```bash
git clone https://github.com/HR10J44T/saans-air-assistant.git
cd saans-air-assistant
cp .env.example .env          # optional: add GEMINI_API_KEY
export $(grep -v '^#' .env | xargs)   # or set variables in your shell
npm start                     # http://localhost:8080
```

Without `GEMINI_API_KEY` the app is fully functional with the rule-based planner, and the UI badge reads "Rule-based".

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | *(empty)* | Enables Gemini. Server-side only, never sent to the browser. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model id (validated against a safe pattern). |
| `PORT` / `HOST` | `8080` / `0.0.0.0` | Listen address. |
| `TRUST_PROXY` | `false` | Use `X-Forwarded-For` for rate limiting (set `true` on Cloud Run). |
| `RATE_LIMIT_PER_MINUTE` | `60` | Per-IP limit for all `/api` calls. |
| `AI_RATE_LIMIT_PER_MINUTE` | `10` | Per-IP limit for `/api/plan` and `/api/chat`. |
| `UPSTREAM_TIMEOUT_MS` / `AI_TIMEOUT_MS` | `8000` / `20000` | Upstream timeouts. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` or `silent`. |

## Usage

1. Search for your city or neighbourhood, or click **Use my location** (rounded to ~1 km for privacy).
2. Choose the AQI scale, tick sensitive household members, and describe your commute and home.
3. Click **Build my plan**. You get the AQI card, a personalised summary, a 24-hour chart, a routine, filterable recommendations with impacts, and pollutant details.
4. Ask follow-up questions in **Ask Saans**.

Your profile is remembered only in your browser's local storage. The server stores nothing.

## API

All responses are JSON. Errors have the shape `{ "error": { "code", "message", "details?" } }`.

| Method & path | Description |
|---|---|
| `GET /api/health` | `{ status, aiEnabled, uptimeSeconds }` |
| `GET /api/geocode?q=Gurugram` | Up to 5 places `{ name, region, country, lat, lon }` |
| `GET /api/air-quality?lat=28.46&lon=77.03&standard=in` | `{ air, assessment }` |
| `POST /api/plan` | Body `{ profile }` returns `{ location, air, assessment, recommendations[], plan: { summary, routine[], source }, generatedAt }` |
| `POST /api/chat` | Body `{ profile, message }` (≤ 500 chars) returns `{ answer, source }` |

Example profile:

```json
{
  "location": { "name": "Gurugram, Haryana, India", "lat": 28.4595, "lon": 77.0266 },
  "standard": "in",
  "household": { "children": true, "elderly": false, "respiratory": true, "heart": false, "pregnant": false },
  "commute": { "mode": "car_diesel", "distanceKm": 12, "daysPerWeek": 5 },
  "home": { "cookingFuel": "lpg", "heating": "coal", "hasAirPurifier": false, "smokingIndoors": false, "roomAreaM2": 12 },
  "exerciseTime": "morning"
}
```

Allowed values: `commute.mode` ∈ `car_petrol, car_diesel, car_ev, two_wheeler, auto_cng, bus, metro, bicycle, walk, work_from_home`; `home.cookingFuel` ∈ `lpg, png, induction, biomass, kerosene, coal`; `home.heating` ∈ `none, electric, heat_pump, gas, wood, coal, kerosene`; `exerciseTime` ∈ `none, morning, evening`; `standard` ∈ `us, in`.

## Testing

```bash
npm run check          # syntax check, project lint rules, secret scan
npm test               # unit + HTTP integration tests (node:test)
npm run test:coverage  # with coverage
npm run lint           # ESLint
npm run format:check   # Prettier
npm run typecheck      # TypeScript checkJs: server + browser bundle
npm run ci             # all of the above + tests (what CI runs)
```

The suite covers AQI breakpoints for both standards, exposure, emissions and indoor models, forecast windows, the recommendation and routine logic across smog levels and household types, input validation, the cache and rate limiter, config parsing, and the Gemini client (headers, schema, failures). It also covers AI output parsing and fallbacks, plus full HTTP integration: security headers, static serving with gzip and ETag, path traversal, 400/404/405/413/415/429/502 handling, X-Forwarded-For trust, and confirming the API key never reaches the client. Accessibility tests check the markup contract: labelled controls, valid ARIA references, landmarks, skip link, live regions, focus styles, reduced motion and touch-target sizes. Frontend tests cover the chart helpers, resilient local storage, and the GitHub Pages build (static mode, CSP, relative paths, no server-only code). All upstreams are mocked, so tests run offline.

## Docker

```bash
docker build -t saans .
docker run -p 8080:8080 -e GEMINI_API_KEY=your_key saans
```

## Deployment

Saans ships in two modes built from the same code.

| | GitHub Pages (static) | Node server (Cloud Run, Docker) |
|---|---|---|
| Where the logic runs | In the browser | On the server |
| Air data | The browser calls Open-Meteo directly | The server calls Open-Meteo, with caching |
| Gemini | Optional: visitors paste **their own** key, held in memory for that tab and sent only to Google | The owner's key, kept server-side in Secret Manager |
| Without a key | Full rule-based plan and chat | Full rule-based plan and chat |
| Security headers | CSP via `<meta>` tag | Full header set (CSP, HSTS, framing, and so on) plus rate limiting |

### GitHub Pages (live demo)

`.github/workflows/pages.yml` runs the checks and tests, builds the static site with `npm run build:pages`, and deploys `dist/` on every push to `main`. The build copies the browser-safe modules (`src/ai`, `src/domain`, `src/services`, `src/utils`) into `dist/lib`, marks the page as static mode, and adds a Content-Security-Policy that allows requests only to Open-Meteo and the Gemini API. To preview locally, run `npm run build:pages && npx serve dist` (or any static file server).

Repository setting: **Settings → Pages → Source: GitHub Actions**.

### Google Cloud Run

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com
printf '%s' "YOUR_GEMINI_KEY" | gcloud secrets create gemini-api-key --data-file=-
gcloud run deploy saans \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest \
  --set-env-vars TRUST_PROXY=true
```

Grant the Cloud Run runtime service account the *Secret Manager Secret Accessor* role if prompted. Cloud Run supplies `PORT` and HTTPS. Any Node host (Render, Railway, Fly.io) also works: run `npm start` and set the environment variables.

## Security considerations

- The Gemini key is server-side only, read from the environment and sent in the `x-goog-api-key` header (never in URLs or logs). `.env` is git-ignored, and `scripts/check.mjs` fails CI if a key-like string is committed.
- **Input validation:** a strict whitelist schema, numeric bounds, enum checks, length limits and control-character stripping. The JSON body is capped at 16 KB, and the server requires the JSON content type.
- **XSS:** a strict Content-Security-Policy (`script-src 'self'`, no inline code). The UI never uses `innerHTML`, so all API and AI text is set via `textContent`.
- **Prompt injection:** user text is wrapped in delimited data blocks with angle brackets neutralised. The system instruction forbids role changes, and AI output is schema-validated and length-clipped.
- **Abuse:** per-IP rate limits, with stricter limits for AI endpoints. `X-Forwarded-For` is trusted only when `TRUST_PROXY=true`. Upstream timeouts and server header and request timeouts are set.
- **Other headers:** `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy`, COOP/CORP and HSTS.
- **Static files** are served from an in-memory map built at startup, so path traversal cannot reach other files.
- **Privacy:** no accounts, no server-side storage, geolocation rounded to ~1 km, and logs record only method, path, status and duration.
- **Container:** runs as a non-root user with no npm dependencies, which removes supply-chain risk.

## Assumptions

- **"Right now" AQI.** Official AQIs use 24-hour averages. Saans applies the breakpoints to the latest hourly concentration as a now-estimate, because daily decisions depend on current air.
- **India NAQI "Severe" band** is open-ended. It is interpolated up to 380 µg/m³ (PM2.5) and 600 µg/m³ (PM10), then capped at 500.
- **Exposure:** adult breathing rates of 0.5 (rest), 1.2 (walking), 2.0 (cycling) and 3.0 (running) m³/h are approximations.
- **Indoor model:** a single-zone steady state, `C_in = (P·a·C_out + S/V) / (a + k + CADR/V)`, with P = 0.8, k = 0.2 h⁻¹, a = 0.5 h⁻¹ (windows closed) or 1.0 h⁻¹ (open), and a 2.7 m ceiling. Recommended CADR is about 5 room volumes per hour. Real homes leak more, so the results are labelled *modelled*.
- **Commute factors** are indicative per passenger-km values: CO₂ from tailpipe or the grid, and exhaust PM2.5 only. Speeds and in-vehicle exposure factors are typical urban values. Metro and bus availability is not known, so the advice says "where a route exists".
- **Cigarette equivalence** uses the Berkeley Earth rule of thumb (22 µg/m³ for 24 h ≈ 1 cigarette). The WHO 2021 24-hour PM2.5 guideline is 15 µg/m³.
- **Model resolution:** CAMS data is a ~10 km model estimate, not a street-level monitor, and the UI says so.
- The app gives general wellbeing guidance, not medical advice.

## Known limitations

- The rate limiter and cache are in-memory per instance. Multi-instance deployments would need a shared store such as Redis or Memorystore.
- Only PM2.5 and PM10 contribute to the AQI value. Other pollutants are displayed but not indexed.
- The UI is English-only.
- On GitHub Pages there is no server, so Gemini needs a visitor-supplied key and server-side rate limiting does not apply.

## Future improvements

- Hindi and other regional languages, and voice input.
- Push alerts when tomorrow's forecast crosses the household's threshold.
- Ground-station data (CPCB/OpenAQ) blended with model data.
- Community view showing aggregated, anonymous reports of open burning.

## License

[MIT](LICENSE)
