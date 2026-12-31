// Talks to the real server over HTTP with the official MCP client.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import http from 'node:http';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { start } from '../src/server.ts';

const brief = { business: 'Harbour Coffee', headline: 'Warm cups for cold mornings', caption: 'Open from 7.', motif: 'cup' };
const soon = new Date(Date.now() + 3 * 864e5).toISOString();
let app: Awaited<ReturnType<typeof start>>; let client: Client;
const use = async (name: string, args: Record<string, unknown>) => await client.callTool({ name, arguments: args }) as any;

before(async () => {
  app = await start(0, { stepMs: 20 });
  client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${app.origin}/mcp`)));
});
after(async () => { await client.close(); await app.close(); });

test('tools and the preview screen are listed correctly', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['approve_post', 'create_post', 'edit_post', 'get_post', 'retry_post', 'suggest_time']);
  const ui = (n: string) => (tools.find((t) => t.name === n)?._meta as any)?.ui;
  assert.deepEqual(ui('approve_post').visibility, ['app']);
  const { contents } = await client.readResource({ uri: ui('create_post').resourceUri });
  const view = contents[0] as any;
  assert.equal(view.mimeType, 'text/html;profile=mcp-app');
  assert.ok(!view.text.includes('/*LIBRARY*/') && view.text.includes('globalThis.McpApp='));
  assert.ok(!/<(script|link|img)[^>]+(src|href)="https?:/.test(view.text), 'nothing is loaded from outside');
});
test('from brief to approval, and the model never sees the key', async () => {
  const made = await use('create_post', brief); const { id } = made.structuredContent;
  assert.equal(made.structuredContent.status, 'making'); assert.equal(made.structuredContent.previewUrl, `${app.origin}/posts/${id}`);
  const ready = await use('get_post', { id }); assert.equal(ready.structuredContent.status, 'ready');
  const { key, image } = ready._meta['post-studio/screen']; assert.ok(key && image);
  const suggested = await use('suggest_time', { id, when: soon });
  for (const r of [made, ready, suggested]) assert.ok(!JSON.stringify([r.content, r.structuredContent]).includes(key));
  assert.equal(suggested.structuredContent.status, 'waiting_for_approval');
  const guess = await use('approve_post', { id, version: 1, when: soon, key: 'guess' }); assert.equal(guess.isError, true);
  const done = await use('approve_post', { id, version: 1, when: soon, key }); assert.equal(done.structuredContent.status, 'scheduled');
});
test('problems come back as readable messages', async () => {
  const missing = await use('get_post', { id: 'nope' }); assert.equal(missing.isError, true); assert.match(missing.content[0].text, /cannot find/);
  const bad = await use('create_post', { business: 'x' }).catch((e) => ({ isError: true, e })); assert.equal(bad.isError, true);
});
test('other websites and other host names are refused', async () => {
  const send = (path: string, headers: Record<string, string>, body = '{}') => new Promise<number>((ok, no) => { const r = http.request(app.origin + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, (res) => { res.resume(); ok(res.statusCode ?? 0); }); r.on('error', no); r.end(body); });
  assert.equal(await send('/mcp', { origin: 'https://evil.example' }), 403);
  assert.equal(await send('/mcp', { host: 'evil.example' }), 403);
  assert.equal(await send('/call', {}), 403);
  assert.equal(await send('/call', { origin: 'http://localhost:1' }), 403);
  assert.equal(await send('/call', { origin: app.origin }, 'x'.repeat(100_001)), 413);
});
test('the web page preview works and is locked down', async () => {
  const { structuredContent: { id } } = await use('create_post', brief);
  const page = await fetch(`${app.origin}/posts/${id}`); assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  assert.equal((await fetch(`${app.origin}/posts/none`)).status, 404);
  const r = await fetch(`${app.origin}/call`, { method: 'POST', headers: { 'content-type': 'application/json', origin: app.origin }, body: JSON.stringify({ name: 'get_post', args: { id } }) });
  assert.equal((await r.json() as any).post.id, id);
});
