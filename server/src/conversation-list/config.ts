import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const macSchema = z.object({
  /** The name shown on the page. */
  label: z.string().min(1).optional(),
  /** How to reach this Mac over ssh. Leave out for the Mac the refresh runs on. */
  ssh: z.string().min(1).optional(),
  /** Where `node` is on that Mac, when ssh's own path does not find it. */
  node: z.string().min(1).optional(),
  /** Daily-copy or old-store folders on this Mac: folder name under claude-transcript-store → the Mac its conversations came from. */
  stores: z.record(z.string(), z.string()).default({}),
  /** False when AngelEye's full copies are not expected on this Mac. */
  angeleye: z.boolean().default(true),
});

const configSchema = z.object({
  /** Which Mac this is. A setting, never guessed. */
  thisMac: z.string().min(1),
  listPath: z.string().min(1).optional(),
  macs: z.record(z.string(), macSchema),
});

export type MacConfig = z.infer<typeof macSchema>;
export type ListConfig = z.infer<typeof configSchema>;

export interface Root {
  /** Also the name of the place in the list: claude, angeleye, or store-<folder>. */
  id: string;
  kind: 'claude' | 'store' | 'angeleye';
  path: string;
  layout: 'projects' | 'flat';
  /** The Mac a conversation found here came from. */
  origin: string;
  /** A place that should have conversations: none found is an error. */
  expect: boolean;
}

export const defaultListPath = () =>
  process.env.CONVERSATION_LIST_PATH ??
  join(homedir(), '.local/share/conversation-list/list.sqlite');

export const defaultConfigPath = () =>
  process.env.CONVERSATION_LIST_CONFIG ?? join(homedir(), '.config/conversation-list/config.json');

export function parseConfig(text: string): ListConfig {
  const config = configSchema.parse(JSON.parse(text));
  if (!config.macs[config.thisMac]) throw new Error(`thisMac "${config.thisMac}" is not in macs`);
  return config;
}

export function loadConfig(path = defaultConfigPath()): ListConfig {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(
      `No config at ${path}. Copy conversation-list.example.json there and put in your own Macs.`
    );
  }
  return parseConfig(text);
}

/** The places read on one Mac: Claude's own folder, its daily-copy folders, and AngelEye's full copies. */
export function rootsFor(macId: string, config: ListConfig): Root[] {
  const mac = config.macs[macId];
  if (!mac) throw new Error(`unknown Mac ${macId}`);
  const roots: Root[] = [
    {
      id: 'claude',
      kind: 'claude',
      path: '~/.claude/projects',
      layout: 'projects',
      origin: macId,
      expect: true,
    },
  ];
  for (const [folder, origin] of Object.entries(mac.stores)) {
    roots.push({
      id: `store-${folder}`,
      kind: 'store',
      path: `~/claude-transcript-store/${folder}/projects`,
      layout: 'projects',
      origin,
      expect: true,
    });
  }
  if (mac.angeleye) {
    roots.push({
      id: 'angeleye',
      kind: 'angeleye',
      path: '~/.claude/angeleye/raw-transcripts',
      layout: 'flat',
      origin: macId,
      expect: true,
    });
  }
  return roots;
}
