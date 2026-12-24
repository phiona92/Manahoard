/**
 * A deck on its way from Manahoard to Overboard, inside the fragment of a link (#deck=…), which never
 * reaches a server. The same file lives in both apps. Overboard finds tokens and effects by name, so names
 * are all it takes, and a hundred of them still fit into a QR code.
 */
export interface Handoff { /** Stays the same, so sending a deck again updates it. */ id: string; name: string; /** English names, each once. */ cards: string[] }

const pipe = async (b: Uint8Array, s: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as never)).arrayBuffer());

export async function encodeDeck(d: Handoff): Promise<string> {
  const b = await pipe(new TextEncoder().encode(JSON.stringify({ v: 1, id: d.id, name: d.name, cards: d.cards })), new CompressionStream('deflate-raw'));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The packed deck inside a link or any other text, if there is one. */
export const deckCodeIn = (text: string): string | null => /#deck=([\w-]+)/.exec(text)?.[1] ?? null;

export async function decodeDeck(code: string): Promise<Handoff> {
  if (code.length > 50_000) throw new Error('size');
  const b = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const d = JSON.parse(new TextDecoder().decode(await pipe(b, new DecompressionStream('deflate-raw'))));
  if (d?.v !== 1) throw new Error('version');
  // Anyone can write a link, so take only what is expected.
  const cards = Array.isArray(d.cards) ? d.cards.filter((x: unknown): x is string => typeof x === 'string' && x.length < 200).slice(0, 1000) : [];
  if (typeof d.id !== 'string' || typeof d.name !== 'string' || !cards.length) throw new Error('format');
  return { id: d.id.slice(0, 100), name: d.name.slice(0, 100), cards };
}
