import { ArrowDown, ArrowUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { resolveAll, useCatalog } from '../data/client.ts';
import { commit, rankDecks, locationOf, useCollection } from '../data/db.ts';
import { byRank, nameOf, printOf, slot, slotId, unlisted } from '../domain/decks.ts';
import type { Board, Slot } from '../domain/decks.ts';
import { deckSlots, read } from '../domain/import.ts';
import { decode } from '../domain/text.ts';
import { Assign, Going } from './Import.tsx';
import { cameIn, isCommander, isFirstHand } from '../domain/precons.ts';
import type { Precon } from '../domain/precons.ts';
import type { Columns, Match, Resolved, Table, Wanted } from '../domain/import.ts';
import { UNSORTED, keyOf, tileId } from '../domain/stock.ts';
import type { Stack } from '../domain/stock.ts';
import { num, t } from '../i18n.ts';
import { close, open, peek, show, toast, usePrefs, useUi } from '../store.ts';
import { placeName } from './actions.ts';
import { Steps } from './ViewMenu.tsx';
import { describe } from './Bar.tsx';
import { Modal, Seg } from './controls.tsx';
import { copyWithPlan, copyText, dismantle, fetchCards, listContents, setBoard, setQty } from './deckActions.ts';
import { deckText } from '../domain/decks.ts';
import { Detail } from './Detail.tsx';
import { DeckMark } from './Nav.tsx';
import { langName, languages } from './Dialogs.tsx';
import { askTakeOut } from './Picks.tsx';
import { PreconList } from './Precons.tsx';
import { SlotWords } from './Words.tsx';
import { printDeck } from './print.ts';
import { useDraft } from './useDraft.ts';
import { useFactsOf } from './useFacts.ts';

/** One pile in a deck, and what can be done with it. */
function CopyLine({ s, id }: { s: Stack; id: string }) {
  const act = (d: { type: 'edit' } | { type: 'move'; to: 'folder' | 'lent' }) => { useUi.setState({ tile: tileId(s), pile: s.key, scope: 'all' }); open({ ...d, back: { type: 'slot', id } }); };
  return (
    <li className="copy"><span>{t('s_here')}<em>{describe(s)}</em></span><b>×{num(s.qty)}</b>
      <div className="wrap"><button className="btn" disabled={s.qty < 1} onClick={() => act({ type: 'edit' })}>{t('edit')}</button><button className="btn" disabled={s.qty < 1} onClick={() => act({ type: 'move', to: 'folder' })}>{t('moveIt')}</button><button className="btn" disabled={s.qty < 1} onClick={() => act({ type: 'move', to: 'lent' })}>{t('lend')}</button></div></li>);
}

/** A card of a decklist, or one that only lies in the deck: everything about the card, and on top what this deck has of it and what to do about that. */
export function SlotDialog({ id }: { id: string }) {
  const { slots, decks, places, stock } = useCollection();
  const prefer = usePrefs((s) => s.cards);
  const [first] = useState((): Slot | undefined => {
    const old = slots.find((x) => x.id === id);
    if (old) return old;
    const s = [...stock.values()].find((x) => slotId(x.loc, 'main', nameOf(x)) === id);
    return s && (slots.find((x) => x.deck === s.loc && x.name === s.name) ?? { ...slot(s.loc, 'main', nameOf(s), s.qty), at: '' });
  });
  const [board, setTo] = useState(first?.board);
  // Moved to another board it is another entry. Until that has arrived, or once it is undone, the old one is shown.
  const listed = first && (slots.find((x) => x.id === slotId(first.deck, board!, first.name)) ?? slots.find((x) => x.deck === first.deck && x.name === first.name));
  const lying = first ? [...stock.values()].filter((x) => x.loc === first.deck && x.qty !== 0 && nameOf(x) === first.name) : [], s = listed ?? (lying.length ? first : undefined);
  // The last copy has gone elsewhere.
  useEffect(() => { if (!s) close(); }, [!s]);
  const [seen] = useState(() => first && printOf(first, stock.values()));
  const [print, setPrint] = useState<number | null>(null);
  const { map, ready } = useFactsOf(first ? [first.name] : []);
  if (!s) return null;
  const x = map.get(s.name), name = x?.local ?? s.name, l = places.get(s.deck);
  const st = decks.decks.get(s.deck), r = listed && st?.rows.find((y) => y.slot.id === s.id), loose = unlisted(s.deck, st, stock.values()).filter((p) => nameOf(p.stack) === s.name);
  const box = (
    <section className="panel in-deck" aria-label={l?.name}>
      <div className="in-deck-head">{l && <DeckMark l={l} />}<h3>{l?.name}</h3><button className="btn danger" onClick={() => (listed ? askTakeOut(s.deck, [s.id], name) : open({ type: 'takeOut', id: s.deck, extra: loose.map((p) => p.stack.key), label: name }))}>{t('takeOut')}</button></div>
      {(lying.length > 0 || (r && s.board !== 'maybe')) && <ul className="where-list">
        {lying.map((x) => <CopyLine key={x.key} s={x} id={s.id} />)}
        {r && s.board !== 'maybe' && <>
        {r.basic > 0 && <li><span>{t('basicTaken')}</span><b>×{r.basic}</b></li>}
        {r.pulls.map((p) => <li key={p.stack.key}><span>{placeName(places.get(p.stack.loc))}<em>{p.stack.set.toUpperCase()} {p.stack.lang.toUpperCase()} {p.stack.cond}</em></span><b>×{p.qty}</b><button className="btn" onClick={() => void fetchCards([{ pull: p, deck: s.deck }], name)}>{t('putIn')}</button></li>)}
        {r.busy.map((b) => <li key={b.loc}><span>{t('inPlace', { p: placeName(places.get(b.loc)) })}<em>{t('neededThere')}</em></span><b>×{b.qty}</b></li>)}
        {r.missing > 0 && <li><span className="miss">{t('s_missing')}</span><b>×{r.missing}</b></li>}
        </>}
      </ul>}
      {!listed ? !!st?.rows.length && l && <div className="in-deck-foot"><p className="soft">{t('notListed')}</p><button className="btn" onClick={() => void listContents(l, loose)}>{t('putItOn')}</button></div> : <div className="fields">
        <label>{t('onList')}<span className="stepper"><button className="btn icon" disabled={s.qty < 2} onClick={() => void setQty(s, s.qty - 1, name)} aria-label={t('minus1')}>−</button><output>{s.qty}</output><button className="btn icon" onClick={() => void setQty(s, s.qty + 1, name)} aria-label={t('plus1')}>+</button></span></label>
        <label>{t('boardOf')}<select value={s.board} onChange={(e) => { const to = e.target.value as Board; setTo(to); void setBoard(s, to, name); }}><option value="commander">{t('commanderCard')}</option><option value="main">{t('mainDeck')}</option><option value="side">{t('sideboard')}</option><option value="maybe">{t('maybeboard')}</option></select></label>
        <SlotWords key={s.id} s={s} label={name} />
      </div>}
    </section>);
  // A card the catalogue does not know can still be changed on the list.
  if (!x) return ready ? <Modal title={name} onClose={close}>{box}</Modal> : null;
  return <Detail key={x.o} o={x.o} p={print ?? x.p} seen={print === null ? seen : undefined} prefer={prefer} deck={box} place={r?.missing ? s.deck : undefined} onOpen={(o, p) => (o === x.o ? setPrint(p) : peek(o, p))} onClose={close} />;
}

export function DeckMenu({ id }: { id: string }) {
  const { places, slots, stock } = useCollection();
  const l = places.get(id);
  const [to, setTo] = useState(UNSORTED.id);
  const [taking, setTaking] = useState(false);
  if (!l) return null;
  const inside = [...stock.values()].some((s) => s.loc === id && s.qty > 0), list = slots.filter((s) => s.deck === id);
  return (
    <Modal title={l.name} onClose={close}>
      <h3 className="menu-title">{t('menuList')}</h3>
      <div className="menu-list">
        <button className="btn" onClick={() => open({ type: 'deckImport', id })}>{t('pasteList')}</button>
        <button className="btn" disabled={!list.length} onClick={() => { close(); void copyText(deckText(list), t('copied')); }}>{t('copyList')}</button>
        <button className="btn" disabled={!list.length} onClick={() => { close(); void copyWithPlan(l); }}>{t('copyWithPlan')}</button>
        <button className="btn" disabled={!list.length} onClick={() => open({ type: 'upgrade', id })}>{t('upPlan')}</button>
        <button className="btn" onClick={() => open({ type: 'saves', id })}>{t('saves')}</button>
        <button className="btn" disabled={!list.length} onClick={() => { close(); void printDeck(l); }}>{t('printIt')}</button>
      </div>
      <h3 className="menu-title">{t('menuPlay')}</h3>
      <div className="menu-list">
        <button className="btn" disabled={!list.length && !inside} onClick={() => open({ type: 'handoff', id })}>{t('toOverboard')}</button>
        <button className="btn" disabled={!list.length && !inside} onClick={() => show({ kind: 'scan', check: id })}>{t('checkDeck')}</button>
      </div>
      <h3 className="menu-title">Deck</h3>
      <div className="menu-list">
        <button className="btn" onClick={() => open({ type: 'location', id })}>{t('editDeck')}</button>
        <button className="btn" onClick={() => open({ type: 'deckOrder' })}>{t('deckOrder')}</button>
        <button className="btn danger" disabled={!inside} aria-expanded={taking} onClick={() => setTaking(!taking)}>{t('takeApart')}</button>
        {taking && <div className="panel"><p>{t('takeApartHint')}</p><label className="stack">{t('goalTo')}<select value={to} onChange={(e) => setTo(e.target.value)}>{[...places.values()].filter((p) => ['box', 'binder', 'unsorted'].includes(p.kind)).map((p) => <option key={p.id} value={p.id}>{placeName(p)}</option>)}</select></label><button className="btn primary" onClick={() => { close(); void dismantle(l, to); }}>{t('takeApart')}</button></div>}
      </div>
      <Steps />
    </Modal>
  );
}

export function DeckOrder() {
  const places = useCollection((s) => s.places);
  const decks = [...places.values()].filter((l) => l.kind === 'deck').sort(byRank);
  const move = (i: number, by: number) => { const ids = decks.map((d) => d.id); [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!]; void rankDecks(ids, t('deckOrder')); };
  return (
    <Modal title={t('deckOrder')} onClose={close}><p className="soft">{t('deckOrderHint')}</p>
      <ol className="order">{decks.map((d, i) => <li key={d.id}><DeckMark l={d} /><span>{d.name}</span><button className="btn icon" disabled={!i} onClick={() => move(i, -1)} aria-label={`${d.name}: ${t('up')}`}><ArrowUp /></button><button className="btn icon" disabled={i === decks.length - 1} onClick={() => move(i, 1)} aria-label={`${d.name}: ${t('down')}`}><ArrowDown /></button></li>)}</ol>
      <div className="foot"><button className="btn primary" onClick={close}>{t('done')}</button></div></Modal>
  );
}

/** A decklist from another site, as text or file, or one of the decks Wizards has sold. */
export function DeckImport({ id, sold }: { id?: string; sold?: boolean }) {
  const { places, slots, stock } = useCollection();
  const [done, setDone] = useState<[number, number] | null>(null), [odd, setOdd] = useState<{ text: string; file?: string; unknown: NonNullable<Table['unknown']> } | null>(null), run = useRef(0);
  useEffect(() => () => { run.current++; }, []);
  const ready = useCatalog((s) => s.state === 'ready');
  const deck = id ? places.get(id) : undefined;
  const [text, setText] = useDraft(`deck ${id ?? ''}`);
  const [name, setName] = useState(deck?.name ?? '');
  const [got, setGot] = useState<{ table: Table; found: Resolved[] } | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'empty' | 'failed'>('idle');
  const [have, setHave] = useState<'list' | 'cards'>('list');
  const [lead, setLead] = useState('');
  const [picking, setPicking] = useState(!!sold);
  const [find, setFind] = useState('');
  const [precon, setPrecon] = useState<Precon | null>(null);
  const [picked, setPicked] = useState('');
  const { scan } = usePrefs.getState();
  // The language last scanned, unless the deck never came out in it.
  const lang = picked || (cameIn(precon, scan.lang) ? scan.lang : 'en');
  const stop = () => { run.current++; setDone(null); setState('idle'); };
  const load = async (s: string, file?: string, columns?: Columns) => {
    const me = ++run.current;
    setState('busy');
    await new Promise((r) => setTimeout(r));
    const table = read(s, columns);
    if (table.unknown) { setOdd({ text: s, file, unknown: table.unknown }); return setState('idle'); }
    if (!table.rows.length) return setState('empty');
    const found = await resolveAll(table.rows, (n) => { if (me === run.current) setDone([n, table.rows.length]); return me === run.current; }).catch(() => undefined);
    if (me !== run.current) return;
    setDone(null);
    if (!found) return setState('failed');
    setOdd(null);
    if (file && !name) setName(file.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' ').trim());
    setGot({ table, found });
    setState('idle');
  };
  const old = deck ? slots.filter((s) => s.deck === deck.id) : [];
  const first = () => open({ type: 'location', kind: 'deck' });
  if (!got && odd) return <Modal wide title={deck ? t('pasteList') : t('deckImportTitle')} onClose={close}>{state === 'busy' ? <Going done={done} onStop={stop} /> : <Assign table={odd.unknown} onBack={() => setOdd(null)} onDone={(c) => void load(odd.text, odd.file, c)} />}</Modal>;
  if (!got && picking) return (
    <Modal title={t('soldTitle')} back={sold ? first : () => setPicking(false)} onClose={close}>
      <PreconList find={find} setFind={setFind} busy={state === 'busy'} onPick={(p) => { setPrecon(p); if (!deck) setName(p.name); void load(p.list); }} />
    </Modal>);
  if (!got) return (
    <Modal title={deck ? t('pasteList') : t('deckImportTitle')} back={deck ? undefined : first} onClose={close}>
      <button className="btn full" onClick={() => setPicking(true)}>{t('pickSold')}</button>
      <label className="paste">{t('deckPaste')}<textarea rows={9} value={text} placeholder={'Commander\n1 …\n\nDeck\n1 Sol Ring\n1 …'} onChange={(e) => setText(e.target.value)} /></label>
      <p className="soft">{t('deckPasteHint')}</p>
      {/^https?:\/\//.test(text.trim()) && <p className="hint warn flat">{t('noLinks')}</p>}
      {state === 'empty' && <p className="hint warn flat" role="alert">{t('unreadable')}</p>}
      {state === 'failed' && <p className="hint warn flat" role="alert">{t('readFailed')}</p>}
      {done && <Going done={done} onStop={stop} />}
      <div className="foot"><label className="btn file"><input type="file" accept=".txt,.csv,.dek,.dec,text/plain,text/csv" disabled={!ready} onChange={(e) => { const f = e.target.files?.[0]; if (f && f.size < 5e6) void f.arrayBuffer().then((b) => { const s = decode(b); return s === null ? setState('empty') : load(s, f.name); }); }} />{t('pick')}</label><button className="btn primary" disabled={!text.trim() || !ready || state === 'busy'} onClick={() => void load(text)}>{t(state === 'busy' ? 'reading' : 'readIt')}</button></div>
    </Modal>);

  const { table, found } = got;
  const lines = table.rows.flatMap((row, i): { row: Wanted; match: Match }[] => { const m = found[i]!.match; return m ? [{ row, match: m }] : []; });
  const lost = table.rows.filter((_, i) => !found[i]!.match), guessed = table.rows.flatMap((r, i) => (found[i]!.guessed || found[i]!.problem === 'spelling' ? [`${r.name} → ${found[i]!.match!.name}`] : []));
  const leads = lines.some((l) => l.row.board === 'commander');
  const names = [...new Set(lines.map((l) => l.match.name))].sort();
  const total = lines.reduce((n, l) => n + l.row.qty, 0);
  const go = async () => {
    setState('busy');
    const made = deck ? undefined : locationOf({ kind: 'deck', name: name.trim() || t('newDeck'), ...(precon && !isCommander(precon) && (total >= 80 || lines.some((l) => l.row.board === 'commander')) && { format: 'none' }) }), deckId = deck?.id ?? made!.id;
    const fixed = lines.map((l) => (!leads && lead && l.match.name === lead ? { ...l, row: { ...l.row, board: 'commander' as const } } : l));
    const next = deckSlots(deckId, fixed), kept = new Set(next.map((s) => s.id));
    // What lies in the deck already is not added a second time.
    const lies = new Map<string, number>();
    if (deck) for (const s of stock.values()) if (s.loc === deck.id && s.qty > 0) lies.set(nameOf(s), (lies.get(nameOf(s)) ?? 0) + s.qty);
    const lacks = (n: string, qty: number) => { const k = Math.min(qty, lies.get(n) ?? 0); lies.set(n, (lies.get(n) ?? 0) - k); return qty - k; };
    const drafts = have === 'cards' ? fixed.filter((l) => l.row.board !== 'maybe').map((l) => ({ ...l, qty: lacks(l.match.name, l.row.qty) })).filter((l) => l.qty > 0).map(({ row, match, qty }) => ({ qty, from: null, to: keyOf({ set: match.set, cn: match.cn, lang: row.lang || lang, finish: row.finish, cond: row.cond, traits: row.traits, loc: deckId }), name: match.name })) : [];
    // A new list takes the place of the old one.
    await commit(drafts.length ? 'add' : 'edit', name.trim() || deck?.name || t('newDeck'), drafts, { slots: [...next, ...old.filter((s) => !kept.has(s.id)).map((s) => ({ ...s, deleted: true }))], locations: made && [made] }).finally(() => setState('idle'));
    setText('');
    useUi.setState({ deckTab: 'list' });
    show({ kind: 'place', id: deckId });
    toast(t('listRead', { n: num(total) }), true);
  };
  return (
    <Modal title={deck?.name ?? t('deckImportTitle')} back={() => { setGot(null); setPicked(''); if (precon) { setPrecon(null); if (!deck) setName(''); } }} onClose={close}>
      {!deck && <div className="fields"><label className="wide">{t('name')}<input className="text" value={name} maxLength={60} placeholder={t('newDeck')} onChange={(e) => setName(e.target.value)} /></label></div>}
      <p className="tags"><span className="tag good">{t('nCards', { n: num(total) })}</span>{guessed.length > 0 && <span className="tag warn">{t('check2', { n: num(guessed.length) })}</span>}{lost.length > 0 && <span className="tag bad">{t('missing2', { n: num(lost.length) })}</span>}</p>
      {precon && <p className="soft">{[precon.type, precon.set, precon.released.slice(0, 4)].join(' · ')}{precon.source && <><br /><a href={precon.source} target="_blank" rel="noreferrer">{t(isFirstHand(precon.source) ? 'listByWizards' : 'listFrom', { h: new URL(precon.source).hostname })}</a></>}</p>}
      {guessed.length > 0 && <p className="hint warn flat"><span>{t('upGuessed')}: <b>{guessed.join(', ')}</b></span></p>}
      {lost.length > 0 && <p className="hint warn flat"><span>{t('leftOut')}: <b>{lost.map((r) => r.name).join(', ')}</b></span></p>}
      {!leads && <div className="fields spaced"><label className="wide">{t('whoLeads')}<select value={lead} onChange={(e) => setLead(e.target.value)}><option value="">{t('nobody')}</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select></label></div>}
      <div className="spaced"><Seg<'list' | 'cards'> label={t('haveDeck')} value={have} options={[['list', t('listOnly')], ['cards', t('withCards')]]} onChange={setHave} /><p className="soft">{t(have === 'list' ? 'listOnlyHint' : 'withCardsHint')}</p></div>
      {have === 'cards' && lines.some((l) => !l.row.lang) && <><div className="fields spaced"><label className="wide">{t('cardsIn')}<select value={lang} onChange={(e) => setPicked(e.target.value)}>{[...new Set([...languages(), lang])].map((l) => <option key={l} value={l}>{langName(l)}</option>)}</select></label></div>
        {!cameIn(precon, lang) && <p className="hint warn flat">{t('notSoldIn', { l: langName(lang) })}</p>}</>}
      {old.length > 0 && <p className="soft">{t('replacesList')}</p>}
      <div className="foot"><button className="btn" onClick={close}>{t('cancel')}</button><button className="btn primary" disabled={!lines.length || state === 'busy'} onClick={() => void go()}>{t(deck ? 'takeList' : 'createDeck')}</button></div>
    </Modal>
  );
}
