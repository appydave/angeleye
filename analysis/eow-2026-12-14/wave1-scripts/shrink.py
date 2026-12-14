import json,sys,datetime,statistics,collections
sys.path.insert(0,'.'); import price
ev=json.load(open('ev2.json'))
B={}
for e in ev:
    if e['kind']=='boundary': B[(e['ts'],e['pre'])]=e
def P(t): return datetime.datetime.fromisoformat(t.replace('Z','+00:00'))
cache={}
rows=[]
for e in B.values():
    sid=e['sid']
    if sid not in cache: cache[sid]=price.calls(sid)
    cl=cache[sid]; t0=P(e['ts'])
    first=[c for c in cl if P(c[0])>t0]
    if not first: continue
    f1=first[0][2]
    later=[c for c in first if (P(c[0])-t0).total_seconds()>=15*60]
    l15=later[0][2] if later else None
    rows.append((e['seat'],e['trigger'],e['pre'],e['post'],f1,l15))
man=[r for r in rows if r[1]=='manual']
print(len(rows),len(man))
print('manual: median pre',statistics.median(r[2] for r in man),'median post(reported)',statistics.median(r[3] for r in man),'median first call after',statistics.median(r[4] for r in man),'median at +15min',statistics.median(r[5] for r in man if r[5]))
au=[r for r in rows if r[1]=='auto']
print('auto: median pre',statistics.median(r[2] for r in au),'first call after',statistics.median(r[4] for r in au),'+15',statistics.median(r[5] for r in au if r[5]))
