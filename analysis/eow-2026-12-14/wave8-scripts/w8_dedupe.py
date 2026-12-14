#!/usr/bin/env python3
"""Wave 8 stage 2: cross-file de-duplication of API calls (one message.id counted once, fleet-wide).
Owner of a call = the session whose first event is earliest (the original; forks/resumes copy history).
Keeps the copy with the most output tokens (wave 3/7 rule). Writes dedup.jsonl: per session cost parts
(main/sub), by Bangkok month and week, and the count of calls dropped as duplicates.
Usage: w8_dedupe.py features.jsonl dedup.jsonl"""
import json, sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
feat, out = sys.argv[1], sys.argv[2]
first = {}
for l in open(feat):
    r = json.loads(l); first[r["sid"]] = r.get("first") or "9999"
best = {}   # mid -> (owner_sid, rank, record, is_sub)
def owner_key(sid): return (first[sid], sid)
for l in open(feat + ".calls"):
    d = json.loads(l); sid = d["sid"]
    for is_sub, lst in ((0, d["cl"]), (1, d["scl"] or [])):
        for c in lst:
            mid = c[0]
            cur = best.get(mid)
            if cur is None:
                best[mid] = [sid, c, is_sub, c[7]]
            else:
                # owner = earliest session; cost copy = most output tokens
                if owner_key(sid) < owner_key(cur[0]):
                    cur[0] = sid; cur[2] = is_sub
                if c[7] > cur[3]:
                    cur[1] = c; cur[3] = c[7]
dropped = defaultdict(int)
agg = {}
def bkk(ts):
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00")) + timedelta(hours=7)
    except Exception:
        return None
    return dt
total = 0.0
for mid, (sid, c, is_sub, _) in best.items():
    dt = bkk(c[1])
    a = agg.setdefault(sid, dict(main=0.0, sub=0.0, input=0.0, reread=0.0, write=0.0, output=0.0, calls=0, by_month=defaultdict(float), by_week=defaultdict(float), fam=defaultdict(float)))
    cost = c[3] + c[4] + c[5] + c[6]
    total += cost
    a["sub" if is_sub else "main"] += cost
    a["input"] += c[3]; a["reread"] += c[4]; a["write"] += c[5]; a["output"] += c[6]; a["calls"] += 1
    a["fam"][c[2]] += cost
    if dt:
        a["by_month"][dt.strftime("%Y-%m")] += cost
        iso = dt.date() - timedelta(days=dt.weekday())   # Monday of week
        a["by_week"][iso.isoformat()] += cost
print("fleet de-duplicated total", round(total, 2), "calls", len(best))
with open(out, "w") as fo:
    for sid, a in agg.items():
        for k in ("by_month", "by_week", "fam"): a[k] = {x: round(y, 4) for x, y in a[k].items()}
        a["sid"] = sid
        fo.write(json.dumps(a) + "\n")
