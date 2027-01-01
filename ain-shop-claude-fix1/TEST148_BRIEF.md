Build AIN Shop test 148 (next after 147), TEST only, live untouched, $0 except rule4 paid widening cap 1/search, stop/report if >$1 total spend. Harness must stay 496/509 same 13. Preserve Kroger secrets (never read values) + TEST_LIMITS=1 on test alias, preflight checks like test147 (see ../../hidden_files/claude-test147-2026-12-30.md and cloudflare-deploy/upload-test147.py pattern). Parity web/Android/iOS markers 148. Do not break existing stuff.

Nati approved ALL 8 global rules in ../../hidden_files/claude-global-rules-bulb-2026-12-31.md:
1 Units specs not brands, never must-match, equivalence 50 watt=50W, rank only.
2 Only known brand/model/stressed brand must-match; unknown rank only.
3 One word never kills: <3 relax unknown→units→colour/style→nearby size→brand last (not if stressed), spoken notice "None said exactly X, here are closest."
4 Result floor ≥5, widening uses loosened filter, cap 1 paid widening/search.
5 Numbers sensible fifty=50, nonsense unit→likely unit spoken, nearby lower.
6 Shared synonyms/abbrev inch/in, XL/extra large, fridge/refrigerator, pack/pk, tee/t-shirt.
7 Ask before results max1 only if splits, never after/tip→question.
8 Log thin <3 searches + filter drops, weekly review human approves, failure=saved test. (Logging only, no auto change.)

Add tests/test-rules-148.mjs covering each rule incl bulb "50 volt white bulbs" many, "2 terabyte drive", "sturdy drill", "blue Sony headphones zorbly", "5000 watt power bank", "extra large tee three pack", charger question timing, thin log. Run run-all + harness. Deploy TEST alias only, verify menu test 148, live v36 untouched, bindings names/types. Typed check bulb query priced count.

Then typed complicated-item test: 2 COMPLICATED items from EACH category in app taxonomy (not simple; units/specs/synonyms/brands/sizes/ambiguous). Use test site API, cap spend, stop >$1. Save results JSON+md in ../../hidden_files/test148-complicated-2027-01-01.md with per item query, top result, right/wrong, priced, count; tally by category.

Write report ../../hidden_files/claude-test148-2027-01-01.md: menu, CF version, bindings, harness, run-all, spend, changed paths list test148-push-paths.txt for GitHub push (do not push yourself if no connector; list paths). Android APK try; if blocked say why.
