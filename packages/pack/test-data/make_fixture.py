# Makes test-data/pages.parquet and meta.json: synthetic curves with the same column types as the real
# pages.parquet (no real data). Run from pipeline/: uv run python ../packages/pack/test-data/make_fixture.py ../packages/pack/test-data
import duckdb, json, math, sys
out = sys.argv[1]
M, N = 12, 3000
special = {0: ("Squid Game", ["Squid_Game_(TV)", "SG"]), 1: ("Squid", ["SQUID GAME"]), 2: ("O'Brien's \"Show\"", []), 3: ("Élodie", ["Elodie"]), 4: ("오징어 게임", [])}
rows = []
for slot in range(N):
    title, aliases = special.get(slot, (f"Page {slot:04d}", [f"page{slot}"]))
    start = slot % 5
    views = [None if m < start else int(1000 + 900 * math.sin(slot + m) + (N - slot)) for m in range(M)]
    if slot == 7: views = [0] * M
    bot = [m for m in range(M) if (slot * 7 + m) % 11 == 0]
    rows.append((slot, 5000 + slot, title, aliases, sum(v or 0 for v in views), 0.1 * (slot % 3), bot, views))
c = duckdb.connect()
c.sql('CREATE TABLE p (slot UINTEGER, page_id UINTEGER, title VARCHAR, aliases VARCHAR[], total UBIGINT, "offset" FLOAT, bot_months USMALLINT[], views UINTEGER[])')
c.executemany("INSERT INTO p VALUES (?, ?, ?, ?, ?, ?, ?, ?)", rows)
c.sql(f"COPY (SELECT * FROM p ORDER BY slot) TO '{out}/pages.parquet' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 2048)")
json.dump({"lastMonth": "2016-12", "nextSlot": N, "band": [-2.0, 1.6]}, open(f"{out}/meta.json", "w"))
print(c.sql(f"SELECT count(DISTINCT row_group_id) FROM parquet_metadata('{out}/pages.parquet')").fetchall())
