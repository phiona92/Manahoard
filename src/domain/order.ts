/** What lists of cards are sorted by, and which way round. */
export type Sort = 'added' | 'name' | 'value' | 'set' | 'number' | 'qty';
export type CatalogSort = 'popular' | 'name' | 'price' | 'mv' | 'new' | 'number' | 'rarity';
export interface Order<T> { by: T; desc: boolean }

/** What one most likely wants to see first: the newest, the dearest, the most played; but A before Z and 1 before 2. */
const DOWN: (Sort | CatalogSort)[] = ['added', 'value', 'set', 'qty', 'popular', 'price', 'new', 'rarity'];
export const orderBy = <T extends Sort | CatalogSort>(by: T): Order<T> => ({ by, desc: DOWN.includes(by) });
