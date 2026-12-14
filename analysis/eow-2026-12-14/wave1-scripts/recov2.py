import json,glob,os,re,datetime,collections,csv
S='/private/tmp/claude-501/s/940608327270/scratchpad/'
ev=json.load(open(S+'an/ev2.json'))
sids=sorted(set(e['sid'] for e in ev if e['kind']=='boundary'))
def P(ts): return datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))
LEGIT=re.compile(r'SKILL\.md|STATE\.md|RESTORE-MAP|LEARNED|recap\.md|charter|CLAUDE\.md|leader-standard|\.openrig/compaction|MEMORY\.md|handover|HANDOVER',re.I)
res=[]
seen=set()
for sid in sids:
    f=glob.glob(os.path.expanduser('~/.claude/projects/*/'+sid+'*.jsonl'))
    if not f: continue
    L=[]
    for l in open(f[0],errors='replace'):
        try: d=json.loads(l)
        except: continue
        if d.get('timestamp'): L.append(d)
    L.sort(key=lambda d:d['timestamp'])
    # tool uses
    tu=[]  # (ts,kind,key)
    for d in L:
        if d.get('type')!='assistant' or d.get('isSidechain'): continue
        c=(d.get('message') or {}).get('content')
        if not isinstance(c,list): continue
        for x in c:
            if x.get('type')!='tool_use': continue
            inp=x.get('input',{}); n=x['name']
            if n=='Read': tu.append((d['timestamp'],'read',inp.get('file_path','')))
            elif n=='Bash':
                cmd=inp.get('command','')
                m=re.search(r'rig send (\S+)\s+"([^"]{40,})',cmd) or re.search(r'hc send (\S+)\s+"([^"]{40,})',cmd)
                if m: tu.append((d['timestamp'],'send',m.group(1)+'|'+re.sub(r'\W+',' ',m.group(2))[:70].lower()))
                for p in re.findall(r'(?:cat|sed -n [\d,]+p|head -?\d*|tail -?\d*)\s+(/Users/\S+\.(?:md|json|html|py|sh|ts|tsx))',cmd): tu.append((d['timestamp'],'read',p))
    bs=[d for d in L if d.get('subtype')=='compact_boundary']
    for b in bs:
        key=(b['timestamp'])
        if key in seen: continue
        seen.add(key)
        t0=P(b['timestamp'])
        pre=[x for x in tu if t0-datetime.timedelta(hours=4)<=P(x[0])<t0]
        post=[x for x in tu if t0<P(x[0])<=t0+datetime.timedelta(minutes=45)]
        pre_reads={x[2] for x in pre if x[1]=='read' and not LEGIT.search(x[2])}
        pre_sends={x[2] for x in pre if x[1]=='send'}
        rr=[x for x in post if x[1]=='read' and x[2] in pre_reads]
        rs=[x for x in post if x[1]=='send' and x[2] in pre_sends]
        npostread=[x for x in post if x[1]=='read' and not LEGIT.search(x[2])]
        res.append(dict(sid=sid,ts=b['timestamp'],trigger=b['compactMetadata'].get('trigger'),pre=b['compactMetadata'].get('preTokens'),post=b['compactMetadata'].get('postTokens'),
          reread=len(set(x[2] for x in rr)),reread_paths=sorted(set(x[2] for x in rr))[:6],resend=len(rs),resend_keys=[x[2] for x in rs][:3],post_reads=len(npostread),pre_reads=len(pre_reads)))
json.dump(res,open(S+'an/recov2.json','w'))
print(len(res), sum(1 for r in res if r['reread']>0), sum(1 for r in res if r['resend']>0))
