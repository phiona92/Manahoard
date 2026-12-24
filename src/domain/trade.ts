/** What someone is looking for, small enough for a QR code. It travels inside the link and never reaches a server. */
export interface Wants { name: string; want: string[] }
const pipe = async (b: Uint8Array, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as never)).arrayBuffer());

export async function encodeWants(w: Wants): Promise<string> {
  // Sorted names share more letters with their neighbours and pack better.
  const b = await pipe(new TextEncoder().encode(JSON.stringify([1, w.name, [...new Set(w.want)].sort().join('\n')])), new CompressionStream('deflate-raw'));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const wantsIn = (text: string): string | null => /#trade=([\w-]+)/.exec(text)?.[1] ?? null;
export async function decodeWants(code: string): Promise<Wants> {
  if (code.length > 50_000) throw new Error('size');
  const d: unknown = JSON.parse(new TextDecoder().decode(await pipe(Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'))));
  if (!Array.isArray(d) || d[0] !== 1 || typeof d[1] !== 'string' || typeof d[2] !== 'string') throw new Error('format');
  const want = d[2].split('\n').filter((x) => x && x.length < 200).slice(0, 2000);
  if (!want.length) throw new Error('empty');
  return { name: d[1].slice(0, 40), want };
}
