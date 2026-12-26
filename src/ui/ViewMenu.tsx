import { Pencil, Redo2, Undo2 } from 'lucide-react';
import { useCollection } from '../data/db.ts';
import type { CatalogSort, Order, Sort } from '../domain/order.ts';
import type { Location } from '../domain/stock.ts';
import { UNSORTED } from '../domain/stock.ts';
import { t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { close, open, usePrefs, useUi } from '../store.ts';
import { redo, undo } from './actions.ts';
import { Modal } from './controls.tsx';
import { OrderFields } from './OrderPick.tsx';

/** What would otherwise be four small buttons beside the name of a folder on phones, here with words. */
export function ViewMenu({ title, order, sorts, setOrder, place }: { title: string; order: Order<Sort>; sorts: [Sort, Key][]; setOrder: (v: Order<Sort>) => void; place?: Location }) {
  const { undo: u, redo: r } = useCollection(), grouped = usePrefs((s) => s.byName);
  return (
    <Modal title={title} onClose={close}>
      <OrderFields value={order} options={sorts.map(([v, k]) => [v, t(k)])} onChange={setOrder} />
      <label className="check"><input type="checkbox" checked={grouped} onChange={() => { usePrefs.setState({ byName: !grouped }); useUi.setState({ tile: null, pile: null }); }} />{t('byName')}</label>
      <div className="menu-list apart">
        {place && place.id !== UNSORTED.id && place.kind !== 'deck' && <button className="btn" onClick={() => open({ type: 'location', id: place.id })}><Pencil aria-hidden />{t('editFolder')}</button>}
        <button className="btn" disabled={!u} onClick={() => { close(); void undo(); }}><Undo2 aria-hidden /><span className="ellipsis">{t('undo')}{u && `: ${u.label}`}</span></button>
        <button className="btn" disabled={!r} onClick={() => { close(); void redo(); }}><Redo2 aria-hidden /><span className="ellipsis">{t('redo')}{r && `: ${r.label}`}</span></button>
      </div>
    </Modal>
  );
}

/** The same for the catalogue. */
export function CatalogMenu({ title, order, sorts, setOrder, one, setOne }: { title: string; order: Order<CatalogSort>; sorts: [CatalogSort, string][]; setOrder: (v: Order<CatalogSort>) => void; /** One picture per card instead of every version. */ one: boolean; setOne: (v: boolean) => void }) {
  return (
    <Modal title={title} onClose={close}>
      <OrderFields value={order} options={sorts} onChange={setOrder} />
      <label className="check"><input type="checkbox" checked={one} onChange={(e) => setOne(e.target.checked)} />{t('oneEach')}</label>
    </Modal>
  );
}
