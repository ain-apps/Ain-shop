#!/usr/bin/env python3
# Re-chunk split-D1 part files so no single INSERT statement exceeds the D1
# import limit. Root cause of the Dec 10 games/part-001.sql failure:
#   "statement too long: SQLITE_TOOBIG"
# Each part file holds 10 INSERTs of 500 rows (~170-460 KB per statement);
# D1's import rejects those. This rewrites each file with INSERTs of at most
# ROWS_PER_STMT rows (<= ~70 KB per statement), preserving row order and
# counts. Line-based: every value tuple is exactly one line in these files.
import os, sys

BASE = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/hidden_files/split-d1'
ROWS_PER_STMT = 100

def rechunk(path):
    with open(path, 'r', encoding='utf-8') as f:
        lines = f.read().split('\n')
    out = []
    header = None   # the INSERT ... VALUES line
    buf = []        # pending tuple lines
    total_rows = 0
    def flush():
        nonlocal buf
        if not buf:
            return
        for i in range(0, len(buf), ROWS_PER_STMT):
            chunk = buf[i:i + ROWS_PER_STMT]
            out.append(header)
            for j, row in enumerate(chunk):
                last = (j == len(chunk) - 1)
                # strip trailing comma/semicolon, re-terminate
                r = row.rstrip()
                if r.endswith(','):
                    r = r[:-1]
                if r.endswith(';'):
                    r = r[:-1]
                out.append(r + (';' if last else ','))
            out.append('')
        buf = []
    for line in lines:
        if line.startswith('INSERT INTO'):
            flush()
            header = line
            continue
        if line.startswith("('"):
            total_rows += 1
            buf.append(line)
            continue
        if line.strip() == '':
            continue
        # any other line (CREATE TABLE etc.): flush pending, keep as-is
        flush()
        out.append(line)
    flush()
    new_text = '\n'.join(out)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(new_text)
    return total_rows

def main():
    dbs = sys.argv[1:] or ['shoes', 'beauty', 'games', 'home', 'luxury']
    for db in dbs:
        d = os.path.join(BASE, db)
        files = sorted(f for f in os.listdir(d) if f.startswith('part-') and f.endswith('.sql'))
        grand = 0
        for fn in files:
            p = os.path.join(d, fn)
            before = sum(1 for line in open(p, encoding='utf-8') if line.startswith("('"))
            n = rechunk(p)
            after = sum(1 for line in open(p, encoding='utf-8') if line.startswith("('"))
            assert before == after == n, f'{p}: row mismatch {before} vs {after} vs {n}'
            grand += n
            print(f'{db}/{fn}: {n} rows kept, statements now capped at {ROWS_PER_STMT} rows')
        print(f'{db}: TOTAL {grand} rows')
    print('DONE')

if __name__ == '__main__':
    main()
