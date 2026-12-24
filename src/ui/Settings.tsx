import { loadCatalog, useCatalog } from '../data/client.ts';
import { locale, usePrefs } from '../store.ts';
import type { Lang, Prefs, Theme } from '../store.ts';
import { t } from '../i18n.ts';
import { Modal, Seg } from './controls.tsx';

export function Settings({ onClose }: { onClose: () => void }) {
  const p = usePrefs();
  const c = useCatalog();
  const names = new Intl.DisplayNames(locale(), { type: 'language' });
  return (
    <Modal title={t('settings')} onClose={onClose}>
      <Seg<Theme> label={t('look')} value={p.theme} options={[['system', t('system')], ['light', t('light')], ['dark', t('dark')], ['oled', t('oled')]]} onChange={(theme) => usePrefs.setState({ theme })} />
      <Seg<Lang> label={t('language')} value={p.lang} options={[['system', t('system')], ['de', 'Deutsch'], ['en', 'English']]} onChange={(lang) => usePrefs.setState({ lang })} />
      <Seg<Prefs['cards']> label={t('cardLanguage')} value={p.cards} options={[['de', t('german')], ['en', t('english')]]} onChange={(cards) => usePrefs.setState({ cards })} />
      {c.state === 'ready' && <section className="panel">
        <h3>{t('catalogue')}</h3>
        <dl><div><dt>{t('asOf')}</dt><dd>{new Date(c.source).toLocaleDateString(locale())}</dd></div>
          <div><dt>{t('languages')}</dt><dd>{['en', ...c.langs].map((l) => names.of(l)).join(', ')}</dd></div></dl>
        <button className="btn" disabled={c.checking} onClick={() => void loadCatalog()}>{t(c.checking ? 'checking' : 'check')}</button>
      </section>}
      <section className="panel"><h3>{t('about')}</h3><p>{t('local')}</p><p className="soft">{t('legalText')}</p></section>
    </Modal>
  );
}
