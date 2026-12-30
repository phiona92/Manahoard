import { Check, LoaderCircle, QrCode, RefreshCw, ScanLine } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useCollection } from '../data/db.ts';
import { endPairing, joinPairing, leavePairing, linkNow, renewPairing, startPairing, useLink, waitForOther } from '../data/link.ts';
import type { LinkTrouble } from '../data/link.ts';
import { choose } from '../data/sync.ts';
import type { Choice } from '../data/sync.ts';
import { fromCode, toCode } from '../domain/link.ts';
import { cardsText, num, t } from '../i18n.ts';
import { close, toast } from '../store.ts';
import { isUninstalledIos } from './actions.ts';
import { copyText } from './deckActions.ts';
import { Reader, qrOf } from './Reader.tsx';
import { when } from './Sync.tsx';

/** Troubles that pass by themselves are only mentioned in the dialog. */
export const needsHelp = (x: LinkTrouble | null) => !!x && x !== 'offline' && x !== 'paused';

/** Pairing devices with one code. `code` comes from a link that a camera has read. */
export function LinkPanel({ code }: { code?: string }) {
  const s = useLink(), alone = s.on && s.devices < 2;
  const [scan, setScan] = useState(false), [more, setMore] = useState(false);
  const [given, setGiven] = useState(code ?? '');
  const [bad, setBad] = useState(false);
  // Look right away, so what is shown is not half a minute old.
  useEffect(() => { void linkNow(); }, []);
  // Ask more often while the other device is being set up, but not all day.
  useEffect(() => {
    if (!alone) return;
    waitForOther(true);
    const enough = setTimeout(() => waitForOther(false), 10 * 60_000);
    return () => { clearTimeout(enough); waitForOther(false); };
  }, [alone]);
  const was = useRef(alone);
  useEffect(() => { if (was.current && s.on && !alone) toast(t('pairDone')); was.current = alone; }, [alone, s.on]);

  const take = (text: string) => { const b = fromCode(text); setBad(!b); if (b) { setGiven(toCode(b)); setScan(false); } };
  const join = async () => { const r = await joinPairing(given); if (r) setGiven(''); if (r === true) toast(t('pairDoneN', { c: cardsText(useCollection.getState().tiles.reduce((n, x) => n + x.qty, 0)) })); };
  const secret = given ? fromCode(given) : null;
  const wrong = s.trouble && <p className={`hint flat ${needsHelp(s.trouble) || !s.on ? 'warn' : ''}`} role="alert">{t(!s.on && s.trouble === 'offline' ? 'pairNoNet' : !s.on && s.trouble === 'paused' ? 'pairNoServer' : `link_${s.trouble}`)}</p>;

  const clock = !!s.skew && <p className="hint warn flat">{t(s.skew > 0 ? 'clockFast' : 'clockSlow', { d: span(Math.abs(s.skew)) })}</p>;

  if (s.on && s.devices >= 2) return (
    <section className="panel first-panel">
      <h3>{t('pairOn')}</h3>
      {wrong}
      <p className={s.trouble || !s.last ? 'soft' : 'fine'}>{!s.trouble && s.last && <Check aria-hidden />}{s.last ? t('syncLast', { d: when(s.last) }) : t('syncing')}{s.last && ` · ${t('pairDevices', { n: num(s.devices) })}`}</p>
      {s.trouble !== 'ended' && s.trouble !== 'tooBig' && <><p>{t('pairReady')}</p><button className="btn" disabled={s.busy} onClick={() => void linkNow()}><RefreshCw />{t('syncNow')}</button></>}
      {clock}
      {more ? <Steps code={s.code} /> : <button className="btn" onClick={() => setMore(true)}><QrCode />{t('pairMore')}</button>}
      <details><summary>{t('pairSpare')}</summary><p>{t('pairKeep')}</p><Spelled code={s.code} /></details>
      <How /><Manage />
    </section>
  );
  if (s.on) return (
    <section className="panel first-panel">
      <h3>{t('pairNow')}</h3>
      {wrong}{clock}
      <Steps code={s.code} />
      <p className="waits" role="status"><LoaderCircle aria-hidden />{t('pairWaits')}</p>
      <p className="soft">{t('pairLater')}</p>
      <button className="btn" disabled={s.busy} onClick={() => void endPairing().then((ok) => { if (ok) toast(t('pairStopped')); })}>{t('pairStop')}</button>
    </section>
  );
  return (
    <section className="panel first-panel">
      <h3>{t(secret ? 'pairAsk' : scan ? 'pairHave' : 'pairTitle')}</h3>
      {wrong}
      {isUninstalledIos() && <p className="hint warn flat">{t('pairIos')}</p>}
      {secret ? <Confirm busy={s.busy} go={() => void join()} stop={() => setGiven('')} /> : scan ? <>
        <Reader hint={t('pairScan')} paste={t('pairPaste')} go={t('pairNext')} known={(x) => !!fromCode(x)} onText={take} />
        {bad && <p className="hint warn flat" role="alert">{t('pairBad')}</p>}
        <button className="btn" onClick={() => { setScan(false); setBad(false); }}>{t('back')}</button>
      </> : <Begin busy={s.busy} show={() => void startPairing()} scan={() => setScan(true)} />}
      {s.trouble === 'gone' && !scan && !secret && <button className="btn" onClick={() => void leavePairing()}>{t('pairSeen')}</button>}
    </section>
  );
}

const span = (minutes: number) => (minutes < 120 ? t('minutesN', { n: num(minutes) }) : minutes < 2880 ? t('hoursN', { n: num(Math.round(minutes / 60)) }) : t('daysN', { n: num(Math.round(minutes / 1440)) }));

/** Which of the two devices is this? An empty one is most likely the second, so that comes first there. */
function Begin({ busy, show, scan }: { busy: boolean; show: () => void; scan: () => void }) {
  const empty = !useCollection((s) => s.tiles.length);
  const mine = <Way key="mine" title={t('pairMineQ')} text={t('pairMine')}><button className={empty ? 'btn' : 'btn primary'} disabled={busy} onClick={show}><QrCode />{t('pairStart')}</button></Way>;
  const other = <Way key="other" title={t('pairOtherQ')} text={t('pairOther')}><button className={empty ? 'btn primary' : 'btn'} disabled={busy} onClick={scan}><ScanLine />{t('pairHave')}</button></Way>;
  return <><p>{t('pairText')}</p><ul className="ways">{empty ? [other, mine] : [mine, other]}</ul><How /></>;
}
const Way = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => <li><b>{title}</b><p>{text}</p>{children}</li>;

function Confirm({ busy, go, stop }: { busy: boolean; go: () => void; stop: () => void }) {
  const n = useCollection((s) => s.tiles.reduce((a, x) => a + x.qty, 0));
  return <><p>{n ? t('pairAskFull', { n: num(n) }) : t('pairAskEmpty')} {t('pairAskOwn')}</p>
    <div className="wrap"><button className="btn primary" disabled={busy} onClick={go}>{t('pairGo')}</button><button className="btn" onClick={stop}>{t('cancel')}</button></div></>;
}

/** What to do on the other device, with the code to scan there. */
function Steps({ code }: { code: string }) {
  const svg = useMemo(() => qrOf(`${new URL('.', document.baseURI).href}#pair=${code}`), [code]);
  return <>
    <ol className="bullets num"><li>{t('pairStep1')}</li><li>{t('pairStep2')}</li><li>{t('pairStep3')}</li></ol>
    {svg && <div className="qr small" role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: svg }} />}
    <Spelled code={code} />
  </>;
}
const Spelled = ({ code }: { code: string }) => <><p className="pair-code">{code}</p><button className="btn" onClick={() => void copyText(code, t('copied'))}>{t('pairCopy')}</button></>;
const How = () => <details><summary>{t('pairHow')}</summary><ul className="bullets"><li>{t('pairHow1')}</li><li>{t('pairHow2')}</li><li>{t('pairHow3')}</li></ul></details>;

/** Both sides hold cards that have nothing in common. Only the user knows whether they are the same ones, entered twice. */
export function LinkChoice({ c }: { c: Choice }) {
  const [busy, setBusy] = useState(false);
  const go = async (how: 'both' | 'file') => { setBusy(true); await choose(how); if (!useLink.getState().trouble) toast(t('pairDone')); };
  return (
    <section className="panel first-panel">
      <h3>{t('pairStrangers')}</h3><p>{t('pairCounts', { a: num(c.here), b: num(c.there) })}</p><p>{t('pairWhich')}</p>
      <ul className="ways">
        <Way title={t('pairSame')} text={t('pairSameText', { n: num(c.there) })}><button className="btn" disabled={busy} onClick={() => void go('file')}>{t('pairTake')}</button></Way>
        <Way title={t('pairDiffer')} text={t('pairDifferText', { n: num(c.both) })}><button className="btn" disabled={busy} onClick={() => void go('both')}>{t('pairAdd')}</button></Way>
      </ul>
      <button className="btn" disabled={busy} onClick={() => void leavePairing().then(() => toast(t('pairStopped')))}>{t('pairNot')}</button>
    </section>
  );
}

function Manage() {
  const [ask, setAsk] = useState<'leave' | 'renew' | 'end' | null>(null);
  const busy = useLink((s) => s.busy);
  const go = async () => {
    if (ask === 'leave') { await leavePairing(); close(); toast(t('pairLeft')); return; }
    const ok = ask === 'renew' ? await renewPairing() : await endPairing();
    if (ok) { toast(t(ask === 'renew' ? 'pairRenewed' : 'pairLeft')); setAsk(null); }
  };
  return (
    <details><summary>{t('pairManage')}</summary>
      <div className="wrap">{(['leave', 'renew', 'end'] as const).map((x) => <button key={x} className={x === 'end' ? 'btn danger' : 'btn'} aria-pressed={ask === x} onClick={() => setAsk(x)}>{t(`pair_${x}`)}</button>)}</div>
      {ask && <div className="hint flat"><p>{t(`pairSure_${ask}`)}</p><div className="wrap"><button className="btn" onClick={() => setAsk(null)}>{t('cancel')}</button><button className="btn primary" disabled={busy} onClick={() => void go()}>{t(`pair_${ask}`)}</button></div></div>}
    </details>
  );
}
