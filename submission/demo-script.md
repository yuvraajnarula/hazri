# Hazri demo script — under 3 minutes

**Target length:** 2:40–2:55  
**Format:** screen recording at 1440×900 or 1920×1080, browser at 100% zoom, bookmarks bar hidden  
**Recording state:** open <http://localhost:3000>, use **Reset demo data** first, keep **Audio on** if you want the spoken readback in the take. If the room is noisy, turn Audio off and let the captions carry the readback.

The demo uses the deterministic presets so the take is repeatable. Live voice is a bonus shot, not a dependency.

---

## 0:00–0:15 — Hook

**On screen:** the Hazri dashboard, Aria Heights, morning log.

**Say:**

> “It’s 8:40 in the morning. A foreman is wearing gloves, standing in noise, and still has to log who came to site, who is absent, and which safety check is open. Hazri turns that into one voice update.”

---

## 0:15–0:35 — Problem and promise

**On screen:** slowly scroll from the hero into the daily log and safety queue.

**Say:**

> “Today this lives in a paper register, a WhatsApp thread, and someone’s memory. Attendance gets re-entered later. Safety items lose an owner. Hazri’s promise is simple: speak once, check the readback, save the day. The structured ledger is the product — the microphone is just the fastest way in.”

---

## 0:35–1:05 — Clean update, readback, save

**Do:**

1. Click **Clean sample**.
2. Let the readback drawer open.
3. Point to the spoken-style summary, the confidence pill, and the structured fields.
4. Click **Quick edit**, change the mason count from `15` to `16`, press Enter.
5. Click **Confirm & save**.

**Say:**

> “This is a natural Hinglish update: Block B, third floor, 15 masons, 8 helpers, Shekhar on leave, electrical pending, and an east-side wiring and scaffolding check. Hazri parses it into attendance, people, pending arrivals, work, and safety. Before anything is saved, it reads the update back and shows me the structured version. I can fix a field directly — say the mason count was 16 — and the readback updates. Nothing reaches the daily log until I confirm.”

---

## 1:05–1:40 — Noisy audio and targeted correction

**Do:**

1. Click **Noisy audio**.
2. Point to the amber **Work note** and **Person status** fields and the uncertainty alert.
3. Click **Fix it**.
4. Type `Shekhar present` and click **Apply**.
5. Point out that the other fields stayed intact.
6. If work is still amber, click **Fix by voice** and type `east side wiring`, then apply.
7. Click **Confirm & save**.

**Say:**

> “Real sites are noisy. This preset simulates clipped audio. Hazri does not throw away the update — it keeps every field it understood and flags only the two it is unsure about. The amber fields are a question, not a failure. I can fix just the person status: ‘Shekhar present.’ Only that field changes. The crew counts, pending crew, and safety queue are preserved. Then I save the reviewed entry.”

---

## 1:40–2:10 — The log, safety queue, and handoff

**Do:**

1. Scroll to the **Hazri & Safety Log**.
2. Open **All entries** and choose **Safety only**, then return to **All entries**.
3. In **Open checks**, tick **Scaffolding tie-off**.
4. Click **Prepare handoff**. Show the generated summary, then close it.
5. Click **Export summary → CSV for payroll**. Let the download appear in the shelf.

**Say:**

> “The confirmed update is now part of the daily log. I can filter to safety, close a check, and the open-check count updates immediately. At shift change, Prepare handoff gives the project manager one clean readback — crew, pending arrivals, safety status, and the day’s entries. Payroll gets a CSV; the structured JSON is there for the next system.”

---

## 2:10–2:30 — Site switch and mobile

**Do:**

1. Open the site menu and switch to **Metro Depot**.
2. Show the different crew, log, and safety state.
3. Switch to the mobile viewport or show the mobile recording. Load **Ambiguous name** and show the amber person field on a phone-sized screen.

**Say:**

> “Hazri is multi-site. Metro Depot has its own crew, log, and checks. The same flow works one-handed on a phone — which is where a supervisor actually is. The layout, the readback, and the correction bar all collapse cleanly.”

---

## 2:30–2:50 — How it works and what is real

**On screen:** return to desktop, open the help panel for one beat, or show the README architecture section.

**Say:**

> “Under the hood: the browser handles live speech in Chrome or Edge, a dependency-free parser turns the transcript into structured fields, and everything is stored locally in the browser. No API keys, no backend, no audio stored by Hazri. The demo presets make the prototype deterministic when live voice is not available. The next step is server-side speech and extraction with an auditable review record.”

---

## 2:50–2:58 — Close

**On screen:** the dashboard with the saved entry visible.

**Say:**

> “Hazri. Speak once, check the readback, save the day. The working prototype is in the repo — one Docker command, no keys.”

---

## Recording checklist

- [ ] Reset demo data before the take.
- [ ] Hide browser bookmarks, extensions, and notifications.
- [ ] Use a clean 1440×900 or 1920×1080 window; 100% zoom.
- [ ] Close other tabs and mute system sounds.
- [ ] Do one dry run with the exact click order.
- [ ] Keep the final cut under **3:00** (hard limit).
- [ ] Add captions for the key lines: *speak once*, *amber = uncertain*, *nothing saves until confirm*.
- [ ] End on the working dashboard, not a slide.
- [ ] Upload as **Unlisted** or **Public** on YouTube; copy the URL into `submission/submission-checklist.md`.

## YouTube metadata

**Title:** Hazri — voice-first attendance & safety log for construction sites

**Description:**

```text
Hazri turns one Hindi, Hinglish, or regional site update into a reviewable attendance and safety log.

Speak once → check the structured readback → fix only the unclear part → save the daily log.

Built as a working hackathon prototype:
• Hold-to-speak live browser voice + deterministic demo presets
• Hindi, Hinglish, Devanagari, and mixed-language parsing
• Amber uncertainty states with targeted corrections
• Multi-site daily log, safety queue, handoff, CSV/JSON export
• Dockerized on port 3000, no API keys required

Run it:
docker compose up --build
http://localhost:3000

Chapters:
0:00 The problem
0:35 Clean update and readback
1:05 Noisy audio and targeted correction
1:40 Daily log, safety queue, handoff
2:10 Multi-site and mobile
2:30 How it works

This is a prototype; demo data is seeded and stored locally in the browser.
```

**Tags:** construction tech, voice AI, Hinglish, site safety, attendance, hackathon, speech recognition, field operations

## Optional live-voice shot

If Chrome/Edge has microphone permission and a quiet room, add a 8–10 second shot before the clean preset:

1. Hold the mic button.
2. Say: “Block B, third floor pe pandrah mason aur aath helper aaye hain, Shekhar chhutti pe hai, electrical pending hai.”
3. Release and let the real transcript open the drawer.

If the live take is unreliable, keep the preset take. The demo is stronger when it is repeatable.
