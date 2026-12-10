import sqlite3,sys
c=sqlite3.connect('file:/home/frp/fr-p/data/state.sqlite?mode=ro',uri=True)
u,ch,n=c.execute('select sum(usd_micro),sum(chf_micro),count(*) from cost_ledger').fetchone()
print(f"total USD {u/1e6:.4f} CHF {ch/1e6:.4f} rows {n}")
if len(sys.argv)>1:
  for r in c.execute("select l.occurred_at,t.title,l.specialist,l.model,l.usd_micro,l.cache_read_tokens,l.cache_write_tokens,l.tokens_in,l.tokens_out from cost_ledger l left join task t on t.id=l.task_id order by l.occurred_at desc limit ?",(int(sys.argv[1]),)):
    print(r[0], (r[1] or '-')[:30], r[2], (r[3] or '')[-12:], f"{r[4]/1e6:.4f}", 'cr',r[5],'cw',r[6],'in',r[7],'out',r[8])
