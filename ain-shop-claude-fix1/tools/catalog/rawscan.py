#!/usr/bin/env python3
# Stream-scan CJ shoppingProductCatalog raw responses (one product per line).
# Usage: rawscan.py out.json file1 file2 ...
import json, sys, os, collections
def _walk(o):
    if isinstance(o, dict):
        if 'title' in o and ('link' in o or 'advertiserName' in o): yield o; return
        for v in o.values(): yield from _walk(v)
    elif isinstance(o, list):
        for v in o: yield from _walk(v)
def iter_products(path):
    if os.path.getsize(path) < 60_000_000:
        try:
            yield from _walk(json.load(open(path, encoding='utf-8', errors='replace'))); return
        except Exception: pass
    with open(path, 'r', encoding='utf-8', errors='replace') as f:
        for line in f:
            s = line.strip()
            if not s or s[0] not in '{"': continue
            if s.startswith('"shoppingProductCatalog"') or s.startswith('"shoppingProducts"'):
                i = s.find('[{')
                if i < 0: continue
                s = s[i+1:]
            if not s.startswith('{'): continue
            s = s.rstrip()
            while s and s[-1] in ',]': s = s[:-1].rstrip()
            try: yield json.loads(s)
            except Exception:
                # sometimes "...}]}" endings
                try: yield json.loads(s[:s.rfind('}')+1])
                except Exception: pass
if __name__ == '__main__':
    out = {}
    for p in sys.argv[2:]:
        if os.path.getsize(p) > 900_000_000: out[p] = {'skipped': 'too big (excluded feed)'}; continue
        n=0; adv=collections.Counter(); cur=collections.Counter(); filled=collections.Counter(); keys=collections.Counter()
        for o in iter_products(p):
            n+=1; adv[o.get('advertiserName')]+=1
            pr=(o.get('salePrice') or o.get('price') or {}); cur[pr.get('currency') if isinstance(pr,dict) else None]+=1
            for k,v in o.items():
                keys[k]+=1
                if v not in (None,'',[],{}): filled[k]+=1
        out[p]={'n':n,'adv':adv.most_common(5),'cur':cur.most_common(4),'filled':dict(filled),'keys':sorted(keys)}
        print(os.path.basename(p)[-40:], n, adv.most_common(2), cur.most_common(2), flush=True)
    json.dump(out, open(sys.argv[1],'w'), indent=1)
