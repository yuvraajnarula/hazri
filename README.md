# Hazri — voice-first site ledger

Hazri turns one natural Hindi, Hinglish, or regional site update into a reviewable attendance and safety log for construction sites.

The promise is simple: **speak once, check the readback, save the day.** No forms, no lost WhatsApp messages, and it runs without any keys (Groq voice is optional).

![Hazri desktop](submission/assets/hazri-main-desktop.png)

## Round 2 — What's new (Scaler × Wispr Flow)

All four Round 2 tasks are implemented and working:

| Task | Description | Status |
|------|-------------|--------|
| **1. Structured JSON Extraction** | `/api/refine` now returns `headcounts`, `present_names`, `absent_names`, `pending`, `safety_flags`, `low_confidence_terms` alongside `clean` and `changes`. Strict grounding: every item must come from transcript/alt_transcript. App hydrates from `data.structured` on success, falls back to `Parser.parse()` on failure/offline. | ✅ Done |
| **2. Lightweight Roster Check** | 15-worker detailed roster (id, name, trade, dailyRate, status) seeded per site. Collapsible "Roster check" toggle on confirmation card shows live headcount + ₹ estimate. Check/uncheck workers updates counts and CSV export immediately. | ✅ Done |
| **3. 15-Clip Benchmark** | `fixtures/expected.json` with ground truth for 15 realistic noisy site clips (Hindi/Hinglish, machinery noise, self-corrections, out-of-roster names, regional accents, wind, phone quality). `eval/run-eval.js` sends clips through `/api/transcribe` + `/api/refine`, compares against `Parser.parse` baseline, prints accuracy tables, latency percentiles, and top failure modes. | ✅ Done |
| **4. Offline Recording Queue** | When offline or `/api/transcribe` fails, audio is queued in localStorage with "Queued offline — will transcribe when online" toast. Topbar badge shows queued count with pulsing icon, processing indicator, and manual "Retry queue" button. Auto-retries on `online` event. | ✅ Done |

## Why this exists

A foreman at 8:40am is wearing gloves, standing in noise, and thinking about the next lift — not a dropdown menu. Paper registers and WhatsApp threads break exactly when the site gets busy:

- attendance is re-entered later, often from memory;
- named-worker absences and pending crews get buried;
- safety checks have no single owner or queue;
- payroll and the project manager wait for a clean summary.

Hazri keeps the interaction voice-first and puts the review step in front of the save. The structured log is the product; the microphone is just the fastest way in.

## What works today

- **Hold-to-speak capture** in Chrome/Edge using the browser speech service, with a listening waveform, interim transcript, and a demo-preset fallback when live voice is unavailable.
- **Hindi, Hinglish, Devanagari, and mixed-language parsing** for role counts, number words, named-worker status, pending arrivals, work/material notes, safety items, block, and floor.
- **Spoken and visual readback** before anything is saved, using browser speech synthesis.
- **Editable structured fields** plus targeted corrections such as `Shekhar present`, `12 mason`, `electrical 6 aaye`, or `block c floor 2`. Only the fields you mention change.
- **Uncertainty-first handling** for noisy or ambiguous audio: already-parsed fields are preserved, unclear fields are highlighted in amber, and the app asks for a targeted clarification instead of guessing.
- **Daily log commit** with two seeded sites, crew mix, pending arrivals, safety queue, filters, end-of-shift handoff, CSV/JSON export, and per-browser persistence.
- **Responsive layout** with keyboard focus trapping, visible focus states, and reduced-motion support.
- **Roster check** — live worker-by-worker toggle with daily rate totals on the confirmation card.
- **Structured LLM output** — Groq returns typed fields (`headcounts`, `present_names`, `absent_names`, `pending`, `safety_flags`, `low_confidence_terms`) for instant card hydration.
- **Offline queue** — recordings queue when network is down, auto-retry when back online.
- **15-clip benchmark** — run `node eval/run-eval.js` for accuracy + latency report you can quote.

| Demo preset | What it shows |
| --- | --- |
| Clean sample | A complete Hinglish update with high confidence |
| Noisy audio | Parsed fields survive; work note and person status are flagged |
| Ambiguous name | A named worker is kept but marked for review |
| Mixed language | Number words and English/Hindi mixing |
| हिंदी | Devanagari input and Hindi readback |

## Run it

### Docker (recommended)

```bash
docker compose up --build
```

Open <http://localhost:3000>. No `.env`, no keys needed. To turn on Groq voice, copy `.env.example` to `.env` and set `GROQ_API_KEY`, then `docker compose up --build` again. Prefer Hindi? `make shuru` (start), `make jaanch` (test), `make band` (stop), `make safai` (clean).

The image is `node:22-alpine` running a zero-dependency `server.js` as a non-root user, with all capabilities dropped, a `/healthz` endpoint and a Docker healthcheck. The server sends a strict CSP and a microphone-for-this-origin-only Permissions-Policy, gzips assets, and keeps the Groq key server-side. Run the tests with `docker compose --profile test run --rm test`; change the host port with `HAZRI_PORT`.

### Local, without Docker

```bash
node server.js          # http://localhost:3000 (add GROQ_API_KEY=... for Groq voice)
npm test
```

Any static server also works (for example `python -m http.server 3000`), but the Groq features need `server.js`.

### Tests

```bash
npm test
```

The parser suite covers clean, noisy, ambiguous, mixed-language, Devanagari, material-quantity, correction, and edited-field cases. The UI has also been smoke-tested in Chromium at desktop, tablet, and mobile widths.

### Benchmark (Round 2)

```bash
node eval/run-eval.js
```

Outputs transcript accuracy, headcount accuracy, F1/P/R for names/pending/safety, latency percentiles (P50/P90/P99), and top failure modes. Requires server running on port 3000 with Groq key.

## A 90-second demo path

1. Load the **Clean sample** preset. Review the readback, tap **Quick edit**, change a crew count, and **Confirm & save**.
2. Load **Noisy audio**. Point out the amber fields and the preserved values. Choose **Fix it**, type `Shekhar present`, and apply the targeted correction.
3. Switch from **Aria Heights** to **Metro Depot**. Filter the log, close a safety check, and open **Prepare handoff**.
4. On the confirmation card, open **Roster check** — uncheck a worker and watch the headcount + ₹ estimate update live.
5. Export **CSV for payroll** or **JSON with structure**. Reload the page to show that the log persists.
6. On mobile, show the same capture-and-review flow in one hand.
7. Toggle DevTools → Network → Offline. Record a voice update. See the **⏳ Queued offline** badge. Go online — auto-processes.

A full shot-by-shot script is in [`submission/demo-script.md`](submission/demo-script.md).

## How it works

```text
Hold to speak
    ↓
Browser speech recognition (live)  /  deterministic demo presets
    ↓
parser.js — language, location, crew, people, pending, work, safety, uncertainty
    ↓
Spoken + visual readback with editable fields
    ↓
Targeted correction (typed or spoken)
    ↓
Daily log + crew/safety state in localStorage
    ↓
CSV / JSON / handoff summary
```

- `parser.js` is dependency-free and runs in both the browser and Node. It is deterministic, so demo output is stable and testable.
- `app.js` owns the capture state machine, readback, correction merge, persistence, exports, modals, and keyboard/focus behavior.
- `index.html` and `styles.css` provide the responsive "Site Ledger" interface.
- State is stored under `hazri.state.v2` in `localStorage`. Use **Reset demo data** in the site menu or help panel to return to the seeded state.

## Live voice boundary

Live recognition uses `SpeechRecognition` / `webkitSpeechRecognition` and requires Chrome or Edge on `localhost` or HTTPS. In this mode audio is handled by the browser's speech service; Hazri itself stores only text, in this browser. No API key is needed.

If live voice is blocked or unsupported, the presets, parser, readback, corrections, log, and exports still work. That is deliberate: the prototype should be demonstrable on any machine.

For production, the integration boundary is the `startListening` / `stopListening` pair in `app.js`. A server-side speech-to-text service and domain-specific extraction model can replace the browser path without changing the review UI.

## Voice pipeline (Groq)

With `GROQ_API_KEY` set on the server, holding the mic (or **SPACE**) records audio and runs: **Groq Whisper** (`whisper-large-v3-turbo`, with a construction vocabulary prompt and the site's worker names) → **Groq LLM** cleanup (`llama-3.3-70b-versatile`: fillers, stutters, spoken self-corrections, Devanagari → Roman Hinglish, **structured JSON extraction**) → the same deterministic parser and **review-before-save** readback. The drawer shows a HEARD → CLEAN diff so the supervisor sees exactly what changed.

- **Voice commands in the readback:** hold SPACE and say "sahi hai" / "save kar do" to save, "galat" to discard, or speak a correction ("Shekhar present", "12 mason").
- **On-device cleanup always runs** (`cleanup.js`, tested): filler and stutter removal and spoken self-correction ("15 mason, nahi nahi, 12 mason"). It is the fallback when Groq is unreachable or no key is set.
- **No key, no problem:** the app starts and works with browser speech (Chrome/Edge) and the presets. The UI says which voice mode is active.
- **Privacy:** in Groq mode the recorded audio and transcript are sent to Groq through this server; the key never reaches the browser. Presets and browser-speech mode send nothing to Groq.
- **Guard rails:** per-IP rate limit, 10 MB audio cap, silence-hallucination filter, and a sanity check that rejects LLM output that drifts from the transcript.

## Made for Indian sites

- **Look and feel** — haldi-cream paper, indigo ink and kesari signal colour; Devanagari display type; a jaali-style lattice; a tricolour hairline; live IST clock; Indian digit grouping (₹12,34,567).
- **Language wall** — the mic can listen in Hindi, English, Marathi, Odia, Kannada, Bengali, Tamil and Telugu. Structured parsing is deepest for Hindi/Hinglish today; the other languages are marked as roadmap on the page, not oversold.
- **Labour-cost estimate in ₹** — derived live from today's crew counts at *illustrative* daily rates (see `enhance.js`; these are not market data).
- **Offline-tolerant PWA** — `manifest.webmanifest` + `sw.js` cache the app shell so the ledger opens without a signal and can be added to the home screen.
- **Not built (roadmap)** — muster-roll style registers for construction-worker regulations and worker-ID linking.

## Privacy and data

- The prototype has no backend, accounts, or analytics.
- Site data and log entries stay in the browser's `localStorage`.
- Live speech audio is sent to the browser vendor's speech service when you use the microphone; demo presets do not send audio.
- Reset demo data before sharing a screen if the seeded entries are not appropriate for the audience.

## Repository map

```text
index.html                 app shell, dialogs, marketing sections
styles.css                 Site Ledger base visual system
premium.css                Bharat re-skin: tokens, hero, capture panel, new sections
enhance.js                 IST clock, ticker, reveal, ₹ estimate, PWA registration
sw.js / manifest.webmanifest   offline app shell + install metadata
server.js                  zero-dependency server: static app + Groq proxy (/api/status, /api/transcribe, /api/refine)
cleanup.js                 on-device filler/self-correction cleanup + voice intents
Makefile                   shuru / jaanch / band / safai
app.js                     capture, readback, corrections, persistence, exports, roster check, offline queue
parser.js                  shared Hinglish/Hindi parser
tests/parser.test.js       parser regression suite
submission/                pitch deck, demo script, screenshots, checklist
eval/run-eval.js           15-clip benchmark script
fixtures/expected.json     ground truth for 15 noisy audio clips
fixtures/clip-*.webm       placeholder audio files for benchmark
Dockerfile                 node:22-alpine image running server.js (container port 8080)
docker-compose.yml         one-command runtime on host port 3000, plus a `test` profile
```

## What is intentionally not built

This is a hackathon prototype, not a production system. It does not yet have authentication, a server database, multi-device sync, offline audio queues, payroll integration, or an audit trail with roles. The browser speech service can struggle with heavy noise and some regional accents; the readback and correction flow is the safety net. The parser covers common site phrasing, not an open-ended vocabulary.

The next production step is a small server-side extraction service with a domain glossary, confidence scores, and an auditable review record — while keeping the same voice-first interaction.

## Submission assets

- [`submission/Hazri-pitch-deck.pdf`](submission/hazri-pitch-deck.pdf) — problem, solution, users, dependencies, launch plan.
- [`submission/pitch-deck.html`](submission/pitch-deck.html) — editable deck source.
- [`submission/submission-checklist.md`](submission/submission-checklist.md) — final GitHub/YouTube/deck checks.
- [`submission/assets/`](submission/assets/) — desktop and mobile screenshots used in this README and the deck.
- [`submission - yt video`](https://youtu.be/hh820DXqbys) — YT video for demonstration
- [`submission - demo link `](https://hazri-jet.vercel.app/) — Live link for demonstration

Before submitting, add the public GitHub repository URL and the unlisted YouTube demo URL to the checklist and the repository description.
