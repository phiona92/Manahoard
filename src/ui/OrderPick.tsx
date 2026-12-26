import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { orderBy } from '../domain/order.ts';
import type { CatalogSort, Order, Sort } from '../domain/order.ts';
import { t } from '../i18n.ts';
import { Seg } from './controls.tsx';

interface Pick<T> { value: Order<T>; options: [T, string][]; onChange: (v: Order<T>) => void }
/** The same with room for words, for menus. */
export const OrderFields = <T extends Sort | CatalogSort>({ value, options, onChange }: Pick<T>) => <>
  <Seg<T> label={t('sort')} value={value.by} options={options} onChange={(v) => onChange(orderBy(v))} />
  <Seg<'asc' | 'desc'> label={t('direction')} value={value.desc ? 'desc' : 'asc'} options={[['asc', t('asc')], ['desc', t('desc')]]} onChange={(v) => onChange({ ...value, desc: v === 'desc' })} />
</>;

/** What to sort by, and beside it which way round. Another criterion starts the way round that suits it. */
export function OrderPick<T extends Sort | CatalogSort>({ value, options, onChange }: Pick<T>) {
  const way = t(value.desc ? 'desc' : 'asc');
  return (
    <span className="order-pick">
      <select className="pill" aria-label={t('sort')} value={value.by} onChange={(e) => onChange(orderBy(e.target.value as T))}>{options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>
      <button className="btn icon" onClick={() => onChange({ ...value, desc: !value.desc })} aria-label={`${t('direction')}: ${way}`} title={way}>{value.desc ? <ArrowDownWideNarrow aria-hidden /> : <ArrowUpNarrowWide aria-hidden />}</button>
    </span>
  );
}
