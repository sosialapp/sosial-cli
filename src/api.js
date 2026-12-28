import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { loadKey } from './config.js';

export const VERSION = '0.1.0';
export const CONSOLE_URL = 'https://api.sosial.app/console';

const TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.pdf': 'application/pdf',
};

export class ApiError extends Error {
  constructor(message, { code, hint, status } = {}) {
    super(message);
    this.code = code;
    this.hint = hint;
    this.status = status;
  }
}

export function baseUrl() {
  return (process.env.SOSIAL_API_URL || 'https://api.sosial.app/v2').replace(/\/+$/, '');
}

/** One API call. `query` values that are undefined are left out. */
export async function call(method, path, { body, query, key, idempotencyKey } = {}) {
  const token = key ?? (await loadKey());
  if (!token) {
    throw new ApiError('No API key.', { code: 'no_key', hint: `Run "sosial login" or set SOSIAL_API_KEY. Keys are made at ${CONSOLE_URL}` });
  }
  if (token.startsWith('sos_live_')) {
    throw new ApiError('This is a sosial.app team key. This tool uses the API at api.sosial.app.', {
      code: 'wrong_key',
      hint: `Make an API key at ${CONSOLE_URL}, or add https://sosial.app/api/mcp to your AI app to use your sosial.app team.`,
    });
  }
  const url = new URL(baseUrl() + (path.startsWith('/') ? path : `/${path}`));
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') url.searchParams.set(name, String(value));
  }
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': `sosial-cli/${VERSION}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (e) {
    throw new ApiError(`Could not reach ${url.host}: ${e.cause?.message ?? e.message}`, { code: 'network_error' });
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(`Unexpected answer (HTTP ${res.status}).`, { code: 'bad_response', status: res.status });
  }
  // A post that fails the check answers 422 with the reasons, not an error.
  if (!res.ok && data.valid !== false) {
    throw new ApiError(data.error ?? `HTTP ${res.status}`, { code: data.code, hint: data.hint, status: res.status });
  }
  return data;
}

/** Uploads a local file and returns its media id. */
export async function uploadFile(file) {
  const contentType = TYPES[extname(file).toLowerCase()];
  if (!contentType) throw new ApiError(`Unknown file type: ${file}`, { code: 'bad_file', hint: `Use ${Object.keys(TYPES).join(', ')}` });
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new ApiError(`File not found: ${file}`, { code: 'bad_file' });
  const media = await call('POST', '/media', { body: { filename: basename(file), contentType, bytes: info.size } });
  const blob = await openAsBlob(file);
  const { upload } = media;
  const pieces = upload.mode === 'multipart'
    ? upload.parts.map((part, i) => ({ url: part.url, data: blob.slice(i * upload.partSize, (i + 1) * upload.partSize) }))
    : [{ url: upload.url, data: blob, headers: upload.headers }];
  for (const piece of pieces) {
    const res = await fetch(piece.url, { method: 'PUT', headers: piece.headers, body: piece.data });
    if (!res.ok) throw new ApiError(`Upload failed for ${file} (HTTP ${res.status}).`, { code: 'upload_failed', status: res.status });
  }
  await call('POST', `/media/${media.id}/complete`);
  return media.id;
}

/** Turns account ids, usernames or network names into API targets. */
export function pickTargets(accounts, wanted) {
  const targets = new Map();
  for (const raw of wanted) {
    const name = raw.trim().replace(/^@/, '').toLowerCase();
    if (!name) continue;
    const network = name === 'x' ? 'twitter' : name === 'tiktok' ? /^tiktok/ : name;
    const found = accounts.filter((a) => a.id === name
      || (a.username ?? '').replace(/^@/, '').toLowerCase() === name
      || (network instanceof RegExp ? network.test(a.platform) : a.platform === network));
    if (!found.length) throw new ApiError(`No connected account matches "${raw}".`, { code: 'no_account', hint: 'Run "sosial accounts" to see them.' });
    if (found.length > 1) {
      throw new ApiError(`"${raw}" matches ${found.length} accounts.`, {
        code: 'many_accounts',
        hint: `Use an id: ${found.map((a) => `${a.id} (${a.platform} ${a.username})`).join(', ')}`,
      });
    }
    targets.set(found[0].id, { platform: found[0].platform, accountId: found[0].id });
  }
  if (!targets.size) throw new ApiError('Say where to post.', { code: 'no_account', hint: 'Add --to with an account id, a username or a network.' });
  return [...targets.values()];
}

export const createPost = (body, idempotencyKey = randomUUID()) => call('POST', '/posts', { body, idempotencyKey });
