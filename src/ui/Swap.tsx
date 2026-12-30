import { ArrowLeftRight, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { OwnedRow, Row } from '../data/catalog.ts';
import type { Versions } from '../data/client.ts';
import { ownedRows, searchOwned, useCatalog, versions } from '../data/client.ts';
import { commit, useCollection } from '../data/db.ts';
import { FLAG } from '../data/schema.ts';
import { orderBy } from '../domain/order.ts';
import { UNSORTED, keyOf } from '../domain/stock.ts';
import type { Condition, Draft, Finish, Stack, Trait } from '../domain/stock.ts';
import type { Wants } from '../domain/trade.ts';
import { cardsText, euro, num, t } from '../i18n.ts';
import { close, toast, usePrefs } from '../store.ts';
import { placeName } from './actions.ts';
import { Any } from './Add.tsx';
import { CardArt } from './CardArt.tsx';
import { Modal, useDebounced } from './controls.tsx';
import { copyText } from './deckActions.ts';
import { CopyFields } from './Dialogs.tsx';
import { PrintList } from './Prints.tsx';

type PrintRow = Versions['prints'][number];
/** One version of a card that could change hands, and where its free copies lie. */
interface Version { row: OwnedRow; finish: string; lang: string; stacks: { s: Stack; free: number }[]; free: number }
/** A card that comes in. */
interface In { key: number; name: string; label: string; print: Pick<PrintRow, 'set' | 'cn' | 'eur' | 'eurFoil' | 'flags' | 'sid'>; prints: PrintRow[]; lang: string; finish: Finish; cond: Condition; traits: Trait[]; qty: number }

const madeAs = (p: Pick<PrintRow, 'flags'>) => (['nonfoil', 'foil', 'etched'] as Finish[]).filter((f) => p.flags & FLAG[f]);
const worth = (x: In) => (x.finish === 'nonfoil' ? x.print.eur : x.print.eurFoil ?? x.print.eur);
const Stepper = ({ n, max = 99, label, onChange }: { n: number; max?: number; label: string; onChange: (n: number) => void }) => <span className="stepper"><button className="btn icon" onClick={() => onChange(n - 1)} disabled={n < 2} aria-label={`${label}: ${t('minus1')}`}>−</button><output>{n}</output><button className="btn icon" onClick={() => onChange(n + 1)} disabled={n >= max} aria-label={`${label}: ${t('plus1')}`}>+</button></span>;

/**
 * Both halves of a trade: what leaves the own folders and what comes in, with the difference in euro. The friend's
 * wishes stand there right away; everything else is searched for. All of it is one step, so one undo takes it back.
 */
export function Swap({ wants, onBack }: { wants: Wants | null; onBack: () => void }) {
  const { tiles, places, decks } = useCollection(), prices = usePrefs((s) => s.prices), prefer = usePrefs((s) => s.cards), goal = usePrefs((s) => s.target), ready = useCatalog((s) => s.state === 'ready'), who = wants?.name || t('yourFriend');
  const title = wants ? t('tradeFor', { f: who }) : t('tradeFree');
  const [rows, setRows] = useState<Map<string, OwnedRow> | null>(null);
  /** Cards nobody asked for that were added by hand. */
  const [extra, setExtra] = useState<string[]>([]);
  /** Chosen version and number of copies for each card that is given away. */
  const [gone, setGone] = useState<Record<string, { id: string; qty: number } | undefined>>({});
  const [shown, setShown] = useState<Record<string, string>>({});
  const [got, setGot] = useState<In[]>([]), [open, setOpen] = useState<number | null>(null), [finding, setFinding] = useState<'out' | 'in' | null>(null);
  const mine = useMemo(() => {
    const set = new Set([...(wants?.want ?? []), ...extra]);
    return tiles.flatMap((x) => {
      const stacks = !x.name || !set.has(x.name) ? [] : x.stacks.flatMap((s) => { const free = freeOf(s, places, decks.planned); return free > 0 ? [{ s, free }] : []; });
      return stacks.length ? [{ x, stacks }] : [];
    });
  }, [wants, extra, tiles, places, decks]);
  const key = mine.map((m) => m.x.id).join('\n');
  // Opened by a link, this may be here before the catalogue is.
  useEffect(() => { if (!ready) return; let live = true; void ownedRows(key ? key.split('\n') : []).then((r) => { if (live) setRows(new Map(r.flatMap((x) => (x ? [[x.id, x] as const] : [])))); }); return () => { live = false; }; }, [key, ready]);
  const list = useMemo(() => {
    const m = new Map<string, Version[]>();
    for (const { x, stacks } of mine) { const row = rows?.get(x.id); if (row) m.set(x.name!, [...(m.get(x.name!) ?? []), { row, finish: x.finish, lang: x.lang, stacks, free: stacks.reduce((n, y) => n + y.free, 0) }]); }
    // The cheapest copy first: that is the one to give away unless somebody asks for another.
    for (const l of m.values()) l.sort((a, b) => (a.row.eur ?? 1e9) - (b.row.eur ?? 1e9));
    return [...m].map(([name, all]) => ({ name, all })).sort((a, b) => (b.all[0]!.row.eur ?? 0) - (a.all[0]!.row.eur ?? 0) || a.name.localeCompare(b.name));
  }, [mine, rows]);
  const at = (x: (typeof list)[0]) => x.all.find((c) => c.row.id === (gone[x.name]?.id ?? shown[x.name])) ?? x.all[0]!;
  const picked = list.flatMap((x) => { const g = gone[x.name], v = at(x); return g ? [{ v, qty: Math.min(g.qty, v.free) }] : []; });
  const sum = (l: { qty: number }[]) => l.reduce((n, x) => n + x.qty, 0), give = picked.reduce((n, x) => n + x.qty * (x.v.row.eur ?? 0), 0), take = got.reduce((n, x) => n + x.qty * (worth(x) ?? 0), 0), diff = Math.round((take - give) * 100) / 100;
  const open_ = [...picked.map((x) => x.v.row.eur), ...got.map(worth)].filter((x) => x == null).length;
  const say = (c: Version) => [`${c.row.id.split('|')[0]!.toUpperCase()} ${c.row.id.split('|')[1]}`, c.lang.toUpperCase(), c.finish !== 'nonfoil' && t(c.finish as 'foil')].filter(Boolean).join(' · ');
  const mark = (f: string) => (f === 'nonfoil' ? '' : f === 'etched' ? ' *E*' : ' *F*');
  const text = () => [...(picked.length ? [`${t('tradeGive')}:`, ...picked.map(({ v, qty }) => { const [set, cn] = v.row.id.split('|'); return `${qty} ${v.row.name} (${set!.toUpperCase()}) ${cn}${mark(v.finish)}`; })] : []), ...(picked.length && got.length ? [''] : []), ...(got.length ? [`${t('tradeGet')}:`, ...got.map((x) => `${x.qty} ${x.name} (${x.print.set.toUpperCase()}) ${x.print.cn}${mark(x.finish)}`)] : [])].join('\n');
  const loc = places.has(goal) && places.get(goal)!.kind !== 'lent' ? goal : UNSORTED.id;
  const [busy, setBusy] = useState(false);
  const done = async () => {
    if (busy) return;
    setBusy(true);
    const out: Draft[] = picked.flatMap(({ v, qty }) => { let left = qty; return v.stacks.flatMap(({ s, free }) => { const n = Math.min(left, free); left -= n; return n > 0 ? [{ qty: n, from: s.key, to: null, name: s.name }] : []; }); });
    const into: Draft[] = got.map((x) => ({ qty: x.qty, from: null, to: keyOf({ set: x.print.set, cn: x.print.cn, lang: x.lang, finish: x.finish, cond: x.cond, traits: x.traits, loc }), name: x.name }));
    const a = sum(picked), b = sum(got);
    try {
      await commit(!b ? 'remove' : !a ? 'add' : 'edit', `${wants?.name ? t('tradeStep', { f: wants.name }) : t('tradeStepOnly')}: ${[a && `−${num(a)}`, b && `+${num(b)}`].filter(Boolean).join(' ')}`, [...out, ...into]);
      toast(b && a ? t('tradeDone', { a: num(a), b: num(b) }) : b ? t('added', { n: num(b), c: got.length === 1 ? got[0]!.label : cardsText(b) }) : t('tradeGone', { n: num(a) }), true);
      setGone({}); setGot([]); setExtra([]);
      // With wishes still open there may be a second round.
      if (!wants) close();
    } finally { setBusy(false); }
  };
  const bring = async (r: Row) => {
    setFinding(null);
    const all = (await versions(r.set, r.cn, prefer))?.prints, print = all?.find((p) => p.set === r.set && p.cn === r.cn) ?? { ...r, eurFoil: null };
    const k = Date.now();
    setGot((g) => [...g, { key: k, name: r.name, label: r.local ?? r.name, print, prints: all ?? [], lang: prefer, finish: madeAs(print)[0] ?? 'nonfoil', cond: 'NM', traits: [], qty: 1 }]);
  };
  const change = (k: number, p: Partial<In>) => setGot((g) => g.map((x) => (x.key === k ? { ...x, ...p } : x)));

  if (finding) return <Finder side={finding} title={t(finding === 'in' ? 'tradeAddIn' : 'tradeAddOut')} onBack={() => setFinding(null)} onIn={(r) => void bring(r)} onOut={(r) => { setExtra((e) => [...new Set([...e, r.name])]); setGone((g) => ({ ...g, [r.name]: { id: r.id, qty: g[r.name]?.id === r.id ? g[r.name]!.qty : 1 } })); setFinding(null); }} />;
  if (!rows) return <Modal title={title} back={onBack} onClose={close}><p className="soft">{t('opening')}</p></Modal>;
  const some = picked.length + got.length > 0;
  return (
    <Modal wide title={title} back={onBack} onClose={close} foot={<div className="foot swap-foot"><p role="status">{prices && some
      ? <><b>{!diff ? t('tradeEven') : t(diff > 0 ? 'tradePlus' : 'tradeMinus', { p: euro(Math.abs(diff)) })}</b><small>{t('tradeSums', { a: euro(give), b: euro(take) })}{open_ > 0 && `, ${t('tradeOpen', { n: num(open_) })}`}</small></>
      : <b>{t('tradePicked', { n: num(sum(picked) + sum(got)) })}</b>}</p>
      <button className="btn" disabled={!some} onClick={() => void copyText(text(), t('copied'))}>{t('copyList')}</button><button className="btn primary" disabled={!some || busy} onClick={() => void done()}>{t(got.length ? 'tradeBook' : 'tradeOut')}</button></div>}>
      <div className="two-cols swap">
        <section className="panel"><div className="pull-head"><h3>{t('tradeGive')}</h3><button className="link" onClick={() => setFinding('out')}>{t('tradeMore')}</button></div>
          {wants && <p className="soft">{t('tradeFound', { a: num(list.filter((x) => wants.want.includes(x.name)).length), b: num(wants.want.length), f: who })}{list.length > 0 && ` ${t('tradePick')}`}</p>}
          {!wants && !list.length && <p className="soft">{t('tradeNoOut')}</p>}
          <ul className="pull trade">{list.map((x) => { const c = at(x), name = c.row.local ?? c.row.name, g = gone[x.name]; return (
            <li key={x.name}><label className="check"><input type="checkbox" checked={!!g} onChange={(e) => setGone({ ...gone, [x.name]: e.target.checked ? { id: c.row.id, qty: 1 } : undefined })} />
              <span>{name}<small>{x.all.length === 1 && `${say(c)} · `}{num(c.free)}× {t('free').toLowerCase()}, {[...new Set(c.stacks.map((y) => placeName(places.get(y.s.loc))))].join(', ')}</small></span>{prices && <em>{c.row.eur != null ? euro(c.row.eur) : t('noPrice')}</em>}</label>
              {(x.all.length > 1 || (g && c.free > 1)) && <div className="swap-how">
                {x.all.length > 1 && <select className="pill" aria-label={t('tradeWhich', { c: name })} value={c.row.id} onChange={(e) => { const v = e.target.value; setShown({ ...shown, [x.name]: v }); if (g) setGone({ ...gone, [x.name]: { id: v, qty: 1 } }); }}>{x.all.map((y) => <option key={y.row.id} value={y.row.id}>{say(y)}{prices && y.row.eur != null ? ` · ${euro(y.row.eur)}` : ''}</option>)}</select>}
                {g && c.free > 1 && <Stepper label={name} n={Math.min(g.qty, c.free)} max={c.free} onChange={(n) => setGone({ ...gone, [x.name]: { id: c.row.id, qty: n } })} />}</div>}</li>); })}</ul>
        </section>
        <section className="panel"><div className="pull-head"><h3>{t('tradeGet')}</h3><button className="link" onClick={() => setFinding('in')}>{t('tradeMore')}</button></div>
          {!got.length ? <p className="soft">{t('tradeNoIn')}</p> : <>
            <ul className="pull trade">{got.map((x) => { const p = worth(x); return <li key={x.key}>
              <div className="swap-in"><button className="who" aria-expanded={open === x.key} onClick={() => setOpen(open === x.key ? null : x.key)}><span>{x.label}<small>{x.print.set.toUpperCase()} {x.print.cn} · {x.lang.toUpperCase()} · {x.cond}{x.finish !== 'nonfoil' && ` · ${t(x.finish)}`} · <u>{t('edit')}</u></small></span></button>{prices && <em>{p != null ? euro(p) : t('noPrice')}</em>}<Stepper label={x.label} n={x.qty} onChange={(n) => change(x.key, { qty: n })} /><button className="btn icon quiet" aria-label={`${x.label}: ${t('takeOut')}`} onClick={() => setGot(got.filter((y) => y !== x))}><X /></button></div>
              {open === x.key && <div className="swap-edit"><CopyFields lang={x.lang} finish={x.finish} cond={x.cond} traits={x.traits} finishes={madeAs(x.print).length ? madeAs(x.print) : undefined} onChange={(y) => change(x.key, y)} />
                {x.prints.length > 1 && <PrintList prints={x.prints} name={x.label} set={x.print.set} cn={x.print.cn} onPick={(y) => { const print = x.prints.find((z) => z.p === y.p)!; change(x.key, { print, ...(madeAs(print).includes(x.finish) ? {} : { finish: madeAs(print)[0] ?? 'nonfoil' }) }); }} />}</div>}</li>; })}</ul>
            <label className="stack spaced">{t('goalTo')}<select value={loc} onChange={(e) => usePrefs.setState({ target: e.target.value })}>{[...places.values()].filter((l) => l.kind !== 'lent').map((l) => <option key={l.id} value={l.id}>{placeName(l)}</option>)}</select></label></>}
        </section>
      </div>
      {wants && <p className="soft"><ArrowLeftRight aria-hidden className="inline" /> {t('tradeBack')}</p>}
    </Modal>
  );
}

type Planned = ReturnType<typeof useCollection.getState>['decks']['planned'];
/** Copies of a pile that no deck holds or waits for. */
function freeOf(s: Stack, places: ReadonlyMap<string, { kind: string }>, planned: Planned): number {
  return ['deck', 'lent'].includes(places.get(s.loc)?.kind ?? '') || s.traits.includes('proxy') ? 0 : s.qty - (planned.get(s.key) ?? []).reduce((k, y) => k + y.qty, 0);
}

/** Looks for a card: among the own free ones, or any there is. */
function Finder({ side, title, onBack, onIn, onOut }: { side: 'out' | 'in'; title: string; onBack: () => void; onIn: (r: Row) => void; onOut: (r: OwnedRow) => void }) {
  const [text, setText] = useState(''), q = useDebounced(text.trim(), 90), enter = useRef<() => void>(() => undefined);
  const { tiles, places, decks } = useCollection(), prefer = usePrefs((s) => s.cards), [hits, setHits] = useState<OwnedRow[] | null>(null);
  useEffect(() => {
    if (side === 'in') return;
    let live = true;
    void searchOwned(q, null, orderBy(q ? 'name' : 'added'), prefer, false).then(async (f) => {
      const free = new Set(tiles.filter((x) => x.stacks.some((s) => freeOf(s, places, decks.planned) > 0)).map((x) => x.id));
      const r = await ownedRows(f.tiles.filter((id) => free.has(id)).slice(0, 40));
      if (live) setHits(r.flatMap((x) => (x ? [x] : [])));
    });
    return () => { live = false; };
  }, [q, side, tiles, places, decks, prefer]);
  if (side === 'out') enter.current = () => { if (q && hits?.[0]) onOut(hits[0]); };
  return <Modal title={title} back={onBack} onClose={close}>
    <form className="find big" onSubmit={(e) => { e.preventDefault(); enter.current(); }}><Search aria-hidden /><input autoFocus type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text} placeholder={t('placeholder')} aria-label={t('placeholder')} onChange={(e) => setText(e.target.value)} /></form>
    {side === 'in' ? <Any q={q} enter={enter} onPick={onIn} /> : !hits?.length ? <p className="soft">{hits && t('none')}</p> : <ul className="hits">{hits.map((r) => { const [set, cn, lang, finish] = r.id.split('|'); return <li key={r.id}><button onClick={() => onOut(r)}><CardArt sid={r.sid} name={r.local ?? r.name} type="" size="thumb" img={r.img} /><span><b>{r.local ?? r.name}</b><span>{[`${set!.toUpperCase()} ${cn}`, lang!.toUpperCase(), finish !== 'nonfoil' && t(finish as 'foil'), r.eur != null && euro(r.eur)].filter(Boolean).join(' · ')}</span></span></button></li>; })}</ul>}
  </Modal>;
}
