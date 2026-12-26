import { Check, QrCode } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { endPairing, joinPairing, leavePairing, linkNow, renewPairing, startPairing, useLink } from '../data/link.ts';
import type { LinkTrouble } from '../data/link.ts';
import { fromCode, toCode } from '../domain/link.ts';
import { num, t } from '../i18n.ts';
import { close, toast } from '../store.ts';
import { isUninstalledIos } from './actions.ts';
import { copyText } from './deckActions.ts';
import { Reader, qrOf } from './Reader.tsx';
import { when } from './Sync.tsx';

/** Troubles that pass by themselves are only mentioned in the dialog. */
export const needsHelp = (x: LinkTrouble | null) => !!x && x !== 'offline' && x !== 'paused';

/** Pairing devices with one code. `code` comes from a link that a camera has read. */
export function LinkPanel({ code }: { code?: string }) {
  const s = useLink();
  const [step, setStep] = useState<'code' | 'scan' | null>(null);
  const [given, setGiven] = useState(code ?? '');
  const [bad, setBad] = useState(false);
  // Look right away, so what is shown is not half a minute old.
  useEffect(() => { void linkNow(); }, []);
  const take = (text: string) => { const b = fromCode(text); setBad(!b); if (b) { setGiven(toCode(b)); setStep(null); } };
  const join = async () => { if (await joinPairing(given)) { setGiven(''); toast(t('pairDone')); } };
  const start = async () => { if (await startPairing()) setStep('code'); };
  const secret = given ? fromCode(given) : null;

  return (
    <section className="panel first-panel">
      <h3>{t(s.on ? 'pairOn' : 'pairTitle')}</h3>
      {s.trouble && <p className={`hint flat ${needsHelp(s.trouble) ? 'warn' : ''}`} role="alert">{t(`link_${s.trouble}`)}</p>}
      {s.on ? <>
        <p className={s.trouble || !s.last ? 'soft' : 'fine'}>{!s.trouble && s.last && <Check aria-hidden />}{s.last ? t('syncLast', { d: when(s.last) }) : t('syncing')}{s.last && s.devices > 1 && ` · ${t('pairDevices', { n: num(s.devices) })}`}</p>
        {step === 'code' || s.devices < 2 ? <Code code={s.code} /> : <button className="btn" onClick={() => setStep('code')}><QrCode />{t('pairMore')}</button>}
        <Manage />
      </> : secret ? <>
        <p><b>{t('pairAsk')}</b></p><p>{t('pairAskText')}</p>
        <div className="wrap"><button className="btn primary" disabled={s.busy} onClick={() => void join()}>{t('pairGo')}</button><button className="btn" onClick={() => setGiven('')}>{t('cancel')}</button></div>
      </> : step === 'scan' ? <>
        <Reader hint={t('pairScan')} paste={t('pairPaste')} go={t('pairNext')} known={(x) => !!fromCode(x)} onText={take} />
        {bad && <p className="hint warn flat" role="alert">{t('pairBad')}</p>}
        <button className="btn" onClick={() => { setStep(null); setBad(false); }}>{t('back')}</button>
      </> : <>
        <p>{t('pairText')}</p>
        <div className="wrap"><button className="btn primary" disabled={s.busy} onClick={() => void start()}>{t('pairStart')}</button><button className="btn" disabled={s.busy} onClick={() => setStep('scan')}>{t('pairHave')}</button></div>
        {s.trouble === 'gone' && <button className="btn" onClick={() => void leavePairing()}>{t('pairSeen')}</button>}
      </>}
      {!s.on && isUninstalledIos() && <p className="hint warn flat">{t('pairIos')}</p>}
    </section>
  );
}

function Code({ code }: { code: string }) {
  const svg = useMemo(() => qrOf(`${new URL('.', document.baseURI).href}#pair=${code}`), [code]);
  return <>
    <p>{t('pairShow')}</p>
    {svg && <div className="qr small" role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: svg }} />}
    <p className="pair-code">{code}</p>
    <button className="btn" onClick={() => void copyText(code, t('copied'))}>{t('pairCopy')}</button>
    <p className="soft">{t('pairKeep')}</p>
  </>;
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
