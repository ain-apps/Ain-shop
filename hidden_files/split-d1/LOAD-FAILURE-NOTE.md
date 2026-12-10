# Split-D1 load failure — root cause (found Dec 10, 2026, retry run)

## Error (exact, from D1 import API init response)
`statement too long: SQLITE_TOOBIG`
Full init result: `{"result": {"success": false, "type": "import",
"at_bookmark": "00000005-00000000-0000513d-823c11dba3d4e6bb2106b6ae275c178e",
"status": "error", "messages": ["Starting import..."],
"error": "statement too long: SQLITE_TOOBIG"}, "success": true, ...}`

## Why
Each part file was built with 10 INSERT statements of 500 rows each
(~170-460 KB per single statement). D1's import rejects statements that
large. This is NOT an approval-card problem — the approval for the run was
granted; the import itself refused the SQL.

## Fix
`rechunk-statements.py` rewrites every part file so each INSERT holds at
most 100 rows (~35-70 KB per statement), preserving row order and counts
(asserted: rows before == rows after for every file).

## Status
- games part-001.sql failed twice with this error (Dec 9 night run, Dec 10 retry).
- No other database had been attempted yet when this was found.
