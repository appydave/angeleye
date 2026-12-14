import json,glob,os,sys,datetime,re
sid,needle=sys.argv[1],sys.argv[2]
f=glob.glob(os.path.expanduser('~/.claude/projects/*/'+sid+'*.jsonl'))[0]
L=sorted([d for d in (json.loads(l) for l in open(f,errors='replace') if l.strip()) if d.get('timestamp') and d.get('type') in('user','assistant') and not d.get('isSidechain')],key=lambda d:d['timestamp'])
def tx(d):
    c=(d.get('message') or {}).get('content')
    if isinstance(c,str): return c
    if isinstance(c,list):
        if all(x.get('type')=='tool_result' for x in c): return None
        return ' '.join(x.get('text','') for x in c if x.get('type')=='text')
    return ''
def bk(ts): return (datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))+datetime.timedelta(hours=7)).strftime('%m-%d %H:%M:%S')
lastu=None; seen=set(); 
for d in L:
    t=tx(d)
    if t is None: continue
    if d['type']=='user' and t.strip(): lastu=(d['timestamp'],t.strip().replace('\n',' ')[:int(os.environ.get('W','260'))])
    elif d['type']=='assistant' and needle.lower() in t.lower():
        key=d['message'].get('id')
        if key in seen: continue
        seen.add(key)
        print(bk(d['timestamp']),'TRIGGER:',bk(lastu[0]) if lastu else '', (lastu[1] if lastu else '')[:int(os.environ.get('W','260'))])
print('--- David typed msgs in span')
occ=[d['timestamp'] for d in L if d['type']=='assistant' and tx(d) and needle.lower() in tx(d).lower()]
if occ:
    for d in L:
        if d['type']=='user' and occ[0]<=d['timestamp']<=occ[-1]:
            t=tx(d)
            if t and t.strip() and '<pasted_content' not in t[:60] and 'From:' not in t[:40] and 'task-notification' not in t[:40]: print(bk(d['timestamp']),t.strip()[:200].replace('\n',' '))
