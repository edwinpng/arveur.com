// What the main page loads, in the order in which people need it. The page itself (logo, grid, index) needs none of this:
// it is complete with index.html and style.css. Then the globe, whose edge already shows at the bottom of the first screen.
// Only when all of that is there and the browser has nothing else to do come the files of pages that may be opened next.
const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 200)), line = navigator.connection;
requestAnimationFrame(() => requestAnimationFrame(() => import('/media/globe.js').catch(() => {})));

// The largest files of the field kit planner; the smaller ones follow quickly once it opens.
const NEXT = ['/vendor/three/three.min.mjs', '/tools/field-kit/heights.js', '/tools/field-kit/world.js', '/tools/field-kit/stage.js', '/tools/field-kit/models.js', '/tools/field-kit/life.js', '/tools/field-kit/app.js', '/tools/field-kit/survey.js', '/vendor/d3-celestial/stars.js'];
addEventListener('globe', () => {
  if (line?.saveData || /2g|3g/.test(line?.effectiveType || '')) return;
  const more = () => { const href = NEXT.shift(); if (!href) return; const l = document.createElement('link'); Object.assign(l, { rel: 'prefetch', href, as: 'script' }); if (href.endsWith('js')) l.crossOrigin = 'anonymous'; l.onload = l.onerror = () => idle(more, { timeout: 5000 }); document.head.append(l); };
  setTimeout(() => idle(more, { timeout: 5000 }), 1500);
}, { once: true });
