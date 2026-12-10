#!/usr/bin/env python3
# Ensure the split D1 databases' products tables have the price/currency
# columns (added to the schema Dec 10, 2026). The shoes DB was created with
# the older schema (no price/currency) by an early smoke test, so its first
# import failed with: "table products has no column named price: SQLITE_ERROR".
# Checks PRAGMA table_info and ALTERs only what is missing. Safe to re-run.
import importlib.util, json, sys

spec = importlib.util.spec_from_file_location(
    'loader', '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/hidden_files/split-d1/import-split-d1.py')
loader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(loader)

for db, (name, uuid) in loader.DBS.items():
    q = loader.cf_query(uuid, "SELECT name FROM pragma_table_info('products')")
    try:
        cols = [r['name'] for r in q['result'][0]['results']]
    except Exception:
        print(f'{db}: could not read schema: {json.dumps(q)[:300]}')
        continue
    print(f'{db}: columns now: {cols}')
    for col in ('price', 'currency'):
        if col not in cols:
            r = loader.cf_query(uuid, f"ALTER TABLE products ADD COLUMN {col} TEXT")
            ok = r.get('success')
            print(f'{db}: ADD COLUMN {col} -> success={ok} {json.dumps(r)[:200]}')
    q2 = loader.cf_query(uuid, "SELECT COUNT(*) AS n FROM products")
    try:
        print(f'{db}: rows now: {q2["result"][0]["results"][0]["n"]}')
    except Exception:
        print(f'{db}: count failed: {json.dumps(q2)[:200]}')
print('DONE')
