// Web server for the demo. It listens on this computer only.
import http from 'node:http';
import { createMcpHandler, hostHeaderValidationResponse, localhostAllowedHostnames, localhostAllowedOrigins, originValidationResponse } from '@modelcontextprotocol/server';
import { buildServer, forScreen, viewHtml } from './mcp.ts';
import { PostError, Studio, type Options } from './posts.ts';

const MAX_BODY = 100_000;
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } });

export async function start(port: number, options: Options = {}) {
  const studio = new Studio(options);
  let origin = '';
  const mcp = createMcpHandler(() => buildServer(studio, origin));

  // The same preview as a normal web page, for chat apps that cannot show a screen (a terminal, for example).
  async function call(request: Request): Promise<Response> {
    if (request.headers.get('origin') !== origin || !request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Not allowed.' }, 403);
    try {
      const { name, args } = await request.json() as { name: string; args: any };
      const id = String(args?.id);
      const post = name === 'get_post' ? await studio.get(id)
        : name === 'edit_post' ? studio.edit(id, args)
        : name === 'retry_post' ? studio.retry(id)
        : name === 'approve_post' ? studio.approve(id, Number(args.version), String(args.when), String(args.key)) : null;
      return post ? json(forScreen(post)) : json({ error: 'Unknown action.' }, 404);
    } catch (e) { return json({ error: e instanceof PostError ? e.message : 'Please check the text and try again.' }, 400); }
  }

  async function route(request: Request): Promise<Response> {
    const refused = hostHeaderValidationResponse(request, localhostAllowedHostnames()) ?? originValidationResponse(request, localhostAllowedOrigins());
    if (refused) return refused;
    const { pathname } = new URL(request.url);
    if (pathname === '/mcp') return mcp.fetch(request);
    if (pathname === '/call' && request.method === 'POST') return call(request);
    const id = /^\/posts\/([\w-]{1,40})$/.exec(pathname)?.[1];
    if (id && request.method === 'GET') {
      try {
        const post = await studio.get(id);
        return new Response(viewHtml({ id, key: post.key }), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" } });
      } catch (e) { return new Response(e instanceof PostError ? e.message : 'Not found', { status: 404 }); }
    }
    return new Response('Not found', { status: 404 });
  }

  const server = http.createServer(async (req, res) => {
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    try {
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) { res.writeHead(413, { connection: 'close' }).end('Too large'); return; } chunks.push(chunk); }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const reply = await route(new Request(new URL(req.url ?? '/', origin), { method: req.method ?? 'GET', headers, signal: gone.signal, ...(hasBody ? { body: Buffer.concat(chunks) } : {}) }));
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      if (reply.body) for await (const part of reply.body) res.write(part);
      res.end();
    } catch (e) { if (!gone.signal.aborted) console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
  });
  await new Promise<void>((ok, no) => server.once('error', no).listen(port, '127.0.0.1', ok));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { origin, close: async () => { await mcp.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); } };
}

if (process.argv[1] === import.meta.filename) {
  const app = await start(Number(process.env.PORT ?? 8795), { failOnce: process.env.FAIL_ONCE === '1' });
  console.log(`Post Studio demo: ${app.origin}/mcp`);
}
