import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { rows, search, useCatalog } from '../data/client.ts';
import type { Row } from '../data/catalog.ts';
import { t } from '../i18n.ts';
import { useCollection } from '../data/db.ts';
import { close, open, toast, usePrefs, useUi } from '../store.ts';
import { addToList } from './deckActions.ts';
import { CardArt } from './CardArt.tsx';
import { Modal, useDebounced } from './controls.tsx';

const SHOWN = 24;

/** Look a card up and put it into the collection; afterwards the next one can be typed right away. */
export function AddDialog({ text: start = '', deck }: { text?: string; deck?: string }) {
  const list_ = useCollection((s) => s.slots);
  const onList = (name: string) => list_.filter((s) => s.deck === deck && s.name === name).reduce((n, s) => n + s.qty, 0);
  const pick = (r: Row) => {
    if (!deck) return open({ type: 'card', o: r.o, p: r.p, adding: true });
    void addToList(deck, r.name, r.local ?? r.name).then(() => { toast(t('onListNow', { c: r.local ?? r.name }), true); setText(''); field.current?.focus(); });
  };
  const [text, setText] = useState(start);
  const q = useDebounced(text.trim(), 90);
  const prefer = usePrefs((s) => s.cards);
  const ready = useCatalog((s) => s.state === 'ready');
  const [hits, setHits] = useState<{ q: string; rows: Row[]; fuzzy: boolean }>({ q: '', rows: [], fuzzy: false });
  useEffect(() => {
    useUi.setState({ addText: q });
    if (!q || !ready) return;
    let live = true;
    void search(q, prefer).then(async (f) => {
      const r = await rows(f.ids.slice(0, SHOWN), f.prints.slice(0, SHOWN), prefer);
      if (live) setHits({ q, rows: r, fuzzy: f.fuzzy });
    });
    return () => { live = false; };
  }, [q, prefer, ready]);
  // Opening a dialog puts the cursor on its first button; typing should go on right away.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const list = q ? hits.rows : [];
  return (
    <Modal wide title={t(deck ? 'addToList' : 'addCard')} onClose={close}>
      <form className="find big" onSubmit={(e) => { e.preventDefault(); const [r] = list; if (r && hits.q === q) pick(r); }}>
        <Search aria-hidden />
        <input ref={field} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text} placeholder={t('placeholder')} aria-label={t('placeholder')} onChange={(e) => setText(e.target.value)} />
      </form>
      {!q ? <p className="soft">{t('addHint')} {!deck && t('addPick')}</p> : hits.q === q && !list.length ? <p className="soft">{t('none')}</p> : hits.fuzzy && <p className="soft">{t('fuzzy')}</p>}
      <ul className="hits">
        {list.map((r) => (
          <li key={r.o}><button onClick={() => pick(r)}>
            <CardArt sid={r.sid} name={r.local ?? r.name} type="" size="thumb" img={r.img} />
            <span><b>{r.local ?? r.name}</b>{r.local && r.local !== r.name && <span>{r.name}</span>}<span>{r.localType || r.type}</span>{deck && onList(r.name) > 0 && <span className="fine">{t('alreadyOnList', { n: onList(r.name) })}</span>}</span>
          </button></li>
        ))}
      </ul>
    </Modal>
  );
}
