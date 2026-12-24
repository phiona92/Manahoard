import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useCollection } from '../data/db.ts';
import { WISH } from '../domain/decks.ts';
import { decodeWants, encodeWants, wantsIn } from '../domain/trade.ts';
import type { Wants } from '../domain/trade.ts';
import { euro, num, t } from '../i18n.ts';
import { close, usePrefs } from '../store.ts';
import { placeName } from './actions.ts';
import { Modal, Seg } from './controls.tsx';
import { copyText, toBuy } from './deckActions.ts';
import { useFacts } from './useFacts.ts';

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

/** The friend's wishes against the own free cards. */
function Offer({ wants, onBack }: { wants: Wants; onBack: () => void }) {
  const { stock, places, decks } = useCollection(), prices = usePrefs((s) => s.prices);
  const facts = useFacts(wants.want), who = wants.name || t('yourFriend');
  const list = useMemo(() => {
    const set = new Set(wants.want), m = new Map<string, { free: number; at: Set<string> }>();
    for (const s of stock.values()) {
      const l = places.get(s.loc), n = s.qty - (decks.planned.get(s.key) ?? []).reduce((k, x) => k + x.qty, 0);
      if (!s.name || !set.has(s.name) || n <= 0 || l?.kind === 'deck' || l?.kind === 'lent' || s.traits.includes('proxy')) continue;
      const g = m.get(s.name) ?? { free: 0, at: new Set() }; g.free += n; g.at.add(placeName(l)); m.set(s.name, g);
    }
    return [...m].map(([name, g]) => ({ name, ...g })).sort((a, b) => (facts.get(b.name)?.eur ?? 0) - (facts.get(a.name)?.eur ?? 0) || a.name.localeCompare(b.name));
  }, [wants, stock, places, decks, facts]);
  const sum = list.reduce((n, x) => n + (facts.get(x.name)?.eur ?? 0), 0);
  return (
    <Modal title={t('tradeFor', { f: who })} back={onBack} onClose={close}>
      <p>{t('tradeFound', { a: num(list.length), b: num(wants.want.length), f: who })}{prices && sum > 0 && ` ${t('worth', { v: euro(sum) })}.`}</p>
      {list.length > 0 && <><ul className="pull">{list.map((x) => { const f = facts.get(x.name); return <li key={x.name} className="buy offer"><span>{f?.local ?? x.name}<small>{num(x.free)}× {t('free').toLowerCase()}, {[...x.at].join(', ')}</small></span>{prices && <em>{f?.eur != null ? t('fromPrice', { p: euro(f.eur) }) : t('noPrice')}</em>}</li>; })}</ul>
        <button className="btn full spaced" onClick={() => void copyText(list.map((x) => `1 ${x.name}`).join('\n'), t('copied'))}>{t('copyList')}</button></>}
      <p className="soft">{t('tradeBack')}</p>
    </Modal>
  );
}
