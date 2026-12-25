/** How far each page was scrolled. Going back finds it again, opening it anew starts at the top. */
const at = new Map<string, number>();
export const scrolled = (key: string) => at.get(key) ?? 0;
export const keepScroll = (key: string, top: number) => { at.set(key, top); };
/** All positions of one view, whatever was searched in it. */
export const forgetScroll = (view: string) => { for (const k of at.keys()) if (k === view || k.startsWith(`${view}|`)) at.delete(k); };
