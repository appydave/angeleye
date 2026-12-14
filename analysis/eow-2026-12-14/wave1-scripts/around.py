import json,glob,os,sys,datetime
sid=sys.argv[1]; n=int(sys.argv[2]); mins=int(sys.argv[3]) if len(sys.argv)>3 else 25
f=glob.glob(os.path.expanduser('~/.claude/projects/*/'+sid+'*.jsonl'))[0]
L=[json.loads(l) for l in open(f,errors='replace') if l.strip()]
L=[d for d in L if d.get('timestamp')]
L.sort(key=lambda d:d['timestamp'])
idx=[i for i,d in enumerate(L) if d.get('subtype')=='compact_boundary']
b=L[idx[n]]; t0=datetime.datetime.fromisoformat(b['timestamp'].replace('Z','+00:00'))
def show(d):
    m=d.get('message',{}) or {}; c=m.get('content')
    if isinstance(c,list):
        out=[]
        for x in c:
            if x.get('type')=='text': out.append('T:'+x['text'][:int(os.environ.get('W','350'))])
            elif x.get('type')=='tool_use': out.append('USE:'+x['name']+' '+json.dumps(x['input'])[:160])
        c=' | '.join(out)
    return str(c)
print('BOUNDARY',b['timestamp'],b.get('compactMetadata',{}).get('preTokens'))
for d in L:
    t=datetime.datetime.fromisoformat(d['timestamp'].replace('Z','+00:00'))
    dt=(t-t0).total_seconds()/60
    if -mins<dt<mins and d.get('type') in('user','assistant') and not d.get('isSidechain'):
        s=show(d)
        if d['type']=='user' and isinstance(d['message'].get('content'),list) and all(x.get('type')=='tool_result' for x in d['message']['content']): continue
        print(f"{dt:+6.1f} {d['type'][:1]} {s[:int(os.environ.get('W','350'))+200]}")
