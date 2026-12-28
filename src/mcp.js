import { createInterface } from 'node:readline';
import { ApiError, VERSION, call, createPost } from './api.js';

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const id = (what) => str(`The ${what} id (a UUID).`, { format: 'uuid' });
const limit = (usual = 20) => ({ type: 'integer', minimum: 1, maximum: 50, description: `How many to return, up to 50. Default ${usual}.` });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
/** Reaches other people: a live post, a public reply or a message. */
const PUBLIC = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

const postFields = {
  content: str('The text of the post. It goes to every account unless a target has its own custom_content.'),
  targets: {
    type: 'array',
    minItems: 1,
    description: 'The accounts to post to. Get the ids and network names from list_accounts.',
    items: object({
      platform: str('The network, exactly as list_accounts returns it. X is "twitter".'),
      account_id: id('account'),
      custom_content: str('Text for this account only.'),
      options: {
        type: 'object',
        description: 'Network options, for example {"contentType":"reel"} for Instagram, {"title":"...","visibility":"public"} for YouTube, {"boardId":"..."} for Pinterest or {"privacy_level":"PUBLIC_TO_EVERYONE"} for TikTok.',
      },
    }, ['platform', 'account_id']),
  },
  media: {
    type: 'array',
    maxItems: 35,
    description: 'Photos and videos by public https link. Instagram, TikTok, YouTube and Pinterest need at least one.',
    items: object({ type: str('What the link is.', { enum: ['image', 'video', 'document'] }), url: str('A public https link to the file.', { format: 'uri' }) }, ['type', 'url']),
  },
  scheduled_for: str('When to publish, in ISO 8601, up to 90 days ahead. Leave it out for a draft. Do not combine it with publish_now.'),
  timezone: str('IANA time zone for a scheduled_for without an offset, for example Asia/Kuala_Lumpur. Default UTC.'),
  publish_now: { type: 'boolean', description: 'true publishes to the live accounts right away. Default false.' },
};

function postBody(a) {
  if (a.publish_now && a.scheduled_for) throw new ApiError('Use publish_now or scheduled_for, not both.', { code: 'validation_failed' });
  return {
    content: a.content ?? '',
    platforms: a.targets.map((t) => ({
      platform: t.platform,
      accountId: t.account_id,
      ...(t.custom_content ? { customContent: t.custom_content } : {}),
      ...(t.options ? { platformSpecificData: t.options } : {}),
    })),
    ...(a.media?.length ? { mediaItems: a.media } : {}),
    ...(a.scheduled_for ? { scheduledFor: a.scheduled_for } : {}),
    ...(a.timezone ? { timezone: a.timezone } : {}),
    ...(a.publish_now ? { publishNow: true, wait: true } : {}),
  };
}

const tool = (name, title, description, annotations, inputSchema, run) => ({ name, title, description, annotations: { title, ...annotations }, inputSchema, run });

export const TOOLS = [
  tool('get_account', 'Get account', 'Read the API account name and the wallet balance in USD. Use it to check that the key works or that there is credit before posting.', READ, object({}),
    () => call('GET', '/me')),
  tool('list_profiles', 'List profiles', 'List profiles. A profile groups the connected accounts of one brand or customer. You need a profile id to connect an account.', READ, object({}),
    () => call('GET', '/profiles')),
  tool('create_profile', 'Create profile', 'Create a profile to group the accounts of one brand or customer. Check list_profiles first, so you do not make the same one twice.', WRITE,
    object({ name: str('A name people will recognise.'), external_id: str('Your own id for this customer. It must be unique.') }, ['name']),
    (a) => call('POST', '/profiles', { body: { name: a.name, externalId: a.external_id } })),
  tool('list_accounts', 'List accounts', 'List the connected social accounts with their id, network and username. Call it before create_post to get the targets.', READ,
    object({ profile_id: id('profile') }),
    (a) => call('GET', '/accounts', { query: { profileId: a.profile_id } })),
  tool('connect_account', 'Connect account', 'Start connecting a social account. Returns authUrl: give that link to the person, who logs in to the network in a browser. The link works for 30 minutes. Then read get_connection. Discord is not supported here because it needs a bot token.', WRITE,
    object({
      platform: str('The network to connect. tiktok_business works for every TikTok account.', { enum: ['instagram', 'facebook', 'threads', 'tiktok_business', 'twitter', 'youtube', 'linkedin', 'pinterest', 'telegram'] }),
      profile_id: id('profile'),
    }, ['platform', 'profile_id']),
    (a) => call('POST', '/connections', { body: { platform: a.platform, profileId: a.profile_id } })),
  tool('get_connection', 'Get connection', 'Read the status of a connection made with connect_account: awaiting_authorization, awaiting_selection, connected, error or expired. When it is connected, accountIds has the new accounts.', READ,
    object({ connection_id: id('connection') }, ['connection_id']),
    (a) => call('GET', `/connections/${a.connection_id}`)),
  tool('list_pinterest_boards', 'List Pinterest boards', 'List the boards of a connected Pinterest account. Every Pin needs a boardId in its options.', READ,
    object({ account_id: id('Pinterest account') }, ['account_id']),
    (a) => call('GET', `/accounts/${a.account_id}/boards`)),
  tool('check_post', 'Check post', 'Check a post without saving or publishing it. Returns the problems, warnings and price in USD. It is free. Use it before create_post when the post has media, options or many accounts.', READ,
    object(postFields, ['content', 'targets']),
    (a) => call('POST', '/posts/validate', { body: postBody(a) })),
  tool('create_post', 'Create post', 'Create a post. Without publish_now or scheduled_for it is saved as a draft and nobody sees it. With either one it goes out to the live accounts and is charged to the wallet, so confirm the text, accounts and time with the user first.', PUBLIC,
    object({ ...postFields, idempotency_key: str('Any unique text. Send the same key again when you retry, so the post is not made twice.') }, ['content', 'targets']),
    (a) => createPost(postBody(a), a.idempotency_key)),
  tool('list_posts', 'List posts', 'List the newest posts with their status and the result on each account. Use get_post when you have the id.', READ, object({ limit: limit() }),
    (a) => call('GET', '/posts', { query: { limit: a.limit } })),
  tool('get_post', 'Get post', 'Read one post: its text, status, and the live link or error for each account. Use it to see how a post that was still publishing ended.', READ,
    object({ post_id: id('post') }, ['post_id']),
    (a) => call('GET', `/posts/${a.post_id}`)),
  tool('schedule_post', 'Schedule post', 'Set the time of a draft, or move a scheduled post. The post will go out to the live accounts at that time. It does not work on a post that is already published.', PUBLIC,
    object({ post_id: id('post'), scheduled_for: postFields.scheduled_for, timezone: postFields.timezone }, ['post_id', 'scheduled_for']),
    (a) => call('POST', `/posts/${a.post_id}/schedule`, { body: { scheduledFor: a.scheduled_for, timezone: a.timezone } })),
  tool('unschedule_post', 'Unschedule post', 'Turn a scheduled post back into a draft, so it does not go out. The text is kept. Use delete_post to remove it.', WRITE,
    object({ post_id: id('post') }, ['post_id']),
    (a) => call('POST', `/posts/${a.post_id}/unschedule`)),
  tool('delete_post', 'Delete post', 'Delete a post from Sosial for good. A scheduled post will not go out. A post that is already live stays on the network.', { ...WRITE, destructiveHint: true },
    object({ post_id: id('post') }, ['post_id']),
    (a) => call('DELETE', `/posts/${a.post_id}`)),
  tool('list_comments', 'List comments', 'List comments people left on the connected accounts, newest first. Filter by status "new" for the ones nobody answered.', READ,
    object({
      account_id: id('account'),
      status: str('Only comments with this status.', { enum: ['new', 'replied', 'resolved', 'ignored', 'hidden', 'deleted'] }),
      limit: limit(),
    }),
    (a) => call('GET', '/comments', { query: { accountId: a.account_id, status: a.status, limit: a.limit } })),
  tool('reply_to_comment', 'Reply to comment', 'Reply to a comment in public as the connected account. It is sent in the background and charged to the wallet. Confirm the text with the user first.', PUBLIC,
    object({ comment_id: id('comment'), text: str('The reply.', { minLength: 1, maxLength: 2000 }) }, ['comment_id', 'text']),
    (a) => call('POST', `/comments/${a.comment_id}/reply`, { body: { text: a.text } })),
  tool('hide_comment', 'Hide comment', 'Hide a comment on Facebook, Instagram or TikTok, or show it again. Other networks do not allow it.', { ...WRITE, openWorldHint: true },
    object({ comment_id: id('comment'), hidden: { type: 'boolean', description: 'false shows the comment again. Default true.' } }, ['comment_id']),
    (a) => call('POST', `/comments/${a.comment_id}/${a.hidden === false ? 'unhide' : 'hide'}`)),
  tool('list_conversations', 'List conversations', 'List direct message conversations. Use list_messages to read one.', READ,
    object({ account_id: id('account'), unread_only: { type: 'boolean', description: 'true returns only conversations with unread messages.' }, limit: limit() }),
    (a) => call('GET', '/conversations', { query: { accountId: a.account_id, unread_only: a.unread_only ? 'true' : undefined, limit: a.limit } })),
  tool('list_messages', 'List messages', 'Read the messages in one conversation. Read them before you answer with send_message.', READ,
    object({ conversation_id: id('conversation'), limit: limit(30) }, ['conversation_id']),
    (a) => call('GET', `/conversations/${a.conversation_id}/messages`, { query: { limit: a.limit } })),
  tool('send_message', 'Send message', 'Answer a direct message conversation as the connected account. Instagram and Facebook allow it for 24 hours after the person last wrote. It is charged to the wallet. Confirm the text with the user first.', PUBLIC,
    object({ conversation_id: id('conversation'), text: str('The message.', { minLength: 1, maxLength: 2000 }) }, ['conversation_id', 'text']),
    (a) => call('POST', `/conversations/${a.conversation_id}/messages`, { body: { text: a.text } })),
  tool('get_analytics', 'Get analytics', 'Read followers, likes, comments and engagement per account for the last days. Telegram and Discord have no analytics.', READ,
    object({ account_id: id('account'), days: { type: 'integer', minimum: 1, maximum: 365, description: 'How many days back. Default 30.' } }),
    (a) => call('GET', '/analytics', { query: { accountId: a.account_id, days: a.days } })),
];

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Required fields and ids. The API checks the rest and explains it. Ids go
 *  into the address of the call, so anything that is not a UUID is refused. */
function problemWith(schema, args) {
  for (const name of schema.required) if (args[name] === undefined || args[name] === null) return `${name} is required.`;
  for (const [name, value] of Object.entries(args)) {
    const field = schema.properties[name];
    if (!field) return `Unknown field: ${name}.`;
    if (value === undefined || value === null) continue;
    if (field.format === 'uuid' && !UUID.test(value)) return `${name} must be an id.`;
    if (field.type === 'array' && !Array.isArray(value)) return `${name} must be a list.`;
  }
  return null;
}

export async function callTool(name, args = {}) {
  const found = TOOLS.find((t) => t.name === name);
  const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });
  if (!found) return fail(`Unknown tool: ${name}`);
  const problem = problemWith(found.inputSchema, args);
  if (problem) return fail(problem);
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await found.run(args)) }] };
  } catch (e) {
    return fail([e.message, e.hint].filter(Boolean).join(' '));
  }
}

export async function handleMessage(message) {
  const { id: requestId, method, params } = message ?? {};
  if (requestId === undefined || method === undefined) return null; // a notification or an answer
  const ok = (result) => ({ jsonrpc: '2.0', id: requestId, result });
  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'sosial', title: 'Sosial API', version: VERSION, websiteUrl: 'https://api.sosial.app' },
        instructions: 'Post to social accounts through the Sosial API. Call list_accounts first. Posts are drafts unless publish_now or scheduled_for is set. Ask the user before anything goes live or is sent to a person.',
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS.map(({ run, ...rest }) => rest) });
    case 'tools/call':
      return ok(await callTool(params?.name, params?.arguments));
    default:
      return { jsonrpc: '2.0', id: requestId, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

/** MCP over stdio: one JSON message per line. */
export function serveMcp() {
  createInterface({ input: process.stdin }).on('line', async (line) => {
    if (!line.trim()) return;
    let answer;
    try {
      answer = await handleMessage(JSON.parse(line));
    } catch {
      answer = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } };
    }
    if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`);
  });
}
