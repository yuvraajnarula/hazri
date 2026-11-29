# Hazri — voice-first site ledger

Hazri turns one natural Hindi, Hinglish, or regional site update into a reviewable attendance and safety log for construction sites.

The promise is simple: **speak once, check the readback, save the day.** No forms, no API keys, and no lost WhatsApp messages.

![Hazri desktop](submission/assets/hazri-main-desktop.png)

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

Open <http://localhost:3000>.

The app starts with no `.env` file and no secret keys. Docker exposes port `3000`.

### Local, without Docker

```bash
python -m http.server 3000
# or: npm start  (also needs Python 3)
```

Then open <http://localhost:3000>. The app is a static site with zero runtime dependencies.

### Tests

```bash
npm test
```

The parser suite covers clean, noisy, ambiguous, mixed-language, Devanagari, material-quantity, correction, and edited-field cases. The UI has also been smoke-tested in Chromium at desktop, tablet, and mobile widths.

## A 90-second demo path

1. Load the **Clean sample** preset. Review the readback, tap **Quick edit**, change a crew count, and **Confirm & save**.
2. Load **Noisy audio**. Point out the amber fields and the preserved values. Choose **Fix it**, type `Shekhar present`, and apply the targeted correction.
3. Switch from **Aria Heights** to **Metro Depot**. Filter the log, close a safety check, and open **Prepare handoff**.
4. Export **CSV for payroll** or **JSON with structure**. Reload the page to show that the log persists.
5. On mobile, show the same capture-and-review flow in one hand.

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
- `index.html` and `styles.css` provide the responsive “Site Ledger” interface.
- State is stored under `hazri.state.v2` in `localStorage`. Use **Reset demo data** in the site menu or help panel to return to the seeded state.

## Live voice boundary

Live recognition uses `SpeechRecognition` / `webkitSpeechRecognition` and requires Chrome or Edge on `localhost` or HTTPS. Audio is handled by the browser's speech service; Hazri itself stores only text, in this browser. No API key is needed.

If live voice is blocked or unsupported, the presets, parser, readback, corrections, log, and exports still work. That is deliberate: the prototype should be demonstrable on any machine.

For production, the integration boundary is the `startListening` / `stopListening` pair in `app.js`. A server-side speech-to-text service and domain-specific extraction model can replace the browser path without changing the review UI.

## Privacy and data

- The prototype has no backend, accounts, or analytics.
- Site data and log entries stay in the browser's `localStorage`.
- Live speech audio is sent to the browser vendor's speech service when you use the microphone; demo presets do not send audio.
- Reset demo data before sharing a screen if the seeded entries are not appropriate for the audience.

## Repository map

```text
index.html                 app shell and dialogs
styles.css                 Site Ledger visual system + responsive states
app.js                     capture, readback, corrections, persistence, exports
parser.js                  shared Hinglish/Hindi parser
tests/parser.test.js       parser regression suite
submission/                pitch deck, demo script, screenshots, checklist
Dockerfile                 static Python server on port 3000
docker-compose.yml         one-command runtime
```

## What is intentionally not built

This is a hackathon prototype, not a production system. It does not yet have authentication, a server database, multi-device sync, offline audio queues, payroll integration, or an audit trail with roles. The browser speech service can struggle with heavy noise and some regional accents; the readback and correction flow is the safety net. The parser covers common site phrasing, not an open-ended vocabulary.

The next production step is a small server-side extraction service with a domain glossary, confidence scores, and an auditable review record — while keeping the same voice-first interaction.

## Submission assets

- [`submission/Hazri-pitch-deck.pdf`](submission/Hazri-pitch-deck.pdf) — problem, solution, users, dependencies, launch plan.
- [`submission/pitch-deck.html`](submission/pitch-deck.html) — editable deck source.
- [`submission/demo-script.md`](submission/demo-script.md) — ≤3 minute recording script and YouTube metadata.
- [`submission/submission-checklist.md`](submission/submission-checklist.md) — final GitHub/YouTube/deck checks.
- [`submission/assets/`](submission/assets/) — desktop and mobile screenshots used in this README and the deck.

Before submitting, add the public GitHub repository URL and the unlisted YouTube demo URL to the checklist and the repository description.
