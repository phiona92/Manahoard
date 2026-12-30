import { FileDown, Package, Plus, ScanLine } from 'lucide-react';
import { t } from '../i18n.ts';
import { open, show } from '../store.ts';

/** Whoever has nothing in the app yet, and three ways to begin. */
export const Start = ({ text = t('emptyText') }: { text?: string }) => (
  <div className="empty">
    <p><b>{t('emptyTitle')}</b></p><p>{text}</p>
    <ul className="starts">
      <li><button onClick={() => show({ kind: 'scan' })}><ScanLine aria-hidden /><b>{t('scanCards')}</b><span>{t('startScan')}</span></button></li>
      <li><button onClick={() => open({ type: 'import' })}><FileDown aria-hidden /><b>{t('importIt')}</b><span>{t('startImport')}</span></button></li>
      <li><button onClick={() => open({ type: 'deckImport', sold: true })}><Package aria-hidden /><b>{t('pickSold')}</b><span>{t('startSold')}</span></button></li>
    </ul>
    <button className="link" onClick={() => open({ type: 'add' })}><Plus aria-hidden />{t('startOne')}</button>
  </div>
);
