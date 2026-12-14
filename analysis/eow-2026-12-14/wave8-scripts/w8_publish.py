#!/usr/bin/env python3
"""Append classified records to session-index-eow.jsonl in batches of N (newest first); commit + push after each batch.
Only the named output files are staged. Usage: w8_publish.py recs.jsonl [N=500]"""
import subprocess, sys, os, datetime
recs = open(sys.argv[1]).read().splitlines()
N = int(sys.argv[2]) if len(sys.argv) > 2 else 500
REPO = "/Users/davidcruwys/dev/ad/apps/angeleye"
OUT = "analysis/eow-2026-12-14/session-index-eow.jsonl"
SCR = "analysis/eow-2026-12-14/wave8-scripts"
FOOT = "\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_01Fd8gC8mWoJgAHGUm54TU2h"
def git(*a): return subprocess.run(["git", "-C", REPO, *a], capture_output=True, text=True)
git("pull", "--ff-only", "--quiet")
open(os.path.join(REPO, OUT), "w").close()
done = 0
while done < len(recs):
    if datetime.datetime.now().strftime("%H:%M") >= "02:30" and datetime.datetime.now().hour < 12:
        print("02:30 stop reached"); break
    chunk = recs[done:done + N]
    with open(os.path.join(REPO, OUT), "a") as f:
        f.write("\n".join(chunk) + "\n")
    done += len(chunk)
    git("add", OUT, SCR + "/w8_extract.py", SCR + "/w8_dedupe.py", SCR + "/w8_classify.py", SCR + "/w8_publish.py")
    r = git("commit", "-m", f"EOW wave 8: session-index-eow.jsonl, {done} of {len(recs)} M4 sessions (final labels after read-verification of 96 sessions and the top-15 spend){FOOT}")
    g = git("pull", "--ff-only", "--quiet"); p = git("push", "--quiet")
    print(done, r.returncode, p.returncode, p.stderr[:100], flush=True)
