import { ArrowRight, ClipboardPaste, Copy, CopyPlus, Minus, Plus, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { facts as factsOf, resolve, useCatalog } from '../data/client.ts';
import { commit, useCollection } from '../data/db.ts';
import { checkCommander, checkFormat, formatOf, slot } from '../domain/decks.ts';
import type { Issue, Slot } from '../domain/decks.ts';
import { deckSlots, read, readList } from '../domain/import.ts';
import type { Wanted } from '../domain/import.ts';
import { UNSORTED } from '../domain/stock.ts';
import type { Location } from '../domain/stock.ts';
import { GONE, IN, STAY, WANTED, arriving, difference, dropped, guess, halves, lacking, listAfter, outcome, planned, rowOf, sendOff, sizeOf, splitUpgrade, upgradeOf } from '../domain/upgrade.ts';
import type { Halves, Item, Meaning } from '../domain/upgrade.ts';
import { decode } from '../domain/text.ts';
import { change } from '../domain/stock.ts';
import { euro, many, num, t } from '../i18n.ts';
import { close, peek, toast, usePrefs, useUi } from '../store.ts';
import { Any } from './Add.tsx';
import { placeName } from './actions.ts';
import { CardArt } from './CardArt.tsx';
import { Modal, Seg, useDebounced } from './controls.tsx';
import { say } from './DeckCheck.tsx';
import { copyWithPlan, copyText } from './deckActions.ts';
import { Status } from './DeckView.tsx';
import { useDraft } from './useDraft.ts';
import { useFactsOf } from './useFacts.ts';

/** Where cards go that leave a deck. */
export function WherePick({ value, stay = true, wanted, onChange }: { /** Other decks want some of them. */ wanted?: boolean; value: string; /** Whether leaving them there makes sense, because something else changes. */ stay?: boolean; onChange: (to: string) => void }) {
  const places = useCollection((s) => s.places);
  const folders = [...places.values()].filter((p) => p.kind === 'box' || p.kind === 'binder').sort((a, b) => a.name.localeCompare(b.name));
  return (
    <label className="stack">{t('cardsGoTo')}<select value={value} onChange={(e) => onChange(e.target.value)}>
      {[UNSORTED, ...folders].map((p) => <option key={p.id} value={p.id}>{placeName(p)}</option>)}
      {wanted && <option value={WANTED}>{t('toWanting')}</option>}{stay && <option value={STAY}>{t('staysThere')}</option>}<option value={GONE}>{t('leavesAll')}</option>
    </select></label>);
}

const sum = (l: { qty: number }[]) => l.reduce((n, x) => n + x.qty, 0);
const times = (n: number) => (n > 1 ? `${num(n)}× ` : '');
type Mode = 'plan' | 'paste' | 'in' | 'out';
/** What came of a pasted list, so nothing goes missing unnoticed. */
interface Note { lost: string[]; guessed: string[]; absent: string[]; maybe?: Item[] }

/** Plans an upgrade of a deck: reads lists, lets them be adjusted and puts them into effect. */
export function UpgradeDialog({ id, paste }: { id: string; paste?: boolean }) {
  const { places, slots } = useCollection();
  const l = places.get(id), list = useMemo(() => slots.filter((s) => s.deck === id), [slots, id]), plan = useMemo(() => upgradeOf(slots, id), [slots, id]);
  const some = plan.ins.length + plan.outs.length > 0;
  const [mode, setMode] = useState<Mode>(paste ?? !some ? 'paste' : 'plan');
  const [note, setNote] = useState<Note | null>(null);
  if (!l) return null;
  const back = mode === 'plan' || (mode === 'paste' && !some) ? undefined : () => setMode(some ? 'plan' : 'paste');
  const save = (add: Pick<Halves, 'ins' | 'outs'>, fresh = false) => commit('edit', t('upgradeFor', { d: l.name }), [], { slots: planned(id, plan, add, fresh) });
  const title = <>{t(mode === 'in' ? 'upPickIn' : mode === 'out' ? 'upPickOut' : 'upgrade')}<small>{l.name}</small></>;
  if (mode === 'paste') return <Modal title={title} back={back} onClose={close}><Paste deck={id} list={list} planned={some} onPick={setMode} onRead={async (h, fresh, n) => { await save(h, fresh); setNote({ ...n, absent: h.absent, maybe: h.maybe }); setMode('plan'); }} /></Modal>;
  if (mode !== 'plan') return <Modal wide title={title} back={back} onClose={close}><Pick key={mode} side={mode} list={list} ins={plan.ins} outs={plan.outs} onPick={(x, name) => {
    const old = (mode === 'in' ? plan.ins : plan.outs).find((s) => s.name === x.name && s.board === x.board);
    void save({ ins: [], outs: [], [mode === 'in' ? 'ins' : 'outs']: [{ ...x, qty: (old?.qty ?? 0) + 1 }] }).then(() => toast(t(mode === 'in' ? 'upInAdded' : 'upOutAdded', { c: name }), true));
  }} /></Modal>;
  return <Plan l={l} list={list} ins={plan.ins} outs={plan.outs} note={note} title={title} onMode={(m) => { setNote(null); setMode(m); }} />;
}

/* ---------- reading lists ---------- */

type Read = { name: string; qty: number; board: Slot['board']; pin?: Slot['pin'] };
async function match(rows: Wanted[], n: Note): Promise<Read[]> {
  if (!rows.length) return [];
  const found = await resolve(rows);
  rows.forEach((r, i) => { const m = found[i]!; if (!m.match) n.lost.push(r.name); else if (m.guessed || m.problem === 'spelling') n.guessed.push(`${r.name} → ${m.match.name}`); });
  const cards = deckSlots('', rows.flatMap((row, i) => (found[i]!.match ? [{ row, match: found[i]!.match! }] : []))).map(({ name, qty, board, pin }) => ({ name, qty, board, pin }));
  // A heading above the commander may not say where its part ends. What cannot lead belongs to the deck.
  const first = cards.filter((c) => c.board === 'commander').map((c) => c.name);
  const not = new Set(first.length ? (await factsOf(first, usePrefs.getState().cards)).filter((x) => !x.leads).map((x) => x.name) : []);
  return cards.map((c) => (c.board === 'commander' && not.has(c.name) ? { ...c, board: 'main' as const } : c));
}

function Paste({ deck, list, planned, onRead, onPick }: { deck: string; list: Slot[]; /** There is a plan already. */ planned: boolean; onRead: (h: Halves, fresh: boolean, n: Omit<Note, 'absent'>) => Promise<void>; onPick: (m: Mode) => void }) {
  const ready = useCatalog((s) => s.state === 'ready');
  const [text, setText] = useDraft(`upgrade ${deck}`);
  const [state, setState] = useState<'idle' | 'busy' | 'empty' | 'failed'>('idle');
  /** A list that does not say what it means. */
  const [open_, setOpen] = useState<{ cards: Read[]; note: Note } | null>(null);
  const [as, setAs] = useState<Meaning>('in'), [anew, setAnew] = useState(false);
  const load = async (s: string) => {
    setState('busy');
    try {
    const parts = splitUpgrade(s), note: Note = { lost: [], guessed: [], absent: [] }, signs = !!(parts.in.trim() || parts.out.trim());
    const ins = await match(readList(parts.in).rows, note), outs = await match(readList(parts.out).rows, note);
    if (signs) {
      // The deck itself may stand above, as in the text copied for an AI. Lines without a number are talk.
      const known = new Set(list.map((s) => s.name.toLowerCase()));
      note.lost.push(...readList(parts.rest).rows.filter((r) => /^\s*\d/.test(r.raw[0] ?? '') && !known.has(r.name.toLowerCase())).map((r) => r.name));
      if (!ins.length && !outs.length) return setState('empty');
      return onRead(halves(list, ins, outs), anew, note).then(() => setText(''));
    }
    const cards = await match(read(parts.rest).rows, note);
    if (!cards.length) return setState('empty');
    setAs(guess(cards, list));
    setOpen({ cards, note });
    setState('idle');
    } catch { setState('failed'); }
  };
  const take = () => { setState('busy'); const { cards, note } = open_!; void onRead(as === 'whole' ? difference(list, cards) : as === 'out' ? halves(list, [], cards) : halves(list, cards, []), anew || as === 'whole', note).then(() => setText('')); };
  if (open_) {
    const d = as === 'whole' ? difference(list, open_.cards) : null;
    return <>
      <p className="tags"><span className="tag good">{t('nCards', { n: num(sum(open_.cards)) })}</span></p>
      <div className="spaced"><Seg<Meaning> label={t('upWhatIs')} value={as} options={[['in', t('upIsIn')], ['out', t('upIsOut')], ['whole', t('upIsWhole')]]} onChange={setAs} />
        <p className="soft">{d ? t('upWholeHint', { a: num(sum(d.ins)), b: num(sum(d.outs)) }) : t(as === 'in' ? 'upInHint' : 'upOutHint')}</p></div>
      <div className="foot"><button className="btn" onClick={() => setOpen(null)}>{t('back')}</button><button className="btn primary" disabled={state === 'busy'} onClick={take}>{t('upNext')}</button></div>
    </>;
  }
  return <>
    <p className="soft">{t('upIntro')}</p>
    <label className="paste">{t('upPaste')}<textarea rows={10} value={text} placeholder={t('upExample')} onChange={(e) => setText(e.target.value)} /></label>
    <p className="soft">{t('upPasteHint')}</p>
    {planned && <label className="check"><input type="checkbox" checked={anew} onChange={(e) => setAnew(e.target.checked)} /><span>{t('upAnew')}</span></label>}
    {/^https?:\/\//.test(text.trim()) && <p className="hint warn flat">{t('noLinks')}</p>}
    {state === 'empty' && <p className="hint warn flat" role="alert">{t('unreadable')}</p>}
    {state === 'failed' && <p className="hint warn flat" role="alert">{t('readFailed')}</p>}
    <div className="foot"><label className="btn file"><input type="file" accept=".txt,.csv,.dek,.dec,text/plain,text/csv" disabled={!ready} onChange={(e) => { const f = e.target.files?.[0]; if (f && f.size < 5e6) void f.arrayBuffer().then((b) => { const s = decode(b); return s === null ? setState('empty') : load(s); }); }} />{t('pick')}</label><button className="btn primary" disabled={!text.trim() || !ready || state === 'busy'} onClick={() => void load(text)}>{t(state === 'busy' ? 'reading' : 'readIt')}</button></div>
    <div className="up-or"><p className="soft">{t('upOr')}</p><div className="wrap"><button className="btn" onClick={() => onPick('in')}><Plus />{t('upPickIn')}</button><button className="btn" onClick={() => onPick('out')}><Minus />{t('upPickOut')}</button></div></div>
  </>;
}

/* ---------- choosing single cards ---------- */

function Pick({ side, list, ins, outs, onPick }: { side: 'in' | 'out'; list: Slot[]; ins: Slot[]; outs: Slot[]; onPick: (x: Omit<Item, 'qty'>, name: string) => void }) {
  const [text, setText] = useState(''), q = useDebounced(text.trim(), 90), enter = useRef<() => void>(() => undefined), field = useRef<HTMLInputElement>(null);
  const { map: facts } = useFactsOf(list.map((s) => s.name));
  const name = (s: Slot) => facts.get(s.name)?.local ?? s.name;
  const left = (s: Slot) => s.qty - (outs.find((x) => x.name === s.name && x.board === s.board)?.qty ?? 0);
  const mine = list.filter((s) => (side === 'in' ? s.board === 'maybe' && !ins.some((x) => x.name === s.name) : s.board !== 'maybe' && left(s) > 0))
    .filter((s) => side === 'in' || !q || `${name(s)} ${s.name}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => name(a).localeCompare(name(b)));
  const go = (s: Slot) => onPick({ name: s.name, board: side === 'in' ? 'main' : s.board, pin: s.pin }, name(s));
  if (side === 'out') enter.current = () => { if (q && mine[0]) { go(mine[0]); setText(''); } };
  return <>
    <form className="find big" onSubmit={(e) => { e.preventDefault(); enter.current(); }}><Search aria-hidden /><input ref={field} autoFocus type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text} placeholder={t('placeholder')} aria-label={t('placeholder')} onChange={(e) => setText(e.target.value)} /></form>
    {side === 'in' && q ? <Any q={q} list={`${IN}${list[0]?.deck}`} enter={enter} onPick={(r) => { onPick({ name: r.name, board: 'main' }, r.local ?? r.name); setText(''); field.current?.focus(); }} /> : <>
      <p className="soft spaced">{side === 'out' ? (mine.length ? t('upOutTap') : t('none')) : t(mine.length ? 'upFromMaybe' : 'addHint')}</p>
      <ul className="hits">{mine.map((s) => { const x = facts.get(s.name); return (
        <li key={s.id}><button onClick={() => go(s)}><CardArt sid={x?.sid ?? ''} name={name(s)} type="" size="thumb" img={!!x} /><span><b>{side === 'out' && times(left(s))}{name(s)}</b><span>{x?.localType || x?.type}</span></span></button></li>); })}</ul></>}
  </>;
}

/* ---------- the plan ---------- */

function Plan({ l, list, ins, outs, note, title, onMode }: { l: Location; list: Slot[]; ins: Slot[]; outs: Slot[]; note: Note | null; title: ReactNode; onMode: (m: Mode) => void }) {
  const { slots, stock, places } = useCollection(), { basics, prices } = usePrefs();
  const [kept, setKept] = useState(false);
  /** Entries that stay in the plan for later. */
  const [later, setLater] = useState<string[]>([]);
  const [to, setTo] = useState(UNSORTED.id), [fetch_, setFetch] = useState(true), [busy, setBusy] = useState(false);
  const { map: facts, ready } = useFactsOf([...list, ...ins].map((s) => s.name));
  const on = (s: Slot) => !later.includes(s.id), goIn = ins.filter(on), goOut = outs.filter(on);
  const flip = (ids: string[], off: boolean) => setLater(off ? [...new Set([...later, ...ids])] : later.filter((x) => !ids.includes(x)));
  // Where the new cards are does not depend on the ticks, or their places would jump about.
  const all = useMemo(() => outcome(l.id, listAfter(l.id, list, ins, outs), slots, stock.values(), places, { basics }), [l.id, list, ins, outs, slots, stock, places, basics]);
  const key = later.join(), changed = useMemo(() => listAfter(l.id, list, goIn, goOut), [l.id, list, ins, outs, key]);
  const then = useMemo(() => outcome(l.id, changed, slots, stock.values(), places, { basics }), [l.id, changed, slots, stock, places, basics]);
  const coming = arriving(then, goIn), ids = new Set(changed.map((s) => s.id)), next = [...list.filter((s) => !ids.has(s.id)), ...changed.filter((s) => !s.deleted).map((s) => ({ ...s, at: '' }))];
  const now = sizeOf(l, list), size = sizeOf(l, next), format = formatOf(l, next);
  const check = (s: Slot[]): Issue[] => (!format || !ready ? [] : format === 'commander' ? checkCommander(s, facts) : checkFormat(s, facts, format));
  const old = check(list), issues = check(next).flatMap((i): Issue[] => {
    // The size stands above; what was wrong before is not the fault of the upgrade.
    if (i.kind === 'count' || i.kind === 'few') return [];
    if (!('names' in i)) return old.some((x) => x.kind === i.kind) ? [] : [i];
    const had = old.find((x) => x.kind === i.kind), names = i.names.filter((n) => !(had && 'names' in had && had.names.includes(n)));
    return names.length ? [{ ...i, names }] : [];
  });
  const buy = ins.flatMap((s) => { const n = lacking(all, s); return n ? [{ name: s.name, qty: n }] : []; }), price = buy.reduce((n, x) => n + x.qty * (facts.get(x.name)?.eur ?? 0), 0);
  const lackingIds = ins.filter((s) => lacking(all, s) > 0).map((s) => s.id);
  const name = (n: string) => facts.get(n)?.local ?? n;
  const drop = (s: Slot) => void commit('edit', name(s.name), [], { slots: [slot(s.deck, s.board, s.name, 0, s.pin)] });
  const go = async () => {
    setBusy(true);
    const moves = [...sendOff(then.leaving, to, then.wanted), ...(fetch_ ? coming.flatMap((p) => change(p.stack, p.qty, { loc: l.id })) : [])];
    await commit(moves.length ? 'move' : 'edit', t('upgradeFor', { d: l.name }), moves, { slots: [...changed, ...dropped({ ins: goIn, outs: goOut })] });
    useUi.setState({ deckTab: 'list' });
    close();
    toast(t('upDone', { a: num(sum(goIn)), b: num(sum(goOut)) }), true);
  };
  const half = (side: 'in' | 'out', cards: Slot[]) => {
    const off = cards.filter((s) => !on(s)).length;
    return (
      <section className="panel group-box up-half" data-side={side} aria-label={t(side === 'in' ? 'inTab' : 'outTab')}>
        <div className="group-head"><h3>{side === 'in' ? <Plus aria-hidden /> : <Minus aria-hidden />}{t(side === 'in' ? 'inTab' : 'outTab')}</h3><span>{off ? t('upSome', { a: num(sum(cards.filter(on))), b: num(sum(cards)) }) : num(sum(cards))}</span></div>
        <ul>{cards.map((s) => { const x = facts.get(s.name), r = side === 'in' ? rowOf(all, s) : undefined; return (
          <li key={s.id} data-off={!on(s) || undefined}>
            <input type="checkbox" checked={on(s)} onChange={() => flip([s.id], on(s))} aria-label={t('upTick', { c: name(s.name) })} />
            <button disabled={!x} onClick={() => x && peek(x.o, x.p)}><span>{times(s.qty)}{name(s.name)}{s.board !== 'main' && <em>{t(s.board === 'side' ? 'sideboard' : 'commanderCard')}</em>}</span>{r && <Status r={r} places={places} />}</button>
            <button className="drop" onClick={() => drop(s)} aria-label={t('upDrop', { c: name(s.name) })} title={t('upDrop', { c: name(s.name) })}><X aria-hidden /></button>
          </li>); })}</ul>
        {!cards.length && <p className="soft pad">{t(side === 'in' ? 'upNoIn' : 'upNoOut')}</p>}
        <button className="link" onClick={() => onMode(side)}>{t(side === 'in' ? 'upPickIn' : 'upPickOut')}</button>
      </section>);
  };
  const nothing = !goIn.length && !goOut.length, maybe = (note?.maybe ?? []).filter((x) => !list.some((s) => s.name === x.name));
  const keep = () => { setKept(true); void commit('edit', l.name, [], { slots: maybe.map((x) => slot(l.id, 'maybe', x.name, x.qty, x.pin)) }).then(() => toast(t('upMaybeDone'), true)); };
  return (
    <Modal wide title={title} onClose={close} foot={<div className="foot">
      <button className="btn danger" onClick={() => { close(); void commit('edit', t('upgradeFor', { d: l.name }), [], { slots: dropped({ ins, outs }) }).then(() => toast(t('upDropped'), true)); }}>{t('upDiscard')}</button>
      <span className="gap" /><button className="btn primary" disabled={nothing || busy} onClick={() => void go()}>{t('upApply')}</button></div>}>
      <div className="up-top"><p className="up-size" role="status"><span>{num(now.n)}</span><ArrowRight aria-label="→" /><span className={size.good === null ? 'tag' : size.good ? 'tag good' : 'tag warn'}>{t('nCards', { n: num(size.n) })}</span></p>
        <span className="wrap"><button className="btn" onClick={() => void copyWithPlan(l)}><CopyPlus />{t('copyWithPlan')}</button><button className="btn" onClick={() => onMode('paste')}><ClipboardPaste />{t('upMore')}</button></span></div>
      {note && note.lost.length > 0 && <p className="hint warn flat"><span>{t('leftOut')}: <b>{note.lost.join(', ')}</b></span></p>}
      {note && note.absent.length > 0 && <p className="hint warn flat"><span>{t('upAbsent')}: <b>{note.absent.map(name).join(', ')}</b></span></p>}
      {note && note.guessed.length > 0 && <p className="soft">{t('upGuessed')}: {note.guessed.join(', ')}</p>}
      {!kept && maybe.length > 0 && <div className="hint flat"><p>{t('upMaybe')}: <b>{maybe.map((x) => name(x.name)).join(', ')}</b></p><button className="btn small" onClick={keep}>{t('upMaybeKeep')}</button></div>}
      {sum(goOut) > now.n * 0.4 && <p className="hint warn flat"><span>{t('upBig', { n: num(sum(goOut)), a: num(now.n) })}</span></p>}
      {issues.map((i) => <p key={i.kind} className="hint warn flat"><span>{say(i, facts, format!)}</span></p>)}
      <div className="two-cols up-cols">{half('out', outs)}{half('in', ins)}</div>
      {buy.length > 0 && <div className="hint flat up-buy"><p>{many('upLack', sum(buy))}{prices && price > 0 && ` ${t('upCost', { p: euro(price) })}`}</p><span className="wrap">
        <button className="btn small" onClick={() => void copyText(buy.map((x) => `${x.qty} ${x.name}`).join('\n'), t('copied'))}><Copy />{t('copyCardmarket')}</button>
        <button className="btn small" onClick={() => flip(lackingIds, lackingIds.some((x) => !later.includes(x)))}>{t(lackingIds.every((x) => later.includes(x)) ? 'upAllAgain' : 'upOnlyOwn')}</button></span></div>}
      {(then.leaving.length > 0 || coming.length > 0) && <section className="panel up-cards"><h3>{t('upCards')}</h3>
        {then.leaving.length > 0 && <div><p>{many('upLeaving', sum(then.leaving))}</p><WherePick value={to} wanted={then.wanted.size > 0} onChange={setTo} /></div>}
        {coming.length > 0 && <label className="check"><input type="checkbox" checked={fetch_} onChange={(e) => setFetch(e.target.checked)} /><span>{many('upComing', sum(coming))}</span></label>}</section>}
    </Modal>
  );
}

/** Cards of the list that go into the plan; those of the maybeboard come in, all others go out. */
export async function planPicked(l: Location, picked: Slot[]) {
  const now = upgradeOf(useCollection.getState().slots, l.id), item = (s: Slot): Item => ({ name: s.name, qty: s.qty, board: s.board === 'maybe' ? 'main' : s.board, pin: s.pin });
  await commit('edit', t('upgradeFor', { d: l.name }), [], { slots: planned(l.id, now, { ins: picked.filter((s) => s.board === 'maybe').map(item), outs: picked.filter((s) => s.board !== 'maybe').map(item) }) });
}
