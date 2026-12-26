import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { ownedRows } from '../data/client.ts';
import type { OwnedRow } from '../data/catalog.ts';
import { commit, useCollection } from '../data/db.ts';
import { WISH } from '../domain/decks.ts';
import { decodeWants, encodeWants, wantsIn } from '../domain/trade.ts';
import type { Wants } from '../domain/trade.ts';
import { euro, num, t } from '../i18n.ts';
import { close, toast, usePrefs } from '../store.ts';
import type { Stack } from '../domain/stock.ts';
import { placeName } from './actions.ts';
import { Modal, Seg } from './controls.tsx';
import { copyText, toBuy } from './deckActions.ts';

/** Two people compare: each shows a code with what they look for, the other sees what they could give. */
export function TradeDialog({ code }: { code?: string }) {
  const [tab, setTab] = useState<'show' | 'scan'>(code ? 'scan' : 'show');
  const [got, setGot] = useState<Wants | null>(null);
  const [bad, setBad] = useState(false);
  const take = async (text: string) => { const c = wantsIn(text) ?? (/^[\w-]{20,}$/.test(text.trim()) ? text.trim() : null); try { if (!c) throw new Error('none'); setGot(await decodeWants(c)); setBad(false); } catch { setBad(true); } };
  useEffect(() => { if (code) void take(`#trade=${code}`); }, [code]);
  if (got) return <Offer wants={got} onBack={() => { setGot(null); setTab('scan'); }} />;
  return (
    <Modal title={t('tradeTitle')} onClose={close}>
      <Seg<'show' | 'scan'> label={t('tradeWhat')} value={tab} options={[['show', t('tradeShow')], ['scan', t('tradeScan')]]} onChange={(v) => { setTab(v); setBad(false); }} />
      {tab === 'show' ? <Show /> : <Reader onText={(s) => void take(s)} />}
      {bad && <p className="hint warn flat" role="alert">{t('tradeBad')}</p>}
    </Modal>
  );
}

function Show() {
  const { slots, decks } = useCollection(), me = usePrefs((s) => s.me);
  const [lack, setLack] = useState(true);
  const wishes = useMemo(() => slots.filter((s) => s.deck === WISH).map((s) => s.name), [slots]), missing = useMemo(() => [...toBuy(decks).keys()], [decks]);
  const want = useMemo(() => [...new Set([...wishes, ...(lack ? missing : [])])], [wishes, missing, lack]);
  const [url, setUrl] = useState('');
  useEffect(() => { let live = true; setUrl(''); if (want.length) void encodeWants({ name: me.trim(), want }).then((c) => { if (live) setUrl(`${new URL('.', document.baseURI).href}#trade=${c}`); }); return () => { live = false; }; }, [want, me]);
  const svg = useMemo(() => { if (!url) return null; try { const q = qrcode(0, 'L'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); } catch { return ''; } }, [url]);
  return <>
    <p>{t('tradeShowText')}</p>
    <div className="fields"><label className="wide">{t('yourName')}<input className="text" value={me} maxLength={40} onChange={(e) => usePrefs.setState({ me: e.target.value })} /></label></div>
    {missing.length > 0 && <label className="check"><input type="checkbox" checked={lack} onChange={(e) => setLack(e.target.checked)} />{t('tradeMissing', { n: num(missing.length) })}</label>}
    {!want.length ? <p className="soft">{t('tradeNothing')}</p> : <><p className="soft">{t('tradeCount', { n: num(want.length) })}</p>
      {svg ? <div className="qr centre" role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: svg }} /> : svg === '' && <p className="soft">{t('tradeBig')}</p>}
      <button className="btn full spaced" disabled={!url} onClick={() => void copyText(url, t('copied'))}>{t('copyLink')}</button></>}
  </>;
}

/** Reads a code with the camera. The library for it is only loaded here. */
function Reader({ onText }: { onText: (s: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'on' | 'off'>('on');
  const [text, setText] = useState('');
  const told = useRef(onText);
  told.current = onText;
  useEffect(() => {
    let live = true, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout>;
    void (async () => {
      try {
        const [{ default: read }, s] = await Promise.all([import('jsqr'), navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } } })]);
        stream = s;
        if (!live) return s.getTracks().forEach((x) => x.stop());
        const v = video.current!, c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true })!;
        v.srcObject = s;
        await v.play().catch(() => undefined);
        // Whether a dense code is read depends on how its dots meet the pixels, so each look uses another size.
        const sizes = [1440, 900, 1200, 700];
        let turn = 0;
        const look = () => {
          if (!live) return;
          if (v.videoWidth) {
            const k = Math.min(1, sizes[turn++ % sizes.length]! / Math.max(v.videoWidth, v.videoHeight));
            c.width = v.videoWidth * k; c.height = v.videoHeight * k;
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const hit = read(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
            if (hit?.data && wantsIn(hit.data)) return told.current(hit.data);
          }
          timer = setTimeout(look, 80);
        };
        look();
      } catch { if (live) setState('off'); }
    })();
    return () => { live = false; clearTimeout(timer); stream?.getTracks().forEach((x) => x.stop()); };
  }, []);
  return <>
    <p>{t('tradeScanText')}</p>
    {state === 'on' ? <video ref={video} className="reader" playsInline muted /> : <p className="hint warn flat">{t('camDenied')}</p>}
    <form className="inline" onSubmit={(e) => { e.preventDefault(); onText(text); }}><input className="text" value={text} placeholder={t('tradePaste')} aria-label={t('tradePaste')} onChange={(e) => setText(e.target.value)} /><button className="btn" disabled={!text.trim()}>{t('readIt')}</button></form>
  </>;
}

/** One version of a card that could change hands, and where its free copies lie. */
interface Version { row: OwnedRow; finish: string; lang: string; stacks: { s: Stack; free: number }[]; free: number }

/** The friend's wishes against the own free cards. Each copy shows its own price, not that of the cheapest there is. */
function Offer({ wants, onBack }: { wants: Wants; onBack: () => void }) {
  const { tiles, places, decks } = useCollection(), prices = usePrefs((s) => s.prices), who = wants.name || t('yourFriend');
  const [rows, setRows] = useState<Map<string, OwnedRow> | null>(null);
  /** Chosen version for each card that is given away. */
  const [gone, setGone] = useState<Record<string, string | undefined>>({});
  const [shown, setShown] = useState<Record<string, string>>({});
  const mine = useMemo(() => {
    const set = new Set(wants.want);
    return tiles.flatMap((x) => {
      const stacks = !x.name || !set.has(x.name) ? [] : x.stacks.flatMap((s) => {
        const free = s.qty - (decks.planned.get(s.key) ?? []).reduce((k, y) => k + y.qty, 0);
        return free > 0 && !['deck', 'lent'].includes(places.get(s.loc)?.kind ?? '') && !s.traits.includes('proxy') ? [{ s, free }] : [];
      });
      return stacks.length ? [{ x, stacks }] : [];
    });
  }, [wants, tiles, places, decks]);
  const key = mine.map((m) => m.x.id).join('\n');
  useEffect(() => { let live = true; void ownedRows(key ? key.split('\n') : []).then((r) => { if (live) setRows(new Map(r.flatMap((x) => (x ? [[x.id, x] as const] : [])))); }); return () => { live = false; }; }, [key]);
  const list = useMemo(() => {
    const m = new Map<string, Version[]>();
    for (const { x, stacks } of mine) { const row = rows?.get(x.id); if (row) m.set(x.name!, [...(m.get(x.name!) ?? []), { row, finish: x.finish, lang: x.lang, stacks, free: stacks.reduce((n, y) => n + y.free, 0) }]); }
    // The cheapest copy first: that is the one to give away unless somebody asks for another.
    for (const l of m.values()) l.sort((a, b) => (a.row.eur ?? 1e9) - (b.row.eur ?? 1e9));
    return [...m].map(([name, all]) => ({ name, all })).sort((a, b) => (b.all[0]!.row.eur ?? 0) - (a.all[0]!.row.eur ?? 0) || a.name.localeCompare(b.name));
  }, [mine, rows]);
  const at = (x: (typeof list)[0]) => x.all.find((c) => c.row.id === (gone[x.name] ?? shown[x.name])) ?? x.all[0]!;
  const picked = list.filter((x) => gone[x.name]).map(at), sum = picked.reduce((n, c) => n + (c.row.eur ?? 0), 0);
  const say = (c: Version) => [`${c.row.id.split('|')[0]!.toUpperCase()} ${c.row.id.split('|')[1]}`, c.lang.toUpperCase(), c.finish !== 'nonfoil' && t(c.finish as 'foil')].filter(Boolean).join(' · ');
  const line = (c: Version) => { const [set, cn] = c.row.id.split('|'); return `1 ${c.row.name} (${set!.toUpperCase()}) ${cn}${c.finish === 'nonfoil' ? '' : c.finish === 'etched' ? ' *E*' : ' *F*'}`; };
  const giveAway = async () => {
    const n = picked.length;
    setGone({});
    await commit('remove', t('tradeFor', { f: who }), picked.map(({ stacks: [first] }) => ({ qty: 1, from: first!.s.key, to: null, name: first!.s.name })));
    toast(t('tradeGone', { n: num(n) }), true);
  };
  if (!rows) return <Modal title={t('tradeFor', { f: who })} back={onBack} onClose={close}><p className="soft">{t('opening')}</p></Modal>;
  return (
    <Modal title={t('tradeFor', { f: who })} back={onBack} onClose={close} foot={list.length > 0 && <div className="foot"><p role="status"><b>{t('tradePicked', { n: num(picked.length) })}{prices && sum > 0 && `, ${euro(sum)}`}</b></p>
      <button className="btn" disabled={!picked.length} onClick={() => void copyText(picked.map(line).join('\n'), t('copied'))}>{t('copyList')}</button><button className="btn primary" disabled={!picked.length} onClick={() => void giveAway()}>{t('tradeOut')}</button></div>}>
      <p>{t('tradeFound', { a: num(list.length), b: num(wants.want.length), f: who })}</p>
      {list.length > 0 && <><p className="soft">{t('tradePick')}</p><ul className="pull trade">{list.map((x) => { const c = at(x), name = c.row.local ?? c.row.name; return (
        <li key={x.name}><label className="check"><input type="checkbox" checked={!!gone[x.name]} onChange={(e) => setGone({ ...gone, [x.name]: e.target.checked ? c.row.id : undefined })} />
          <span>{name}<small>{x.all.length === 1 && `${say(c)} · `}{num(c.free)}× {t('free').toLowerCase()}, {[...new Set(c.stacks.map((y) => placeName(places.get(y.s.loc))))].join(', ')}</small></span>{prices && <em>{c.row.eur != null ? euro(c.row.eur) : t('noPrice')}</em>}</label>
          {x.all.length > 1 && <select className="pill" aria-label={t('tradeWhich', { c: name })} value={c.row.id} onChange={(e) => { const v = e.target.value; setShown({ ...shown, [x.name]: v }); if (gone[x.name]) setGone({ ...gone, [x.name]: v }); }}>{x.all.map((y) => <option key={y.row.id} value={y.row.id}>{say(y)}{prices && y.row.eur != null ? ` · ${euro(y.row.eur)}` : ''}</option>)}</select>}</li>); })}</ul></>}
      <p className="soft">{t('tradeBack')}</p>
    </Modal>
  );
}
