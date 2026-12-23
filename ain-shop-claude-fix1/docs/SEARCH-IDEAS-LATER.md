# Search ideas for later (copied Dec 23, 2026; PLAN ONLY, not built)

Source: Muse's missing-vs-big-apps-2026-12-23.md. Nati said Dec 23 to add these to the claude-fix1 branch docs. Feature pause: none of these are built in the catalog-labels job. Each one needs the core 300-request test list to pass first, and Nati's yes before it goes live.

# AIN Shop missing vs Amazon/Shopify/big apps — Dec 23, 2026
Nati: add this to a list. Core/catalog first, features after.

- Voice choices men/women/accents
- Recorded voice lines (clips, spending yes needed)
- Real reviews/ratings
- Closed-phone push alerts (Apple key / Android FCM)
- Meaning search (paid, quote/yes)
- Learning from picks/skips + zero-results (privacy yes)
- Delivery promise/times verbatim
- Easy returns info per store
- Personal history on phone
- Ranking from clicks, A/B testing/analytics
- Live price/stock refresh, sold-out handling
- Bigger clean catalog + labels (cataloging started Dec 23, test DB copies)

- Sponsored/paid placement: company pays extra, relevant items first, spoken "sponsored" disclosure. Nati asked Dec 23.

## Creative search ideas to research (Dec 23, do not build now)
Muse ideas: match by use/purpose ("something for a headache"), occasion ("gift for my wife", "for Shabbos"), sound-alike brands, photo/barcode ask, past buys/reorder, one smart clarifying question. Claude creative list requested Dec 23.

## Claude creative search list (Dec 23, 2026, advice only, do not build now)
Goes beyond labels, synonyms, department, ranking, typo fixes, dropping junk, and meaning search. Best first. "When to add" assumes core/catalog passes the test list first. Nothing here goes live without Nati's yes.

1. **Use every way the phone heard you.** The phone's speech engine (iPhone and Android) gives back several guesses, not just one. Search the top 3 guesses and keep the one that matches real products or brands.
   - Example: "Sketchers sneakers" is heard as "sketch your sneakers", but guess 2 is "Skechers sneakers", and that matches.
   - Free, on the phone. Risk: low; it only adds candidates. Speak back the name that matched so the shopper knows what was picked.
   - When: first, right after the test list. Biggest win for voice, with nothing new to learn.

2. **One smart either/or question.** When the top results split into different kinds of item, ask one short question that divides them, then search again.
   - Example: "pads" gives "For a bed, for a car seat, or women's care?" Answer "bed" gives mattress pads.
   - Free (uses the labels). Risk: asking too often is tiring. Ask at most once per search, and only when no single kind clearly wins. Saying "any" skips it.
   - When: as soon as the main-type label exists.

3. **Reorder and "my usual."** Match against the shopper's own past buys, kept on the phone, before the whole catalog. Also remember sizes ("my size").
   - Example: "the same shampoo again" gives the exact bottle from last month. "Sneakers in my size" gives size 9 wide.
   - Free. Risk: privacy, and items that are now sold out. Keep it on the phone, ask first, and say "that one's sold out, here's the closest".
   - When: right after checkout and order history are solid.

4. **Scan the empty package.** Use the camera to read the barcode on the box or bottle. Beeps get faster as the barcode gets centred. Match the barcode number in the feed. If there's no barcode, read the label words on the phone and search those.
   - Example: holds up an empty toothpaste tube, hears "Found: Colgate Total 4.8 ounce, 5 dollars 99".
   - Free on the phone (iPhone and Android both have built-in scanners). Needs the barcode kept when the feeds are re-pulled. Risk: aiming is hard without sight, so beeps and a "hold still" voice are a must. Never buy straight from a scan; always confirm.
   - When: after the feed re-pull keeps barcodes. This is a big standout feature for blind shoppers.

5. **Touch and ease words.** Blind shoppers often describe how a thing feels or how easy it is to use, not how it looks. Map those words to what product descriptions say.
   - Example: "soft pants with no buttons, not scratchy" gives pull-on elastic-waist cotton pants, tagless. "A watch I can tell time by touch" gives a tactile or talking watch.
   - Free (rules on description and labels), small one-time AI cost if done in bulk. Risk: descriptions may not say it. Then say "the listing doesn't say", never guess.
   - When: with the label pass. Add a "works without sight" label (talking, tactile, braille, large buttons).

6. **"Same but…" changes from the current item.** Keep the item just heard and change one thing.
   - Example: "same but cheaper", "that in black", "a bigger one", "not the kids' one" gives the same kind of item, with one label changed.
   - Free. Risk: losing track of which item "that" means. Say the base item: "Like the Nike runner, but black:".
   - When: after labels for colour, size and price band.

7. **What it's for.** Map needs to kinds of products ("for a headache", "keep my coffee hot", "my feet hurt").
   - Example: "something to keep my coffee hot all morning" gives insulated travel mugs and thermoses.
   - Free with a hand-written need list, or a small one-time AI cost to write it. Risk: health and medical needs. Name the product type only ("pain relief tablets"), never advice. Medicine waits for Nati's yes.
   - When: after the main-type label. Start with about 50 common needs from the test list.

8. **Occasion and gift.** Map occasions to kinds of products and price, and ask who it's for.
   - Example: "a gift for my wife under 50 dollars" gives one question, "Jewellery, perfume, or something cosy?" "For Shabbos" gives candles, challah covers, kiddush cups, if the catalog has them.
   - Free (rules), or paid if a model picks. Risk: vague requests give a long list. Read 3 at most, then offer more.
   - When: after #2 and #7, since it uses both.

9. **A family member sends the item.** A sighted helper shares a store link (or AIN Shop link) from their phone, and it lands in the shopper's list as the exact item.
   - Example: daughter shares a link, the shopper says "what did Sarah send?" and gets the exact coat in the right size.
   - Free. Risk: links for stores not in our feeds. Say so plainly and offer the closest match.
   - When: later, with lists and sharing.

10. **Spell it out.** For brands the phone can't hear, let the shopper spell letter by letter ("S K E C H"), and stop as soon as one brand fits.
    - Free. Risk: low. This is the fallback when #1 fails.
    - When: early, with #1.

11. **"Goes with" and fits.** Batteries for this, a case for my phone, refills for my razor. Match by model number in titles.
    - Example: "refills for the razor I bought" gives blade cartridges that fit that model.
    - Free (rules) but data is messy. Risk: saying "fits" when it doesn't. Only say "fits" if the model number matches; otherwise "may fit, check the listing".
    - When: later, after reorder.

12. **AI photo look-up.** Take a photo of any thing (a friend's bag, a lamp) and an image model describes it into a search.
    - Paid (per photo). Risk: wrong guesses, and blind users can't check the photo. Speak what the AI thinks it sees and ask "search for that?"
    - When: last, after #4 proves people use the camera.

13. **Time-of-year hints.** Nudge results by season and holidays (December: Chanukah, winter coats).
    - Free. Risk: pushing things nobody asked for. Use it only to break ties, never to add items.
    - When: last, after the test list shows it helps.

Top 3 to do first: #1 (use every guess), #2 (one either/or question), #4 (scan the empty package). All three are free and made for voice-only shopping.
