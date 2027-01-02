// Typical conditions at the launch site, and where the sun, the moon and the stars stand on a given
// day. No page code in here, so the tests can run it in Node.
//
// Temperature and humidity: 2001-2025 averages for the Duqm grid cell (world-climates.com).
// Wind: monthly averages for Duqm (weather-atlas.com). The coast itself is often cooler by day than
// these figures: other tables give about 30 °C instead of 36 °C as the average high in April.
// Wind direction: from the south from 18 February to 25 October and from the east in winter at Masirah, the nearest
// place on this coast with figures by season (weatherspark.com); Duqm's own station measures southwest on average
// (windfinder.com), so the summer half is southwest here.
// Each figure belongs to the middle of its month; days in between are interpolated.
export const SITE = { lat: 18.7862, lon: 56.8220, utc: 4 };

const MONTHS = [
  [26, 16, 61, 14.8], [28, 16, 60, 15.6], [32, 19, 58, 16.7], [36, 22, 56, 20.0], [37, 24, 60, 25.9], [38, 25, 60, 26.5],
  [36, 23, 65, 31.0], [35, 22, 67, 27.1], [34, 22, 68, 22.9], [33, 21, 63, 17.4], [30, 20, 64, 16.1], [27, 17, 63, 17.3],
];
const parts = (date) => date.split('-').map(Number);
/** The averages for one day: { high, low, humidity, wind }. */
export function season(date) {
  const [y, m, d] = parts(date), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), p = m - 1 + (d - 0.5) / days - 0.5;
  const i = Math.floor(p), t = p - i, a = MONTHS[(i + 12) % 12], b = MONTHS[(i + 13) % 12];
  const [high, low, humidity, wind] = a.map((v, k) => v + (b[k] - v) * t); return { high, low, humidity, wind };
}

// `wind` in km/h replaces the average. 39 knots (72 km/h) is what Duqm's weather station recorded in a
// dust and wind warning; 46 to 48 knots are the gusts in later warnings.
// Rain: 48 mm fell in Duqm from 31 March to 1 April 2026, against a yearly average of 36 to 69 mm.
export const WEATHER = {
  clear: { name: 'Clear' },
  haze: { name: 'Haze' },
  wind: { name: 'Strong wind', wind: 50 },
  dust: { name: 'Dust storm', wind: 72, dT: -3 },
  fog: { name: 'Sea fog', wind: 9, dT: -5, humid: 95 },
  cloud: { name: 'Low cloud', dT: -4, humid: 80 },
  rain: { name: 'Rain', wind: 45, dT: -9, humid: 94 },
};

// --- Sky positions (low-precision formulas of the Astronomical Almanac, good to a fraction of a degree) ---
const rad = Math.PI / 180, sin = (d) => Math.sin(d * rad), cos = (d) => Math.cos(d * rad), mod = (a, n) => ((a % n) + n) % n;
/** Days since 2000-01-01 12:00 UTC at a local hour of a day. */
const dayNumber = (date, hour) => { const [y, m, d] = parts(date); return Date.UTC(y, m - 1, d) / 864e5 - 10957.5 + (hour - SITE.utc) / 24; };
export const siderealAt = (date, hour) => mod(280.46062 + 360.98564737 * dayNumber(date, hour) + SITE.lon, 360);
function horizon(lon, lat, date, hour, parallax = 0) { // from ecliptic coordinates to elevation and azimuth
  const n = dayNumber(date, hour), e = 23.439 - 4e-7 * n;
  const x = cos(lat) * cos(lon), y = cos(e) * cos(lat) * sin(lon) - sin(e) * sin(lat), z = sin(e) * cos(lat) * sin(lon) + cos(e) * sin(lat);
  const h = siderealAt(date, hour) * rad - Math.atan2(y, x), r = Math.hypot(x, y), s = SITE.lat;
  let el = Math.asin(z * sin(s) + r * cos(s) * Math.cos(h)) / rad; const az = mod(Math.atan2(-r * Math.sin(h), z * cos(s) - r * Math.cos(h) * sin(s)) / rad, 360);
  el -= parallax * cos(el); return { el, az };
}
const sunLon = (n) => { const g = 357.528 + 0.9856003 * n; return 280.46 + 0.9856474 * n + 1.915 * sin(g) + 0.02 * sin(2 * g); };
export function sunAt(date, hour) { return horizon(sunLon(dayNumber(date, hour)), 0, date, hour); }
/** Elevation, azimuth, and how much of the disc is lit (0 to 1). */
export function moonAt(date, hour) {
  const n = dayNumber(date, hour), t = n / 36525;
  const lon = 218.32 + 481267.881 * t + 6.29 * sin(135 + 477198.87 * t) - 1.27 * sin(259.3 - 413335.36 * t) + 0.66 * sin(235.7 + 890534.22 * t) + 0.21 * sin(269.9 + 954397.74 * t) - 0.19 * sin(357.5 + 35999.05 * t) - 0.11 * sin(186.5 + 966404.03 * t);
  const lat = 5.13 * sin(93.3 + 483202.02 * t) + 0.28 * sin(228.2 + 960400.89 * t) - 0.28 * sin(318.3 + 6003.15 * t) - 0.17 * sin(217.6 - 407332.21 * t);
  const px = 0.9508 + 0.0518 * cos(135 + 477198.87 * t) + 0.0095 * cos(259.3 - 413335.36 * t) + 0.0078 * cos(235.7 + 890534.22 * t);
  const away = cos(lat) * cos(lon - sunLon(n)); return { ...horizon(lon, lat, date, hour, px), lit: (1 - away) / 2 };
}
/** East, up and south components of a direction in the sky (right ascension, declination in degrees). */
export function starDirection(ra, dec, sidereal) {
  const h = sidereal - ra, s = SITE.lat;
  return [-cos(dec) * sin(h), sin(dec) * sin(s) + cos(dec) * cos(h) * cos(s), -(sin(dec) * cos(s) - cos(dec) * cos(h) * sin(s))];
}
/** Hours at which something rises above and sinks below `edge` degrees during a day; null if it doesn't. */
export function crossings(at, edge = -0.833) {
  let rise = null, set = null, was = at(0).el > edge;
  for (let i = 1; i <= 144; i++) {
    const up = at(i / 6).el > edge; if (up === was) continue;
    let a = (i - 1) / 6, b = i / 6; for (let k = 0; k < 16; k++) { const m = (a + b) / 2; if ((at(m).el > edge) === up) b = m; else a = m; }
    if (up) rise ??= b; else set ??= b; was = up;
  }
  return { rise, set };
}
export const sunTimes = (date) => crossings((h) => sunAt(date, h));
export const moonTimes = (date) => crossings((h) => moonAt(date, h), 0.12);

/** Where the wind usually comes from, in degrees (90 is east), turning within three weeks between the seasons. */
export function windFrom(date) {
  const [y, m, d] = parts(date), day = (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5 + 1, turn = (at) => { const t = Math.min(1, Math.max(0, (day - at) / 21 + 0.5)); return t * t * (3 - 2 * t); };
  return 90 + 135 * (turn(49) - turn(298));
}
/** The short name of a direction: N, NE, E ... */
export const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

/** What a thermometer and a wind gauge would typically show. */
export function conditions(date, hour, weather) {
  const m = season(date), w = WEATHER[weather];
  // coolest around 6:00, warmest around 14:30
  const t = hour >= 6 && hour <= 14.5 ? (hour - 6) / 8.5 : 1 - mod(hour - 14.5, 24) / 15.5;
  const temp = m.low + (m.high - m.low) * (0.5 - 0.5 * Math.cos(Math.PI * t)) + (w.dT || 0);
  // the average is a whole-day figure: afternoons are windier than nights
  const wind = w.wind ?? m.wind * (0.8 + 0.45 * Math.max(0, Math.sin(Math.PI * (hour - 8) / 14)));
  const moon = moonAt(date, hour);
  // UV index: clear-sky formula of Madronich (2007) for about 270 Dobson units of ozone, less what haze, dust and cloud hold back
  const high = Math.max(0, Math.sin(sunAt(date, hour).el * Math.PI / 180)), uv = 13.3 * high ** 2.42 * ({ haze: 0.85, wind: 0.85, dust: 0.35, fog: 0.5, cloud: 0.5, rain: 0.25 }[weather] ?? 1);
  return { uv: Math.round(uv), temp: Math.round(temp), wind: Math.round(wind), from: Math.round(windFrom(date)), humidity: Math.round(w.humid ?? m.humidity), night: sunAt(date, hour).el < -4, moon: moon.el > 0 ? moon.lit : 0 };
}

export const clock = (h) => {
  const m = Math.round(h * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
