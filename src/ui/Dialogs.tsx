import { useState } from 'react';
import { deleteLocation, saveLocation, useCollection } from '../data/db.ts';
import { deckCode } from '../domain/import.ts';
import { CONDITIONS, FINISHES, TRAITS } from '../domain/stock.ts';
import type { Condition, Finish, Location, LocationKind, Trait } from '../domain/stock.ts';
import { close, locale, open, show, useUi } from '../store.ts';
import { num, t } from '../i18n.ts';
import { edit, moveTo, placeName } from './actions.ts';
import { useChosen } from './Bar.tsx';
import { Modal, Seg } from './controls.tsx';
import { DeckMark } from './Nav.tsx';

const COLOURS = ['#0b6e75', '#b4480f', '#4b3fa8', '#2f6b3a', '#a3285a', '#1f5fae', '#7a5a00', '#5b4a3f', '#7d2ea0', '#38606b'];
export const LANGUAGES = ['en', 'de', 'fr', 'it', 'es', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht'];
export const langName = (l: string) => new Intl.DisplayNames(locale(), { type: 'language' }).of(l === 'zhs' ? 'zh-Hans' : l === 'zht' ? 'zh-Hant' : l) ?? l;

/** Where to put the chosen copies. On phones one dialog offers all kinds of places. */
export function MoveDialog({ to }: { to: 'folder' | 'deck' | 'lent' }) {
  const c = useChosen();
  const places = useCollection((s) => s.places);
  const [kind, setKind] = useState(to);
  const [name, setName] = useState('');
  if (!c) return null;
  const fits = (l: Location) => (kind === 'deck' ? l.kind === 'deck' : kind === 'lent' ? l.kind === 'lent' : ['box', 'binder', 'unsorted'].includes(l.kind));
  const list = [...places.values()].filter(fits).sort((a, b) => placeName(a).localeCompare(placeName(b)));
  const go = async (id: string, place: string) => { close(); await moveTo(c.pile, c.n, id, place, c.label); };
  const make = async () => {
    const twin = list.find((l) => l.name.toLowerCase() === name.trim().toLowerCase());
    await go(twin?.id ?? await saveLocation({ kind: kind === 'folder' ? 'box' : kind, name }), name.trim());
  };
  const title = kind === 'lent' ? (c.n === 1 ? t('lend1') : t('lendN', { n: num(c.n) })) : c.n === 1 ? t('move1') : t('moveN', { n: num(c.n) });
  return (
    <Modal title={<>{title}<small>{c.label}</small></>} onClose={close}>
      <Seg label={t('place')} value={kind} options={[['folder', t('folders')], ['deck', t('decks')], ['lent', t('lentOut')]]} onChange={setKind} />
      <ul className="choices places">
        {list.map((l) => <li key={l.id}><button disabled={l.id === c.pile.loc} onClick={() => void go(l.id, placeName(l))}>{l.kind === 'deck' && <DeckMark l={l} />}<span>{placeName(l)}</span>{l.id === c.pile.loc && <em>{t('here')}</em>}</button></li>)}
      </ul>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void make(); }}>
        <input className="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'lent' ? t('person') : kind === 'deck' ? t('newDeck') : t('newFolder')} aria-label={kind === 'lent' ? t('person') : t('name')} maxLength={60} />
        <button className="btn primary" disabled={!name.trim()}>{kind === 'lent' ? t('lend') : t('create')}</button>
      </form>
    </Modal>
  );
}

export function CopyFields({ lang, finish, cond, traits, finishes, onChange }: { lang: string; finish: Finish; cond: Condition; traits: Trait[]; finishes?: Finish[]; onChange: (p: { lang?: string; finish?: Finish; cond?: Condition; traits?: Trait[] }) => void }) {
  return <>
    <div className="fields">
      <label>{t('langs')}<select value={lang} onChange={(e) => onChange({ lang: e.target.value })}>{[...new Set([...LANGUAGES, lang])].map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></label>
      <label>{t('condition')}<select value={cond} onChange={(e) => onChange({ cond: e.target.value as Condition })}>{CONDITIONS.map((x) => <option key={x} value={x}>{`${t(x)} (${x})`}</option>)}</select></label>
    </div>
    <Seg<Finish> label={t('finish')} value={finish} options={(finishes ?? FINISHES).map((f) => [f, t(f)])} onChange={(f) => onChange({ finish: f })} />
    <fieldset className="seg"><legend>{t('traits')}</legend><div>{TRAITS.map((x) => <button type="button" key={x} className="btn" aria-pressed={traits.includes(x)} onClick={() => onChange({ traits: traits.includes(x) ? traits.filter((y) => y !== x) : [...traits, x] })}>{t(x)}</button>)}</div></fieldset>
  </>;
}

export function EditDialog() {
  const c = useChosen();
  const [patch, setPatch] = useState<{ lang?: string; finish?: Finish; cond?: Condition; traits?: Trait[] }>({});
  if (!c) return null;
  const now = { lang: c.pile.lang, finish: c.pile.finish, cond: c.pile.cond, traits: c.pile.traits, ...patch };
  return (
    <Modal title={<>{t('editIt')}<small>{c.n}× {c.label}</small></>} onClose={close}>
      <CopyFields {...now} onChange={(p) => setPatch({ ...patch, ...p })} />
      <div className="foot"><button className="btn" onClick={close}>{t('cancel')}</button><button className="btn primary" onClick={() => { close(); void edit(c.pile, c.n, patch, c.label); }}>{t('save')}</button></div>
    </Modal>
  );
}

export function LocationDialog({ id, kind: initial = 'box' }: { id?: string; kind?: 'box' | 'deck' }) {
  const { places, stock } = useCollection();
  const old = id ? places.get(id) : undefined;
  const [kind, setKind] = useState<LocationKind>(old?.kind ?? initial);
  const [name, setName] = useState(old?.name ?? '');
  const [code, setCode] = useState(old?.code ?? '');
  const [color, setColor] = useState(old?.color);
  const [ask, setAsk] = useState(false);
  const [proxies, setProxies] = useState(!!old?.proxies);
  const [rules, setRules] = useState(!old?.loose);
  const deck = kind === 'deck';
  const inside = [...stock.values()].filter((s) => s.loc === id).reduce((n, s) => n + s.qty, 0);
  const taken = [...places.values()].filter((l) => l.kind === 'deck' && l.id !== id).map((l) => l.code ?? '');
  const save = async () => { const x = await saveLocation({ id, kind, name, code, color, ...(kind === 'deck' ? { proxies, loose: !rules } : {}) }); close(); if (!id) show({ kind: 'place', id: x }); };
  const remove = async (cards: 'keep' | 'remove') => { close(); if (useUi.getState().view.kind === 'place') show({ kind: 'all' }); await deleteLocation(old!, cards); };
  const title = old ? t(old.kind === 'deck' ? 'editDeck' : 'editFolder') : t(deck ? 'newDeck' : 'newFolder');
  return (
    <Modal title={title} onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}>
        <div className="fields"><label className="wide">{t(kind === 'lent' ? 'person' : 'name')}<input className="text" autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label></div>
        {!deck && kind !== 'lent' && <Seg<LocationKind> label={t('kind')} value={kind} options={[['box', t('box')], ['binder', t('binder')]]} onChange={setKind} />}
        {deck && <>
          <div className="fields"><label>{t('code')}<input className="text" value={code} maxLength={2} placeholder={name.trim() ? deckCode(name, taken) : ''} onChange={(e) => setCode(e.target.value.toUpperCase())} /></label></div>
          <fieldset className="seg"><legend>{t('tabColour')}</legend><div className="swatches">{COLOURS.map((x) => <label key={x}><input type="radio" name="colour" checked={color === x} onChange={() => setColor(x)} aria-label={x} /><span style={{ background: x }}>{code || (name.trim() ? deckCode(name, taken) : '')}</span></label>)}</div></fieldset>
          <label className="check"><input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} />{t('checkRules')}</label>
          <label className="check"><input type="checkbox" checked={proxies} onChange={(e) => setProxies(e.target.checked)} />{t('allowProxies')}</label>
          {!old && <button type="button" className="btn full spaced" onClick={() => open({ type: 'deckImport' })}>{t('importDeckList')}</button>}
        </>}
        <div className="foot">
          {old && !ask && <button type="button" className="btn danger" onClick={() => (inside ? setAsk(true) : void remove('keep'))}>{t('del')}</button>}
          <span className="gap" /><button type="button" className="btn" onClick={close}>{t('cancel')}</button><button className="btn primary" disabled={!name.trim()}>{t(old ? 'save' : 'create')}</button>
        </div>
        {ask && <div className="panel bad"><p>{t('delFolder', { n: num(inside) })}</p><div className="wrap"><button type="button" className="btn" onClick={() => void remove('keep')}>{t('delKeep')}</button><button type="button" className="btn danger" onClick={() => void remove('remove')}>{t('delCards')}</button></div></div>}
      </form>
    </Modal>
  );
}
