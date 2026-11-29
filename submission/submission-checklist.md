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
- [ ] Public GitHub repository created and pushed.
- [ ] Repository description and topics filled in.
- [ ] `README.md` links point to the public repository and the final video.

## Demo video

- [ ] Recorded from the running Docker app on port `3000`.
- [ ] Final cut is **under 3:00**.
- [ ] Shows clean update → readback → save.
- [ ] Shows noisy update → amber uncertainty → targeted correction.
- [ ] Shows daily log, safety queue, handoff, and export.
- [ ] Shows multi-site and mobile.
- [ ] Uploaded to YouTube as **Unlisted** or **Public**.
- [ ] URL added here: `ADD_YOUTUBE_URL`
- [ ] Video is accessible without sign-in.

## Pitch deck

- [x] Covers problem and solution.
- [x] Covers target users and buyer.
- [x] Covers dependencies and integration boundary.
- [x] Covers launch plan and success metrics.
- [x] PDF is 16:9 and opens cleanly.
- [x] Editable HTML source included.
- [ ] Add team names/contact details if the submission form requires them.

## Final smoke test (fresh clone)

```bash
git clone <PUBLIC_REPO_URL>
cd <REPO>
docker compose up --build
```

- [ ] `http://localhost:3000` shows the main screen.
- [ ] Clean preset opens the readback and saves.
- [ ] Noisy preset shows amber fields and accepts `Shekhar present`.
- [ ] Site switch, filter, safety check, handoff, CSV, and JSON all work.
- [ ] Reset demo data returns to the seeded state.
- [ ] Browser console has no runtime errors.
- [ ] Mobile view has no horizontal overflow.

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
- GitHub: `ADD_PUBLIC_REPO_URL`
- Demo video: `ADD_YOUTUBE_URL`
- Deck: `submission/Hazri-pitch-deck.pdf`
