// A small test chat that shows the preview screen the way a real chat app does: official AppBridge, sandboxed frame.
// The "model" here is a fixed script, there is no AI in this page.   node --conditions=browser test/host.mjs
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const STUDIO = process.env.STUDIO ?? 'http://127.0.0.1:8795', PORT = Number(process.env.HOST_PORT ?? 8796);
const root = new URL('../node_modules/', import.meta.url);
const client = new Client({ name: 'test-chat', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(`${STUDIO}/mcp`)));

// Browser import map, worked out from the installed packages.
const imports = {}, seen = new Set();
const fixed = (url) => { // one package needs its browser build, and that build leaves out file endings
  const u = url.replace('@opentelemetry/api/build/src/', '@opentelemetry/api/build/esm/');
  return [u, `${u}.js`, `${u}/index.js`].find((x) => /\.m?js$/.test(x) && existsSync(fileURLToPath(x))) ?? u;
};
async function walk(url) {
  if (seen.has(url)) return; seen.add(url);
  const code = await readFile(fileURLToPath(url), 'utf8');
  for (const [, a] of code.matchAll(/(?:^|[;}\s])(?:import|export)\b[^'"`;()]*?["']([^"'\n]+)["']/g)) {
    try {
      const target = fixed(a.startsWith('.') ? new URL(a, url).href : import.meta.resolve(a));
      if (!target.startsWith(root.href)) continue;
      if (!a.startsWith('.')) imports[a] = '/nm/' + target.slice(root.href.length);
      await walk(target);
    } catch { /* optional package that is not installed */ }
  }
}
const BRIDGE = '@modelcontextprotocol/ext-apps/app-bridge', bridge = import.meta.resolve(BRIDGE);
imports[BRIDGE] = '/nm/' + bridge.slice(root.href.length);
await walk(bridge);

const page = await readFile(new URL('./host.html', import.meta.url), 'utf8');
http.createServer(async (req, res) => {
  try {
    if (req.headers.host !== `127.0.0.1:${PORT}`) return res.writeHead(403).end();
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page.replace('/*IMPORTS*/', JSON.stringify({ imports })));
    if (path.startsWith('/nm/')) {
      const file = new URL(fixed(new URL(path.slice(4), root).href));
      if (!seen.has(file.href)) return res.writeHead(404).end();
      return res.writeHead(200, { 'content-type': 'text/javascript' }).end(await readFile(file));
    }
    if (path === '/rpc' && req.method === 'POST' && req.headers.origin === `http://127.0.0.1:${PORT}`) {
      let body = ''; for await (const c of req) body += c;
      const { method, params } = JSON.parse(body);
      const out = method === 'tool' ? await client.callTool(params) : await client.readResource(params);
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    }
    res.writeHead(404).end();
  } catch (e) { res.writeHead(500).end(String(e)); }
}).listen(PORT, '127.0.0.1', () => console.log(`Test chat: http://127.0.0.1:${PORT}`));
