# Hazri submission checklist

## Working prototype

- [x] The ready-state dashboard shows the active site, shift, today's log, live headcount, pending arrivals, open safety checks, and shift progress.
- [x] Hold-to-speak capture with listening state, waveform feedback, interim transcript, and a demo-preset fallback.
- [x] Hindi, Hinglish, Devanagari, and mixed-language parsing for location, role counts, named workers, pending arrivals, work notes, and safety checks.
- [x] Spoken + visual readback with editable structured fields.
- [x] Targeted corrections (`Shekhar present`, `12 mason`, `electrical 6 aaye`, `block c floor 2`) that preserve untouched fields.
- [x] Noisy/ambiguous presets preserve parsed fields, highlight uncertain values in amber, and open a targeted clarification path.
- [x] Confirm & save appends to the daily log and updates crew, pending, safety, and progress counters.
- [x] Two seeded sites with site switching, filters, crew details, safety queue, handoff summary, CSV/JSON export, and localStorage persistence.
- [x] Responsive desktop/tablet/mobile layout, keyboard focus trap, focus-visible states, and reduced-motion support.
- [x] 14 parser regression tests pass with `npm test`.
- [x] UI smoke-tested in Chromium: 71 checks across presets, corrections, save, persistence, filters, exports, modals, mobile layout, and console errors.

## Runtime and repository hygiene

- [x] `docker-compose.yml` exposes port `3000`.
- [x] App starts without secret keys or a `.env` file.
- [x] `.env.example` documents optional future provider values.
- [x] `.gitignore` and `.dockerignore` added.
- [x] Docker runtime verified.
- [x] Pitch deck authored and exported as `submission/Hazri-pitch-deck.pdf`.
- [x] Demo script prepared in `submission/demo-script.md`.
- [x] Screenshots prepared in `submission/assets/`.
- [x] Submission checklist prepared in `submission/submission-checklist.md`.

## Remaining human steps

- [ ] Create a public GitHub repository and push the local commit.
- [ ] Record and upload the ≤3 minute YouTube demo; add the URL to `submission/submission-checklist.md` and the repository description.
- [ ] Add team names/contact details if required by the submission form.
- [ ] Run the final smoke test from a fresh clone.
