#!/usr/bin/env python3
"""Wave 8 stage 1: per-session feature extraction + cost (no LLM, pure computation).

Reuses Sage's cost_per_job.py (prices, cost_of, classify_user) so cost matches her numbers.
Output: one JSON line per session -> features.jsonl (path given as argv[1]).
Usage: w8_extract.py OUT.jsonl [--limit N]
Scope: ~/.claude/projects/*/<sid>.jsonl (top-level session files); subagent files under
<sid>/subagents/*.jsonl are summed as `sub_cost` separately.
"""
import glob, importlib.util, json, os, re, sys
from collections import Counter, defaultdict
from multiprocessing import Pool

CPJ = "/Users/davidcruwys/dev/appyrigs/rigs/cost-per-job/bin/cost_per_job.py"
spec = importlib.util.spec_from_file_location("cpj", CPJ)
cpj = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cpj)

FRUST = re.compile(r"\b(fuck|shit|wtf|stupid|useless|bloody|damn|i (already )?(told|asked) you|why (did|are) you|that's wrong|not what i)", re.I)
HANDOVER = re.compile(r"handover|hand-over|continue from|pick up where|resum(e|ing) (from|the)|this session is being continued|you are (the )?(new|inheriting)|STATE\.md|restore", re.I)
GITC = re.compile(r"git\s+(-C\s+\S+\s+)?commit")
GITP = re.compile(r"git\s+(-C\s+\S+\s+)?push")
TESTR = re.compile(r"\b(vitest|jest|pytest|npm (run )?test|npx playwright test|rspec|cargo test|go test|npm run (lint|typecheck|build))\b")
RIGSEND = re.compile(r"\brig (send|capture|queue|whoami|ps|up|down|release|seat)|\bhc\b|herdr")
CODE_EXT = re.compile(r"\.(tsx?|jsx?|py|rb|rs|go|css|scss|html|sh|swift|vue|svelte|sql|json|ya?ml|toml)$")

def month(ts):
    return ts[:7] if ts else "unknown"

def scan(path, want_text=True):
    """Return dict of features for one jsonl file (main thread)."""
    f = dict(events=0, tools=Counter(), prompts=[], kinds=Counter(), cwd=None, branch=None,
             first=None, last=None, agent=None, title=None, compactions=0, skills=[],
             edit_paths=[], read_paths=[], bash=Counter(), models=Counter(),
             frust=0, ts_list=[], last_asst="", errs=0, web=0, pw=0, toolsearch=0,
             first_kind=None, first_text="", peer_in=0)
    calls = {}
    for raw in open(path, errors="replace"):
        try:
            d = json.loads(raw)
        except Exception:
            continue
        t = d.get("type")
        if t in ("custom-title",) and not f["title"]:
            f["title"] = d.get("customTitle")
        if t == "agent-name" and not f["agent"]:
            f["agent"] = d.get("agentName")
        if t not in ("user", "assistant"):
            continue
        f["events"] += 1
        ts = d.get("timestamp") or ""
        if ts:
            f["ts_list"].append(ts)
            f["first"] = f["first"] or ts
            f["last"] = ts
        if not f["cwd"] and d.get("cwd"):
            f["cwd"] = d["cwd"]
        if not f["branch"] and d.get("gitBranch"):
            f["branch"] = d["gitBranch"]
        if t == "assistant":
            m = d.get("message") or {}
            mid = m.get("id") or d.get("uuid")
            u = m.get("usage") or {}
            blocks = m.get("content") or []
            if mid in calls:
                c = calls[mid]
                c["u"]["output_tokens"] = max(c["u"].get("output_tokens", 0), u.get("output_tokens", 0) or 0)
            else:
                calls[mid] = {"u": dict(u), "model": m.get("model"), "ts": ts}
            if isinstance(blocks, list):
                for b in blocks:
                    if not isinstance(b, dict):
                        continue
                    if b.get("type") == "tool_use":
                        n = b.get("name") or "?"
                        f["tools"][n] += 1
                        inp = b.get("input") or {}
                        if n in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
                            f["edit_paths"].append(inp.get("file_path") or inp.get("notebook_path") or "")
                        elif n in ("Read", "Glob", "Grep"):
                            f["read_paths"].append(inp.get("file_path") or inp.get("path") or "")
                        elif n == "Bash":
                            cmd = (inp.get("command") or "")
                            if GITC.search(cmd): f["bash"]["commit"] += 1
                            if GITP.search(cmd): f["bash"]["push"] += 1
                            if TESTR.search(cmd): f["bash"]["test"] += 1
                            if RIGSEND.search(cmd): f["bash"]["rig"] += 1
                            if re.search(r"\bssh\b|ansible|brew |launchctl|defaults write", cmd): f["bash"]["sysops"] += 1
                        elif n == "Skill":
                            f["skills"].append(str(inp.get("skill") or inp.get("command") or ""))
                        if n.startswith("mcp__") and ("playwright" in n or "chrome" in n):
                            f["pw"] += 1
                        if n in ("WebSearch", "WebFetch") or "exa" in n or "brave" in n or "firecrawl" in n:
                            f["web"] += 1
                        if n == "ToolSearch":
                            f["toolsearch"] += 1
                    elif b.get("type") == "text" and b.get("text"):
                        f["last_asst"] = b["text"][:300]
        else:
            kind, txt = cpj.classify_user(d)
            f["kinds"][kind] += 1
            if kind == "compaction":
                f["compactions"] += 1
            if kind == "tool":
                cont = (d.get("message") or {}).get("content") or []
                f["errs"] += sum(1 for b in cont if isinstance(b, dict) and b.get("is_error"))
            if kind in ("human", "rig", "peer", "upkeep"):
                if re.match(r"\s*<command-name>/(clear|compact|model|rename|focus|effort)", txt) and len(txt) < 400:
                    f["clears"] = f.get("clears", 0) + 1
                elif f["first_kind"] is None:
                    f["first_kind"] = kind
                    f["first_text"] = txt[:1500]
                if len(f["prompts"]) < 40:
                    f["prompts"].append((kind, len(txt), txt[:200]))
                else:
                    f["prompts"].append((kind, len(txt), ""))
                if kind == "human" and FRUST.search(txt[:2000]):
                    f["frust"] += 1
            if kind == "compaction" and f["first_kind"] is None:
                f["first_kind"] = "compaction"
                f["first_text"] = txt[:600]
    # cost
    tot = {"input": 0.0, "reread": 0.0, "write": 0.0, "output": 0.0}
    bymonth = defaultdict(float)
    ctxmax = 0
    ncalls = 0
    for mid_k, c in calls.items():
        u = c["u"]
        if not u:
            continue
        fam = cpj.family(c["model"] or "")
        f["models"][fam] += 1
        parts, context, written = cpj.cost_of(u, fam)
        for k in tot: tot[k] += parts[k]
        bymonth[month(c["ts"])] += sum(parts.values())
        f.setdefault("cl", []).append([mid_k, c["ts"], fam, round(parts["input"],6), round(parts["reread"],6), round(parts["write"],6), round(parts["output"],6), u.get("output_tokens", 0) or 0, context, written])
        ctxmax = max(ctxmax, context)
        ncalls += 1
    f["cost"] = sum(tot.values()); f["parts"] = tot; f["by_month"] = dict(bymonth)
    f["calls"] = ncalls; f["ctx_max"] = ctxmax
    return f

def active_minutes(ts_list):
    from datetime import datetime
    prev = None; tot = 0.0
    for s in ts_list:
        try:
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        except Exception:
            continue
        if prev is not None:
            gap = (dt - prev).total_seconds()
            if 0 < gap <= 300: tot += gap
        prev = dt
    return round(tot / 60, 1)

def work(path):
    sid = os.path.basename(path)[:-6]
    try:
        f = scan(path)
        scl = []; sub_cost = 0.0; sub_files = 0; sub_by_month = defaultdict(float)
        for sp in glob.glob(os.path.join(os.path.dirname(path), sid, "subagents", "*.jsonl")):
            try:
                sf = scan(sp)
            except Exception:
                continue
            sub_cost += sf["cost"]; sub_files += 1
            scl.extend(sf.get("cl", []))
            for k, v in sf["by_month"].items(): sub_by_month[k] += v
        st = os.stat(path)
        out = dict(
            sid=sid, folder=os.path.basename(os.path.dirname(path)), size=st.st_size,
            events=f["events"], cwd=f["cwd"], branch=f["branch"], first=f["first"], last=f["last"],
            agent=f["agent"], title=f["title"], compactions=f["compactions"],
            tools=dict(f["tools"]), bash=dict(f["bash"]), kinds=dict(f["kinds"]),
            prompts=f["prompts"][:60], n_prompts=len(f["prompts"]),
            first_kind=f["first_kind"], first_text=f["first_text"],
            skills=f["skills"][:10], edit_paths=f["edit_paths"][:80], n_edits=len(f["edit_paths"]),
            read_paths=f["read_paths"][:150], frust=f["frust"], errs=f["errs"],
            web=f["web"], pw=f["pw"], toolsearch=f["toolsearch"], last_asst=f["last_asst"],
            models=dict(f["models"]), cost=f["cost"], parts=f["parts"], by_month=f["by_month"],
            calls=f["calls"], ctx_max=f["ctx_max"], active_min=active_minutes(f["ts_list"]),
            sub_cost=sub_cost, sub_files=sub_files, sub_by_month=dict(sub_by_month),
            mtime=st.st_mtime, cl=f.get("cl", []), scl=scl, clears=f.get("clears",0),
        )
        return out
    except Exception as e:
        return dict(sid=sid, error=repr(e), folder=os.path.basename(os.path.dirname(path)))

if __name__ == "__main__":
    out = sys.argv[1]
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else None
    files = glob.glob(os.path.expanduser("~/.claude/projects/*/*.jsonl"))
    files.sort(key=os.path.getmtime, reverse=True)   # newest first
    if limit: files = files[:limit]
    done = set()
    if os.path.exists(out):
        for l in open(out):
            try: done.add(json.loads(l)["sid"])
            except Exception: pass
    files = [p for p in files if os.path.basename(p)[:-6] not in done]
    print(len(files), "to do", flush=True)
    with open(out, "a") as fo, open(out + ".calls", "a") as fc, Pool(8) as pool:
        for i, r in enumerate(pool.imap(work, files, chunksize=4)):
            cl = r.pop("cl", None); scl = r.pop("scl", None)
            fo.write(json.dumps(r) + "\n")
            if cl is not None:
                fc.write(json.dumps({"sid": r["sid"], "cl": cl, "scl": scl}) + "\n")
            if i % 250 == 0:
                fo.flush(); print(i, flush=True)
