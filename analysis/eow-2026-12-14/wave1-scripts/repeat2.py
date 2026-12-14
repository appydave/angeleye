import json,os,re,collections,datetime
S='/private/tmp/claude-501/s/940608327270/scratchpad/'
files=[l.strip() for l in open(S+'files.txt')]
sm=json.load(open('/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/seats.json'))
start='2026-12-07T17:00:00'
QSPLIT=re.compile(r"(?<=[.!?\n])\s+")
def bk(ts): return (datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))+datetime.timedelta(hours=7)).strftime('%m-%d %H:%M')
allq=[]
for f in files:
    sid=os.path.basename(f)[:-6]; seat=sm.get(sid,'?')
    seen={}
    D=[]
    for l in open(os.path.expanduser('~/.claude/projects/'+f[2:]),errors='replace'):
        try:D.append(json.loads(l))
        except: pass
    D=[d for d in D if d.get('timestamp') and d.get('type') in('user','assistant') and not d.get('isSidechain')]
    D.sort(key=lambda d:d['timestamp']); trig=''
    for d in D:
        m=d.get('message') or {}; c=m.get('content')
        if d['type']=='user':
            if isinstance(c,list):
                if all(x.get('type')=='tool_result' for x in c): continue
                c=' '.join(x.get('text','') for x in c if x.get('type')=='text')
            if c and c.strip(): trig=c.strip()
            continue
        if d['timestamp']<start: continue
        mid=m.get('id')
        t=''.join(x.get('text','') for x in c if isinstance(x,dict) and x.get('type')=='text') if isinstance(c,list) else ''
        if mid in seen: seen[mid][1]+=t
        else: seen[mid]=[d['timestamp'],t,m.get('stop_reason'),trig]
    for mid,(ts,t,sr,trig) in seen.items():
        if sr!='end_turn': continue
        for q in QSPLIT.split(t):
            q=q.strip()
            if q.endswith('?') and len(q)>=25 and '```' not in q:
                w=frozenset(re.findall(r'[a-z]{3,}',q.lower()))
                if len(w)>=4: allq.append((seat,sid,ts,q[:200],w,trig[:400]))
allq.sort(key=lambda x:(x[0],x[2]))
groups=[]  # same seat, within 3 days, jaccard>=.8
bysid=collections.defaultdict(list)
for q in allq: bysid[q[0].split('@')[0]].append(q)
pairs=[]
for seat,l in bysid.items():
    for i,a in enumerate(l):
        for b in l[:i]:
            if a[2][:10]==b[2][:10] and a[1:3]!=b[1:3] and len(a[4]&b[4])/len(a[4]|b[4])>=0.8:
                pairs.append((seat,b,a)); break
print(len(allq),len(pairs))
cnt=collections.Counter(p[0] for p in pairs); print(cnt)
json.dump([(s,b[1],b[2],b[3],a[1],a[2],a[3],a[5]) for s,b,a in pairs],open(S+'an/pairs.json','w'))
