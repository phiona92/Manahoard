import { Pencil, Redo2, Undo2 } from 'lucide-react';
import { useCollection } from '../data/db.ts';
import type { Sort } from '../data/catalog.ts';
import type { Location } from '../domain/stock.ts';
import { UNSORTED } from '../domain/stock.ts';
import { t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { close, open, usePrefs, useUi } from '../store.ts';
import { redo, undo } from './actions.ts';
import { Modal, Seg } from './controls.tsx';

/** What would otherwise be four small buttons beside the name of a folder on phones, here with words. */
export function ViewMenu({ title, sort, sorts, setSort, place }: { title: string; sort: Sort; sorts: [Sort, Key][]; setSort: (v: Sort) => void; place?: Location }) {
  const { undo: u, redo: r } = useCollection(), grouped = usePrefs((s) => s.byName);
  return (
    <Modal title={title} onClose={close}>
      <Seg<Sort> label={t('sort')} value={sort} options={sorts.map(([v, k]) => [v, t(k)])} onChange={(v) => { setSort(v); close(); }} />
      <label className="check"><input type="checkbox" checked={grouped} onChange={() => { usePrefs.setState({ byName: !grouped }); useUi.setState({ tile: null, pile: null }); }} />{t('byName')}</label>
      <div className="menu-list apart">
        {place && place.id !== UNSORTED.id && place.kind !== 'deck' && <button className="btn" onClick={() => open({ type: 'location', id: place.id })}><Pencil aria-hidden />{t('editFolder')}</button>}
        <button className="btn" disabled={!u} onClick={() => { close(); void undo(); }}><Undo2 aria-hidden /><span className="ellipsis">{t('undo')}{u && `: ${u.label}`}</span></button>
        <button className="btn" disabled={!r} onClick={() => { close(); void redo(); }}><Redo2 aria-hidden /><span className="ellipsis">{t('redo')}{r && `: ${r.label}`}</span></button>
      </div>
    </Modal>
  );
}
