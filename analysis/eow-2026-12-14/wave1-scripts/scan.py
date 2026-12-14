import json,sys,os,re,datetime
base=os.path.expanduser('~/.claude/projects')
S='/private/tmp/claude-501/s/940608327270/scratchpad/'
files=[l.strip() for l in open(S+'files.txt')]
seatmap=json.load(open('/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/seats.json'))
def txt(m):
    c=m.get('content')
    if isinstance(c,str): return c
    if isinstance(c,list):
        return ' '.join(x.get('text','') for x in c if isinstance(x,dict) and x.get('type')=='text')
    return ''
ev=[]
for f in files:
    p=os.path.join(base,f[2:]); sid=os.path.basename(f)[:-6]
    seat=seatmap.get(sid)
    proj=f.split('/')[1]
    try: fh=open(p,errors='replace')
    except: continue
    n=0
    for raw in fh:
        n+=1
        try: d=json.loads(raw)
        except: continue
        ts=d.get('timestamp')
        if d.get('agentName') and not seat: seat=d['agentName']
        t=d.get('type')
        if d.get('subtype')=='compact_boundary':
            cm=d.get('compactMetadata',{})
            ev.append(dict(kind='boundary',sid=sid,seat=seat,ts=ts,line=n,trigger=cm.get('trigger'),pre=cm.get('preTokens'),post=cm.get('postTokens'),proj=proj))
        if t=='user' and not d.get('isSidechain'):
            m=d.get('message',{}); s=txt(m)
            if s.startswith('This session is being continued'): ev.append(dict(kind='summary',sid=sid,seat=seat,ts=ts,line=n,proj=proj))
            elif s.startswith('Fresh start:') or 'Fresh start:' in s[:80]: ev.append(dict(kind='fresh',sid=sid,seat=seat,ts=ts,line=n,text=s[:300],proj=proj))
            elif s.startswith('Claude Code restarted onto'): ev.append(dict(kind='relaunch',sid=sid,seat=seat,ts=ts,line=n,proj=proj))
            elif '<command-name>/clear' in s[:200] or '<command-name>/compact' in s[:200]: ev.append(dict(kind='cmd',sid=sid,seat=seat,ts=ts,line=n,text=s[:120],proj=proj))
json.dump(ev,open(S+'an/events.json','w'))
import collections
c=collections.Counter((e['kind']) for e in ev); print(c)
