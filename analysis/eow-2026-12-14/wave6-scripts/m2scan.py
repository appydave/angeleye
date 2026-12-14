# wave 6: one pass over ~/.claude/projects (main + subagent files). Writes only aggregates.
import glob,json,os,sys,datetime,collections,zlib
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from price import cost,fam
H=os.path.expanduser('~/.claude/projects'); OUT=sys.argv[1]
agg=collections.defaultdict(lambda:[0.0,0,0,0.0,0.0,0.0,0.0,0.0])  # cost,calls,out,c300,c600,rebuildcost,rebuildn,sumctx
ev=collections.defaultdict(collections.Counter)  # (day,sid)->kind counts
firstctx={}; seatname={}; seen=set(); models=collections.Counter(); dup=0; types={}
def day(ts):
    return (datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))+datetime.timedelta(hours=7)).strftime('%Y-%m-%d')
def txt(m):
    c=m.get('content')
    if isinstance(c,str): return c
    if isinstance(c,list): return ' '.join(x.get('text','') for x in c if isinstance(x,dict) and x.get('type')=='text')
    return ''
files=glob.glob(H+'/*/*.jsonl'); subs=glob.glob(H+'/*/*/subagents/**/agent-*.jsonl',recursive=True)
files.sort(key=os.path.getmtime)
print(len(files),len(subs),file=sys.stderr)
for p in files+subs:
    rel=p[len(H)+1:].split('/'); proj=rel[0]
    sub='/subagents/' in p
    sid=rel[1] if sub else os.path.basename(p)[:-6]
    atype=None
    if sub:
        mp=p[:-6]+'.meta.json'
        try: atype=json.load(open(mp)).get('agentType')
        except Exception: pass
    thread='sub' if sub else 'main'
    first=True
    try: fh=open(p,errors='replace')
    except OSError: continue
    for raw in fh:
        if not sub and ('"agent-name"' in raw[:40] or '"custom-title"' in raw[:40]):
            try: d=json.loads(raw); n=d.get('agentName') or d.get('customTitle')
            except Exception: n=None
            if n: seatname[sid]=n
            continue
        if '"usage"' not in raw and '"compact_boundary"' not in raw and not (not sub and '"type":"user"' in raw[:80]): continue
        try: d=json.loads(raw)
        except Exception: continue
        ts=d.get('timestamp')
        if not ts: continue
        if not sub and d.get('agentName') and sid not in seatname: seatname[sid]=d['agentName']
        t=d.get('type')
        if d.get('subtype')=='compact_boundary':
            cm=d.get('compactMetadata',{}); k=(ts,cm.get('preTokens'))
            if ('b',)+k in seen: continue
            seen.add(('b',)+k); ev[(day(ts),sid)]['boundary_'+str(cm.get('trigger'))]+=1; ev[(day(ts),sid)]['pre_sum']+=cm.get('preTokens') or 0; continue
        if t=='user' and not sub:
            s=txt(d.get('message',{}))[:120]
            if s.startswith('This session is being continued'): ev[(day(ts),sid)]['summary']+=1
            elif 'Fresh start:' in s: ev[(day(ts),sid)]['fresh']+=1
            elif s.startswith('Claude Code restarted onto'): ev[(day(ts),sid)]['relaunch']+=1
            continue
        if t!='assistant': continue
        m=d.get('message') or {}; u=m.get('usage'); mid=m.get('id') or d.get('uuid')
        if not u or not mid: continue
        model=m.get('model') or ''
        if model=='<synthetic>': continue
        h=zlib.crc32(mid.encode())
        k=('c',h,mid)
        if k in seen:
            dup+=1; continue
        seen.add(k)
        c=cost(u,model); ctx=u.get('input_tokens',0)+u.get('cache_read_input_tokens',0)+u.get('cache_creation_input_tokens',0)
        w=u.get('cache_creation_input_tokens',0)
        a=agg[(day(ts),sid,thread,fam(model),atype if sub else '')]
        a[0]+=c;a[1]+=1;a[2]+=u.get('output_tokens',0);a[7]+=ctx
        if ctx>=300000:a[3]+=c
        if ctx>=600000:a[4]+=c
        if w>=50000:a[5]+=c;a[6]+=1
        models[model]+=1
        if not sub and sid not in firstctx: firstctx[sid]=(ts,ctx)
json.dump(dict(agg=[list(k)+v for k,v in agg.items()],ev=[[k[0],k[1],dict(v)] for k,v in ev.items()],firstctx=firstctx,seats=seatname,models=models,dup=dup),open(OUT,'w'))
json.dump(seatname,open(os.path.dirname(OUT)+'/seats.json','w'))
print('done',len(agg),dup,file=sys.stderr)
