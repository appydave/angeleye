/**
 * From what was read in each file to one row per conversation per Mac. Pure: no disk, no clock.
 * The answer depends only on the files' facts, so a run that read nothing new gives the same rows.
 */
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import { readPrompt, withQueuedMessages } from '../services/backfill.service.js';
import { maskText } from '../services/mask.service.js';
import type { Root } from './config.js';

const require = createRequire(import.meta.url);
const reader = require('./reader.cjs') as {
  classify: (
    layout: string,
    rel: string
  ) => { how: 'main' | 'member' | 'agent'; sid: string | null } | null;
  UUID: RegExp;
  FACTS_VERSION: number;
};
export const FACTS_VERSION = reader.FACTS_VERSION;

/** What the reader says about a file, before anything private is taken out. */
export interface RawFacts {
  v: number;
  days: string[];
  first: string | null;
  last: string | null;
  ua: number;
  lines: number;
  bad: number;
  big: number;
  bigNoTime: number;
  sid: string | null;
  cwd: string | null;
  custom: string | null;
  ai: string | null;
  sdkFirst: boolean | null;
  allSdk: boolean;
  appChat: boolean;
  buzz: boolean;
  cands: Record<string, unknown>[];
  moreCands: boolean;
}

/** What is kept for a file. No typed words except the one name, masked and cut. */
export interface Facts {
  /** Which reader made these facts; an older one is read again. */
  v: number;
  days: string[];
  first: string | null;
  last: string | null;
  ua: number;
  lines: number;
  bad: number;
  big: number;
  bigNoTime: number;
  sid: string | null;
  cwd: string | null;
  custom: string | null;
  ai: string | null;
  /** The first thing typed, masked and cut to 80 characters. */
  typed: string | null;
  /** How many of the first four messages were typed ones. */
  messages: number;
  teammate: boolean;
  scripted: boolean;
}

export interface FileRow {
  /** The Mac whose disk holds the file. */
  host: string;
  place: string;
  rel: string;
  size: number;
  gone: boolean;
  facts: Facts | null;
}

export type Kind = 'typed' | 'script' | 'agent' | 'unknown';
export type NameSource = 'custom-title' | 'ai-title' | 'typed';

export interface PlaceRef {
  /** The Mac whose disk holds it. */
  mac: string;
  /** Which place that is: claude, angeleye or store-<folder>. */
  place: string;
  kind: Root['kind'];
  path: string;
  gone: boolean;
}

export interface Conversation {
  mac: string;
  sessionId: string;
  projectDir: string | null;
  project: string | null;
  name: string | null;
  nameSource: NameSource | null;
  started: string;
  lastActive: string;
  days: string[];
  kind: Kind;
  files: number;
  bytes: number;
  places: PlaceRef[];
}

export interface AggregateResult {
  conversations: Conversation[];
  /** Conversations with no user or assistant line at all: counted, not listed. */
  withoutUsableLine: number;
  /** Agent files whose owner could not be found. */
  orphanFiles: number;
}

const NAME_LENGTH = 80;
const TEAMMATE = /<teammate-message\s+teammate_id=/;
const PLACE_ORDER: Record<Root['kind'], number> = { claude: 0, store: 1, angeleye: 2 };

const clean = (text: string) => maskText(text).replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH);

/**
 * Takes what the reader found in a file down to what is kept. The first typed words are masked with the
 * app's own masker and cut to 80 characters; nothing else typed survives, and the raw lines are dropped here.
 * The scripted test is the app's own isScriptedRun, made from facts.
 */
export function distil(raw: RawFacts): Facts {
  // A message typed while Claude was busy is matched against the ordinary ones, as the app does
  const merged = withQueuedMessages(raw.cands);
  const counting = merged.filter((c) => readPrompt(c)?.counts);
  const messages = merged.filter((c) => readPrompt(c) !== null).length;
  let typed: string | null = null;
  for (const cand of counting) {
    const text = clean(readPrompt(cand)?.text ?? '');
    if (text) {
      typed = text;
      break;
    }
  }
  const first = raw.cands[0];
  return {
    v: raw.v,
    days: raw.days,
    first: raw.first,
    last: raw.last,
    ua: raw.ua,
    lines: raw.lines,
    bad: raw.bad,
    big: raw.big,
    bigNoTime: raw.bigNoTime,
    sid: raw.sid,
    cwd: raw.cwd,
    custom: raw.custom ? clean(raw.custom) || null : null,
    ai: raw.ai ? clean(raw.ai) || null : null,
    typed,
    messages: counting.length,
    teammate: !!first && TEAMMATE.test(JSON.stringify(first)),
    scripted:
      raw.sdkFirst === true &&
      raw.allSdk &&
      !raw.appChat &&
      !raw.buzz &&
      !raw.moreCands &&
      messages === 1,
  };
}

/** Typed by David, run by a script, or an agent seat. */
export function kindOf(facts: Facts | null): Kind {
  if (!facts) return 'unknown';
  if (facts.teammate) return 'agent';
  if (facts.scripted) return 'script';
  return facts.messages > 0 ? 'typed' : 'unknown';
}

const dirOf = (rel: string) => rel.split('/')[0] ?? '';

/** `roots` is keyed by `<host>|<place id>`. */
export function aggregate(files: FileRow[], roots: Map<string, Root>): AggregateResult {
  type Group = { mac: string; sid: string; files: (FileRow & { how: string; root: Root })[] };
  const groups = new Map<string, Group>();
  let orphanFiles = 0;

  for (const file of files) {
    const root = roots.get(`${file.host}|${file.place}`);
    if (!root) continue;
    const what = reader.classify(root.layout, file.rel);
    if (!what) continue;
    const sid = what.how === 'agent' ? file.facts?.sid : what.sid;
    if (!sid || !reader.UUID.test(sid)) {
      orphanFiles++;
      continue;
    }
    const key = `${root.origin}|${sid.toLowerCase()}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { mac: root.origin, sid: sid.toLowerCase(), files: [] }));
    group.files.push({ ...file, how: what.how, root });
  }

  const conversations: Conversation[] = [];
  let withoutUsableLine = 0;
  for (const group of groups.values()) {
    const days = new Set<string>();
    let started: string | null = null;
    let lastActive: string | null = null;
    for (const f of group.files) {
      for (const d of f.facts?.days ?? []) days.add(d);
      if (f.facts?.first && (started === null || f.facts.first < started)) started = f.facts.first;
      if (f.facts?.last && (lastActive === null || f.facts.last > lastActive))
        lastActive = f.facts.last;
    }
    if (days.size === 0 || started === null || lastActive === null) {
      withoutUsableLine++;
      continue;
    }

    // The places: one entry for each, with the main file's path, else the conversation's folder
    const byPlace = new Map<string, typeof group.files>();
    for (const f of group.files) {
      const key = `${f.host}|${f.place}`;
      byPlace.set(key, [...(byPlace.get(key) ?? []), f]);
    }
    const places: PlaceRef[] = [];
    let files = 0;
    let bytes = 0;
    for (const list of byPlace.values()) {
      const root = list[0]!.root;
      const main = list.find((f) => f.how === 'main');
      const path = main
        ? `${root.path}/${main.rel}`
        : root.layout === 'projects'
          ? `${root.path}/${dirOf(list[0]!.rel)}/${group.sid}`
          : root.path;
      places.push({
        mac: list[0]!.host,
        place: root.id,
        kind: root.kind,
        path,
        gone: list.every((f) => f.gone),
      });
      const size = list.reduce((a, f) => a + f.size, 0);
      if (size > bytes || (size === bytes && list.length > files)) {
        bytes = size;
        files = list.length;
      }
    }

    places.sort(
      (x, y) =>
        PLACE_ORDER[x.kind] - PLACE_ORDER[y.kind] ||
        x.mac.localeCompare(y.mac) ||
        x.place.localeCompare(y.place)
    );

    // Name, kind and folder come from the main files, the one active latest first
    const mains = group.files
      .filter((f) => f.how === 'main' && f.facts)
      .sort(
        (a, b) =>
          (b.facts?.last ?? '').localeCompare(a.facts?.last ?? '') ||
          PLACE_ORDER[a.root.kind] - PLACE_ORDER[b.root.kind]
      );
    const best = mains[0]?.facts ?? null;
    let name: string | null = null;
    let nameSource: NameSource | null = null;
    const custom = mains.find((f) => f.facts?.custom)?.facts?.custom;
    const ai = mains.find((f) => f.facts?.ai)?.facts?.ai;
    if (custom) [name, nameSource] = [custom, 'custom-title'];
    else if (ai) [name, nameSource] = [ai, 'ai-title'];
    else {
      for (const f of mains) {
        const typed = f.facts?.typed;
        if (typed) {
          [name, nameSource] = [typed, 'typed'];
          break;
        }
      }
    }

    const cwd =
      mains.find((f) => f.facts?.cwd)?.facts?.cwd ??
      group.files.find((f) => f.facts?.cwd)?.facts?.cwd ??
      null;
    const folder = group.files.find((f) => f.root.layout === 'projects');
    const projectDir = cwd;
    const project = cwd ? basename(cwd) || cwd : folder ? dirOf(folder.rel) : null;

    conversations.push({
      mac: group.mac,
      sessionId: group.sid,
      projectDir,
      project,
      name: name || null,
      nameSource: name ? nameSource : null,
      started,
      lastActive,
      days: [...days].sort(),
      kind: kindOf(best),
      files,
      bytes,
      places,
    });
  }
  conversations.sort(
    (a, b) => a.mac.localeCompare(b.mac) || a.sessionId.localeCompare(b.sessionId)
  );
  return { conversations, withoutUsableLine, orphanFiles };
}
