# Global rules from bulb case — Dec 31, 2026 (advise only, nothing changed)

Claude Code Opus, read-only. Source: claude-bulb-one-result-check-2026-12-31.md
("volt" brand must-match dropped 50W/120V listings, one result).
All free except #4 (web widening). Warm/cool cause unproven; rule 7 covers it.

1. **Units are specs, not brand words** — volt/watt/amp/mAh/lumen/kelvin/inch/GB/oz/lb/ml/psi/Hz never must-match; "50 watt"="50W"="50-Watt"; rank only, never drop. Ex: "2 terabyte drive" finds "2TB HDD"; "65 inch TV" finds 65". Free, low risk (brand named "Volt" not forced; #2 catches stressed brand). Test typed "2 terabyte drive", "bulb 60 watt" many results; phone "sixty watt bulb" shows 60W.
2. **Only real names must-match** — known brand, model code (RTX 4070, A54), or user stresses ("only Makita"). Unknown words rank only. Ex: "Makita drill" only Makita; "sturdy drill" many. Free, medium risk (rare brand ignored; pair #8). Test both typed+phone.
3. **One word never kills results (relax order)** — under 3 results, loosen in order: unknown words → units rank-only → colour/style rank-only → nearby size → brand last (only if not stressed). Say "None said exactly X, here are the closest." Ex: red Nike 11 wide: drop wide, then red, keep Nike. Free, low-med risk (notice required). Test typed "blue Sony headphones zorbly" returns Sony + notice; phone notice spoken.
4. **Result floor + widening uses loosened filter** — aim ≥5; catalog→cache→web results pass loosened (#3) filter, not strict one; cap one paid widening round/search. Ex: "USB-C cable 3 meter" web adds 3m/10ft, they survive. PAID (web calls), cost-creep risk without cap. Test typed niche query ≥5, one widening in log; phone check log web ran vs cache/cap.
5. **Read numbers sensibly** — fifty=50, one twenty=120; number+unit nonsense for item → likely unit, say it ("I took 50 volt as 50 watt"); nearby values ranked lower. Ex: "5000 watt power bank"→5000mAh; "laptop 16 gig"→16GB, 32GB lower. Free, medium risk (say guess aloud; small general range table). Test typed power bank + notice; phone "fifty volt bulb" shows 50W + correction spoken.
6. **One shared synonyms/abbreviations list** — inch/in/", pack/pk, XL/extra large, fridge/refrigerator, tee/t-shirt equal for matching. Ex: "extra large tee three pack" finds "XL T-Shirt 3-Pk". Free, low risk (bad pair removable). Test typed+phone.
7. **Ask before results, not after** — max one question, only if answer splits results (warm/cool, plug, iPhone/Android); before results or use to sort; never after short list, never tip→question. Ex: "phone charger" ask iPhone/Android first; "AA batteries" ask nothing. Free, risk annoyance (one-question limit). Test typed charger asks once up front; phone bulbs warm/cool before results, AA none.
8. **Learn from every thin search** — log <3-result searches with which filter dropped what/why; weekly review sorts words unit/synonym/brand/noise; person approves each change, nothing auto; each failure becomes saved test query. Ex: volt = test #1; missed brand Ryobi added. Free (logs), low risk (review time). Test typed bad query in log with reason; phone same, log matches.

Suggested approval order: 1→2→3 together fix bulb + whole class; then 7,5,6,8; 4 last (only paid).
Nothing fixed/built/deployed/spent. Awaiting Nati one-by-one approval.
