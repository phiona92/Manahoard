import { useMemo } from 'react';
import { commit, useCollection } from '../data/db.ts';
import { conflicts, settle } from '../domain/stock.ts';
import type { Conflict } from '../domain/stock.ts';
import { num, t } from '../i18n.ts';
import { close, open, toast } from '../store.ts';
import { placeName } from './actions.ts';
import { Modal } from './controls.tsx';
import { useFacts } from './useFacts.ts';

export function useConflicts(): Conflict[] {
  const stock = useCollection((s) => s.stock);
  return useMemo(() => conflicts(stock.values()), [stock]);
}

/** Two devices moved the same cards. Only their owner can tell where they are, so that is all there is to say. */
export function ConflictNotice() {
  const n = useConflicts().reduce((a, c) => a + c.missing, 0);
  return n ? <p className="hint warn row-hint"><span>{t('clashHint', { n: num(n) })}</span><button className="btn" onClick={() => open({ type: 'conflicts' })}>{t('clashSee')}</button></p> : null;
}

export function ConflictDialog() {
  const list = useConflicts(), places = useCollection((s) => s.places);
  const facts = useFacts(useMemo(() => list.map((c) => c.stack.name ?? ''), [list]));
  const say = async (c: Conflict, at: string | null) => {
    const name = c.stack.name ?? '', step = await commit('edit', facts.get(name)?.local ?? name, settle(c, at));
    toast(t('clashDone'), !!step);
    if (list.length === 1) close();
  };
  return (
    <Modal title={t('clashTitle')} onClose={close}>
      <p className="soft">{t('clashText')}</p>
      {!list.length && <p>{t('clashNone')}</p>}
      <ul className="clashes">{list.map((c) => { const name = c.stack.name ?? '', at = placeName(places.get(c.stack.loc)), alone = c.others.length < 2; return (
        <li key={c.stack.key} className="panel"><b>{num(c.missing)}× {facts.get(name)?.local ?? name}</b> <span className="soft">{c.stack.set.toUpperCase()} {c.stack.cn}</span>
          <p>{t(c.others.length ? 'clashWhere' : 'clashOnly', { p: at })}</p>
          <div className="wrap">
            {c.others.map((s) => <button key={s.key} className="btn" onClick={() => void say(c, s.key)}>{t('clashIn', { p: placeName(places.get(s.loc)) })}{c.others.some((x) => x !== s && x.loc === s.loc) && ` · ${s.cond}`}</button>)}
            {alone && c.others.length > 0 && <button className="btn" onClick={() => void say(c, null)}>{t('clashGone')}</button>}
            {!c.others.length && <button className="btn" onClick={() => void say(c, null)}>{t('clashFix')}</button>}
          </div></li>); })}</ul>
    </Modal>
  );
}
