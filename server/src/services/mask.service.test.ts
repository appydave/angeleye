/** Every case of secret-guard's test_secret_guard.py. All values are made up and joined at run time. */
import { describe, it, expect, vi } from 'vitest';
import { COULD_NOT_MASK, MASK, mask, maskOrBlank, maskText } from './mask.service.js';
import { logger } from '../config/logger.js';

const V = 'FAKE' + '0123456789abcdef'; // 20 chars, letters and digits
const has = (value: unknown) => JSON.stringify(value).includes(V);

describe('maskText', () => {
  it('masks each prefixed key and keeps the prefix and the words round it', () => {
    const prefixes = ['sk-ant-' + 'oat01-', 'sk-', 'sk-proj-', 'ghp_', 'github_pat_', 'gsk_'];
    for (const prefix of [...prefixes, 'xoxb-']) {
      const out = maskText('x ' + prefix + V + 'ABCD y');
      expect(out, prefix).not.toContain(V);
      expect(out.startsWith('x ') && out.endsWith(' y'), prefix).toBe(true);
    }
    expect(maskText('AKIA' + 'FAKE012345678901')).toBe('AKIA[MASKED]');
  });

  it('masks a value under a secret name', () => {
    for (const s of [
      'CLAUDE_CODE_OAUTH_TOKEN=' + V,
      'export DB_PASSWORD="' + V + '"',
      '{"token": "' + V + '"}',
      '"apiKey":"' + V + '"',
      "'client_secret': '" + V + "'",
      '{\\"api_key\\": \\"' + V + '\\"}',
      "MY_API_KEY = '" + V + "'",
      "ssh m2 'X_TOKEN=" + V + " node t.js'",
      '?access_token=' + V + '&a=1',
    ]) {
      const out = maskText(s);
      expect(out, s.replace(V, 'V')).not.toContain(V);
      expect(out).toContain(MASK);
    }
  });

  it('keeps the name', () => {
    expect(maskText('GH_TOKEN=' + V + ' node')).toBe('GH_TOKEN=[MASKED] node');
    expect(maskText('"token": "' + V + '", "port": 1')).toBe('"token": "[MASKED]", "port": 1');
  });

  it('leaves alone what is not a secret', () => {
    for (const s of [
      '3f9a1c2e7b4d8a6f0c5e9b1d2a7f4c8e6b0d3a95',
      'qitem-20261224001522-228f2a81bb87729d',
      'session_id: 4bb49655-966a-4c06-ad6c-9d0e5bbc45f7',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'echo $API_KEY',
      'API_KEY=$OPENAI_API_KEY_2',
      'TOKEN=$(cat /tmp/x1234567890abcdef)',
      'TOKEN=${MY_TOKEN_2_FROM_ENV}',
      'const token = process.env.CLAUDE_CODE_OAUTH_TOKEN2;',
      'token=config.auth.refreshToken2;',
      'token=getTokenFromStore2(user)',
      'GITHUB_TOKEN=<your-token-here-1234567>',
      'SECRET=/Users/x/dev/secret2/file',
      '"max_tokens": 200000000000000000',
      'input_tokens=1234567890123456',
      'task-list-for-the-2026-Release-notes',
      'disk-sweep-2026-12-24-Report-Final',
      'brainiac/risk-register-20261224.md',
    ]) {
      expect(maskText(s)).toBe(s);
    }
  });

  it('keeps place markers, but not a real key under a harmless name', () => {
    const u = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
    const names = ['resumeToken', 'resume_token', 'nextPageToken', 'next_page_token'];
    for (const k of [...names, 'pageToken', 'syncToken']) {
      for (const s of [`"${k}": "${u}"`, `${k}=${u}`]) expect(maskText(s)).toBe(s);
      expect(mask({ [k]: u })).toEqual({ [k]: u });
    }
    expect(has(mask({ resumeToken: 'sk-ant-' + V }))).toBe(false);
  });

  it('masks a bearer value, not the word', () => {
    expect(maskText('Authorization: Bearer ' + V)).toBe('Authorization: Bearer [MASKED]');
    for (const s of [
      'the bearer of internationalisation news',
      'Bearer $API_TOKEN_2_FROM_ENV',
      'Bearer ${TOKEN_NUMBER_2_HERE}',
    ]) {
      expect(maskText(s)).toBe(s);
    }
  });

  it('gives the same answer twice', () => {
    const once = maskText('A_TOKEN=' + V + ' sk-ant-' + V);
    expect(maskText(once)).toBe(once);
  });

  it('masks a key glued to another in one go, so masked text stays as it is', () => {
    const glued = 'AKIA' + 'FAKE012345678901' + 'ghp_' + V + 'abcd';
    expect(maskText(glued)).toBe('AKIA[MASKED]ghp_[MASKED]');
    expect(maskText(maskText(glued))).toBe(maskText(glued));
  });

  it('masks the added key formats and keeps the prefix', () => {
    const h = '0123456789abcdef'.repeat(3); // 48 hex
    const b = 'Ab1'.repeat(12); // 36
    for (const [prefix, v] of [
      ['npm_', b],
      ['sk_', h],
      ['sk_' + 'live_', b],
      ['AIza', b.slice(0, 35)],
      ['tskey-' + 'auth-', b],
      ['eyJ', b + '.eyJ' + b + '.' + b],
    ]) {
      expect(maskText('x ' + prefix + v + ' y'), prefix).toBe('x ' + prefix + '[MASKED] y');
    }
  });

  it('masks the added named forms', () => {
    for (const [s, want] of [
      ['x-api-key: ' + V, 'x-api-key: [MASKED]'],
      ['token: ' + V, 'token: [MASKED]'],
      ['run --token ' + V + ' now', 'run --token [MASKED] now'],
      ['x --session-token ' + V, 'x --session-token [MASKED]'],
      ['x --github-token ' + V, 'x --github-token [MASKED]'],
      ['x --page-api-key ' + V, 'x --page-api-key [MASKED]'],
      ["run --api-key '" + V + "'", "run --api-key '[MASKED]'"],
      ['https://bob:' + V + '@example.com/x', 'https://bob:[MASKED]@example.com/x'],
    ]) {
      expect(maskText(s!)).toBe(want);
    }
  });

  it('leaves alone ids, references, place-marker flags and relative paths', () => {
    const u = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
    for (const s of [
      'token: ' + u,
      '--session-token ' + u,
      'token: string | undefined',
      'npm_config_user_agent',
      'http://100.82.235.39:7150/a@b',
      'https://bob:${PASS_WORD_2}@h.com',
      '--token $TOKEN_FOR_M2_HOST',
      '--page-token ' + V,
      '--next-page-token ' + V,
      '--resume-token ' + V,
      '--sync-token ' + V,
      '--continuation-token ' + V,
      '--cursor-token ' + V,
      'secret: docs/planning/2026-12-24-plan.md',
      '--token runs/a1/token-file-2026.txt',
      'sk_buff_alloc_2_times_in_kernel',
      'token: 200000 input, 4096 output',
    ]) {
      expect(maskText(s)).toBe(s);
    }
  });

  it('masks a key straight after an escaped line break or tab, also in nested JSON', () => {
    const b = 'FAKE0123456789abcdef' + 'FAKE0123456789ab';
    for (const prefix of ['npm_', 'gsk_', 'ghp_', 'sk-ant-' + 'oat01-']) {
      for (const esc of ['\\n', '\\r', '\\t', '\\\\n']) {
        const alone = 'my key' + esc + prefix + b;
        const nested = JSON.stringify({ stdout: '{"prompt": "' + alone + '"}' });
        for (const s of [alone, nested]) {
          expect(maskText(s), prefix + esc).not.toContain(b);
          expect(maskText(s), prefix + esc).toContain(MASK);
        }
      }
    }
    expect(maskText('xnpm_' + b)).toBe('xnpm_' + b); // still not inside a word
  });

  it('stays quick on hostile text', () => {
    for (const text of [
      'x\n'.repeat(15000),
      'token secret password api_key '.repeat(1000),
      'sk-'.repeat(10000),
      ('A_TOKEN=' + V + '\n').repeat(1000),
      'A'.repeat(200_000),
      '"'.repeat(200_000),
      'token='.repeat(30_000),
      'token' + ' '.repeat(200_000),
      'token="' + 'a'.repeat(200_000),
      'a.'.repeat(100_000),
      '://a:'.repeat(20_000) + 'a'.repeat(200_000),
      '--' + 'a-'.repeat(100_000),
      'eyJ'.repeat(60_000),
      '.eyJ'.repeat(50_000),
      'token:' + ' '.repeat(200_000),
    ]) {
      const from = performance.now();
      maskText(text);
      expect(performance.now() - from, text.slice(0, 12)).toBeLessThan(1000);
    }
  });
});

describe('mask', () => {
  it('gives the same shape back', () => {
    const bash = { stdout: 'A_TOKEN=' + V, stderr: '', interrupted: false, isImage: false };
    expect(mask(bash)).toEqual({ ...bash, stdout: 'A_TOKEN=[MASKED]' });
    const read = {
      type: 'text',
      file: { filePath: '/x', content: '"token":"' + V + '"', numLines: 1 },
    };
    expect(mask(read)).toMatchObject({ file: { numLines: 1 } });
    expect(has(mask(read))).toBe(false);
    expect(mask([{ type: 'text', text: 'ghp_' + V + 'abcd' }])).toEqual([
      { type: 'text', text: 'ghp_[MASKED]' },
    ]);
    expect(mask({ token: V })).toEqual({ token: MASK });
  });

  it('leaves images and other base64 alone, but not text that is only called data', () => {
    const image = 'iVBORw0KGgo/AKIA' + 'FAKE012345678901+/'.repeat(20) + '==';
    expect(mask({ source: { type: 'base64', data: image } })).toEqual({
      source: { type: 'base64', data: image },
    });
    expect(mask({ base64: image })).toEqual({ base64: image });
    expect(has(mask({ data: '{"token": "' + V + '"}' }))).toBe(false);
    expect(has(mask({ data: 'ghp_' + V + 'abcd' }))).toBe(false);
  });

  it('leaves what it has nothing to say about', () => {
    const clean = { stdout: 'hello', n: 1, ok: true, none: null, list: ['a'] };
    expect(mask(clean)).toEqual(clean);
    for (const bad of ['', null, undefined, 5, [1], {}, { persistedOutputPath: 5 }]) {
      expect(mask(bad)).toEqual(bad);
    }
  });
});

describe('maskOrBlank', () => {
  it('keeps a list a list when it has to blank it', () => {
    let deep: unknown = 'x';
    for (let i = 0; i < 200_000; i++) deep = [deep];
    vi.spyOn(logger, 'error').mockImplementationOnce(() => undefined);
    const out = maskOrBlank([{ id: '1', event: 'stop', last_message: 'hello', payload: { deep } }]);
    expect(out).toEqual([
      { id: '1', event: 'stop', last_message: COULD_NOT_MASK, payload: COULD_NOT_MASK },
    ]);
  });

  it('blanks the texts, keeps the ids, and logs without them when masking fails', () => {
    let deep: unknown = 'A_TOKEN=' + V;
    for (let i = 0; i < 200_000; i++) deep = [deep];
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const out = maskOrBlank({
      session_id: 's1',
      cwd: '/made/up',
      prompt: 'A_TOKEN=' + V,
      tool_response: deep,
      duration_ms: 3,
    });
    expect(out).toEqual({
      session_id: 's1',
      cwd: '/made/up',
      prompt: COULD_NOT_MASK,
      tool_response: COULD_NOT_MASK,
      duration_ms: 3,
    });
    expect(log).toHaveBeenCalled();
    expect(has(log.mock.calls)).toBe(false);
    log.mockRestore();
  });
});
