import json,glob,os,sys,datetime
sid,ts,before,after=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]); W=int(os.environ.get('W','400'))
f=glob.glob(os.path.expanduser('~/.claude/projects/*/'+sid+'*.jsonl'))[0]
L=sorted([d for d in (json.loads(l) for l in open(f,errors='replace') if l.strip()) if d.get('timestamp')],key=lambda d:d['timestamp'])
t0=datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))
for d in L:
    t=datetime.datetime.fromisoformat(d['timestamp'].replace('Z','+00:00')); dt=(t-t0).total_seconds()/60
    if not(-before<dt<after) or d.get('isSidechain') or d.get('type') not in('user','assistant'): continue
    c=(d.get('message') or {}).get('content')
    if isinstance(c,list):
        if all(x.get('type')=='tool_result' for x in c): continue
        o=[]
        for x in c:
            if x.get('type')=='text': o.append('T:'+x['text'])
            elif x.get('type')=='tool_use': o.append('USE:'+x['name']+' '+json.dumps(x['input'])[:140])
        c=' | '.join(o)
    u=(d.get('message') or {}).get('usage') or {}
    tok=(u.get('input_tokens',0)+u.get('cache_read_input_tokens',0)+u.get('cache_creation_input_tokens',0)) if u else ''
    print(f"{dt:+6.1f} {d['type'][0]} ctx={tok} {str(c)[:W]}".replace('\n',' '))
