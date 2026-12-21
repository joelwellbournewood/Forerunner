# Reads the cost ledger of the throwaway profile fr-4smoke, read-only. Run as frp: python3 -I <this>.
import sqlite3, sys, os
DB = "/home/frp/fr-4smoke/data/state.sqlite"
assert "fr-p/" not in DB and DB.startswith("/home/frp/fr-4smoke/")
if not os.path.exists(DB):
    print("no state.sqlite"); sys.exit(0)
c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
u, ch, n = c.execute("select coalesce(sum(usd_micro),0), coalesce(sum(chf_micro),0), count(*) from cost_ledger").fetchone()
print(f"cost_ledger: rows {n}, total USD {u/1e6:.6f}, CHF {ch/1e6:.6f}")
