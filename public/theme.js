// Runs before the first paint, so a dark screen never flashes white. App.tsx takes over from here.
(function () {
  var t;
  try { t = JSON.parse(localStorage.getItem('manahoard.prefs') || '{}').theme; } catch (e) { /* storage blocked */ }
  var d = t === 'oled' || t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
  document.documentElement.toggleAttribute('data-oled', t === 'oled');
})();
