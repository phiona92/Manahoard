/**
 * The text of a file, whatever wrote it. Spreadsheets on Windows still save in their old encoding, and some in UTF-16;
 * `Blob.text` would take both for UTF-8 and lose every umlaut. Null if it is no text at all, such as a picture or a workbook.
 */
export function decode(data: ArrayBuffer): string | null {
  const b = new Uint8Array(data);
  const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : null;
  if (wide) return new TextDecoder(wide).decode(b);
  if (b.subarray(0, 4000).includes(0)) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/** What chats and notes put around the names of cards: bold and italic print, links, boxes to tick, numbers of a list. Marks such as *F* stay. */
export function plainLine(line: string): string {
  let s = line.length > 2000 ? line.slice(0, 2000) : line;
  s = s.replace(/[\u00a0\u2007\u202f\t ]+/g, (x) => (x.includes('\t') ? '\t' : ' ')).replace(/!?\[([^\]]*)\]\((?:https?:|\/)[^)]*\)/g, '$1').replace(/\*\*|__|`/g, '');
  s = s.replace(/(^|\s)\*(?!(?:F|E|CMDR)\*)([^*\s][^*]*)\*(?=$|[\s:,.])/gi, '$1$2');
  return s.replace(/^\s*#{2,6}\s+/, '# ').replace(/^(\s*[-*•+]\s+)\[[ xX✓]?\]\s+/, '$1').replace(/^\s*\d{1,3}[.)]\s+(?=\S)/, '');
}
/** Rows of a table drawn with | become lines of a list. */
export function rowLine(line: string): string | null {
  if (!/^\s*\|/.test(line) && !/\s\|\s/.test(line)) return line;
  if (/^[|\s:–-]+$/.test(line)) return null;
  const cells = line.replace(/^\s*\||\|\s*$/g, '').split('|').map((c) => c.trim()), [a = '', b = ''] = cells;
  if (/^(cards?|karten?|name|kartenname|card name|#|nr\.?|anzahl|menge|qty|count|quantity|amount)$/i.test(a)) return null;
  return /^\d+\s*x?$/i.test(a) && b ? `${parseInt(a, 10)} ${b}` : a;
}
