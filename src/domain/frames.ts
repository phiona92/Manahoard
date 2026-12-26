/** Parts travel one behind the other, each with its length in front. */
export function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + 4 + p.length, 0)), view = new DataView(out.buffer);
  let at = 0;
  for (const p of parts) { view.setUint32(at, p.length); out.set(p, at + 4); at += 4 + p.length; }
  return out;
}
export function split(b: Uint8Array): Uint8Array[] | null {
  const out: Uint8Array[] = [], view = new DataView(b.buffer, b.byteOffset, b.length);
  for (let at = 0; at < b.length;) {
    if (at + 4 > b.length) return null;
    const n = view.getUint32(at);
    if (!n || at + 4 + n > b.length) return null;
    out.push(b.slice(at + 4, at + 4 + n));
    at += 4 + n;
  }
  return out;
}
