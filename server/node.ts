import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { Hub, LIMITS, doorman } from './hub.ts';
import type { Options, Store } from './hub.ts';

/** The same server for a machine of one's own, and for tests. HTTPS belongs in front of it, see README.md. */
export function sqlite(file: string): Store {
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL');
  return {
    sql: (q, ...v) => db.prepare(q).all(...v) as Record<string, unknown>[],
    atomic(work) { db.exec('BEGIN'); try { const r = work(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}

export async function serve(o: Partial<Options> & { file?: string; port?: number; host?: string; origins?: string; /** Behind a proxy that names the real address. */ proxy?: boolean } = {}) {
  const hub = new Hub({ ...o, store: o.store ?? sqlite(o.file ?? ':memory:'), defaults: { daily: 1e9, ...o.defaults } });
  const server = createServer((q, a) => void (async () => {
    const headers = new Headers();
    for (const [k, v] of Object.entries(q.headers)) if (v !== undefined) headers.set(k, String(v));
    // Whoever compares addresses has to know the one people typed, not the one behind the proxy.
    const scheme = o.proxy && String(q.headers['x-forwarded-proto'] ?? '').split(',').at(-1)?.trim() === 'https' ? 'https' : 'http';
    const make = (body?: Buffer<ArrayBuffer>) => { try { return new Request(`${scheme}://${q.headers.host ?? 'localhost'}${q.url ?? '/'}`, { method: q.method, headers, ...(body ? { body } : {}) }); } catch { return null; } };
    const head = make();
    if (!head) { a.writeHead(400, { Connection: 'close' }).end(); return; }
    const { answer, dress } = doorman(head, o.origins);
    const chunks: Buffer<ArrayBuffer>[] = [];
    let size = 0;
    for await (const c of q as AsyncIterable<Buffer<ArrayBuffer>>) {
      size += c.length;
      if (size > LIMITS.box + 1e5) { const r = dress(Response.json({ why: 'big' }, { status: 413 })); a.writeHead(413, { ...Object.fromEntries(r.headers), Connection: 'close' }).end(await r.text()); q.resume(); return; }
      chunks.push(c);
    }
    const req = size && q.method !== 'GET' && q.method !== 'HEAD' ? make(Buffer.concat(chunks))! : head;
    const address = (o.proxy && String(q.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim()) || (q.socket.remoteAddress ?? '');
    const r = dress(answer ?? await hub.handle(req, address));
    a.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  })().catch(() => { if (!a.headersSent) a.writeHead(500); a.end(); }));
  await new Promise<void>((ok) => server.listen(o.port ?? 0, o.host ?? '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const e = process.env;
  const { url } = await serve({ file: e.DATA ?? 'letterbox.sqlite', port: Number(e.PORT ?? 8787), host: e.HOST, admin: e.ADMIN, origins: e.ORIGINS, proxy: e.PROXY === '1' });
  console.log(`Letterbox at ${url}`);
}
