import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { ApiError, CONSOLE_URL, VERSION, call, createPost, pickTargets, uploadFile } from './api.js';
import { configPath, forgetKey, saveKey } from './config.js';
import { serveMcp } from './mcp.js';

const HELP = `sosial ${VERSION}
Post to your social accounts from the terminal. https://api.sosial.app

Usage
  sosial login                          Save your API key (made at ${CONSOLE_URL})
  sosial logout                         Forget the saved key
  sosial me                             Account and wallet balance
  sosial profiles [create <name>]       List or create profiles
  sosial connect <network> --profile <id>
                                        Get a link to connect an account
  sosial accounts                       List connected accounts
  sosial post <text> --to <accounts>    Save a draft, or publish with --now
  sosial posts [id]                     List posts, or read one
  sosial delete <post id>               Delete a post from Sosial
  sosial comments                       List new comments
  sosial reply <comment id> <text>      Reply in public
  sosial api <METHOD> <path> [--data <json>]
                                        Call any endpoint
  sosial mcp                            Run the MCP server for AI apps

Options for post
  --to <list>       Account ids, usernames or networks, split by commas
  --media <file>    A file or a public link. Repeat it for more
  --now             Publish now
  --at <time>       Schedule, for example 2027-01-10T09:00
  --tz <zone>       Time zone for --at, for example Asia/Kuala_Lumpur
  --title <text>    Title, for YouTube and Pinterest
  --board <id>      Pinterest board
  --privacy <who>   Who sees a TikTok post: everyone, friends or me
  --check           Show problems and the price. Nothing is saved

Other options
  --json            Print the raw answer
  --limit <n>       How many to list

Without --now or --at, a post is saved as a draft.
Docs: https://api.sosial.app/docs`;

const OPTIONS = {
  to: { type: 'string' }, media: { type: 'string', multiple: true }, now: { type: 'boolean' }, at: { type: 'string' },
  tz: { type: 'string' }, title: { type: 'string' }, board: { type: 'string' }, privacy: { type: 'string' }, check: { type: 'boolean' },
  profile: { type: 'string' }, data: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
};

const TIKTOK_PRIVACY = { everyone: 'PUBLIC_TO_EVERYONE', friends: 'MUTUAL_FOLLOW_FRIENDS', me: 'SELF_ONLY' };

class UsageError extends Error {}
const need = (value, message) => {
  if (!value) throw new UsageError(message);
  return value;
};

function table(rows, empty) {
  if (!rows.length) return empty;
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? '').length)));
  return rows.map((r) => r.map((cell, i) => String(cell ?? '').padEnd(widths[i])).join('  ').trimEnd()).join('\n');
}

const oneLine = (text, max = 60) => {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 3)}...` : flat;
};

function showPost(post) {
  const lines = [`${post.id}  ${post.status}${post.scheduledFor ? `  ${post.scheduledFor}` : ''}`];
  for (const t of post.platforms ?? []) lines.push(`  ${t.platform}  ${t.status}  ${t.errorMessage ?? t.platformPostUrl ?? ''}`.trimEnd());
  for (const w of post.warnings ?? []) lines.push(`  Warning: ${typeof w === 'string' ? w : JSON.stringify(w)}`);
  return lines.join('\n');
}

/** Reads the key without showing it on screen. Works with a pipe too. */
function askKey() {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: process.stdin.isTTY });
    process.stderr.write(`Make a key at ${CONSOLE_URL}\nPaste it here (it stays hidden): `);
    if (process.stdin.isTTY) rl._writeToOutput = () => {};
    let answered = false;
    rl.once('line', (line) => { answered = true; rl.close(); process.stderr.write('\n'); resolve(line.trim()); });
    rl.once('close', () => { if (!answered) resolve(''); });
  });
}

async function buildPost(text, o) {
  if (o.now && o.at) throw new UsageError('Use --now or --at, not both.');
  const media = o.media ?? [];
  need(text || media.length, 'Write something to post, or add --media.');
  const { accounts } = await call('GET', '/accounts');
  const platforms = pickTargets(accounts, need(o.to, 'Add --to with an account id, a username or a network.').split(','))
    .map((t) => {
      const extra = {
        ...(o.title && ['youtube', 'pinterest'].includes(t.platform) ? { title: o.title } : {}),
        ...(o.board && t.platform === 'pinterest' ? { boardId: o.board } : {}),
        ...(t.platform.startsWith('tiktok') ? { privacy_level: need(TIKTOK_PRIVACY[o.privacy], 'TikTok needs --privacy everyone, friends or me.') } : {}),
      };
      return Object.keys(extra).length ? { ...t, platformSpecificData: extra } : t;
    });
  const links = media.filter((m) => /^https?:\/\//i.test(m));
  const files = media.filter((m) => !links.includes(m));
  if (links.length && files.length) throw new UsageError('Use files or links for --media, not both in one post.');
  const body = { content: text, platforms };
  if (o.title) body.title = o.title;
  if (o.now) Object.assign(body, { publishNow: true, wait: true });
  if (o.at) body.scheduledFor = o.at;
  if (o.tz) body.timezone = o.tz;
  if (links.length) {
    body.mediaItems = links.map((url) => ({ type: /\.(mp4|mov|webm)(\?|$)/i.test(url) ? 'video' : 'image', url }));
  }
  if (files.length) {
    if (o.check) throw new UsageError('--check works with links, not files. Nothing was uploaded.');
    body.mediaIds = [];
    for (const file of files) body.mediaIds.push(await uploadFile(file));
  }
  return body;
}

async function run(command, args, o) {
  const limit = o.limit;
  switch (command) {
    case 'login': {
      const key = need(await askKey(), 'No key given.');
      const me = await call('GET', '/me', { key });
      await saveKey(key);
      return [me, `Signed in to ${me.account.name}. Balance: $${me.billing.balance_usd}\nKey saved in ${configPath()}`];
    }
    case 'logout':
      await forgetKey();
      return [{ ok: true }, 'Key removed from this computer.'];
    case 'me': {
      const me = await call('GET', '/me');
      return [me, `${me.account.name}\nBalance: $${me.billing.balance_usd}`];
    }
    case 'profiles': {
      if (args[0] === 'create') {
        const p = await call('POST', '/profiles', { body: { name: need(args.slice(1).join(' '), 'Usage: sosial profiles create <name>') } });
        return [p, `${p.id}  ${p.name}`];
      }
      const data = await call('GET', '/profiles');
      return [data, table(data.profiles.map((p) => [p.id, p.name]), 'No profiles yet. Run "sosial profiles create <name>".')];
    }
    case 'connect': {
      const network = need(args[0], 'Usage: sosial connect <network> --profile <id>').toLowerCase();
      if (network === 'discord') throw new UsageError('Discord connects with your own bot. See https://api.sosial.app/docs#discord');
      // The full TikTok connection: posts and comments, for every account type.
      const platform = network === 'tiktok' ? 'tiktok_business' : network;
      const c = await call('POST', '/connections', { body: { platform, profileId: need(o.profile, 'Add --profile <id>. Run "sosial profiles" to see them.') } });
      return [c, `Open this link to connect ${network}. It works for 30 minutes:\n${c.authUrl}`];
    }
    case 'accounts': {
      const data = await call('GET', '/accounts', { query: { profileId: o.profile } });
      return [data, table(data.accounts.map((a) => [a.id, a.platform, a.username]), 'No accounts yet. Run "sosial connect <network> --profile <id>".')];
    }
    case 'post': {
      const body = await buildPost(args.join(' '), o);
      if (o.check) {
        const r = await call('POST', '/posts/validate', { body });
        const text = [r.valid ? 'Ready to post.' : 'Not ready:', ...(r.problems ?? []).map((p) => `  ${p}`), `Price: $${r.estimatedCostUsd}`];
        return [r, text.join('\n'), r.valid ? 0 : 1];
      }
      const post = await createPost(body);
      return [post, showPost(post), ['failed', 'partial'].includes(post.status) ? 1 : 0];
    }
    case 'posts': {
      if (args[0]) {
        const post = await call('GET', `/posts/${encodeURIComponent(args[0])}`);
        return [post, `${showPost(post)}\n\n${post.content}`];
      }
      const data = await call('GET', '/posts', { query: { limit } });
      return [data, table(data.posts.map((p) => [p.id, p.status, p.scheduledFor ?? p.publishedAt ?? '', oneLine(p.content)]), 'No posts yet.')];
    }
    case 'delete': {
      const r = await call('DELETE', `/posts/${encodeURIComponent(need(args[0], 'Usage: sosial delete <post id>'))}`);
      return [r, 'Deleted from Sosial. A post that is already live stays on the network.'];
    }
    case 'comments': {
      const data = await call('GET', '/comments', { query: { status: 'new', limit } });
      return [data, table(data.comments.map((c) => [c.id, c.platform, c.authorName, oneLine(c.content)]), 'No new comments.')];
    }
    case 'reply': {
      const [id, ...words] = args;
      const text = need(id && words.join(' '), 'Usage: sosial reply <comment id> <text>');
      return [await call('POST', `/comments/${encodeURIComponent(id)}/reply`, { body: { text } }), 'Reply sent to the queue.'];
    }
    case 'api': {
      const method = need(args[0], 'Usage: sosial api <METHOD> <path> [--data <json>]').toUpperCase();
      let body;
      if (o.data !== undefined) {
        try { body = JSON.parse(o.data); } catch { throw new UsageError('--data must be JSON.'); }
      }
      const data = await call(method, need(args[1], 'Add a path, for example /accounts').replace(/^\/?v2(?=\/)/, ''), { body });
      return [data, JSON.stringify(data, null, 2)];
    }
    default:
      throw new UsageError(`Unknown command: ${command}. Run "sosial --help".`);
  }
}

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  const { values: o, positionals: [command, ...args] } = parsed;
  if (o.version) return console.log(VERSION), 0;
  if (o.help || !command || command === 'help') return console.log(HELP), 0;
  if (command === 'mcp') return serveMcp(), 0;
  try {
    const [data, text, code = 0] = await run(command, args, o);
    console.log(o.json ? JSON.stringify(data, null, 2) : text);
    return code;
  } catch (e) {
    if (!(e instanceof ApiError || e instanceof UsageError)) throw e;
    if (o.json && e instanceof ApiError) console.error(JSON.stringify({ error: e.message, code: e.code, hint: e.hint }));
    else console.error(e.hint ? `${e.message}\n${e.hint}` : e.message);
    return e instanceof UsageError ? 2 : 1;
  }
}
