# AIN Shop test 145: 10-minute phone test

Run this on the **test** site only: https://test-ain-shop.natimedwed.workers.dev
(Live stays on the old version. Don't use live for this test.)

Use any of these:
- **iPhone**: the TestFlight wrapper pointed at the test site, or Safari on the test site.
- **Android**: the APK `ain-shop-test145-2026-12-30-debug.apk` (versionCode 1145).
- **Website**: Chrome on a laptop, at the test site.

Write down every trace code you hear. Each one points to a saved record of what happened.

## 0. Check the build (30 s)
- Open the menu. It must say **"AIN Shop test 145"**. If it says 144 or older, stop: you're on a cached copy. Reload, or reinstall the APK.

## 1. "That was wrong" saves a trace (2 min)
1. Say: "milk". Wait for her answer.
2. Say: **"that was wrong"**.
   - Expected: no new search. She says: "Saved. Trace code K, 7, M, 3, P." (your code will be different).
   - Write the code down.
3. Try once in a live call (the talk button), and once in Hebrew ("זה לא נכון"). Hebrew answer: "נשמר. קוד המעקב: ...".
4. To look a trace up, open this on the test site, using your code without commas:
   `https://test-ain-shop.natimedwed.workers.dev/api/test/trace?id=K7M3P`
   It shows what you said, the query, the top results, and the last log lines.

## 2. Barge-in / interrupt (2 min)
1. Ask "paper towels". While she reads the results, say **"stop"**. She must go quiet within about 1 s.
2. Ask again. While she talks, say **"actually, toilet paper"**. She must stop and search for toilet paper.
3. While she talks, cough or say "hmm". She must **not** stop, and must **not** start a new search.

## 3. Silence never searches (1.5 min)
1. Start a call and say nothing for 15 s. Expected: no search, and at most a gentle prompt.
2. Play TV or a fan nearby and stay silent. Expected: no search.
3. Say just "um" or "the". Expected: no search.

## 4. "Yes" / "right" is not a search (1 min)
1. When she asks a yes/no question (for example "Want the cheaper one?"), say **"yes"**, then **"right"** on the next one. She must treat these as answers, not search for "yes" or "right".
2. When she asks nothing, say "yeah". She must not search for "yeah".

## 5. Wrong kind is never called right (2 min)
1. Say: "a stapler". The first item must be a stapler. If the store has none, she must say honestly that it's the **closest** match, and keep looking in more sources.
2. Say: "a novel by Toni Morrison" and "printer paper". Books and office items should be at least as good as in test 144.
3. If any answer offers the wrong kind of thing as if it were right, say **"that was wrong"** and write down the code.

## 6. Milk and eggs (1 min)
1. Set ZIP **48237**. Say "milk", then "eggs". Expected: real prices from a store near 48237. Kroger rows may show up.
2. Nothing gets bought or charged. Searches only.

## What to send back
- The menu build line you saw.
- The trace codes, each with one line on what was wrong.
- Pass or fail for sections 1–6, per device (iPhone / Android / website).

eBay is built but **off** in test 145, so no eBay rows should appear.
Nothing is called fixed or sent live until this phone test passes.
