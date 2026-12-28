// Checks a built image: node scripts/check-image.mjs docker run -i --rm <image>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [command, ...args] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const run = (extra, input = '') => spawnSync(command, [...args, ...extra], { input, encoding: 'utf8', timeout: 60000 });

const messages = [
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'image-test', version: '1' } } },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: 2, method: 'tools/list' },
];
const server = run([], messages.map((m) => `${JSON.stringify(m)}\n`).join(''));
const answers = server.stdout.trim().split('\n').map((line) => JSON.parse(line));
const tools = answers.find((a) => a.id === 2).result.tools;
assert.ok(tools.length > 0, server.stderr);

const cli = run(['--version']);
assert.equal(cli.status, 0, cli.stderr);
assert.ok(cli.stdout.includes(version), cli.stdout);
console.log(`ok: ${tools.length} tools, sosial ${version}`);
