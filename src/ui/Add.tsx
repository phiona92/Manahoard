import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { rows, search, useCatalog } from '../data/client.ts';
import type { Row } from '../data/catalog.ts';
import { t } from '../i18n.ts';
import { close, open, usePrefs, useUi } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { Modal, useDebounced } from './controls.tsx';

const SHOWN = 24;

/** Look a card up and put it into the collection; afterwards the next one can be typed right away. */
export function AddDialog({ text: start = '' }: { text?: string }) {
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
    <Modal wide title={t('addCard')} onClose={close}>
      <form className="find big" onSubmit={(e) => { e.preventDefault(); const [r] = list; if (r && hits.q === q) open({ type: 'card', o: r.o, p: r.p, adding: true }); }}>
        <Search aria-hidden />
        <input ref={field} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text} placeholder={t('placeholder')} aria-label={t('placeholder')} onChange={(e) => setText(e.target.value)} />
      </form>
      {!q ? <p className="soft">{t('addHint')} {t('addPick')}</p> : hits.q === q && !list.length ? <p className="soft">{t('none')}</p> : hits.fuzzy && <p className="soft">{t('fuzzy')}</p>}
      <ul className="hits">
        {list.map((r) => (
          <li key={r.o}><button onClick={() => open({ type: 'card', o: r.o, p: r.p, adding: true })}>
            <CardArt sid={r.sid} name={r.local ?? r.name} type="" size="thumb" img={r.img} />
            <span><b>{r.local ?? r.name}</b>{r.local && r.local !== r.name && <span>{r.name}</span>}<span>{r.localType || r.type}</span></span>
          </button></li>
        ))}
      </ul>
    </Modal>
  );
}
