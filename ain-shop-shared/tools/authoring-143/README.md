# Test 143 authoring helpers (category rules)

How `lines/category-rules.json` and `ain-shop-claude-fix1/tests/categories-143.json` were written, so you can make them again:

    python3 tools/authoring-143/make-catjson.py lines/category-rules.json      # 57 categories + subs (subs143.py)
    python3 tools/authoring-143/make-cats.py ../ain-shop-claude-fix1/tests/categories-143.json   # 570 typed cases
    node tools/make-category-rules.mjs                                         # -> categoryrules.js, CategoryRules.kt, parity fixture

The JSON table is the source the generator reads; these scripts are only the way it was typed. Subcategories are
modelled on big-store aisle trees from general knowledge (no scraping, no network). Local only, no keys.
