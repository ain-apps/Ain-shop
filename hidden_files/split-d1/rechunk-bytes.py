#!/usr/bin/env python3
# Byte-capped rechunk for split-D1 part files (Dec 10, 2026).
# Why: the row-capped rechunk (100 rows/INSERT) fixed games/shoes, whose
# statements run ~35-52 KB. Luxury rows carry fat offers JSON, so even a
# 100-row INSERT runs 178-382 KB -- inside the range D1 already rejected
# with "statement too long: SQLITE_TOOBIG" (original failures were
# ~170-460 KB). Beauty/home peak at ~92-99 KB: untested, above the
# proven-good ~52 KB. So split every INSERT so no statement exceeds
# MAX_BYTES (60,000), preserving row order and counts.
# Tuples are single lines starting with "('" in these files (verified).
import os, sys

BASE = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/hidden_files/split-d1'
MAX_BYTES = 60000

def rechunk(path):
    with open(path, 'r', encoding='utf-8') as f:
        lines = f.read().split('\n')
    out = []
    header = None
    buf = []        # pending tuple lines (raw, terminator stripped)
    buf_bytes = 0   # bytes of header + tuples + separators when flushed as one stmt
    total_rows = 0

    def emit(chunk):
        # chunk: list of stripped tuple lines -> one INSERT statement
        out.append(header)
        for j, row in enumerate(chunk):
            last = (j == len(chunk) - 1)
            out.append(row + (';' if last else ','))
        out.append('')

    def flush():
        nonlocal buf, buf_bytes
        if not buf:
            return
        cur = []
        # statement bytes = header + '\n' + sum(len(row) + 2 per row)
        # (',' or ';' plus the newline after each row line)
        cur_bytes = len(header.encode('utf-8')) + 1
        for row in buf:
            rb = len(row.encode('utf-8')) + 2
            if cur and cur_bytes + rb > MAX_BYTES:
                emit(cur)
                cur = []
                cur_bytes = len(header.encode('utf-8')) + 1
            cur.append(row)
            cur_bytes += rb
        if cur:
            emit(cur)
        buf = []
        buf_bytes = 0

    for line in lines:
        if line.startswith('INSERT INTO'):
            flush()
            header = line
            continue
        if line.startswith("('"):
            total_rows += 1
            r = line.rstrip()
            if r.endswith(','):
                r = r[:-1]
            if r.endswith(';'):
                r = r[:-1]
            buf.append(r)
            continue
        if line.strip() == '':
            continue
        flush()
        out.append(line)
    flush()
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))
    return total_rows

def max_stmt_bytes(path):
    txt = open(path, encoding='utf-8', errors='ignore').read()
    stmts = [s for s in txt.split(';\n') if 'INSERT INTO' in s]
    return max((len(s.encode('utf-8')) for s in stmts), default=0)

def main():
    dbs = sys.argv[1:]
    if not dbs:
        print('usage: rechunk-bytes.py beauty home luxury [shoes ...]')
        return 2
    for db in dbs:
        d = os.path.join(BASE, db)
        files = sorted(f for f in os.listdir(d) if f.startswith('part-') and f.endswith('.sql'))
        grand = 0
        for fn in files:
            p = os.path.join(d, fn)
            before = sum(1 for line in open(p, encoding='utf-8') if line.startswith("('"))
            before_max = max_stmt_bytes(p)
            n = rechunk(p)
            after = sum(1 for line in open(p, encoding='utf-8') if line.startswith("('"))
            after_max = max_stmt_bytes(p)
            assert before == after == n, f'{p}: row mismatch {before} vs {after} vs {n}'
            assert after_max <= MAX_BYTES, f'{p}: stmt still {after_max} bytes'
            grand += n
            print(f'{db}/{fn}: {n} rows kept, max stmt {before_max} -> {after_max} bytes')
        print(f'{db}: TOTAL {grand} rows')
    print('DONE')

if __name__ == '__main__':
    sys.exit(main())
