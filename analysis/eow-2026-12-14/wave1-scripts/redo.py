import json,os,re,collections,datetime
S='/private/tmp/claude-501/s/940608327270/scratchpad/'
ev=json.load(open(S+'an/ev2.json')); sids=sorted({e['sid'] for e in ev if e['kind']=='boundary'})
sm=json.load(open('/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/seats.json'))
def P(t): return datetime.datetime.fromisoformat(t.replace('Z','+00:00'))
out=[];tot=0;withdup=0;seen=set()
NOISE=re.compile(r'^(ls|cd|pwd|date|echo|git (status|log|diff|fetch|pull)|rig (queue|whoami|ps|context|seat)|hc |~/.local/bin/hc|export PATH)',re.I)
for sid in sids:
    import glob
    f=glob.glob(os.path.expanduser('~/.claude/projects/*/'+sid+'*.jsonl'))
    if not f: continue
    D=[]
    for l in open(f[0],errors='replace'):
        try:D.append(json.loads(l))
        except: pass
    D=[d for d in D if d.get('timestamp')]
    D.sort(key=lambda d:d['timestamp'])
    cmds=[]
    for d in D:
        if d.get('type')=='assistant' and not d.get('isSidechain'):
            c=(d.get('message') or {}).get('content')
            if isinstance(c,list):
                for x in c:
                    if x.get('type')=='tool_use' and x['name']=='Bash':
                        cm=x['input'].get('command','').strip()
                        if len(cm)>=80 and not NOISE.match(cm) and 'export OPENRIG' not in cm[:40]: cmds.append((d['timestamp'],cm))
    for b in [d for d in D if d.get('subtype')=='compact_boundary']:
        if b['timestamp']<'2026-12-07T17:00' or b['timestamp'] in seen: continue
        seen.add(b['timestamp']); t0=P(b['timestamp']); tot+=1
        pre={c for t,c in cmds if t0-datetime.timedelta(hours=4)<=P(t)<t0}
        post=[c for t,c in cmds if t0<P(t)<=t0+datetime.timedelta(minutes=45) and c in pre]
        if post: withdup+=1; out.append((sm.get(sid,'?'),sid[:8],b['timestamp'],post[0][:160]))
print(tot,withdup)
for o in out[:15]: print(o)
json.dump(out,open(S+'an/redo.json','w'))
