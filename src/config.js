import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function configPath() {
  const base = process.env.XDG_CONFIG_HOME
    || (process.platform === 'win32' && process.env.APPDATA)
    || join(homedir(), '.config');
  return join(base, 'sosial', 'config.json');
}

/** The key from the environment, else the one saved by "sosial login". */
export async function loadKey() {
  const env = (process.env.SOSIAL_API_KEY || process.env.SOSIAL_PAYG_KEY || '').trim();
  if (env) return env;
  try {
    return JSON.parse(await readFile(configPath(), 'utf8')).apiKey || null;
  } catch {
    return null;
  }
}

export async function saveKey(apiKey) {
  await mkdir(dirname(configPath()), { recursive: true, mode: 0o700 });
  await writeFile(configPath(), `${JSON.stringify({ apiKey }, null, 2)}\n`, { mode: 0o600 });
}

export const forgetKey = () => rm(configPath(), { force: true });
