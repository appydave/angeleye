import json,glob,os,sys,datetime
PR={"opus":(4.0,20.0,0.2,5.0,8.0),"sonnet":(2.0,10.0,0.1,2.5,4.0),"haiku":(0.1,0.5,0.01,0.125,0.2),"fable":(8.0,40.0,0.2,10.0,16.0)}
def fam(m):
    m=(m or '').lower()
    for k in PR:
        if k in m: return k
    return 'opus'
def cost(u,model):
    pi,po,pr,p5,p1=PR[fam(model)]
    cc=u.get('cache_creation') or {}
    w1=cc.get('ephemeral_1h_input_tokens',0) or 0; w5=cc.get('ephemeral_5m_input_tokens',0) or 0
    tw=u.get('cache_creation_input_tokens',0) or 0
    if not(w1 or w5): w1=tw
    return (u.get('input_tokens',0)*pi+u.get('output_tokens',0)*po+u.get('cache_read_input_tokens',0)*pr+w5*p5+w1*p1)/1e6
def calls(sid):
    f=glob.glob(os.path.expanduser('~/.claude/projects/*/'+sid+'*.jsonl'))[0]
    seen={}
    for l in open(f,errors='replace'):
        try:d=json.loads(l)
        except: continue
        if d.get('type')!='assistant' or d.get('isSidechain') or not d.get('timestamp'): continue
        m=d.get('message') or {}; u=m.get('usage'); mid=m.get('id')
        if not u or not mid: continue
        seen[mid]=(d['timestamp'],cost(u,m.get('model')),(u.get('input_tokens',0)+u.get('cache_read_input_tokens',0)+u.get('cache_creation_input_tokens',0)),u.get('cache_creation_input_tokens',0))
    return sorted(seen.values())
if __name__=='__main__':
    sid,ts,b,a=sys.argv[1],sys.argv[2],float(sys.argv[3]),float(sys.argv[4])
    t0=datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))
    tot=0;n=0
    for t,c,ctx,w in calls(sid):
        dt=(datetime.datetime.fromisoformat(t.replace('Z','+00:00'))-t0).total_seconds()/60
        if -b<=dt<=a: tot+=c;n+=1; print(f"{dt:+.1f} ${c:.3f} ctx={ctx} write={w}")
    print('TOTAL',round(tot,3),n)
