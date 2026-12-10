#!/usr/bin/env python3
# Cap oversized luxury rows: some merged Luxury Closet identities carry
# hundreds of mirror offers, making a single tuple line up to ~800 KB.
# Even a 1-row INSERT would then exceed D1's statement limit
# (SQLITE_TOOBIG). Fix: truncate the offers array of any tuple line longer
# than MAX_LINE bytes to the first offers that fit, keeping id/title/brand/
# category/keywords/price/currency intact. Row count unchanged.
import json, re, os, sys

BASE = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/hidden_files/split-d1'
MAX_LINE = 40000

def cap_line(line):
    if len(line.encode('utf-8')) <= MAX_LINE:
        return line, 0
    m = re.search(r"'(\[.*\])'", line)
    if not m:
        return line, -1
    raw = m.group(1).replace("''", "'")
    try:
        offers = json.loads(raw)
    except Exception:
        return line, -1
    if not isinstance(offers, list) or not offers:
        return line, -1
    # keep as many leading offers as fit
    kept = []
    for o in offers:
        trial = kept + [o]
        js = json.dumps(trial, ensure_ascii=False, separators=(',', ':'))
        new_line = line[:m.start(1)] + js.replace("'", "''") + line[m.end(1):]
        if len(new_line.encode('utf-8')) <= MAX_LINE:
            kept = trial
        else:
            break
    if not kept:
        return line, -1
    js = json.dumps(kept, ensure_ascii=False, separators=(',', ':'))
    new_line = line[:m.start(1)] + js.replace("'", "''") + line[m.end(1):]
    return new_line, len(offers) - len(kept)

def main():
    d = os.path.join(BASE, 'luxury')
    total_capped = 0
    total_dropped_offers = 0
    for fn in sorted(os.listdir(d)):
        if not (fn.startswith('part-') and fn.endswith('.sql')):
            continue
        p = os.path.join(d, fn)
        lines = open(p, encoding='utf-8').read().split('\n')
        changed = 0
        for i, line in enumerate(lines):
            if line.startswith("('") and len(line.encode('utf-8')) > MAX_LINE:
                new_line, dropped = cap_line(line)
                if dropped < 0:
                    print(f'WARN {fn} line {i}: could not cap, left as-is')
                    continue
                # sanity: offers still valid JSON
                m = re.search(r"'(\[.*\])'", new_line)
                json.loads(m.group(1).replace("''", "'"))
                lines[i] = new_line
                changed += 1
                total_dropped_offers += dropped
        if changed:
            open(p, 'w', encoding='utf-8').write('\n'.join(lines))
            print(f'luxury/{fn}: capped {changed} rows')
            total_capped += changed
    print(f'luxury: capped {total_capped} rows, dropped {total_dropped_offers} excess mirror offers')
    # verify no line exceeds the cap now (except non-tuple lines)
    worst = 0
    for fn in sorted(os.listdir(d)):
        if fn.startswith('part-'):
            for line in open(os.path.join(d, fn), encoding='utf-8'):
                worst = max(worst, len(line.encode('utf-8')))
    print(f'luxury: longest line now {worst} bytes')

if __name__ == '__main__':
    main()
