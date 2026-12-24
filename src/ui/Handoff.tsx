import { ExternalLink, Link } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useCollection } from '../data/db.ts';
import { isBasic } from '../domain/decks.ts';
import type { Slot } from '../domain/decks.ts';
import { encodeDeck } from '../domain/handoff.ts';
import type { Stack } from '../domain/stock.ts';
import { t } from '../i18n.ts';
import { close } from '../store.ts';
import { copyText } from './deckActions.ts';
import { Modal } from './controls.tsx';

/** Its neighbour on the same address, wherever that is. */
const OVERBOARD = new URL('../Overboard/', document.baseURI).href;

/** What the deck should hold, or what lies in it if it has no list. */
export function cardsFor(deck: string, slots: Slot[], stock: Iterable<Stack>): string[] {
  const list = slots.filter((s) => s.deck === deck && s.board !== 'maybe').map((s) => s.name);
  const names = list.length ? list : [...stock].flatMap((s) => (s.loc === deck && s.qty > 0 && s.name ? [s.name] : []));
  return [...new Set(names)].filter((n) => !isBasic(n)).sort();
}

export function HandoffDialog({ id }: { id: string }) {
  const { places, slots, stock } = useCollection();
  const l = places.get(id);
  const cards = useMemo(() => cardsFor(id, slots, stock.values()), [id, slots, stock]);
  const [url, setUrl] = useState('');
  useEffect(() => { let live = true; void encodeDeck({ id: `manahoard-${id}`, name: l?.name ?? '', cards }).then((c) => { if (live) setUrl(`${OVERBOARD}#deck=${c}`); }); return () => { live = false; }; }, [id, l?.name, cards]);
  const svg = useMemo(() => {
    if (!url) return null;
    try { const q = qrcode(0, 'L'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); } catch { return ''; }
  }, [url]);
  if (!l) return null;
  return (
    <Modal title={<>{t('toOverboard')}<small>{l.name}</small></>} onClose={close}>
      {!cards.length ? <p>{t('handEmpty')}</p> : <>
        <p>{t('handText')}</p>
        {/* Always the same tab: two open copies of Overboard would each keep a board of their own. */}
        <a className="btn primary full spaced" href={url || undefined} target="overboard"><ExternalLink />{t('handOpen')}</a>
        <section className="panel"><h3>{t('handOther')}</h3><p>{t('handScan')}</p>
          {svg ? <div className="qr" role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: svg }} /> : svg === '' && <p className="soft">{t('handBig')}</p>}</section>
        <section className="panel"><h3>{t('handApp')}</h3><p>{t('handAppText')}</p><button className="btn" disabled={!url} onClick={() => void copyText(url, t('copied'))}><Link />{t('copyLink')}</button></section>
      </>}
    </Modal>
  );
}
