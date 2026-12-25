/** Every icon has its files in public/icons and a manifest of its own, see vite.config.ts. theme.js knows the names, too. */
export const ICONS = ['neutral', 'goblin', 'dragon', 'squirrel', 'kraken'] as const;
export type Icon = (typeof ICONS)[number];
/** The default keeps the name it always had, so that apps installed long ago still find their updates. */
export const manifestName = (icon: Icon) => (icon === 'neutral' ? 'manifest.webmanifest' : `manifest-${icon}.webmanifest`);
