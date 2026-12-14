import glob,json,os,sys
sys.path.insert(0,'/Users/davidcruwys/dev/ad/apps/angeleye/analysis/eow-2026-12-14/wave1-scripts')
from price import cost,fam
H=os.path.expanduser('~/.claude/projects')
calls={}; dup=0
files=glob.glob(H+'/*/*/subagents/**/agent-*.jsonl',recursive=True)
for p in files:
    rel=p[len(H)+1:].split('/')
    proj,parent=rel[0],rel[1]
    aid=os.path.basename(p)[6:-6]
    mp=p[:-6]+'.meta.json'; atype=None; desc=None
    if os.path.exists(mp):
        try:
            m=json.load(open(mp)); atype=m.get('agentType'); desc=(m.get('description') or '')[:80]
        except Exception: pass
    first=True; n=0
    for l in open(p,errors='replace'):
        try:d=json.loads(l)
        except: continue
        if d.get('type')=='user' and first and not d.get('toolUseResult'):
            msg=d.get('message',{}).get('content'); 
            t=msg if isinstance(msg,str) else ' '.join(c.get('text','') for c in msg if isinstance(c,dict))
            first=False; plen=len(t)
        if d.get('type')!='assistant': continue
        m=d.get('message') or {}; u=m.get('usage'); mid=m.get('id') or d.get('uuid')
        if not u or not d.get('timestamp'): continue
        if mid in calls:
            dup+=1
            if u.get('output_tokens',0)>calls[mid]['u'].get('output_tokens',0): calls[mid]['u']=u; calls[mid]['cost']=cost(u,calls[mid]['model'])
            continue
        model=m.get('model') or ''
        if model=='<synthetic>': continue
        c=cost(u,model)
        ctx=u.get('input_tokens',0)+u.get('cache_read_input_tokens',0)+u.get('cache_creation_input_tokens',0)
        calls[mid]=dict(u=u,ts=d['timestamp'],parent=parent,proj=proj,aid=aid,type=atype,desc=desc,model=model,fam=fam(model),cost=c,ctx=ctx,w=u.get('cache_creation_input_tokens',0),rd=u.get('cache_read_input_tokens',0),out=u.get('output_tokens',0),seq=n,wf='/workflows/' in p,att=d.get('attributionAgent'),req=d.get('requestedModel'),adv=d.get('advisorModel'),eff=d.get("effort")); n+=1
print(len(files),dup)

with open('sub_calls.jsonl','w') as out:
    for c in calls.values():
        c.pop('u'); out.write(json.dumps(c)+'\n')
