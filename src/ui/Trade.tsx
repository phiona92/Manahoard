import { useEffect, useMemo, useState } from 'react';
import { useCollection } from '../data/db.ts';
import { WISH } from '../domain/decks.ts';
import { decodeWants, encodeWants, wantsIn } from '../domain/trade.ts';
import type { Wants } from '../domain/trade.ts';
import { num, t } from '../i18n.ts';
import { close, usePrefs } from '../store.ts';
import { Modal, Seg } from './controls.tsx';
import { copyText, toBuy } from './deckActions.ts';
import { Reader, qrOf } from './Reader.tsx';
import { Swap } from './Swap.tsx';

/** Two people compare: each shows a code with what they look for, the other sees what they could give. */
export function TradeDialog({ code }: { code?: string }) {
  const [tab, setTab] = useState<'show' | 'scan' | 'free'>(code ? 'scan' : 'show');
  const [got, setGot] = useState<Wants | null>(null);
  const [bad, setBad] = useState(false);
  const take = async (text: string) => { const c = wantsIn(text) ?? (/^[\w-]{20,}$/.test(text.trim()) ? text.trim() : null); try { if (!c) throw new Error('none'); setGot(await decodeWants(c)); setBad(false); } catch { setBad(true); } };
  useEffect(() => { if (code) void take(`#trade=${code}`); }, [code]);
  if (got) return <Swap wants={got} onBack={() => { setGot(null); setTab('scan'); }} />;
  if (tab === 'free') return <Swap wants={null} onBack={() => setTab('show')} />;
  return (
    <Modal title={t('tradeTitle')} onClose={close}>
      <Seg<'show' | 'scan' | 'free'> label={t('tradeWhat')} value={tab} options={[['show', t('tradeShow')], ['scan', t('tradeScan')], ['free', t('tradeFree')]]} onChange={(v) => { setTab(v); setBad(false); }} />
      {tab === 'show' ? <Show /> : <Reader hint={t('tradeScanText')} paste={t('tradePaste')} go={t('readIt')} known={(s) => !!wantsIn(s)} onText={(s) => void take(s)} />}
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
  const svg = useMemo(() => qrOf(url), [url]);
  return <>
    <p>{t('tradeShowText')}</p>
    <div className="fields"><label className="wide">{t('yourName')}<input className="text" value={me} maxLength={40} onChange={(e) => usePrefs.setState({ me: e.target.value })} /></label></div>
    {missing.length > 0 && <label className="check"><input type="checkbox" checked={lack} onChange={(e) => setLack(e.target.checked)} />{t('tradeMissing', { n: num(missing.length) })}</label>}
    {!want.length ? <p className="soft">{t('tradeNothing')}</p> : <><p className="soft">{t('tradeCount', { n: num(want.length) })}</p>
      {svg ? <div className="qr centre" role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: svg }} /> : svg === '' && <p className="soft">{t('tradeBig')}</p>}
      <button className="btn full spaced" disabled={!url} onClick={() => void copyText(url, t('copied'))}>{t('copyLink')}</button></>}
  </>;
}
