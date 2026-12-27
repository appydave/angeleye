#!/usr/bin/env node
// Keeps study output and session text out of this public repo.
//   node scripts/check-study-output.mjs --staged   (pre-commit: files about to be committed)
//   node scripts/check-study-output.mjs --all      (CI: every tracked file)
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const PRIVATE_HOME = '~/dev/appyrigs/runs/angeleye-study/';
const FOLDERS =
  /^(analysis|docs\/planning|docs\/intelligence|docs\/observations|scripts\/precomputed|memory|\.paperclip|\.claude\/projects)\/|^scripts\/w[^/]*-session-ids\.txt$|^(zz-planted\.json|x\.md|AngelFeedback\.md)$/;
const DUMPS = /\.(jsonl|bak)$|\.bak-[^/]*$/;
const MARKS = [/"sessionId"\s*:/, /"transcript_path"\s*:/, /\.claude\/projects\/-/];
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const MAX_IDS = 3;
const SKIP = /(^|\/)package-lock\.json$/;
const ALLOW_FILE = 'scripts/check-study-output.allow';

const mode = process.argv[2];
if (mode !== '--staged' && mode !== '--all') {
  console.error('usage: check-study-output.mjs --staged | --all');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 256 * 1024 * 1024 });
const list = (...args) =>
  git(...args)
    .toString('utf8')
    .split('\0')
    .filter(Boolean);

const allow = new Set(
  existsSync(ALLOW_FILE)
    ? readFileSync(ALLOW_FILE, 'utf8')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))
    : []
);

const files =
  mode === '--staged'
    ? list('diff', '--cached', '--name-only', '--no-renames', '--diff-filter=AM', '-z')
    : list('ls-files', '-z');

const problems = [];
for (const file of files) {
  if (FOLDERS.test(file)) {
    problems.push(`${file}: this folder or file holds study output`);
    continue;
  }
  if (allow.has(file) || SKIP.test(file)) continue;
  if (DUMPS.test(file)) {
    problems.push(`${file}: .jsonl and .bak files are session dumps or backups`);
    continue;
  }
  let text;
  try {
    text = git('cat-file', 'blob', `:${file}`).toString('utf8');
  } catch {
    continue;
  }
  if (MARKS.some((m) => m.test(text))) {
    problems.push(`${file}: looks like it holds a session transcript`);
    continue;
  }
  const ids = new Set(
    (text.match(UUID) ?? [])
      .map((id) => id.toLowerCase())
      .filter((id) => new Set(id.replaceAll('-', '')).size > 6)
  );
  if (ids.size > MAX_IDS) {
    problems.push(`${file}: ${ids.size} session ids in one file (limit ${MAX_IDS})`);
  }
}

if (problems.length) {
  console.error('\nCommit refused: this repo is public, and session text must not go in it.\n');
  for (const p of problems) console.error(`  ${p}`);
  console.error(`\nStudy output goes in the private folder instead: ${PRIVATE_HOME}`);
  console.error(
    `A test that really needs such content: use made-up values, then add it to ${ALLOW_FILE}\n`
  );
  process.exit(1);
}
