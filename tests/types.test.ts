import { describe, expect, it } from 'vitest';
import { TypeWords } from '../pipeline/types.ts';

describe('type lines nobody has translated', () => {
  const w = new TypeWords();
  for (const [a, b] of [['Creature — Elf Druid', 'Kreatur — Elf, Druide'], ['Creature — Elf Druid', 'Kreatur — Elf, Druidin'], ['Creature — Human Druid', 'Kreatur — Mensch, Druide'], ['Legendary Creature — Human', 'Legendäre Kreatur — Mensch'], ['Instant — Adventure', 'Spontanzauber — Abenteuer'], ['Creature — Human Wizard', 'Beschwörung eines Zauberers']] as const) w.learn(a, b);
  it('are put together from the others', () => {
    expect(w.translate('Legendary Creature — Human Druid')).toBe('Legendäre Kreatur — Mensch, Druide');
    expect(w.translate('Creature — Human // Instant — Adventure')).toBe('Kreatur — Mensch // Spontanzauber — Abenteuer');
  });
  it('keep what is unknown, and stay empty if the kind itself is', () => {
    expect(w.translate('Creature — Klingon Druid')).toBe('Kreatur — Klingon, Druide');
    expect(w.translate('Sorcery')).toBe('');
  });
});
