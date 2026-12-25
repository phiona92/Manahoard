// Runs before the first paint, so a dark screen never flashes white. App.tsx takes over from here.
(function () {
  var p = {};
  try { p = JSON.parse(localStorage.getItem('manahoard.prefs') || '{}') || {}; } catch (e) { /* storage blocked */ }
  var t = p.theme;
  var d = t === 'oled' || t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
  document.documentElement.toggleAttribute('data-oled', t === 'oled');
  // As early as this, or the browser reads the manifest with the default icon first and sets an installed app back to it.
  if (/^(dragon|squirrel|kraken|neutral)$/.test(p.icon)) document.querySelectorAll('link[data-icon]').forEach(function (l) { l.href = l.getAttribute('data-icon').replace('*', p.icon); });
})();
