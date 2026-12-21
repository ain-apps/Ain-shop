# Recording the fixed lines — options for Nati (NOTHING bought, nothing signed up)

The catalog is built: `voicelines.js` (37 sentences in English, 9 of them also
in Hebrew; "Still checking more stores." x3 takes, "Almost there — still
checking." x2). Print the script for a voice actor with:

    node tests/test-phase3-core.mjs --script

That's 40 English recordings and 9 Hebrew ones, each 1-6 seconds,
≈ 3 minutes of finished audio in total.

## Important first: what recordings do and don't do

- **They do not lower the cost per search.** On the cheaper voice (the
  default), the phone's own voice already reads every line for free. On the
  live call, fixed lines are about 0.25¢ of a search at most. The money is in
  the web searches, not the voice (see the report).
- **What they do give:** one warm, consistent human voice for the app's own
  sentences, an instant start (no voice warm-up), and a more professional sound.
- **Risk: two voices.** Product names, prices and the person's name will still
  be in the phone's voice. A recorded human voice next to Apple's voice is two
  different voices in one conversation — the thing Nati disliked in build 116.
  The code never mixes them *inside* one sentence, but they will alternate
  between sentences. **Listen to a 5-line sample first** before recording all.
  Alternative with zero risk and zero cost: keep everything in one Apple voice
  (today's behaviour) and skip recordings.

## Options (prices are typical public rates from memory, NOT checked today)

| option | cost | quality | notes |
|---|---|---|---|
| A. A volunteer or Nati records on an iPhone (Voice Memos, quiet room with clothes around, 15 cm from the mic) | **$0** | good enough if the room is quiet | ~1-2 hours incl. retakes; Muse can trim/normalise with free tools |
| B. A professional voice actor (Voices.com, Voice123, Fiverr Pro) — short IVR/app-prompt job, ~49 lines, with app-usage rights | **roughly $100–$400 one-time** (unverified) | studio quality, consistent | ask for: AAC/WAV 48 kHz mono, −16 LUFS, 300 ms silence head/tail, a commercial app licence, Hebrew from a Hebrew speaker |
| C. AI voice service (ElevenLabs etc.) | roughly $5–$22 a month (unverified) | very good, but **not a human voice** | conflicts with "one human voice"; only if Nati changes that rule |

Hosting: files go in `/voice/<lang>/<id>-<take>.m4a` on the same free
Cloudflare site, or inside the iPhone app. **$0.**

Also needed before anyone hears a recording: a wrapper build with
`playClip` (docs/PHASE3-SIRI.md §2) → TestFlight → Nati's yes. Until then
`voicelines.js` returns "no clip" and every line stays the phone voice.

**Muse/Claude will not buy, sign up or record anything without Nati's yes.**
