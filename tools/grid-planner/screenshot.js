// Finds the post thumbnails, the profile picture and the highlight covers in a phone screenshot of
// a profile page. Pure pixel work on an ImageData: no text recognition, nothing leaves the page.
//
// It relies on the picture's structure, not on fixed positions, so it survives different phones
// and scroll positions:
// - thumbnails sit in three columns, separated by thin lines of the page's background colour.
//   A row of thumbnails is accepted only when the line above it, the line below it and both
//   vertical lines are visible, so rows cut off by the screen edge or hidden under a toolbar drop out;
// - the profile picture is the large round shape near the left edge above the grid;
// - highlight covers are circles with a thin ring of one colour around them.

const near = (d, i, r, g, b, tol) =>
  Math.abs(d[i] - r) <= tol && Math.abs(d[i + 1] - g) <= tol && Math.abs(d[i + 2] - b) <= tol;

export function analyse(image) {
  const { width: W, height: H, data: d } = image;
  const at = (x, y) => (y * W + x) * 4;

  // --- Rows that are one flat colour from edge to edge ---
  const flat = new Uint8Array(H);
  for (let y = 0; y < H; y++) {
    const ref = at(W >> 1, y);
    const r = d[ref], g = d[ref + 1], b = d[ref + 2];
    let misses = 0;
    const allowed = Math.floor((W / 2) * 0.04);
    for (let x = 0; x < W && misses <= allowed; x += 2) if (!near(d, at(x, y), r, g, b, 12)) misses++;
    flat[y] = misses <= allowed ? 1 : 0;
  }
  const runs = [];
  for (let y = 0; y < H; y++) {
    if (!flat[y]) continue;
    const start = y;
    while (y + 1 < H && flat[y + 1]) y++;
    runs.push({ start, end: y });
  }

  // --- Rows of thumbnails ---
  const guessWidth = (W - 2 * (W / 393)) / 3;
  // The thin column of background colour near x, through the band from y0 to y1: [first, last] or null.
  const verticalLine = (x, y0, y1, r, g, b) => {
    const reach = Math.round(W * 0.02);
    let first = -1, last = -1;
    for (let cx = Math.round(x) - reach; cx <= Math.round(x) + reach; cx++) {
      let misses = 0, total = 0;
      for (let y = y0; y < y1; y += 3) { total++; if (!near(d, at(cx, y), r, g, b, 14)) misses++; }
      if (misses <= total * 0.08) { if (first < 0) first = cx; last = cx; } else if (first >= 0) break;
    }
    // A separator is thin and has picture on both sides; a wide empty area is not one.
    if (first <= Math.round(x) - reach || last >= Math.round(x) + reach) return null;
    return last - first + 1 > Math.max(6, W * 0.012) ? null : [first, last];
  };
  let rows = [];
  for (let a = 0; a < runs.length; a++) {
    const y0 = runs[a].end + 1;
    const ref = at(W >> 1, runs[a].end);
    const r = d[ref], g = d[ref + 1], b = d[ref + 2];
    for (let k = a + 1; k < runs.length; k++) {
      const h = runs[k].start - y0;
      if (h < guessWidth * 0.9) continue;
      if (h > guessWidth * 1.45) break;
      const left = verticalLine(W / 3, y0, y0 + h, r, g, b);
      const right = left && verticalLine((2 * W) / 3, y0, y0 + h, r, g, b);
      if (right) { rows.push({ y: y0, h, left, right, bg: [r, g, b] }); break; }
    }
  }
  // Two candidates can share a bottom edge when something thin sits just above the grid (such as
  // the underline of a tab): keep the tighter one.
  rows = rows.filter((row) => !rows.some((other) => other !== row && other.y > row.y && other.y < row.y + row.h));
  // Keep the rows that share the most common height.
  let best = [];
  for (const row of rows) {
    const same = rows.filter((other) => Math.abs(other.h - row.h) <= 4);
    if (same.length > best.length) best = same;
  }
  rows = best.sort((a, b) => a.y - b.y);
  // The row above the first one has no flat line over it when it starts right under a pinned
  // header. Take it when it fits the rhythm of the grid and both separators run through all of it.
  while (rows.length) {
    const first = rows[0];
    const line = rows.length > 1 ? rows[1].y - first.y - first.h : Math.max(1, Math.round(W / 393));
    const y = first.y - line - first.h;
    if (y < H * 0.03) break;
    const left = verticalLine(W / 3, y, y + first.h, ...first.bg);
    const right = left && verticalLine((2 * W) / 3, y, y + first.h, ...first.bg);
    if (!right) break;
    rows.unshift({ y, h: first.h, left, right, bg: first.bg });
  }
  const tiles = [];
  for (const row of rows) {
    const edges = [[0, row.left[0]], [row.left[1] + 1, row.right[0]], [row.right[1] + 1, W]];
    for (const [x0, x1] of edges) tiles.push({ x: x0, y: row.y, w: x1 - x0, h: row.h });
  }
  const gridTop = rows.length ? rows[0].y : null;

  // --- Background colour of the page ---
  let bg = rows.length ? rows[0].bg : null;
  if (!bg) {
    let longest = null;
    for (const run of runs) if (!longest || run.end - run.start > longest.end - longest.start) longest = run;
    if (longest) { const i = at(W >> 1, longest.start); bg = [d[i], d[i + 1], d[i + 2]]; }
  }
  if (!bg) return { tiles, avatar: null, highlights: [], dark: false, bg: null, gridTop };
  const isBg = (x, y) => near(d, at(x, y), bg[0], bg[1], bg[2], 18);
  const dark = bg[0] + bg[1] + bg[2] < 384;
  const headEnd = gridTop === null ? Math.round(H * 0.92) : gridTop;

  // --- Profile picture: the large circle near the left edge ---
  // Each row gives the shape's left and right end. The widest rows give the circle's radius and
  // its centre across; every row's ends then vote for where the centre is up and down. A note
  // bubble or badge on top of the picture, or dark parts of the picture that look like background,
  // only add stray votes.
  let avatar = null;
  const avatarLimit = Math.min(headEnd, Math.round(H * 0.5));
  const bridge = Math.round(W * 0.03);
  const reach = Math.round(W * 0.45);
  let extents = [];
  let widest = 0;
  const bands = [];   // runs of neighbouring rows that have a shape at the left
  for (let y = Math.round(H * 0.07); y < avatarLimit; y++) {
    let x0 = -1, x1 = -1, closed = false;
    for (let x = 0; x < reach; x++) {
      if (isBg(x, y)) { if (x0 >= 0 && x - x1 > bridge) { closed = true; break; } continue; }
      if (x0 < 0) x0 = x;
      x1 = x;
    }
    // A profile picture stands clear of the screen's edge and ends well before the middle.
    if (!closed || x0 < W * 0.02 || x0 > W * 0.2 || x1 - x0 + 1 > W * 0.3) continue;
    const band = bands[bands.length - 1];
    if (band && y - band[band.length - 1][0] <= 2) band.push([y, x0, x1]); else bands.push([[y, x0, x1]]);
  }
  // The picture is the first shape from the top that is about as tall as it is wide. Lines of
  // text, outlined pills and rows of small pictures are all much flatter.
  for (const band of bands) {
    const width = Math.max(...band.map(([, x0, x1]) => x1 - x0 + 1));
    const height = band[band.length - 1][0] - band[0][0] + 1;
    if (width > W * 0.12 && height >= width * 0.75) { extents = band; widest = width; break; }
  }
  if (widest) {
    const full = extents.filter(([, x0, x1]) => x1 - x0 + 1 >= widest - 2);
    const middle = full[full.length >> 1];
    const radius = widest / 2;
    const cx = (middle[1] + middle[2]) / 2;
    const votes = new Map();
    for (const [y, x0, x1] of extents) {
      if (Math.abs(y - middle[0]) > radius * 1.3) continue;
      for (const dx of [cx - x0, x1 - cx]) {
        if (dx < radius * 0.3 || dx > radius + 1.5) continue;
        const dy = Math.sqrt(Math.max(0, radius * radius - dx * dx));
        for (const c of [Math.round(y + dy), Math.round(y - dy)]) votes.set(c, (votes.get(c) || 0) + 1);
      }
    }
    let cy = middle[0], most = 0;
    for (const c of votes.keys()) {
      const n = (votes.get(c - 1) || 0) + votes.get(c) + (votes.get(c + 1) || 0);
      if (n > most) { most = n; cy = c; }
    }
    const size = Math.round(widest);
    const x = Math.round(cx - radius), y = Math.round(cy - radius);
    if (y >= 0 && y + size <= H) avatar = { x, y, w: size, h: size };
  }

  // --- Highlight covers: pairs of thin ring crossings in one row, confirmed around the circle ---
  const highlights = [];
  const ringMax = Math.max(4, Math.round(W * 0.012));
  const from = avatar ? avatar.y + avatar.h : Math.round(H * 0.08);
  for (let y = from; y < headEnd - 2; y += 2) {
    const thin = [];
    for (let x = 0; x < W; x++) {
      if (isBg(x, y)) continue;
      const start = x;
      while (x + 1 < W && !isBg(x + 1, y)) x++;
      if (x - start + 1 >= 2 && x - start + 1 <= ringMax) thin.push([start, x]);
    }
    for (let i = 0; i < thin.length; i++) {
      for (let j = i + 1; j < thin.length; j++) {
        const outer = thin[j][1] - thin[i][0] + 1;
        if (outer < W * 0.12) continue;
        if (outer > W * 0.2) break;
        const mid = at((thin[i][0] + thin[i][1]) >> 1, y);
        const r = d[mid], g = d[mid + 1], b = d[mid + 2];
        const cx = (thin[i][0] + thin[j][1]) / 2;
        const radius = (outer - (thin[i][1] - thin[i][0] + 1)) / 2;
        // A ring stands out from the page; faint detail inside a dark cover does not.
        if (Math.max(Math.abs(r - bg[0]), Math.abs(g - bg[1]), Math.abs(b - bg[2])) < 30) continue;
        // All the way round: the ring's colour on the ring, page colour just outside it and in
        // the gap between the ring and the cover.
        const thick = thin[i][1] - thin[i][0] + 1;
        let onRing = 0, clearOutside = 0, clearInside = 0;
        for (let step = 0; step < 16; step++) {
          const cos = Math.cos((step * Math.PI) / 8), sin = Math.sin((step * Math.PI) / 8);
          const point = (dist) => [Math.round(cx + dist * cos), Math.round(y + dist * sin)];
          const inside = ([px, py]) => px >= 0 && px < W && py >= 0 && py < H;
          const on = point(radius), out = point(radius + thick / 2 + 4), gap = point(radius - thick / 2 - 4);
          if (inside(on) && near(d, at(on[0], on[1]), r, g, b, 16)) onRing++;
          if (inside(out) && isBg(out[0], out[1])) clearOutside++;
          if (inside(gap) && isBg(gap[0], gap[1])) clearInside++;
        }
        if (onRing < 15 || clearOutside < 14 || clearInside < 13) continue;
        if (highlights.some((h) => Math.abs(h.cx - cx) < outer / 2 && Math.abs(h.cy - y) < outer / 2)) continue;
        // The ring is a few pixels thick, so this row may sit a little above the true centre:
        // take the centre from where the ring crosses the vertical through cx. The search starts
        // just outside the ring, so that a caption under the cover cannot be taken for it.
        const xi = Math.round(cx);
        const ringAt = (py) => py >= 0 && py < H && near(d, at(xi, py), r, g, b, 22);
        let top = -1, bottom = -1;
        for (let yy = Math.round(y - outer * 0.56); yy < y - outer * 0.3; yy++) if (ringAt(yy)) { top = yy; break; }
        for (let yy = Math.round(y + outer * 0.56); yy > y + outer * 0.3; yy--) if (ringAt(yy)) { bottom = yy; break; }
        const cy = top >= 0 && bottom >= 0 ? Math.round((top + bottom) / 2) : y;
        // The same across, from outside inwards: one of the two crossings may have been a thin
        // detail of a dark cover and not the ring.
        let left = -1, right = -1;
        const ringAcross = (px) => px >= 0 && px < W && near(d, at(px, cy), r, g, b, 22);
        for (let xx = Math.round(cx - outer * 0.56); xx < cx - outer * 0.3; xx++) if (ringAcross(xx)) { left = xx; break; }
        for (let xx = Math.round(cx + outer * 0.56); xx > cx + outer * 0.3; xx--) if (ringAcross(xx)) { right = xx; break; }
        let centre = cx, size = outer;
        if (left >= 0 && right >= 0 && right - left + 1 <= W * 0.2) { centre = (left + right) / 2; size = right - left + 1; }
        // An empty circle (such as an "add" button) is not a cover.
        const half = Math.round(size * 0.37);
        let filled = 0, total = 0;
        for (let yy = cy - half; yy <= cy + half; yy += 4) {
          for (let xx = Math.round(centre) - half; xx <= centre + half; xx += 4) {
            if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
            total++;
            if (!isBg(xx, yy)) filled++;
          }
        }
        if (filled < total * 0.3) continue;
        highlights.push({ cx: centre, cy, x: Math.round(centre) - half, y: cy - half, w: 2 * half, h: 2 * half });
      }
    }
  }
  highlights.sort((a, b) => a.x - b.x);

  return { tiles, avatar, highlights, dark, bg, gridTop };
}
