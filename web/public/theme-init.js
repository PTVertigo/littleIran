// Sets the colour theme before the page paints, so a saved dark choice never flashes white.
// It is a separate file because the Content-Security-Policy does not allow inline scripts.
// Keep the storage key and the logic in step with src/lib/theme.ts.
(function () {
  var theme = null;
  try {
    theme = localStorage.getItem('theme');
  } catch {
    // Storage is blocked: fall back to the OS setting
  }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
