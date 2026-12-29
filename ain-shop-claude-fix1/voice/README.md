# /voice/ — recorded fixed lines (Dec 21, 2026)

Nati approved recorded fixed lines on Dec 21, 2026: every FIXED whole
sentence the app says is recorded once, by one voice, the same for
everyone; anything with a new part (a product, a price, a count, a name,
the person's own words) stays the phone's voice. **Nothing has been
recorded or bought.** Generating or buying recordings is Nati's spending
decision. This folder is empty until then. (This README is not
published with the site — see `.assetsignore`.)

The catalog of sentences is `voicelines.js` (`CATALOG`).

## Files

```
voice/<set>/<id>-<take>.m4a       e.g. voice/en-GB/still_checking-2.m4a, voice/he/camera-1.m4a
voice/manifest.json               written by the tool below — never by hand
```

- `<set>` (test 140 round 2): `en-US` (American), `en-GB` (British),
  `en-AU` (Australian), `he` (Hebrew). Any other folder is reported as
  stray and left out. (Round-1 folders `en` / `he` with a round-1
  manifest `{en, he}` are still read as en-US / he.)
- `<id>`: the catalog id, exactly (`a-z 0-9 _`).
- `<take>`: 1, 2, 3 … Lines heard many times have 2–3 takes of the SAME
  sentence (the app rotates them so it does not sound like a loop):
  3 takes for the searching / still-checking family
  (`still_checking`, `almost_there`, Hebrew `searching`), 2 for other
  frequent ones (`nudge`, `what_else`), 1 for everything else.
- A line plays only if takes 1..n are all present. If take 2 is missing,
  only take 1 is used (the tool reports the gap).

## Recording spec

| | |
|---|---|
| format | AAC in `.m4a`, **mono**, **48 kHz**, ~64 kbit/s |
| loudness | **about −16 LUFS** integrated, peaks ≤ −1 dBTP (close to the phone voice's level, so echo cancelling behaves the same) |
| silence | ~300 ms before and after; no breaths/clicks at the edges |
| words | **exactly** the sentence in the script — not one word different. The page sends the same text for its echo guard; a different word in the recording would also be a lie on screen. |
| one voice | the same speaker for every English line; a native Hebrew speaker for Hebrew |
| room | quiet, soft furnishings, ~15 cm from the mic (iPhone Voice Memos is fine) |

Print the script (file name + sentence, one row per take):

```
node tools/make-voice-manifest.mjs --script        # en, then he
node tools/make-voice-manifest.mjs --script he     # one language
node tools/make-voice-manifest.mjs --stats         # counts, minutes, size
```

Changing a sentence in code means re-recording that line: the tests
(`tests/test-recorded-lines.mjs`) check that every catalog sentence is
word for word in the code that says it, so a changed line fails the test
until the catalog (and then the recording) is updated.

## Making the manifest

```
node tools/make-voice-manifest.mjs           # scan voice/, write voice/manifest.json
node tools/make-voice-manifest.mjs --check   # report only (unknown ids, gaps, empty files)
```

Shape: `{ "base": "/voice/", "voice": "marin", "sets": { "en-US": { "still_checking": 3, ... }, "en-GB": {...}, "en-AU": {...}, "he": {...} } }`.
Files whose id is not in the catalog (or a language the line has no
text in) are reported and left out, so a stale recording never plays.

## Storage decision

Cloudflare: the files live in this folder and are served with the site
from the same static assets (`/voice/...`) — no new service, **$0**. The
iPhone app keeps a disk cache of the clips (see
`docs/NATIVE-PLAYCLIP-PATCH.md`), so each clip downloads once per phone
and later plays offline. The manifest is fetched once per page load and
only when the app says it can play clips.

Estimated size (all takes, ~14 spoken characters a second + 0.6 s
padding, AAC mono 64 kbit/s ≈ 8 KB a second): run `--stats` for the
current numbers. At the Dec 21 catalog (hand count, ±10%): English
62 lines / 68 clips / ~3,240 characters ≈ 4.5 minutes ≈ 2.2 MB;
Hebrew 11 lines / 14 clips / ~450 characters ≈ 0.7 minute ≈ 0.3 MB.
Each clip is ~10–75 KB — far under Cloudflare's 25 MB per-file limit.

Not inside the iPhone app bundle: a fix to a line would then need an App
Store build; on the site it is a deploy.

## Which set plays (test 140 round 2)

The set follows HIS saved voice choice (`voicechoice.js`, "British man,
slower" etc.; Android `VoiceChoice.kt`, same key `ain.voiceChoice`):
- Hebrew language → `he` (only Hebrew sentences; an English sentence in
  Hebrew mode is first swapped for its catalog Hebrew, `VL.localize`).
- English + no accent / American → `en-US`; British → `en-GB`;
  Australian → `en-AU`.
- Every set is the same voice, **marin (a woman)**. If he chose a man's
  or in-between voice, or an accent with no set (Irish, Indian, Canadian,
  South African …), **no clip plays**: the phone voice speaks in his
  chosen language / accent.
- A line missing from HIS set is the phone voice. Never another set,
  never another language (no American clip for a British choice, no
  English clip in Hebrew).

Accent honesty: the accent of `en-GB` / `en-AU` / `he` comes ONLY from the
TTS instructions (`voicegen.js` `SET_INSTRUCTIONS`) on the same voice. It
is an approximation until someone listens; nobody has verified it by ear.

## Fallback (unchanged behaviour)

The phone voice speaks the line, exactly as today, whenever ANY of these
is true:
- the app build does not set `window.AIN_NATIVE_CAPS.clips` (every build
  until the `playClip` wrapper patch ships; also every browser),
- the `recorded_lines` feature gate is off,
- `voice/manifest.json` is missing or has no recording for that line,
- the line is not a whole catalog sentence (anything with a new part),
- the clip fails to download / decode / play on the phone (the wrapper
  speaks the same text instead, under the same line id).

## Languages plan

1. **English first** — all catalog lines.
2. **Hebrew second** — only lines that already have a Hebrew translation
   in the code (none are invented here); the rest of Hebrew stays the
   phone voice until a translation exists and is checked.
3. **The other 52 languages stay the phone voice** until someone records
   them. `voicelines.js` only looks up `en` and `he`; a new language
   needs its sentences added to the catalog first (from the existing
   i18n text, word for word), then recordings.

## Test 140: generating the clips (owner-only, test build only)

- Route `POST /api/test/voice-line` (`voicegen.js`) answers ONLY when the
  test version has `TTS_LINES_TEST=1` **and** `TEST_LIMITS=1`, and the
  `x-setup-token` header matches the owner setup hash. Anything else = 404 / 403.
- Body `{set, id, take}` (round 2; round-1 `{lang: en|he}` = en-US / he); the text is read from the `voicelines.js`
  catalog, so nothing outside the catalog can be spoken (unknown = 400).
  At most 300 clips per worker instance (then 429). The OpenAI key stays in
  D1 (`openai_key`); the route never returns or logs it, and never echoes
  the upstream body.
- Model `gpt-4o-mini-tts`, voice `marin`, all four sets. Round 2 plan:
  **269 takes (en-US 68, en-GB 68, en-AU 68, he 65), 11,891 characters,
  estimate ~23 cents, worst case x1.5 ~35 cents.** Hard cap **100 cents**
  in `tools/gen-voice-clips.mjs` (`MAX_CAP_CENTS`; `--cap-cents` can only
  lower it); it stops before a clip that could pass the cap. Pricing
  assumption: $0.60 / 1M text tokens (instructions included) + $12 / 1M
  audio tokens ≈ 1.5 cents per audio minute.
- 6 Hebrew lines are deferred (they quote an English-only command):
  wake_unclear, helper_none, helper_nothing, helper_unclear, wake_on,
  wake_on_failed. The 46 new Hebrew translations (`heNew: 1`) need Nati's
  check before anyone hears them as final.
- One set only: `--set=en-GB` (or `--set=he`).
- Run (coordinator, after the TEST deploy only):
  `AIN_SETUP_TOKEN=... node tools/gen-voice-clips.mjs --base=https://test-<alias>...`
  (`--dry-run` first: prints the plan and `DRY_RUN_OK`, spends nothing).
  It refuses any host that does not start with `test-`, normalises with
  ffmpeg (mono 48 kHz AAC 64k, -16 LUFS), writes `voice/<set>/<id>-<take>.m4a`,
  `voice/manifest.json` and `voice/generation-log.json` (not public).
- **Removal:** after the clips are in, deploy the next test version with
  `upload-test140.py --no-voice-gen` (no `TTS_LINES_TEST` binding → route
  404), and delete `voicegen.js` + its route in the next build. Never on live.

## Test 141 (Dec 28, 2026): generator deleted

The generator route (`POST /api/test/voice-line`) and its module were deleted
in test 141, as planned above. The 269 clips and `voice/manifest.json` are
unchanged and are still served as static files (`upload-test141.py` always
ships `voice/`). Making new clips would need the route back AND Nati's yes on
the spend — `tools/gen-voice-clips.mjs` is kept only for its plan / cost
estimate (`--dry-run`); a real run would get a 404.

