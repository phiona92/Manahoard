import { facts as factsOf } from '../data/client.ts';
import { useCollection } from '../data/db.ts';
import { BOARDS } from '../domain/decks.ts';
import type { Allocation } from '../domain/decks.ts';
import type { Location } from '../domain/stock.ts';
import { cardsText, num, t } from '../i18n.ts';
import { region, usePrefs } from '../store.ts';
import { describe } from './Bar.tsx';
import { placeName } from './actions.ts';
import { errands, listOf, toBuy } from './deckActions.ts';

interface Line { n: number; name: string; more?: string }
interface Part { title: string; lines: Line[]; /** With a box to tick. */ tick?: boolean }

/** Lays the lists out on paper: a page of its own that is only seen by the printer. */
function paper(title: string, under: string, parts: Part[]) {
  document.getElementById('paper')?.remove();
  const make = (tag: string, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
  const root = make('section'); root.id = 'paper';
  root.append(make('h1', title), make('p', under));
  for (const p of parts) if (p.lines.length) {
    const box = make('div', '', 'part'), ul = make('ul');
    for (const l of p.lines) { const li = make('li'); if (p.tick) li.append(make('i')); li.append(make('b', num(l.n)), make('span', l.name)); if (l.more) li.append(make('em', l.more)); ul.append(li); }
    box.append(make('h2', `${p.title} (${num(p.lines.reduce((n, l) => n + l.n, 0))})`), ul); root.append(box);
  }
  document.body.append(root);
  // Browsers take the title of the page as the name of a PDF.
  const was = document.title;
  document.title = title;
  // Some browsers go on while their dialog is open, so this is only cleared away once it has closed.
  addEventListener('afterprint', () => { document.title = was; root.remove(); }, { once: true });
  print();
}
const today = () => new Date().toLocaleDateString(region(), { dateStyle: 'long' });
/** Names as they are shown on screen. */
async function namer(names: string[]) { const m = new Map((await factsOf([...new Set(names)], usePrefs.getState().cards)).map((f) => [f.name, f.local])); return (n: string) => m.get(n) ?? n; }
const byName = (a: Line, b: Line) => a.name.localeCompare(b.name);

export async function printDeck(l: Location) {
  const list = listOf(l.id), name = await namer(list.map((s) => s.name)), titles = { commander: t('commanderCard'), main: t('mainDeck'), side: t('sideboard'), maybe: t('maybeboard') };
  paper(l.name, `${cardsText(list.filter((s) => s.board !== 'maybe').reduce((n, s) => n + s.qty, 0))}, ${today()}`, BOARDS.map((b) => ({ title: titles[b], lines: list.filter((s) => s.board === b).map((s) => ({ n: s.qty, name: name(s.name), more: s.note })).sort(byName) })));
}
export async function printPull(decks: Allocation, places: Map<string, Location>, deck?: string) {
  const groups = errands(decks, places, deck), buy = [...toBuy(decks, deck)], name = await namer([...groups.flatMap((g) => g.items.map((i) => i.pull.stack.name ?? '')), ...buy.map(([n]) => n)]);
  paper(t('pullList'), [deck && placeName(places.get(deck)), today()].filter(Boolean).join(', '), [
    ...groups.map((g) => ({ title: placeName(g.place), tick: true, lines: g.items.map((i) => ({ n: i.pull.qty, name: name(i.pull.stack.name ?? ''), more: `${describe(i.pull.stack)}${deck ? '' : ` → ${placeName(places.get(i.deck))}`}` })).sort(byName) })),
    { title: t('buy'), tick: true, lines: buy.map(([n, q]) => ({ n: q, name: name(n) })).sort(byName) }]);
}
export async function printPlace(l: Location) {
  const cards = [...useCollection.getState().stock.values()].filter((s) => s.loc === l.id && s.qty > 0), name = await namer(cards.map((s) => s.name ?? ''));
  paper(placeName(l), today(), [{ title: t('cardsTab'), lines: cards.map((s) => ({ n: s.qty, name: name(s.name ?? `${s.set.toUpperCase()} ${s.cn}`), more: describe(s) })).sort(byName) }]);
}
