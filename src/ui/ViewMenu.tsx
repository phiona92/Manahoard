import { History, Pencil, Printer, Redo2, Undo2 } from 'lucide-react';
import { useCollection } from '../data/db.ts';
import type { CatalogSort, Order, Sort } from '../domain/order.ts';
import type { Location } from '../domain/stock.ts';
import { UNSORTED } from '../domain/stock.ts';
import { t } from '../i18n.ts';
import type { Key } from '../i18n.ts';
import { close, open, usePrefs, useUi } from '../store.ts';
import { redo, stepText, undo } from './actions.ts';
import { printPlace } from './print.ts';
import { Modal } from './controls.tsx';
import { OrderFields } from './OrderPick.tsx';

/** Back and forth, saying what that is about, and everything before it. */
export function Steps() {
  const { undo: u, redo: r, steps } = useCollection();
  return (
    <div className="menu-list apart">
      <button className="btn" disabled={!u} onClick={() => { close(); void undo(); }}><Undo2 aria-hidden /><span className="two-lines">{t('undo')}{steps[0] && <small>{stepText(steps[0])}</small>}</span></button>
      <button className="btn" disabled={!r} onClick={() => { close(); void redo(); }}><Redo2 aria-hidden /><span className="two-lines">{t('redo')}{r && <small>{r.label}</small>}</span></button>
      <button className="btn" disabled={!steps.length} onClick={() => open({ type: 'history' })}><History aria-hidden />{t('historyTitle')}</button>
    </div>);
}

/** What would otherwise be four small buttons beside the name of a folder on phones, here with words. */
export function ViewMenu({ title, order, sorts, setOrder, place }: { title: string; order: Order<Sort>; sorts: [Sort, Key][]; setOrder: (v: Order<Sort>) => void; place?: Location }) {
  const grouped = usePrefs((s) => s.byName);
  return (
    <Modal title={title} onClose={close}>
      <OrderFields value={order} options={sorts.map(([v, k]) => [v, t(k)])} onChange={setOrder} />
      <label className="check"><input type="checkbox" checked={grouped} onChange={() => { usePrefs.setState({ byName: !grouped }); useUi.setState({ tile: null, pile: null }); }} />{t('byName')}</label>
      <div className="menu-list apart">
        {place && place.id !== UNSORTED.id && <button className="btn" onClick={() => open({ type: 'location', id: place.id })}><Pencil aria-hidden />{t('editFolder')}</button>}
        {place && <button className="btn" onClick={() => { close(); void printPlace(place); }}><Printer aria-hidden />{t('printIt')}</button>}
      </div>
      <Steps />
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
