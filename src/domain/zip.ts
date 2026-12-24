/** Packs files into a ZIP without compressing them; photos would not get smaller anyway. */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = TABLE[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer>[] {
  const out: Uint8Array<ArrayBuffer>[] = [], central: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  const head = (sig: number, more: number, f: { name: Uint8Array; data: Uint8Array; crc: number }) => {
    const b = new Uint8Array(more + f.name.length), v = new DataView(b.buffer), k = more === 46 ? 2 : 0;
    v.setUint32(0, sig, true);
    if (k) v.setUint16(4, 20, true);
    v.setUint16(4 + k, 20, true);
    v.setUint16(6 + k, 0x0800, true); // names are UTF-8
    v.setUint16(12 + k, 0x21, true); // 1 January 1980, the earliest date there is
    v.setUint32(14 + k, f.crc, true);
    v.setUint32(18 + k, f.data.length, true);
    v.setUint32(22 + k, f.data.length, true);
    v.setUint16(26 + k, f.name.length, true);
    b.set(f.name, more);
    return [b, v] as const;
  };
  for (const { name, data } of files) {
    const f = { name: new TextEncoder().encode(name), data, crc: crc32(data) };
    const [local] = head(0x04034b50, 30, f);
    const [dir, v] = head(0x02014b50, 46, f);
    v.setUint32(42, at, true);
    central.push(dir);
    out.push(local, new Uint8Array(data));
    at += local.length + data.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, files.length, true);
  v.setUint16(10, files.length, true);
  v.setUint32(12, size, true);
  v.setUint32(16, at, true);
  return [...out, ...central, end];
}
