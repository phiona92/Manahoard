import { useEffect, useMemo, useState } from 'react';
import { ideas, useCatalog } from '../data/client.ts';
import { commit, locationOf, useCollection } from '../data/db.ts';
import { slot } from '../domain/decks.ts';
import type { Idea, Info } from '../domain/doctor.ts';
import { num, t } from '../i18n.ts';
import { open, show, usePrefs, useUi } from '../store.ts';
import { CardArt } from './CardArt.tsx';
import { themeName, useRows } from './Doctor.tsx';
import { Page, PageTitle } from './Pages.tsx';

/** Which decks are already lying around, by their possible commanders. */
export function IdeasPage() {
  const slots = useCollection((s) => s.slots), tiles = useCollection((s) => s.tiles), prefer = usePrefs((s) => s.cards), ready = useCatalog((s) => s.state === 'ready');
  const busy = useMemo(() => slots.filter((s) => s.board === 'commander').map((s) => s.name).sort().join('\n'), [slots]);
  const [found, setFound] = useState<Idea[] | null>(null);
  // The worker hears of changes a moment later than this page does.
  useEffect(() => { if (!ready) return; let live = true; const id = setTimeout(() => void ideas(busy ? busy.split('\n') : [], prefer).then((r) => { if (live) setFound(r); }), 60); return () => { live = false; clearTimeout(id); }; }, [ready, busy, prefer, tiles]);
  const [shown, setShown] = useState(18);
  const list = found ?? [], page = list.slice(0, shown), art = useRows(page.map((x) => x.c));
  const begin = async (c: Info) => {
    const made = locationOf({ kind: 'deck', name: c.local ?? c.name }), { id } = made;
    await commit('edit', c.local ?? c.name, [], { locations: [made], slots: [slot(id, 'commander', c.name, 1)] });
    useUi.setState({ deckTab: 'list' });
    show({ kind: 'place', id });
    open({ type: 'doctor', id });
  };
  return (
    <Page><PageTitle>{t('ideas')}</PageTitle><p className="soft">{t('ideasText')}</p>
      {!found ? <p className="soft">{t('opening')}</p> : !list.length ? <div className="empty"><p><b>{t('noIdeas')}</b></p><button className="btn primary" onClick={() => show({ kind: 'scan' })}>{t('scanCards')}</button><button className="btn" onClick={() => open({ type: 'import' })}>{t('importIt')}</button></div> : <ul className="ideas">
        {page.map((x) => { const r = art.get(x.c.o), name = x.c.local ?? x.c.name; return (
          <li key={x.c.o}><button className="pic" onClick={() => open({ type: 'card', o: x.c.o, p: x.c.p })} aria-label={name}><CardArt sid={r?.sid ?? ''} name={name} type={x.c.type} img={r?.img ?? false} /></button>
            <div><h3>{name}</h3><p>{t('ideaCards', { n: num(x.cards) })}{x.themes.length > 0 && <>, {t('ideaThemed', { n: num(x.themed) })}</>}</p>{x.themes.length > 0 && <p className="wrap why">{x.themes.map((y) => <span key={themeName(y)} className="tag">{themeName(y)}</span>)}</p>}<button className="btn" onClick={() => void begin(x.c)}>{t('beginDeck')}</button></div></li>); })}
      </ul>}
      {list.length > shown && <button className="btn full" onClick={() => setShown(shown + 18)}>{t('moreCards', { n: num(list.length - shown) })}</button>}
    </Page>
  );
}
