import { useEffect } from 'react';
import { t } from '../i18n.ts';
import { show } from '../store.ts';
import type { View } from '../store.ts';

/** Its neighbour on the same address, wherever that is. */
export const OVERBOARD = new URL('../Overboard/', document.baseURI).href;

/**
 * Overboard inside this app. Installed on a phone, no web app can open another one, but it can show it:
 * both come from the same address, so the deck arrives and the game stays saved here.
 */
export function TableView({ hash = '', back }: { hash?: string; back?: View }) {
  useEffect(() => {
    const hear = (e: MessageEvent) => { if (e.origin === location.origin && e.data === 'overboard:close') show(back ?? { kind: 'all' }); };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, [back]);
  return <div className="app play"><iframe title="Overboard" src={`${OVERBOARD}${hash}`} allow="clipboard-write; clipboard-read; fullscreen; screen-wake-lock" aria-label={t('playTable')} /></div>;
}
