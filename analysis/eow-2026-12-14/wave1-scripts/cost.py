import csv,glob,collections,json,datetime,statistics
def P(ts): return datetime.datetime.fromisoformat(ts.replace('Z','+00:00'))
rows=[]
for f in sorted(glob.glob('../cpj/jobs-*.csv')):
    for r in csv.DictReader(open(f)): r['cost']=float(r['cost']); r['t']=P(r['start']); r['seat']=r['seat'].split('@')[0]; rows.append(r)
ev=json.load(open('ev2.json'))
b=sorted({(e['ts'],e['sid']):e for e in ev if e['kind']=='boundary'}.values(),key=lambda e:e['ts'])
seen=set(); B=[]
for e in b:
    k=(e['ts'],e['pre'])
    if k in seen: continue
    seen.add(k); B.append(e)
up=[r for r in rows if r['kind']=='upkeep']
used=set(); out=[]
for e in B:
    s=(e['seat'] or '').split('@')[0]; t=P(e['ts'])
    js=[i for i,r in enumerate(up) if r['seat']==s and t-datetime.timedelta(minutes=20)<=r['t']<=t+datetime.timedelta(minutes=30) and i not in used]
    for i in js: used.add(i)
    c=sum(up[i]['cost'] for i in js); out.append((e,c,len(js)))
tot=sum(c for _,c,_ in out)
print('boundaries',len(B),'matched upkeep cost',round(tot,2),'unmatched upkeep jobs',len(up)-len(used),round(sum(r['cost'] for i,r in enumerate(up) if i not in used),2))
cs=[c for _,c,_ in out if c>0]
print('median per compaction',round(statistics.median(cs),3),'mean',round(sum(cs)/len(cs),3),'max',round(max(cs),2), 'n with cost',len(cs))
by=collections.defaultdict(lambda:[0,0.0])
for e,c,n in out:
    s=(e['seat'] or '?').split('@')[0]; by[s][0]+=1; by[s][1]+=c
for s,(n,c) in sorted(by.items(),key=lambda x:-x[1][1])[:14]: print(f"{s:24} n={n:3} ceremony$={c:6.2f} per={c/n:5.2f}")
auto=[c for e,c,_ in out if e['trigger']=='auto']; man=[c for e,c,_ in out if e['trigger']=='manual']
print('auto n',len(auto),'avg',round(sum(auto)/len(auto),2),'manual n',len(man),'avg',round(sum(man)/len(man),2))
# unmatched upkeep categorize: which seats/kind
um=collections.Counter()
for i,r in enumerate(up):
    if i not in used: um[r['seat']]+=r['cost']
print(um.most_common(8))
json.dump([(e['seat'],e['sid'],e['ts'],e['trigger'],e['pre'],e['post'],c,n) for e,c,n in out],open('cer.json','w'))
