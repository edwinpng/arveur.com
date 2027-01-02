// Runs before the first picture of a page: which way the change of pages goes, so that style.css can move one step into the
// display or one step out of it. Depth is the number of folders in the address.
const depth = (url) => new URL(url).pathname.replace(/index\.html$/, '').split('/').filter(Boolean).length;
addEventListener('pagereveal', (e) => {
  const from = window.navigation?.activation?.from?.url; if (!e.viewTransition?.types || !from) return;
  const by = depth(location.href) - depth(from); if (by < 0) e.viewTransition.types.add('back'); else if (!by) e.viewTransition.types.add('side');
});
