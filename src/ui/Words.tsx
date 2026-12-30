import { useEffect, useRef, useState } from 'react';
import { useCollection } from '../data/db.ts';
import { ROLE_TAGS, roleOfTag } from '../domain/decks.ts';
import type { Slot } from '../domain/decks.ts';
import { cardsText, t } from '../i18n.ts';
import { close, toast, useUi } from '../store.ts';
import { Modal } from './controls.tsx';
import { ownTags, setTags, setWords } from './deckActions.ts';

export const tagName = (tag: string) => { const r = roleOfTag(tag); return r ? t(`role_${r}`) : tag; };
const NEW = '+';

/** Which category a card stands in: by its text, a role, or a name of the user's own. */
function TagPick({ deck, value, onChange }: { deck: string; /** Undefined while several cards differ. */ value: string | undefined; onChange: (tag: string) => void }) {
  const own = ownTags(useCollection((s) => s.slots), deck);
  const [fresh, setFresh] = useState<string | null>(null), done = () => { const x = fresh?.trim(); setFresh(null); if (x) onChange(x); };
  if (fresh !== null) return <input className="text" autoFocus maxLength={30} value={fresh} placeholder={t('tagName')} aria-label={t('tagName')} onChange={(e) => setFresh(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } }} />;
  return <select value={value ?? '?'} onChange={(e) => (e.target.value === NEW ? setFresh('') : onChange(e.target.value))}>
    {value === undefined && <option value="?" disabled>{t('leaveIt')}</option>}
    <option value="">{t('tagAuto')}</option>
    {ROLE_TAGS.map((x) => <option key={x} value={x}>{tagName(x)}</option>)}
    {[...new Set([...own, ...(value && !roleOfTag(value) ? [value] : [])])].map((x) => <option key={x} value={x}>{x}</option>)}
    <option value={NEW}>{t('tagNew')}</option>
  </select>;
}

/** Category and note of a card on the list. */
export function SlotWords({ s, label }: { s: Slot; label: string }) {
  const [text, setText] = useState(s.note ?? ''), last = useRef({ s, text, label });
  last.current = { s, text, label };
  const save = () => { const { s, text, label } = last.current; if (text.trim() !== (s.note ?? '')) void setWords(s, { note: text.trim() }, label); };
  // Undone or changed on another device.
  useEffect(() => setText(s.note ?? ''), [s.note]);
  // The dialog may close without the field losing its focus first.
  useEffect(() => save, []);
  return <>
    <label>{t('category')}<TagPick deck={s.deck} value={s.tag ?? ''} onChange={(tag) => void setWords(s, { tag }, label)} /></label>
    <label className="wide">{t('note')}<input className="text" maxLength={200} value={text} placeholder={t('noteHint')} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
  </>;
}

/** Puts several cards of a list into one category. */
export function TagDialog({ id, slots }: { id: string; slots: string[] }) {
  const all = useCollection((s) => s.slots), [list] = useState(() => all.filter((s) => slots.includes(s.id)));
  const [tag, setTag] = useState<string | undefined>(() => (new Set(list.map((s) => s.tag ?? '')).size === 1 ? list[0]!.tag ?? '' : undefined)), n = cardsText(list.reduce((k, s) => k + s.qty, 0));
  return <Modal title={<>{t('category')}<small>{n}</small></>} onClose={close}>
    <p className="soft">{t('tagText')}</p>
    <div className="fields"><label className="wide">{t('category')}<TagPick deck={id} value={tag} onChange={setTag} /></label></div>
    <div className="foot"><button className="btn" onClick={close}>{t('cancel')}</button><button className="btn primary" disabled={tag === undefined} onClick={() => { close(); useUi.setState({ picks: null }); void setTags(list, tag!, n).then(() => toast(t('tagDone', { n, c: tag ? tagName(tag) : t('tagAuto') }), true)); }}>{t('save')}</button></div>
  </Modal>;
}
