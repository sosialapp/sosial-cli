import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { pickTargets, VERSION } from '../src/api.js';
import { TOOLS } from '../src/mcp.js';

const BIN = new URL('../bin/sosial.js', import.meta.url);
const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ACCOUNTS = [
  { id: ID, platform: 'linkedin', username: 'acme' },
  { id: ID2, platform: 'tiktok_business', username: '@acme.shop' },
];

let server;
let origin;
let home;
let calls;

before(async () => {
  home = await mkdtemp(join(tmpdir(), 'sosial-cli-'));
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw && req.headers['content-type'] === 'application/json' ? JSON.parse(raw) : raw || undefined;
    calls.push({ method: req.method, url: req.url, body, headers: req.headers });
    const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url === '/put') return send(200, {});
    if (req.headers.authorization !== 'Bearer sos_payg_test') return send(401, { error: 'Unauthorized.', code: 'invalid_api_key', hint: 'Check the key.' });
    if (req.url === '/v2/me') return send(200, { account: { name: 'Acme' }, billing: { balance_usd: 12.5 } });
    if (req.url.startsWith('/v2/accounts')) return send(200, { accounts: ACCOUNTS });
    if (req.url === '/v2/media') return send(201, { id: ID2, upload: { method: 'PUT', url: `${origin}/put`, headers: { 'Content-Type': body.contentType } } });
    if (req.url === `/v2/media/${ID2}/complete`) return send(200, { status: 'ready' });
    if (req.url === '/v2/posts/validate') return send(422, { valid: false, problems: ['Add a photo.'], estimatedCostUsd: 0.02 });
    if (req.url === '/v2/posts' && req.method === 'POST') return send(201, { id: ID, status: body.publishNow ? 'published' : 'draft', platforms: [] });
    return send(404, { error: 'Not found.', code: 'not_found' });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => { calls = []; });

function run(args, { input, key = 'sos_payg_test' } = {}) {
  return new Promise((resolve) => {
    const env = { ...process.env, SOSIAL_API_URL: `${origin}/v2`, SOSIAL_API_KEY: key, SOSIAL_PAYG_KEY: '', XDG_CONFIG_HOME: home };
    const child = spawn(process.execPath, [BIN.pathname.replace(/^\/(\w:)/, '$1').replaceAll('%20', ' '), ...args], { env });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(input ?? '');
  });
}

test('a post is a draft unless --now or --at is given', async () => {
  const r = await run(['post', 'Hello', '--to', 'linkedin']);
  assert.equal(r.code, 0, r.err);
  const post = calls.find((c) => c.url === '/v2/posts');
  assert.deepEqual(post.body, { content: 'Hello', platforms: [{ platform: 'linkedin', accountId: ID }] });
  assert.ok(post.headers['idempotency-key']);
});

test('--now publishes and --at schedules', async () => {
  await run(['post', 'Hi', '--to', '@acme.shop', '--privacy', 'everyone', '--now']);
  assert.equal(calls.at(-1).body.publishNow, true);
  await run(['post', 'Hi', '--to', 'tiktok', '--privacy', 'everyone', '--at', '2027-01-10T09:00', '--tz', 'Asia/Kuala_Lumpur']);
  assert.equal(calls.at(-1).body.scheduledFor, '2027-01-10T09:00');
  assert.equal(calls.at(-1).body.publishNow, undefined);
  assert.equal(calls.at(-1).body.platforms[0].platformSpecificData.privacy_level, 'PUBLIC_TO_EVERYONE');
  const open = await run(['post', 'Hi', '--to', 'tiktok', '--now']);
  assert.match(open.err, /--privacy/);
  const both = await run(['post', 'Hi', '--to', 'tiktok', '--now', '--at', '2027-01-10T09:00']);
  assert.equal(both.code, 2);
});

test('a local file is uploaded and attached', async () => {
  const file = join(home, 'a photo.jpg');
  await writeFile(file, 'pretend');
  const r = await run(['post', 'Hi', '--to', 'linkedin', '--media', file]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.find((c) => c.url === '/put').body, 'pretend');
  assert.equal(calls.find((c) => c.url === '/put').headers.authorization, undefined);
  assert.deepEqual(calls.at(-1).body.mediaIds, [ID2]);
});

test('--check shows problems and saves nothing', async () => {
  const r = await run(['post', 'Hi', '--to', 'linkedin', '--check']);
  assert.equal(r.code, 1);
  assert.match(r.out, /Add a photo\.[\s\S]*\$0\.02/);
  assert.ok(!calls.some((c) => c.url === '/v2/posts'));
});

test('login checks the key before saving it', async () => {
  const bad = await run(['login'], { key: '', input: 'sos_payg_wrong\n' });
  assert.equal(bad.code, 1);
  assert.equal((await run(['me'], { key: '' })).code, 1);
  const good = await run(['login'], { key: '', input: 'sos_payg_test\n' });
  assert.equal(good.code, 0, good.err);
  assert.ok(!(good.out + good.err).includes('sos_payg_test'));
  assert.match(await readFile(join(home, 'sosial', 'config.json'), 'utf8'), /sos_payg_test/);
  assert.match((await run(['me'], { key: '' })).out, /Acme/);
  await run(['logout'], { key: '' });
  assert.equal((await run(['me'], { key: '' })).code, 1);
});

test('a sosial.app key is explained and never sent', async () => {
  const r = await run(['me'], { key: 'sos_live_abc' });
  assert.match(r.err, /https:\/\/sosial\.app\/api\/mcp/);
  assert.equal(calls.length, 0);
});

test('names that match several accounts or none are refused', () => {
  const two = [...ACCOUNTS, { id: ID2, platform: 'linkedin', username: 'other' }];
  assert.throws(() => pickTargets(two, ['linkedin']), /matches 2/);
  assert.throws(() => pickTargets(ACCOUNTS, ['threads']), /No connected account/);
});

test('mcp lists its tools without a key and refuses bad ids', async () => {
  const lines = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_post', arguments: { post_id: '../me' } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_account' } },
  ];
  const r = await run(['mcp'], { key: '', input: `${lines.map((l) => JSON.stringify(l)).join('\n')}\n` });
  const answers = Object.fromEntries(r.out.trim().split('\n').map((l) => JSON.parse(l)).map((a) => [a.id, a]));
  assert.equal(Object.keys(answers).length, 4);
  assert.equal(answers[1].result.protocolVersion, '2025-06-18');
  assert.equal(answers[2].result.tools.length, TOOLS.length);
  assert.equal(answers[3].result.isError, true);
  assert.match(answers[4].result.content[0].text, /No API key/);
  assert.equal(calls.length, 0);
});

test('version, name and links agree in every file', async () => {
  const read = async (f) => JSON.parse(await readFile(new URL(`../${f}`, import.meta.url), 'utf8'));
  const [pkg, registry] = [await read('package.json'), await read('server.json')];
  assert.equal(pkg.version, VERSION);
  assert.equal(registry.version, VERSION);
  assert.equal(registry.packages[0].version, VERSION);
  assert.equal(pkg.mcpName, registry.name);
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /\]\(https:\/\/sosial\.app\)/);
  assert.match(readme, /\]\(https:\/\/api\.sosial\.app\)/);
  assert.ok(!readme.includes('\u2014'));
});
