import { Search, Settings as Gear, X } from 'lucide-react';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { loadCatalog, search, useCatalog } from '../data/client.ts';
import type { Found } from '../data/catalog.ts';
import { num, t } from '../i18n.ts';
import { locale, usePrefs } from '../store.ts';
import { useDebounced } from './controls.tsx';
import { Detail } from './Detail.tsx';
import { Filters } from './Filters.tsx';
import { Grid } from './Grid.tsx';
import { Settings } from './Settings.tsx';

function useTheme() {
  const theme = usePrefs((s) => s.theme);
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const set = () => {
      const oled = theme === 'oled';
      const dark = oled || theme === 'dark' || (theme === 'system' && m.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.documentElement.toggleAttribute('data-oled', oled);
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--surface').trim());
    };
    set();
    m.addEventListener('change', set);
    return () => m.removeEventListener('change', set);
  }, [theme]);
}

export function App() {
  useTheme();
  const { cards } = usePrefs();
  const status = useCatalog();
  const [text, setText] = useState('');
  const query = useDebounced(text, 90);
  const [found, setFound] = useState<Found | null>(null);
  const [open, setOpen] = useState<{ o: number; p: number } | null>(null);
  const [settings, setSettings] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { needRefresh: [fresh], updateServiceWorker } = useRegisterSW();
  const version = status.state === 'ready' ? status.version : null;
  const lang = locale();

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { void loadCatalog(); }, []);
  useEffect(() => {
    if (!version) return;
    let live = true;
    void search(query, cards).then((f) => { if (live) setFound(f); });
    return () => { live = false; };
  }, [query, cards, version]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || /INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName) || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      input.current?.focus();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const shown = useDeferredValue(found);
  const n = shown?.ids.length ?? 0;
  return (
    <div className="app">
      <header className="top">
        <h1 className="brand">Manahoard</h1>
        <label className="find">
          <Search aria-hidden />
          <input ref={input} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label={t('search')} placeholder={t('placeholder')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') input.current?.blur(); }} />
          {text && <button className="clear" onClick={() => { setText(''); input.current?.focus(); }} aria-label={t('clear')}><X /></button>}
        </label>
        <button className="btn icon" onClick={() => setSettings(true)} aria-label={t('settings')}><Gear /></button>
      </header>
      <main>
        <div className="bar">
          <Filters text={text} onChange={setText} ready={!!version} />
          {shown && <p className="count" role="status">{n === 1 ? t('hit') : t('hits', { n: num(n) })}</p>}
        </div>
        {shown && shown.unknown.length > 0 && <p className="hint warn">{t('unknown', { q: shown.unknown.join(', ') })}</p>}
        {shown?.fuzzy && <p className="hint">{t('fuzzy')}</p>}
        {!version ? <Waiting /> : shown && (n ? <Grid found={shown} prefer={cards} selected={open?.o ?? null} onOpen={(o, p) => setOpen({ o, p })} />
          : <div className="empty"><p><b>{t('none')}</b></p><p>{t('noneHint')}</p></div>)}
      </main>
      {fresh && <div className="toast" role="status">{t('update')}<button onClick={() => void updateServiceWorker(true)}>{t('reload')}</button></div>}
      {open && <Detail key={open.o} o={open.o} p={open.p} prefer={cards} onOpen={(o, p) => setOpen({ o, p })} onClose={() => setOpen(null)} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
    </div>
  );
}

function Waiting() {
  const s = useCatalog();
  const mb = (n: number) => num(Math.round(n / 1e6));
  if (s.state === 'failed') return <div className="empty"><p><b>{t(s.reason)}</b></p><button className="btn primary" onClick={() => void loadCatalog()}>{t('retry')}</button></div>;
  if (s.state === 'loading') return <div className="empty"><p><b>{t('loading', { n: mb(s.done), m: mb(s.total) })}</b></p><progress max={s.total} value={s.done} aria-label={t('catalogue')} /><p>{t('loadingHint')}</p></div>;
  return <div className="empty"><p>{t('opening')}</p></div>;
}

