import json,os,re,collections,datetime
S='/private/tmp/claude-501/s/940608327270/scratchpad/'
files=[l.strip() for l in open(S+'files.txt')]
sm=json.load(open('/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/seats.json'))
start='2026-12-07T17:00:00'
res=[];seenk=set()
for f in files:
    sid=os.path.basename(f)[:-6]; seat=sm.get(sid,'?')
    D=[]
    for l in open(os.path.expanduser('~/.claude/projects/'+f[2:]),errors='replace'):
        try:D.append(json.loads(l))
        except: pass
    D=[d for d in D if d.get('timestamp') and d.get('type') in('user','assistant') and not d.get('isSidechain')]
    D.sort(key=lambda d:d['timestamp'])
    for i,d in enumerate(D):
        if d['type']!='user' or d['timestamp']<start: continue
        c=d['message']['content']
        t=c if isinstance(c,str) else ' '.join(x.get('text','') for x in c if x.get('type')=='text') if not all(x.get('type')=='tool_result' for x in c) else ''
        if 'Now audit your compaction restore' in t[:300]:
            if d['timestamp'] in seenk: continue
            seenk.add(d['timestamp'])
            # final assistant text(s) until next non-toolresult user
            txt=[]
            for e in D[i+1:]:
                if e['type']=='user':
                    c2=e['message']['content']
                    if isinstance(c2,list) and all(x.get('type')=='tool_result' for x in c2): continue
                    break
                c2=e['message']['content']
                if isinstance(c2,list): txt.append(' '.join(x.get('text','') for x in c2 if x.get('type')=='text'))
            res.append((seat,sid,d['timestamp'],' '.join(txt).strip()))
json.dump(res,open(S+'an/audits.json','w'))
print(len(res))
kw=collections.Counter()
for s,sid,ts,t in res:
    tl=t.lower()
    for k in ['not_read','nothing needed re-reading','nothing missing','lost','couldn\'t','could not','missing','partial','stale','not found','gap']:
        if k in tl: kw[k]+=1
print(kw)
