import json,os,collections,datetime,sys
sys.path.insert(0,'.'); import price
S='/private/tmp/claude-501/s/940608327270/scratchpad/'
files=[l.strip() for l in open(S+'files.txt')]
sm=json.load(open('/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/seats.json'))
start='2026-12-07T17:00:00'
def P(t): return datetime.datetime.fromisoformat(t.replace('Z','+00:00'))
tot=collections.Counter(); seat=collections.defaultdict(collections.Counter); gaps=[]
ex=[]
for f in files:
    sid=os.path.basename(f)[:-6]; s=sm.get(sid,'?').split('@')[0]
    seen={}
    for l in open(os.path.expanduser('~/.claude/projects/'+f[2:]),errors='replace'):
        try:d=json.loads(l)
        except: continue
        if d.get('type')!='assistant' or d.get('isSidechain') or not d.get('timestamp'): continue
        m=d.get('message') or {}; u=m.get('usage'); mid=m.get('id')
        if not u or not mid: continue
        seen[mid]=(d['timestamp'],price.cost(u,m.get('model')),u.get('cache_creation_input_tokens',0),u.get('cache_read_input_tokens',0))
    cs=sorted(seen.values()); prev=None
    for t,c,w,r in cs:
        if t>=start and w>=50000:
            gap=(P(t)-P(prev)).total_seconds()/60 if prev else None
            tot['n']+=1; tot['cost']+=c; seat[s]['n']+=1; seat[s]['cost']+=c
            # cost attributable = write at 1h rate vs read rate
            tot['extra']+=w*(8.0-0.2)/1e6
            if gap is None: tot['first']+=1
            elif gap>60: tot['gap>60']+=1; tot['gap60_c']+=c; tot['gap60_w']+=w
            elif gap>5: tot['gap5-60']+=1
            else: tot['gap<5']+=1; ex.append((s,sid[:8],t,w,round(gap,1)))
        prev=t
print({k:round(v,1) for k,v in tot.items()})
for s,v in sorted(seat.items(),key=lambda x:-x[1]['cost'])[:10]: print(s,int(v['n']),round(v['cost'],1))
print(ex[:12])
