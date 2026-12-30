/** Reads CSV as spreadsheets and card apps write it: any common separator, quotes, BOM, any line ending. */
export function parseCsv(input: string): string[][] {
  let text = input.replace(/^\uFEFF/, '');
  // Old Macs end a line with a carriage return alone.
  if (!text.includes('\n')) text = text.replace(/\r/g, '\n');
  let sep = '';
  // Excel's own hint in the first line.
  const hint = /^"?sep=(.)"?\r?\n/i.exec(text);
  if (hint) { sep = hint[1]!; text = text.slice(hint[0].length); }
  if (!sep) {
    const head = text.slice(0, text.search(/\r?\n\s*\S|$/)).replace(/"[^"]*"/g, ''), below = text.slice(0, 8000).split(/\r?\n/).slice(1, 10).map((l) => l.replace(/"[^"]*"/g, ''));
    // The first line may be a title without any, so the next ones have a say if it has none.
    const most = (s: string) => (head.split(s).length > 1 ? head.split(s).length * 100 : Math.max(1, ...below.map((l) => l.split(s).length)));
    sep = [',', ';', '\t', '|'].map((s) => [most(s), s] as const).sort((a, b) => b[0] - a[0])[0]![1];
  }
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const endRow = () => { row.push(cell); if (row.length > 1 || row[0]!.trim()) rows.push(row); row = []; cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

export const toCsv = (rows: (string | number)[][]) =>
  rows.map((r) => r.map((c) => (/[",\r\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')).join('\r\n') + '\r\n';
