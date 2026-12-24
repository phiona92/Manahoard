import { db } from '../data/db.ts';
import type { ScanItem } from '../domain/scans.ts';

/** What became of an entry tells whether its photo was read correctly. */
export async function labelShots(items: ScanItem[]) {
  for (const x of items) if (x.shot) {
    const s = await db.shots.get(x.shot);
    if (s) await db.shots.update(x.shot, { info: { ...s.info, verdict: (s.info.guess as { name: string }).name === x.name ? 'right' : 'wrong', name: x.name, print: `${x.set}/${x.cn}`, printChecked: !x.open, lang: x.lang, finish: x.finish } });
  }
}
