import { Hub, doorman } from './hub.ts';
import type { Settings } from './hub.ts';

/** Only what is used of Cloudflare's types; the full ones clash with those of the browser. */
interface Cursor { toArray(): Record<string, unknown>[] }
interface State { storage: { sql: { exec(q: string, ...v: unknown[]): Cursor }; transactionSync<T>(work: () => T): T } }
interface Names { idFromName(name: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> }; jurisdiction(j: 'eu'): Names }
interface Env { HUB: Names; ADMIN?: string; ORIGINS?: string; /** Set to "eu" to keep the data in the EU. */ PLACE?: string }

/** One object holds everything: it answers one request after the other, and the free plan is reached long before it is busy. */
export class Letterbox {
  private hub: Hub;
  constructor(state: State, env: Env) {
    this.hub = new Hub({
      admin: env.ADMIN, space: 900e6, defaults: { daily: 100_000 } satisfies Partial<Settings>,
      store: { sql: (q, ...v) => state.storage.sql.exec(q, ...v).toArray(), atomic: (work) => state.storage.transactionSync(work) },
    });
  }
  fetch(req: Request) { return this.hub.handle(req, req.headers.get('CF-Connecting-IP') ?? ''); }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { answer, dress } = doorman(req, env.ORIGINS);
    if (answer) return dress(answer);
    try {
      const names = env.PLACE === 'eu' ? env.HUB.jurisdiction('eu') : env.HUB;
      return dress(await names.get(names.idFromName('all')).fetch(req));
    } catch { return dress(Response.json({ why: 'down' }, { status: 503 })); }
  },
};
