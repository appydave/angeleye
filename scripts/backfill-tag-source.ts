/**
 * One-time backfill: stamp `source` on every existing SessionTag.
 *
 * - Sessions classified by the LLM in this conversation → source: 'llm'
 * - All other tags → source: 'migrated'
 *
 * After this runs, demote-stale-llm-tags.ts can safely target
 * source === 'migrated' tags only.
 *
 * Idempotent — safe to re-run. Existing source values are preserved.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import type { SessionTag } from '@appystack/shared';

const REGISTRY_PATH = path.join(os.homedir(), '.claude/angeleye/registry.json');

// Session IDs (8-char prefixes) we LLM-classified across the three batches in
// this conversation. Order: batch 1 (28) + batch 2 (27) + batch 3 (92) = 147.
const LLM_TOUCHED_IDS = [
  // Batch 1
  '5e0012fb',
  '5e0017a5',
  '5e000808',
  '5e001f60',
  '5e00003f',
  '5e00017b',
  '5e0010d0',
  '5e000fe5',
  '5e001ea5',
  '5e001f5c',
  '5e0004b5',
  '5e000184',
  '5e0003cc',
  '5e0003de',
  '5e00050a',
  '5e000545',
  '5e0005cc',
  '5e00079d',
  '5e0008a6',
  '5e000b24',
  '5e000ba9',
  '5e000c28',
  '5e000d26',
  '5e000f62',
  '5e0010ed',
  '5e001234',
  '5e0018b8',
  '5e001cd9',
  // Batch 2
  '5e00233a',
  '5e001a01',
  '5e000185',
  '5e001485',
  '5e001983',
  '5e001d6e',
  '5e00225c',
  '5e001aa5',
  '5e0002fc',
  '5e000374',
  '5e00126a',
  '5e001cdb',
  '5e001fdc',
  '5e00247a',
  '5e00222e',
  '5e000b0b',
  '5e0013ec',
  '5e000063',
  '5e000067',
  '5e000132',
  '5e000286',
  '5e0002bf',
  '5e0002d8',
  '5e0002f6',
  '5e00036e',
  '5e00055f',
  '5e00057c',
  // Batch 3 (the 92 changes from the most recent batch)
  '5e0006fe',
  '5e000700',
  '5e0009c5',
  '5e0009d5',
  '5e000a74',
  '5e000c11',
  '5e000c18',
  '5e000d5d',
  '5e000d82',
  '5e000dab',
  '5e000dd4',
  '5e000dde',
  '5e000e75',
  '5e000e78',
  '5e000feb',
  '5e0011b1',
  '5e0012ee',
  '5e001400',
  '5e001550',
  '5e0015b8',
  '5e001750',
  '5e0017e8',
  '5e00188f',
  '5e001a23',
  '5e001a65',
  '5e001bf5',
  '5e001d0a',
  '5e001d38',
  '5e001d96',
  '5e001e7c',
  '5e001f28',
  '5e002121',
  '5e002170',
  '5e002173',
  '5e0021bd',
  '5e0023da',
  '5e0024d2',
  '5e0024ed',
  '5e00253e',
  '5e0025ae',
  '5e002682',
  '5e0017e9',
  '5e0000b3',
  '5e0005e9',
  '5e0008cd',
  '5e000fca',
  '5e0019c2',
  '5e001c65',
  '5e0020a7',
  '5e002423',
  '5e00180a',
  '5e000116',
  '5e0016c9',
  '5e00008d',
  '5e001f78',
  '5e002261',
  '5e00000e',
  '5e0000cd',
  '5e0001ee',
  '5e000699',
  '5e000dba',
  '5e000de0',
  '5e000f5a',
  '5e00120a',
  '5e00143e',
  '5e001508',
  '5e0018b3',
  '5e001b2c',
  '5e001cea',
  '5e001cfb',
  '5e001dcc',
  '5e001e15',
  '5e001f81',
  '5e001fab',
  '5e0020ca',
  '5e002367',
  '5e002480',
  '5e002501',
  '5e00257e',
  '5e00020d',
  '5e00044a',
  '5e000500',
  '5e0008fa',
  '5e000b89',
  '5e000c80',
  '5e000f9d',
  '5e00102d',
  '5e00127b',
  '5e00196a',
  '5e001ab0',
  '5e001ab9',
  '5e0020ce',
];

const llmSet = new Set(LLM_TOUCHED_IDS);

const reg: Record<string, { session_tags?: SessionTag[] }> = JSON.parse(
  fs.readFileSync(REGISTRY_PATH, 'utf8')
);

let llm = 0,
  migrated = 0,
  alreadyStamped = 0,
  noTags = 0,
  llmIdsNotFound = 0;
const llmIdsSeen = new Set<string>();

for (const [fullId, entry] of Object.entries(reg)) {
  const tags = entry.session_tags;
  if (!tags || tags.length === 0) {
    noTags++;
    continue;
  }
  const prefix = fullId.slice(0, 8);
  const isLlm = llmSet.has(prefix);
  if (isLlm) llmIdsSeen.add(prefix);

  let stampedAny = false;
  let preStamped = false;
  for (const t of tags) {
    if (t.source) {
      preStamped = true;
      continue;
    }
    t.source = isLlm ? 'llm' : 'migrated';
    stampedAny = true;
  }

  if (stampedAny) {
    if (isLlm) llm++;
    else migrated++;
  } else if (preStamped) {
    alreadyStamped++;
  }
}

for (const id of LLM_TOUCHED_IDS) {
  if (!llmIdsSeen.has(id)) llmIdsNotFound++;
}

fs.writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2));

console.log('Source-field backfill complete');
console.log(`  Stamped 'llm':       ${llm}`);
console.log(`  Stamped 'migrated':  ${migrated}`);
console.log(`  Already stamped:     ${alreadyStamped}`);
console.log(`  No tags:             ${noTags}`);
console.log(`  LLM IDs not in registry: ${llmIdsNotFound} (suspicious if > 0)`);
