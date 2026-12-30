import { Heart, Plus, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { euro, num, t } from '../i18n.ts';
import { readNumber } from '../domain/number.ts';
import { locale, open, toast } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Page, PageTitle } from './Pages.tsx';
import { copyText } from './deckActions.ts';
import { saveWish, useWishes } from './useWishes.ts';
import type { Wish } from './useWishes.ts';

export function WishesPage() {
  const list = useWishes(), cheap = list.filter((x) => x.cheap);
  const shown = [...cheap, ...list.filter((x) => !x.cheap)];
  return (
    <Page><div className="title-row"><PageTitle>{t('wishes')}</PageTitle><span className="pair"><button className="btn" onClick={() => open({ type: 'trade' })}><Users />{t('tradeIt')}</button><button className="btn primary" onClick={() => open({ type: 'add', wish: true })}><Plus />{t('addCard')}</button></span></div>
      {!list.length ? <div className="empty"><p><b>{t('noWishes')}</b></p><p>{t('noWishesHint')}</p><button className="btn primary" onClick={() => open({ type: 'add', wish: true })}><Plus />{t('addCard')}</button></div> : <>
        {cheap.length > 0 && <p className="soft">{t(cheap.length === 1 ? 'cheap1' : 'cheapN', { n: num(cheap.length) })}</p>}
        <ul className="wishes">{shown.map((x) => <Line key={x.s.id} x={x} />)}</ul>
        <button className="btn" onClick={() => void copyText(list.map((x) => `${x.s.qty} ${x.s.name}`).join('\n'), t('copied'))}>{t('copyCardmarket')}</button></>}
    </Page>
  );
}

function Line({ x: { s, offer, cheap } }: { x: Wish }) {
  const name = offer?.local ?? s.name;
  const [max, setMax] = useState(s.max ? s.max.toLocaleString(locale(), { useGrouping: false }) : ''), n = readNumber(max), odd = !!max.trim() && (n === null || n < 0);
  const store = () => { if (odd) return; const v = n ? Math.round(n * 100) / 100 : undefined; if (v !== s.max) void saveWish(s.name, { max: v }, name); };
  return (
    <li data-cheap={cheap || undefined}>
      <button className="pic" disabled={!offer} onClick={() => offer && open({ type: 'card', o: offer.o, p: offer.p })} aria-label={name}><CardArt sid={offer?.sid ?? ''} name={name} type="" size="thumb" img={offer?.img ?? false} /></button>
      <div><h3>{name}</h3>
        <p>{offer?.eur != null ? <b>{s.exact ? euro(offer.eur) : t('fromPrice', { p: euro(offer.eur) })}</b> : t('noPrice')}{offer && <span className="soft"> · {offer.set.toUpperCase()} {offer.cn}</span>}{!!offer?.owned && <span className="soft"> · {t('owned', { n: num(offer.owned) })}</span>}</p>
        {cheap && <p><span className="tag good">{t('cheapNow')}</span></p>}
        <div className="wish-keys"><label><span>{t('atMost')}</span><input className="text" inputMode="decimal" value={max} placeholder="–" aria-invalid={odd || undefined} title={odd ? t('notANumber') : undefined} onChange={(e) => setMax(e.target.value)} onBlur={store} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} aria-label={`${name}: ${t('atMost')}`} /><span>€</span></label>
          {s.pin && <select value={s.exact ? 'y' : 'n'} aria-label={t('version')} onChange={(e) => void saveWish(s.name, { exact: e.target.value === 'y' }, name)}><option value="n">{t('anyPrint')}</option><option value="y">{t('onlyPrint', { p: `${s.pin.set.toUpperCase()} ${s.pin.cn}` })}</option></select>}
          <button className="btn icon" onClick={() => void saveWish(s.name, { qty: 0 }, name).then(() => toast(t('wishGone', { c: name }), true))} aria-label={`${name}: ${t('removeIt')}`}><Trash2 /></button></div></div>
    </li>
  );
}

/** On the page of a card. */
export function WishButton({ name, label, pin, special, on }: { name: string; label: string; pin: { set: string; cn: string }; /** Whoever wants a showcase or serialized version means that one, not the cheapest. */ special: boolean; on: boolean }) {
  return <button className="btn" aria-pressed={on} onClick={() => void saveWish(name, on ? { qty: 0 } : { pin, exact: special }, label)}><Heart fill={on ? 'currentColor' : 'none'} />{t(on ? 'wished' : 'wishIt')}</button>;
}
