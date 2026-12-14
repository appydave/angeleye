#!/usr/bin/env python3
"""Wave 8 stage 3: forward-pass classification (schema_version 3) from extracted features.

Scripted heuristics only (no LLM per session); every label is INFERRED from event data and first-prompt text.
The rules follow docs/planning/angeleye-analysis-1/learnings/analysis-lenses.md (C01 rules 1-14,
predicates P01-P12, P17-P25, classifiers C02-C13, observations O06-O08).

Extra, NOT in the old schema (kept inside `derived`): cost_role (PIPELINE / RELAY / ORCHESTRATE /
BUILD / DEBUG / RESEARCH / KNOWLEDGE / OTHER ...) and de-duplicated cost.

Usage: w8_classify.py features.jsonl dedup.jsonl out.jsonl [--verified verified.json]
"""
import json, os, re, sys
from collections import Counter
from datetime import datetime, timedelta, timezone

feat_path, dedup_path, out_path = sys.argv[1:4]
VERIFIED = {}
if "--verified" in sys.argv:
    VERIFIED = json.load(open(sys.argv[sys.argv.index("--verified") + 1]))

D = {}
for l in open(dedup_path):
    d = json.loads(l); D[d["sid"]] = d

PIPE = re.compile(
    r"^\s*(You are enriching an entry|Extract entities and relationships|You are auditing a claim|You are a WIDE NET|"
    r"Below is a voice capture|You are an entity extractor|Check (one|each of the) YouTube|You are segmenting|Generate \d.{0,3}\d relevant tags|"
    r"Summarize this content|You label (user messages|Claude Code sessions)|You are Sam, a fictional|You are a strict grader|"
    r"You are (deduplicating|an entity graph dedup)|You are building a FACT SHEET|You are an adversarial reviewer|<context>\s*Scope:|"
    r"You route lessons mined|Given a NEW fact|You check whether David|Given these (facts|observations)|Extract key facts from|"
    r"You rate YouTube titles|Below are one-minute samples|\[Base\] You are operating inside the Buzz|"
    r"(reply|Reply) (with )?(just|exactly|the single word|one word)|^ok\s*$|^Without calling any tool)", re.I | re.S)
SEAT_BRIEF = re.compile(r"You must be running in|Seat rebuild handover|OpenRig-generated identity context|OpenRig session identity|Fresh start: you are|Read your CHARTER\.md|You are \S+@\S+ \(seat|You are a REBUILT successor", re.I)
DEBUG_KW = re.compile(r"\b(bugs?|broken|not working|doesn'?t work|isn'?t working|errors?|fail(s|ed|ing|ure)?|crash(es|ed|ing)?|regression|stack ?trace|exception|still (not|broken|fails)|doesn'?t (show|load|start|open)|not (showing|loading|starting))\b", re.I)
PLAN_KW = re.compile(r"\b(plan|planning|roadmap|spec|proposal|strategy|design|architecture|decide|options|script|scripts|writing|beat sheet|rundown|deck|slides|article|copy)\b", re.I)
SETUP_KW = re.compile(r"\b(install|set ?up|configure|init(ialise|ialize)?|onboard)\b", re.I)
META_KW = re.compile(r"claude code|hooks?\b|settings\.json|slash command|\bskill(s)?\b|mcp\b|permission", re.I)
RESEARCH_KW = re.compile(r"\b(research|compare|investigate|look up|find out|what is|how does|survey|explore)\b", re.I)
VOICE_KW = re.compile(r"\b(um|uh|kind of|sort of|you know|i was thinking|can you|could you|i want you to|gonna)\b", re.I)
CODE_EXT = re.compile(r"\.(tsx?|jsx?|mjs|cjs|py|rb|rs|go|css|scss|sh|swift|vue|svelte|sql|astro)$", re.I)
DOC_EXT = re.compile(r"\.(md|mdx|txt|html|json|ya?ml|toml)$", re.I)
SYSOPS_KW = re.compile(r"\b(reboot|disk space|disc space|hard dis[ck]|swap|tmux|launchctl|ssh|brew|session-park|tailscale|herdr|ansible)\b", re.I)
RECALL_KW = re.compile(r"(did we|do we have|which conversation|session[- ]rescue|find me|where (is|did|are)|can i close|do you remember|what (did|was) we)", re.I)
SEATSTATE = re.compile(r"/(openrig/rigs|\.claude/(projects|plans)|coord/|briefs/|pages/|reports/|scratchpad|/tmp/|runs/|telemetry)|STATE\.md|LEARNED\.md|HANDOVER|handover", re.I)
COORD_NAME = re.compile(r"(coord|boss|relay|chaperone|bruce|buzz|duet|sage)", re.I)
ORCH_NAME = re.compile(r"(-orch\b|orch-lead|lead@|-lead\b|swag|manager|fleet-lead)", re.I)
REVIEW_NAME = re.compile(r"(judge|review|gate|check|audit|grader|-qa\b|qa@)", re.I)
TMP_CWD = re.compile(r"^/(private/)?(var/folders|tmp)|/scratchpad")

def project_of(r):
    cwd = r.get("cwd") or ""
    if "/dev/ad/apps/" in cwd: return cwd.split("/dev/ad/apps/")[1].split("/")[0]
    if "/dev/ad/flivideo/" in cwd: return cwd.split("/dev/ad/flivideo/")[1].split("/")[0]
    for k in ("/dev/ad/", "/dev/clients/", "/dev/agents/", "/dev/kybernesis/", "/dev/video-projects/"):
        if k in cwd: return cwd.split(k)[1].split("/")[0] or os.path.basename(cwd)
    if cwd.startswith("/private/var/folders") or cwd.startswith("/var/folders"): return "tmp"
    if cwd == "/Users/davidcruwys": return "davidcruwys"
    return os.path.basename(cwd) if cwd else "unknown"

def scale(events, comp):
    if events < 10: return "micro"
    if events >= 500 or comp >= 3: return "marathon"
    if events < 60: return "light"
    if events < 200: return "moderate"
    return "heavy"

def tl(label, res, why):
    return {"result": res, "justification": why}

def brief_review_hint(n):
    return bool(re.search(r"review|audit|judge|verify|check|research|scan|study", n or ""))

def seat_brief_orch_hint(agent, agent_n, comm_share):
    return bool(ORCH_NAME.search(agent)) or agent_n >= 3 or comm_share >= 0.3

def classify(r):
    t = r["tools"]; ntools = sum(t.values())
    kinds = r["kinds"]
    human = kinds.get("human", 0); rigk = kinds.get("rig", 0); peer = kinds.get("peer", 0)
    upk = kinds.get("upkeep", 0)
    first = r["first_text"] or ""
    ft = re.sub(r"\s+", " ", first)
    agent = r.get("agent") or ""
    cwd = r.get("cwd") or ""
    ev = r["events"]
    pr_text = " ".join(p[2] for p in r["prompts"] if p[0] == "human")
    edits = r["edit_paths"]; n_edit = r["n_edits"]
    sysq = bool(SYSOPS_KW.search(pr_text + " " + first[:500]))
    code_ed = [p for p in edits if ((CODE_EXT.search(p) and not (p.endswith(".sh") and sysq)) or (p.endswith(".html") and r["pw"] > 0)) and "SKILL.md" not in p and not SEATSTATE.search(p) and "/brains/" not in p]
    skill_ed = [p for p in edits if "SKILL.md" in p or "/skills/" in p or "/plugins/" in p]
    brain_ed = [p for p in edits if "/dev/ad/brains/" in p and not SEATSTATE.search(p)]
    doc_ed = [p for p in edits if DOC_EXT.search(p) and p not in code_ed and p not in skill_ed]
    state_ed = [p for p in edits if SEATSTATE.search(p)]
    web = r["web"]; pw = r["pw"]; bash = r["bash"]
    reads = sum(t.get(k, 0) for k in ("Read", "Glob", "Grep"))
    bash_n = t.get("Bash", 0)
    agent_n = t.get("Agent", 0) + t.get("Task", 0)
    send_n = t.get("SendMessage", 0)
    taskn = sum(t.get(k, 0) for k in ("TaskCreate", "TaskUpdate", "TaskGet", "TaskList", "CronCreate"))
    rig_n = bash.get("rig", 0)
    comm = send_n + rig_n + agent_n + sum(v for k, v in t.items() if "blackboard" in k or "mcp__linear__save_comment" in k)
    comm_share = comm / ntools if ntools else 0
    seat_brief = bool(SEAT_BRIEF.search(first[:600]))
    is_seat = bool(agent) or seat_brief
    pipeline = bool(PIPE.search(first[:400])) or (not agent and human <= 1 and rigk == 0 and ntools <= 2 and ev <= 8 and (TMP_CWD.search(cwd) or cwd in ("/Users/davidcruwys",) or cwd.endswith("captains-log/server")) and not first.startswith("<command"))
    skills = [s for s in r["skills"] if s]
    cmdskill = re.findall(r"<command-name>/?([^<]+)</command-name>", first[:600])
    first_is_skill = bool(cmdskill) and cmdskill[0].strip() not in ("clear",)
    dbg_hits = len(DEBUG_KW.findall(pr_text + " " + (first if not seat_brief else "")))
    n_h_prompts = max(human, 1)
    frust = r["frust"]
    mb = re.search(r"Read (\S+\.md) in full", first[:700]) or re.search(r"(\S+/briefs/\S+\.md)", first[:900])
    brief_name = mb.group(1).split("/")[-1].lower() if mb else ""
    brief_fix = bool(re.search(r"fix|bug|debug|regress|broken|repair|crash|hotfix", brief_name))
    an = agent.split("@")[0].lower()
    # ---- scores for C01 ----
    if re.search(r"deck|slate|spec|plan|design|script|brain-split|writ", an) and len(code_ed) < 5: S0 = ("PLANNING", 3)
    elif re.search(r"rsch|research|scan|study|survey|explor", an): S0 = ("RESEARCH", 3)
    elif re.search(r"fix|bug|debug|repair", an): S0 = ("DEBUG", 3)
    elif re.search(r"disk|pressure|reboot|sysop|memory|ansible", an): S0 = ("SYSOPS", 3)
    elif re.search(r"review|judge|check|audit|qa\b", an): S0 = ("REVIEW", 3)
    else: S0 = None
    S = Counter()
    if S0: S[S0[0]] += S0[1]
    if code_ed:
        S["BUILD"] += (3 if len(code_ed) >= 2 else 1.5) + min(len(code_ed), 40) / 8
        if len(code_ed) >= 3: S["BUILD"] += 3
    if dbg_hits >= 2 and human >= 2 and (code_ed or bash.get("test", 0) >= 2): S["DEBUG"] += 2.5 + min(dbg_hits, 12) / 3
    if brief_fix and (n_edit or bash.get("test", 0) >= 1 or bash.get("commit", 0)): S["DEBUG"] += 4.5
    if frust and code_ed: S["DEBUG"] += 1.0
    if r["errs"] >= 15 and bash.get("test", 0) >= 3: S["DEBUG"] += 1.5
    if skill_ed: S["SKILL"] += 4 + min(len(skill_ed), 10) / 3
    if len(brain_ed) >= 1: S["KNOWLEDGE"] += 2.5 + min(len(brain_ed), 20) / 4
    if (web >= 2) or (pw >= 5 and not code_ed): S["RESEARCH"] += 2 + min(web + pw, 40) / 8
    if not n_edit and reads >= 4 and not first_is_skill: S["RESEARCH"] += 1 + min(reads, 40) / 20
    if RESEARCH_KW.search(pr_text) and not code_ed: S["RESEARCH"] += 1
    if pw >= 10 and (code_ed or bash.get("test", 0) >= 3): S["TEST"] += 2.5
    if bash.get("test", 0) >= 8 and not dbg_hits >= 2: S["TEST"] += 2
    if REVIEW_NAME.search(agent) and not code_ed: S["REVIEW"] += 3
    if re.search(r"\b(review|audit|judge)\b", pr_text + first[:300], re.I) and not code_ed: S["REVIEW"] += 1.5
    if bash.get("sysops", 0) >= 3 or (cwd == "/Users/davidcruwys" and bash_n >= 3 and not code_ed): S["SYSOPS"] += 2 + min(bash.get("sysops", 0), 30) / 10
    if brief_name and re.search(r"review|audit|judge|verify|check|qa\b|uat|gate", brief_name) and len(code_ed) < 5: S["REVIEW"] += 3
    if brief_name and re.search(r"deck|slate|spec|plan|design|brief|proposal|roadmap|options", brief_name) and len(code_ed) < 5: S["PLANNING"] += 2.5
    if brief_name and re.search(r"research|scan|study|compare|survey|find|investigat|explor", brief_name) and len(code_ed) < 5: S["RESEARCH"] += 2.5
    if SYSOPS_KW.search(pr_text + " " + (first[:400] if not seat_brief else "")) and not code_ed and bash_n >= 3: S["SYSOPS"] += 2.5
    if not n_edit and ntools > 12 and not seat_brief_orch_hint(agent, agent_n, comm_share): S["RESEARCH"] += 2.0
    if doc_ed and not code_ed and not brain_ed and len(doc_ed) >= 1: S["PLANNING"] += 1.5
    pub = sum(v for k, v in t.items() if re.search(r"publish_files|publish_version|create_from_type|edit_version", k))
    if pub >= 1 and len(code_ed) < 3: S["PLANNING"] += 2.5      # decks / pages authored and published
    if bash.get("commit", 0) >= 1 and (bash.get("test", 0) >= 1 or agent_n >= 3) and not code_ed and not brief_review_hint(brief_name): S["BUILD"] += 3   # edits made through Bash (invisible to Edit/Write counts)
    if RECALL_KW.search(first[:300]) and not n_edit and ntools <= 40: S["ORIENTATION"] += 2.5
    if web >= 3 and not brain_ed: S["RESEARCH"] += 1.5
    if rig_n >= 5 or send_n >= 5 or agent_n >= 5: S["OPERATIONS"] += 1.5 + min(rig_n + send_n, 100) / 25
    if state_ed and not code_ed and not brain_ed: S["OPERATIONS"] += 1.5
    if doc_ed and not code_ed and PLAN_KW.search(pr_text + first[:500]): S["PLANNING"] += 2.5
    elif PLAN_KW.search(pr_text) and not code_ed and n_edit == 0 and ntools <= 20: S["PLANNING"] += 1.5
    if SETUP_KW.search(pr_text) and bash_n >= 2 and not code_ed: S["SETUP"] += 2
    if META_KW.search(pr_text) and not n_edit and ntools <= 10: S["META"] += 2
    if not n_edit and ntools <= 12 and human <= 3: S["ORIENTATION"] += 1.8
    if ntools == 0: S["RESEARCH"] += 0.5; S["ORIENTATION"] += 0.5
    if ev <= 2 or (ntools == 0 and human == 1 and ev <= 3): S["META"] += 2.5
    if not S: S["MIXED"] = 1
    ranked = S.most_common(3)
    c01, top = ranked[0]
    second = ranked[1][1] if len(ranked) > 1 else 0
    margin = top - second
    if margin < 0.3 and len(ranked) > 1 and top >= 3.5 and ranked[1][1] >= 3.5 and ev < 400:
        c01 = "MIXED"
    conf = "high" if margin >= 2 else ("medium" if margin >= 0.8 else "low")
    if pipeline:
        c01, conf = "OPERATIONS", "high"
    # ---- cost_role (derived, NOT in old schema) ----
    # RELAY: seat whose work is mostly carrying messages: coordinator/boss names, or inbound prompts mostly rig/peer
    # and its own output is outbound sends, with little reading/editing.
    own_work = len(code_ed) + len(brain_ed) + len(skill_ed) + reads + web + pw
    if pipeline:
        role = "PIPELINE"
    elif is_seat and COORD_NAME.search(agent) and len(code_ed) < 8 and comm_share >= 0.15:
        role = "RELAY"
    elif (is_seat or human >= 20) and send_n >= 60 and len(code_ed) < 8 and n_edit < 40 and not re.search(r"rsch|research", an):
        role = "ORCHESTRATE"   # long-running hub session that dispatches via SendMessage
    elif is_seat and ((ORCH_NAME.search(agent) and len(code_ed) < max(8, 0.1 * ntools)) or (first_is_skill and "swagger" in (cmdskill[0] if cmdskill else "") and len(code_ed) < 8) or ((send_n + rig_n) >= 15 and comm_share >= 0.3 and (rigk + peer) >= 3)) and not REVIEW_NAME.search(agent):
        role = "ORCHESTRATE"
    elif is_seat and ntools <= 10 and not n_edit and c01 not in ("REVIEW",): role = "OPS"   # idle / standby seat
    elif c01 in ("BUILD",): role = "BUILD"
    elif c01 == "DEBUG": role = "DEBUG"
    elif c01 in ("RESEARCH", "ORIENTATION"): role = "RESEARCH"
    elif c01 == "KNOWLEDGE": role = "KNOWLEDGE"
    elif c01 in ("SKILL", "PLANNING"): role = "PLAN_SKILL"
    elif c01 in ("OPERATIONS", "SYSOPS", "SETUP"): role = "OPS"
    elif c01 in ("TEST", "REVIEW"): role = "TEST_REVIEW"
    else: role = "OTHER"
    return dict(c01=c01, conf=conf, role=role, pipeline=pipeline, is_seat=is_seat, code_ed=code_ed, brain_ed=brain_ed,
                skill_ed=skill_ed, state_ed=state_ed, doc_ed=doc_ed, dbg_hits=dbg_hits, reads=reads, agent_n=agent_n,
                send_n=send_n, rig_n=rig_n, comm_share=comm_share, ntools=ntools, human=human, rigk=rigk, peer=peer,
                first_is_skill=first_is_skill, brief_name=brief_name, brief_fix=brief_fix, cmdskill=cmdskill, seat_brief=seat_brief, scores=dict(S))

def subtype(r, c):
    c01 = c["c01"]; role = c["role"]
    if c["pipeline"]: return "operations.automated_pipeline"
    if role == "RELAY": return "operations.relay_seat"
    if role == "ORCHESTRATE": return "operations.orchestrator_seat"
    if c01 == "BUILD": return "build.campaign" if (c["agent_n"] >= 5 or r["events"] >= 500) else ("build.feature" if len(c["code_ed"]) >= 5 else "build.small_change")
    if c01 == "DEBUG": return "debug.interactive"
    if c01 == "KNOWLEDGE": return "knowledge.brain_update"
    if c01 == "RESEARCH": return "research.web" if r["web"] >= 2 else "research.exploration"
    if c01 == "ORIENTATION": return "orientation.artifact_retrieval" if r["events"] < 30 else "orientation.codebase_exploration"
    if c01 == "META": return "meta.accidental" if r["events"] <= 3 else "meta.claude_code_usage"
    if c01 == "SYSOPS": return "sysops.machine_task"
    return f"{c01.lower()}.general"

def record(r):
    c = classify(r)
    sid = r["sid"]
    dd = D.get(sid, {})
    own_cost = dd.get("main", 0.0); sub_cost = dd.get("sub", 0.0)
    ev = r["events"]; comp = r["compactions"]
    t = r["tools"]; ntools = c["ntools"]
    human = c["human"]
    prompts = max(human + c["rigk"] + c["peer"], 1)
    ratio = round(ntools / prompts, 2)
    bucket = "conversational" if ratio < 4 else ("guided" if ratio < 8 else ("delegated" if ratio < 15 else "autonomous"))
    sc = scale(ev, comp)
    first = r["first_text"] or ""
    # opening style
    if c["pipeline"]: opening = "machine_prompt"
    elif c["seat_brief"]: opening = "paste_handover"
    elif c["first_is_skill"]: opening = "skill_invocation"
    elif len(first) > 1200: opening = "context_loading_paste"
    elif not first: opening = "none"
    elif first.strip().endswith("?"): opening = "conceptual_question"
    elif VOICE_KW.search(first[:400]) and len(first) > 120: opening = "voice_dictation"
    elif len(first) < 40: opening = "keyword_orientation"
    else: opening = "directive"
    # closing style
    la = r["last_asst"] or ""
    if r["bash"].get("push"): closing = "commit_and_push"
    elif r["bash"].get("commit"): closing = "commit_and_close"
    elif ntools == 0 and ev <= 4: closing = "answer_delivered"
    elif r["errs"] >= 5 and ntools and ev < 30: closing = "abrupt_abandon"
    else: closing = "natural"
    tool_profile = ("agent_orchestration" if c["agent_n"] + c["send_n"] >= 0.3 * ntools and ntools >= 5 else
                    "conversational" if ntools <= 1 else
                    "build_focused" if len(c["code_ed"]) >= 0.2 * ntools and c["code_ed"] else
                    "ui_audit" if r["pw"] >= 0.2 * ntools else
                    "search_heavy" if r["web"] + c["reads"] >= 0.5 * ntools else
                    "operational_scripting" if t.get("Bash", 0) >= 0.5 * ntools else "mixed")
    proj = project_of(r)
    cwd = r.get("cwd") or ""
    incidental = bool(cwd == "/Users/davidcruwys" or cwd.endswith("/dev/ad/brains") or TMP_CWD.search(cwd))
    attribution = "incidental" if incidental else "reliable"
    if c["code_ed"] and not incidental:
        # edits outside cwd project -> unreliable
        if not all(p.startswith(cwd) for p in c["code_ed"][:10]): attribution = "unreliable"
    if c["pipeline"]: cont = "fresh"
    elif r["first_kind"] == "compaction" or comp: cont = "compaction"
    elif c["seat_brief"] or HANDOVER_RE.search(first[:800]): cont = "handover_paste"
    elif c["first_is_skill"]: cont = "skill_launcher"
    else: cont = "fresh"
    if c["pipeline"]: delegation = "autonomous"
    elif bucket == "autonomous": delegation = "autonomous"
    elif c["agent_n"] + c["send_n"] >= 10: delegation = "orchestrated"
    elif bucket in ("guided", "delegated"): delegation = "directive"
    else: delegation = "conversational"
    out_type = ("conversation_only" if not r["n_edits"] and ntools <= 5 else
                "code_changes" if c["code_ed"] else
                "knowledge_synthesis" if c["brain_ed"] else
                "new_artifacts" if c["doc_ed"] or c["state_ed"] else "mixed")
    if c["pipeline"] or (c["seat_brief"] and not human): init = "agent_dispatched"
    elif c["seat_brief"] or cont == "handover_paste": init = "handover_paste"
    elif c["first_is_skill"]: init = "skill_invoked"
    elif opening == "voice_dictation": init = "voice_dictated"
    else: init = "user_typed"
    avg_len = (sum(p[1] for p in r["prompts"] if p[0] == "human") / max(human, 1)) if human else 0
    verb = "paste" if avg_len > 1500 else ("verbose" if avg_len > 400 else ("normal" if avg_len > 60 else ("terse" if human else "unknown")))
    if c["pipeline"]: life = "stub" if ev <= 6 else "complete"
    elif ev <= 2: life = "ghost"
    elif ev < 6 and ntools == 0: life = "stub"
    elif closing in ("commit_and_push", "commit_and_close", "answer_delivered", "natural"): life = "complete"
    elif r["errs"] and ev < 20: life = "interrupted"
    else: life = "abandoned"
    # time since last event for liveness is not computed; lifecycle is a heuristic.
    dur = 0
    try:
        a = datetime.fromisoformat(r["first"].replace("Z", "+00:00")); b = datetime.fromisoformat(r["last"].replace("Z", "+00:00"))
        dur = round((b - a).total_seconds() / 60, 1)
    except Exception:
        pass
    cross_reads = len({p.split("/dev/")[1].split("/")[0] + "/" + (p.split("/dev/")[1].split("/")[1] if p.count("/") > 4 else "") for p in r["read_paths"] if "/dev/" in p and cwd and not p.startswith(cwd)})
    preds = {
        "P01_is_feature_construction": tl("", len(c["code_ed"]) >= 3, f"{len(c['code_ed'])} code-file edits (excl. state/brain/skill files)"),
        "P02_has_frustration_signals": tl("", r["frust"] > 0, f"{r['frust']} human prompts match frustration regex"),
        "P03_is_multi_phase": tl("", bool(comp) or dur > 360 and ev > 200, f"{comp} compactions, {dur} min wall span"),
        "P04_has_brain_file_writes": tl("", bool(c["brain_ed"]), f"{len(c['brain_ed'])} edits under dev/ad/brains excl. seat state/briefs"),
        "P05_has_playwright_calls": tl("", r["pw"] > 0, f"{r['pw']} browser-automation tool calls"),
        "P06_has_cross_session_refs": tl("", bool(c["peer"] or c["rigk"]), f"{c['rigk']} rig + {c['peer']} peer inbound messages"),
        "P07_has_skill_gap_signal": tl("", r["toolsearch"] >= 3, f"{r['toolsearch']} ToolSearch calls"),
        "P08_has_unauthorized_edits": tl("", False, "not computable by script (needs prompt-vs-edit ordering read)"),
        "P09_is_compaction_resume": tl("", r["first_kind"] == "compaction" or bool(comp), f"{comp} compaction summaries"),
        "P10_is_cwd_incidental": tl("", incidental, f"cwd {cwd}"),
        "P11_has_voice_dictation_artifacts": tl("", opening == "voice_dictation", "first-prompt phrasing heuristic"),
        "P12_is_machine_initiated": tl("", init == "agent_dispatched", "pipeline signature or seat brief with no human prompt"),
        "P17_has_handover_context": tl("", c["seat_brief"] or bool(HANDOVER_RE.search(first[:800])), "handover keywords or seat brief in opening prompt"),
        "P18_has_cross_project_reads": tl("", cross_reads >= 2, f"{cross_reads} distinct other project folders read"),
        "P19_has_web_research": tl("", r["web"] > 0, f"{r['web']} web search/fetch calls"),
        "P20_has_parallel_subagent_bursts": tl("", (c["agent_n"] >= 3) if c["agent_n"] else None, f"{c['agent_n']} Agent/Task calls, {r['sub_files']} subagent files"),
        "P21_has_task_orchestration": tl("", any(k in t for k in ("TaskCreate", "TaskUpdate", "CronCreate")), "TaskCreate/Update/CronCreate present"),
        "P22_has_git_outcome": tl("", bool(r["bash"].get("commit") or r["bash"].get("push")), f"{r['bash'].get('commit',0)} commit, {r['bash'].get('push',0)} push commands"),
        "P23_is_paperclip_agent": tl("", False, ""),
        "P24_has_pii_content": tl("", False, "not assessed"),
        "P25_has_closing_ceremony": tl("", bool(r["bash"].get("push")) and bool(r["bash"].get("commit")), "commit+push seen"),
    }
    cls = {k: {"value": v, "confidence": cf} for k, v, cf in [
        ("C01_session_type", c["c01"], c["conf"]), ("C02_session_scale", sc, "high"), ("C03_opening_style", opening, "medium"),
        ("C04_closing_style", closing, "low"), ("C05_tool_profile", tool_profile, "medium"), ("C06_project_attribution", attribution, "medium"),
        ("C07_session_subtype", subtype(r, c), "low"), ("C08_delegation_style", delegation, "medium"), ("C09_session_continuity", cont, "medium"),
        ("C10_output_type", out_type, "medium"), ("C11_initiation_source", init, "medium"), ("C12_prompt_verbosity", verb, "medium"),
        ("C13_session_lifecycle", life, "low")]}
    note = f"[script, INFERRED] {c['role']}; {ev} events, {human} human prompts; first prompt: " + re.sub(r"\s+", " ", first)[:140]
    rec = {
        "schema_version": 3, "session_id": sid, "machine": "m4-mini", "project": proj, "project_dir": cwd,
        "forward_pass": {"analysis": {"wave": "EOW-W8", "findings_file": "wave8-session-types.md",
                                      "analysed_at": "2026-12-14T00:00:00Z", "method": "scripted-heuristic-v1 (no per-session LLM read unless verified=true)"}},
        "shape": {"file_size_bytes": r["size"], "event_count": ev, "user_prompt_count": human + c["rigk"] + c["peer"],
                  "tool_use_count": ntools, "duration_minutes": dur, "active_minutes": r["active_min"], "context_compactions": comp},
        "tools": t, "notes": note,
        "interest_level": "high" if own_cost + sub_cost > 50 else ("medium" if own_cost + sub_cost > 5 else "low"),
        "disposition": "automated" if c["pipeline"] else ("junk" if ev <= 2 else "active"),
        "registry_type": None, "proposed_subtypes": [cls["C07_session_subtype"]["value"]], "skills_invoked": r["skills"],
        "derived": {"autonomy_ratio": {"value": ratio, "bucket": bucket},
                    "cost_role": c["role"], "agent_name": r.get("agent"), "first_ts": r["first"], "last_ts": r["last"],
                    "cost_usd_main": round(own_cost, 4), "cost_usd_subagents": round(sub_cost, 4),
                    "cost_usd_total": round(own_cost + sub_cost, 4),
                    "cost_parts_usd": {k: round(dd.get(k, 0), 4) for k in ("input", "reread", "write", "output")},
                    "cost_by_month": dd.get("by_month", {}), "cost_by_week": dd.get("by_week", {}),
                    "api_calls_owned": dd.get("calls", 0), "ctx_max_tokens": r["ctx_max"],
                    "cost_note": "list-price equivalent, cross-file de-duplicated (one message.id once), Sage's price table"},
        "predicates": preds, "classifiers": cls,
        "observations": {"O06_autonomy_profile": f"{bucket} (tool/prompt ratio {ratio})",
                         "O07_machine_character": "M4 Mini (mac-mini-m4)",
                         "O08_tool_diversity_index": ("low" if len(t) <= 2 else "medium" if len(t) <= 6 else "high") + f" ({len(t)} tools)"},
        "backward_pass": None,
    }
    if c["pipeline"] or (ev <= 2 and not ntools):
        # compact stub record, in the style the old index uses for stubs/ghosts
        keep_p = ("P12_is_machine_initiated", "P22_has_git_outcome", "P23_is_paperclip_agent", "P24_has_pii_content", "P25_has_closing_ceremony")
        rec["predicates"] = {k: v for k, v in preds.items() if k in keep_p}
        rec["classifiers"] = {k: v for k, v in cls.items() if k in ("C01_session_type", "C02_session_scale", "C07_session_subtype", "C08_delegation_style", "C11_initiation_source", "C12_prompt_verbosity", "C13_session_lifecycle")}
        rec["observations"] = {"O08_tool_diversity_index": rec["observations"]["O08_tool_diversity_index"]}
        rec["derived"].pop("cost_by_week", None); rec["derived"].pop("cost_parts_usd", None)
        rec["shape"] = {k: rec["shape"][k] for k in ("event_count", "user_prompt_count", "tool_use_count", "duration_minutes", "context_compactions")}
        rec["notes"] = rec["notes"][:110]
        rec["proposed_subtypes"] = []
    v = VERIFIED.get(sid)
    if v:
        rec["derived"]["verified_by_reading"] = v
        if v.get("c01"): rec["classifiers"]["C01_session_type"] = {"value": v["c01"], "confidence": "high"}
        if v.get("role"): rec["derived"]["cost_role"] = v["role"]
        rec["notes"] = "[read by worker] " + v.get("note", "")
    return rec

HANDOVER_RE = re.compile(r"handover|hand-over|continue from|pick up where|resum(e|ing) (from|the)|this session is being continued|you are (the )?(new|inheriting)|STATE\.md|rebuilt successor", re.I)

if __name__ == "__main__":
    rows = [json.loads(l) for l in open(feat_path)]
    rows = [r for r in rows if "error" not in r and r.get("first")]
    seen = set(); uniq = []
    for r in sorted(rows, key=lambda r: bool(re.search(r"-(work|workspaces|studies)(-|$)", r["folder"]))):  # prefer real folder over symlink aliases
        if r["sid"] in seen: continue
        seen.add(r["sid"]); uniq.append(r)
    rows = uniq
    rows.sort(key=lambda r: r["first"], reverse=True)   # newest first
    with open(out_path, "w") as fo:
        for r in rows:
            fo.write(json.dumps(record(r), ensure_ascii=False) + "\n")
    print(len(rows), "records written to", out_path)
