import { describe, expect, it } from 'vitest';
import { deckCodeIn, decodeDeck, encodeDeck } from '../src/domain/handoff.ts';

const deck = { id: 'manahoard-loc-1', name: 'Otter & Söhne', cards: ['Lim-Dûl’s Vault', 'Fire // Ice', 'Sol Ring'] };
describe('handing a deck over', () => {
  it('survives the trip, also inside a link', async () => {
    const code = await encodeDeck(deck);
    expect(code).toMatch(/^[\w-]+$/);
    expect(await decodeDeck(deckCodeIn(`See https://x.y/Overboard/#deck=${code} here`)!)).toEqual(deck);
    expect(deckCodeIn('1 Sol Ring\n# deck')).toBeNull();
  });
  it('reads a link made by the first version', async () => {
    // Links live on in chats and on paper, so this one has to work for good.
    expect(await decodeDeck('q1YqU7Iy1FHKTFGyUkq0SlLSUcpLzE1VslJyyywqLlHSUUpOLEopVrKKVgrOz1EIysxLV9JRcirKTFWKrQUA')).toEqual({ id: 'a:b', name: 'First', cards: ['Sol Ring', 'Brie'] });
  });
  it('refuses what is not a deck', async () => {
    const pack = async (x: unknown) => { const b = new Uint8Array(await new Response(new Blob([JSON.stringify(x)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
    for (const bad of [null, { v: 2, id: 'a', name: 'b', cards: ['c'] }, { v: 1, id: 'a', name: 'b', cards: [] }, { v: 1, id: 1, name: 'b', cards: ['c'] }]) await expect(decodeDeck(await pack(bad))).rejects.toThrow();
    await expect(decodeDeck('garbage')).rejects.toThrow();
    expect((await decodeDeck(await pack({ v: 1, id: 'a', name: 'b', cards: ['c', 5, null, 'd'] }))).cards).toEqual(['c', 'd']);
  });
});
