import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import init from '@sqlite.org/sqlite-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { CoreBuilder, LangBuilder } from '../pipeline/convert.ts';
import type { SfCard } from '../pipeline/convert.ts';
import { asDb, diffCore, diffLang, isEmpty } from '../pipeline/diff.ts';
import { Catalog } from '../src/data/catalog.ts';
import { applyCore } from '../src/data/patch.ts';

const dir = mkdtempSync(join(tmpdir(), 'manahoard-'));
/** Invented cards; the id follows from set and number unless told otherwise. */
const card = (name: string, set: string, cn: number, x: Partial<SfCard> = {}): SfCard => ({ id: `${set}-${cn}`, oracle_id: `o-${name}`, lang: 'en', layout: 'normal', name, set, set_name: `Set ${set}`, set_type: 'expansion', collector_number: String(cn), released_at: '2026-01-01', rarity: 'common', cmc: 1, type_line: 'Instant', oracle_text: `${name} text`, illustration_id: `art-${name}`, colors: [], color_identity: [], legalities: { commander: 'legal' }, games: ['paper'], finishes: ['nonfoil'], image_status: 'highres_scan', border_color: 'black', frame: '2015', ...x });
const build = (file: string, cards: SfCard[], german: [SfCard, string][] = []) => {
  const core = new CoreBuilder(join(dir, file)), de = new LangBuilder(core, join(dir, `${file}-de`));
  cards.forEach((c) => core.add(c)); core.finish().close();
  german.forEach(([c, printed_name]) => de.add({ ...c, id: `${c.id}-de`, lang: 'de', printed_name })); de.finish().close();
};
const open = (file: string) => new DatabaseSync(join(dir, file), { readOnly: true });
const [fox, owl, elk] = [card('Fox', 'aaa', 1), card('Owl', 'aaa', 2), card('Elk', 'aaa', 3)];
/** Tuesday: a new card, a new printing with the old picture. Wednesday: another card in front of it, a ban, a correction, a printing with a new id. */
const cub = card('Cub', 'bbb', 1), fox2 = card('Fox', 'bbb', 2, { released_at: '2026-02-01' }), ant = card('Ant', 'aab', 1);
const wednesday = [ant, { ...elk, id: 'aaa-3-new' }, fox, { ...owl, legalities: { commander: 'banned' }, oracle_text: 'Quite another wording' }, cub, fox2];

describe('small updates between two catalogues', () => {
  let c: Catalog, first: ReturnType<typeof diffCore>, second: ReturnType<typeof diffCore>;
  beforeAll(async () => {
    build('mon', [fox, owl, elk], [[fox, 'Fuchs']]);
    build('tue', [fox, owl, elk, cub, fox2], [[fox, 'Fuchs']]);
    build('wed', wednesday, [[fox, 'Rotfuchs'], [cub, 'Welpe']]);
    first = diffCore(open('mon'), open('tue'), null);
    second = diffCore(open('mon'), open('wed'), first.patch);
    c = new Catalog(await init(), readFileSync(join(dir, 'mon')), second.patch);
    c.addLanguage('de', readFileSync(join(dir, 'mon-de')), diffLang(open('mon-de'), open('wed-de'), second.numbers));
  });
  const find = (q: string) => { const f = c.search(q, 'de'); return c.rows(f.ids, f.prints, 'de').map((r) => r.local ?? r.name).sort(); };

  it('has nothing to say if nothing has changed', () => { expect(isEmpty(diffCore(open('mon'), open('mon'), null).patch)).toBe(true); });
  it('gives what a full catalogue would give', () => {
    copyFileSync(join(dir, 'mon'), join(dir, 'x'));
    const x = new DatabaseSync(join(dir, 'x')), say = (d: DatabaseSync) => d.prepare('SELECT p.sid, o.oid, o.name, o.text, o.legal, p.set_, p.cn, p.ord, (SELECT sid FROM print WHERE id = o.best) best, (SELECT count(*) FROM print q WHERE q.look = p.look) alike FROM print p JOIN oracle o ON o.id = p.o ORDER BY p.sid').all();
    applyCore(asDb(x), second.patch);
    expect(say(x)).toEqual(say(open('wed')));
  });
  it('finds new cards, new names and new words, and forgets the old ones', () => {
    expect([find('ant'), find('welpe'), find('rotfuchs'), find('o:"another wording"'), find('o:"owl text"'), find('f:commander')]).toEqual([['Ant'], ['Welpe'], ['Rotfuchs'], ['Owl'], [], ['Ant', 'Elk', 'Rotfuchs', 'Welpe']]);
    expect(c.card(c.search('rotfuchs', 'de').ids[0]!)!.prints.map((p) => p.set)).toEqual(['bbb', 'aaa']);
  });
  it('keeps every number it has given out, so prices and fingerprints stay in place', () => {
    const at = (d: typeof first) => new Map(d.patch.print.map((r) => [r[1], r[0]]));
    expect([...at(first)]).toEqual([['bbb-1', 4], ['bbb-2', 5]]);
    expect([at(second).get('bbb-1'), at(second).get('bbb-2'), at(second).get('aab-1'), at(second).get('aaa-3-new')]).toEqual([4, 5, 6, 3]);
    expect([first.lookSids, second.lookSids]).toEqual([['bbb-1'], ['bbb-1', 'aab-1']]);
    expect([...c.lookCards()]).toEqual([1, 2, 3, 4, 5]);
  });
  it('does not lose a card that was there yesterday and is gone today', () => {
    build('gone', [fox, owl, elk]);
    const d = diffCore(open('mon'), open('gone'), first.patch);
    expect(d.patch.print.map((r) => r[1])).toEqual(['bbb-1', 'bbb-2']);
    expect(d.lookSids).toEqual(['bbb-1']);
  });
});
