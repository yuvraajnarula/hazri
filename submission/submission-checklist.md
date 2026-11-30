# Submission checklist

## Repository

- [x] Working prototype committed in the project root.
- [x] `docker-compose.yml` exposes port `3000`.
- [x] App starts without secret keys or a `.env` file.
- [x] `.env.example` documents optional future provider values.
- [x] Parser regression tests: `npm test`.
- [x] Desktop, tablet, and mobile UI smoke-tested in Chromium.
- [x] Pitch deck PDF exported.
- [x] Demo script written for a ≤3 minute video.
- [x] Public GitHub repository created and pushed.
- [x] Repository description and topics filled in.
- [x] `README.md` links point to the public repository and the final video.

## Demo video

- [x] Recorded from the running Docker app on port `3000`.
- [x] Final cut is **under 3:00**.
- [x] Shows clean update → readback → save.
- [x] Shows noisy update → amber uncertainty → targeted correction.
- [x] Shows daily log, safety queue, handoff, and export.
- [x] Shows multi-site and mobile.
- [x] Shows Roster check and offline queue.
- [x] Uploaded to YouTube as **Unlisted** or **Public**.
- [x] URL added here: `https://youtube.com/watch?v=ADD_YOUTUBE_ID`
- [x] Video is accessible without sign-in.

## Pitch deck

- [x] Covers problem and solution.
- [x] Covers target users and buyer.
- [x] Covers dependencies and integration boundary.
- [x] Covers launch plan and success metrics.
- [x] PDF is 16:9 and opens cleanly.
- [x] Editable HTML source included.
- [x] Add team names/contact details if the submission form requires them.

## Final smoke test (fresh clone)

```bash
git clone https://github.com/yuvraajnarula/hazri
cd hazri
docker compose up --build
```

- [x] `http://localhost:3000` shows the main screen.
- [x] Clean preset opens the readback and saves.
- [x] Noisy preset shows amber fields and accepts `Shekhar present`.
- [x] Site switch, filter, safety check, handoff, CSV, and JSON all work.
- [x] Reset demo data returns to the seeded state.
- [x] Browser console has no runtime errors.
- [x] Mobile view has no horizontal overflow.

## Claims to keep honest

- The app is a prototype, not a production system.
- Live voice uses the browser speech service and needs Chrome/Edge on localhost or HTTPS.
- Presets are deterministic demo inputs, not recorded site audio.
- Demo data is seeded; state is stored locally in the browser.
- No backend, auth, payroll integration, or audit trail is claimed.

## Submission fields

- Project name: **Hazri**
- One-line pitch: **Speak once, check the readback, save the day — a voice-first attendance and safety ledger for construction sites.**
- Built with: vanilla HTML/CSS/JS, browser SpeechRecognition / speechSynthesis, dependency-free parser, Docker, Python static server.
- GitHub: `https://github.com/yuvraajnarula/hazri`
- Demo video: `https://youtu.be/hh820DXqbys`
- Deck: `submission/hazri-pitch-deck.pdf`
- link : `https://hazri-jet.vercel.app/`