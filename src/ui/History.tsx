import { useEffect, useState } from 'react';
import { db, undo, useCollection } from '../data/db.ts';
import { many, num, t } from '../i18n.ts';
import { close, toast } from '../store.ts';
import { stepText } from './actions.ts';
import { Modal } from './controls.tsx';
import { when } from './Sync.tsx';
import { timeOf } from '../domain/clock.ts';

/** What was done on this device, latest first. One step can be taken back together with all that came after it. */
export function HistoryDialog() {
  const steps = useCollection((s) => s.steps);
  const [ask, setAsk] = useState<string | null>(null), [busy, setBusy] = useState(false), [counts, setCounts] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let live = true;
    void db.moves.where('batch').anyOf(steps.map((b) => b.id)).toArray().then((all) => { if (!live) return; const m = new Map<string, number>(); for (const x of all) m.set(x.batch, (m.get(x.batch) ?? 0) + x.qty); setCounts(m); });
    return () => { live = false; };
  }, [steps]);
  const back = async (n: number) => {
    setBusy(true);
    let k = 0;
    try { while (k < n && await undo()) k++; } finally { setBusy(false); setAsk(null); }
    close();
    toast(many('stepsBack', k), 'redo');
  };
  return (
    <Modal title={t('historyTitle')} onClose={close}>
      <p className="soft">{t('historyText')}</p>
      {!steps.length && <p>{t('historyNone')}</p>}
      <ol className="history">{steps.map((b, i) => { const n = counts.get(b.id) ?? 0; return (
        <li key={b.id}><button aria-expanded={ask === b.id} onClick={() => setAsk(ask === b.id ? null : b.id)}><span><b>{stepText(b)}</b><em>{when(timeOf(b.at))}</em></span>{n > 0 && <i>{num(n)}×</i>}</button>
          {ask === b.id && <button className="btn primary" disabled={busy} onClick={() => void back(i + 1)}>{i ? t('stepsUndo', { n: num(i + 1) }) : t('stepUndo')}</button>}</li>); })}</ol>
    </Modal>
  );
}
