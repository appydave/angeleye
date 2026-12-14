import json,glob,os,collections,datetime,sys
sys.path.insert(0,'.')
import price
S='/private/tmp/claude-501/s/940608327270/scratchpad/'
files=[l.strip() for l in open(S+'files.txt')]
sm=json.load(open('/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/seats.json'))
start='2026-12-07T17:00:00'
tot=collections.Counter(); bands=collections.defaultdict(lambda:collections.Counter()); seatband=collections.defaultdict(lambda:collections.Counter())
for f in files:
    sid=os.path.basename(f)[:-6]; seat=sm.get(sid,'?').split('@')[0]
    seen={}
    for l in open(os.path.expanduser('~/.claude/projects/'+f[2:]),errors='replace'):
        try:d=json.loads(l)
        except: continue
        if d.get('type')!='assistant' or d.get('isSidechain') or not d.get('timestamp') or d['timestamp']<start: continue
        m=d.get('message') or {}; u=m.get('usage'); mid=m.get('id')
        if not u or not mid: continue
        seen[mid]=(price.cost(u,m.get('model')),u.get('input_tokens',0)+u.get('cache_read_input_tokens',0)+u.get('cache_creation_input_tokens',0))
    for c,ctx in seen.values():
        b='>300k' if ctx>300000 else '230-300k' if ctx>230000 else '150-230k' if ctx>150000 else '<150k'
        bands[b]['cost']+=c; bands[b]['calls']+=1
        seatband[seat][b]+=c; seatband[seat]['all']+=c
for b in ['<150k','150-230k','230-300k','>300k']: print(b,round(bands[b]['cost'],2),int(bands[b]['calls']))
print('total',round(sum(v['cost'] for v in bands.values()),2))
for s,v in sorted(seatband.items(),key=lambda x:-x[1]['all'])[:12]: print(f"{s:22} all={v['all']:.1f} >230k={v['230-300k']+v['>300k']:.1f} 150-230={v['150-230k']:.1f}")
