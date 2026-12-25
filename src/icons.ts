/** Every icon has its files in public/icons and a manifest of its own, see vite.config.ts. theme.js knows the names, too. */
export const ICONS = ['goblin', 'dragon', 'squirrel', 'kraken', 'neutral'] as const;
export type Icon = (typeof ICONS)[number];
/** The default keeps the name it always had, so that apps installed long ago still find their updates. */
export const manifestName = (icon: Icon) => (icon === 'goblin' ? 'manifest.webmanifest' : `manifest-${icon}.webmanifest`);
