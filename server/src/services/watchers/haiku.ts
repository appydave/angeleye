/** Haiku through the Claude subscription: a trimmed `claude -p`, no API key anywhere. */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelReply {
  text: string;
  tokens_in: number;
  tokens_cached: number;
  tokens_out: number;
  cost_usd: number;
}

export type AskModel = (system: string, input: string, timeoutMs: number) => Promise<ModelReply>;

export class ModelTimeout extends Error {}

// Same trimming as appyrigs/tools/shell/claude-lean, plus no tools, no skills, no transcript.
// --setting-sources project,local also drops user hooks, so AngelEye never records itself.
export const CLAUDE_ARGS = [
  '-p',
  '--model',
  'haiku',
  '--setting-sources',
  'project,local',
  '--strict-mcp-config',
  '--no-session-persistence',
  '--disable-slash-commands',
  '--tools',
  '',
  '--output-format',
  'json',
];

export function parseReply(stdout: string): ModelReply {
  const j = JSON.parse(stdout) as {
    is_error?: boolean;
    result?: string;
    total_cost_usd?: number;
    usage?: Record<string, number>;
  };
  if (j.is_error || typeof j.result !== 'string') {
    throw new Error(`claude: ${String(j.result ?? 'no result').slice(0, 200)}`);
  }
  const u = j.usage ?? {};
  return {
    text: j.result,
    tokens_in: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    tokens_cached: u.cache_read_input_tokens ?? 0,
    tokens_out: u.output_tokens ?? 0,
    cost_usd: j.total_cost_usd ?? 0,
  };
}

export const askHaiku: AskModel = (system, input, timeoutMs) =>
  new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    // A server started from inside a Claude session must not hand that session to the child.
    for (const k of Object.keys(env)) if (/^CLAUDE(CODE|_CODE_|_PID)/.test(k)) delete env[k];
    const child = spawn('claude', [...CLAUDE_ARGS, '--system-prompt', system], {
      cwd: tmpdir(),
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelTimeout(`claude timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        resolve(parseReply(out));
      } catch (e) {
        reject(new Error(`claude exit ${code}: ${err.slice(0, 200) || (e as Error).message}`));
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
