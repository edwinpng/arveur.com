// Looks at the gear under the conditions on screen and says what is missing. No page code in here.
// Each check: id, title, text, `add` (what would fix it), `ask` (a question, not a missing item).
import { conditions, sunAt, WEATHER } from './climate.js';

const PAD_AZIMUTH = 148; // as seen from the viewing area

/** kit: Map of id -> type data with `count`. where: 'base' | 'site' | 'view' | 'coast'. */
export function check(kit, { date, hour, weather, where, mains = false }) {
  const c = conditions(date, hour, weather);
  const n = (id) => kit.get(id)?.count || 0;
  const all = [...kit.values()];
  const sum = (f) => all.reduce((s, t) => s + t.count * (f(t) || 0), 0);
  const out = [];
  const say = (id, title, text, add = [], ask = false) => out.push({ id, title, text, add, ask });

  // --- Power -------------------------------------------------------------------------------------
  const draw = sum((t) => t.watts), supply = sum((t) => t.supply);
  const plugs = sum((t) => (t.watts ? 1 : 0));
  if (plugs && !supply && !mains) say('source', 'Nothing to plug into', `It draws about ${draw} W.`, ['generator', 'station']);
  else if (supply && !mains && draw > supply) say('source', 'Not enough power', `${draw} W needed, ${supply} W there.`, ['generator']);
  const chained = n('drum') + n('strip');
  const sockets = sum((t) => (t.supply ? 0 : t.sockets)) + (supply ? sum((t) => (t.supply ? t.sockets : 0)) : 1) + (mains ? 2 : 0) - chained;
  if (plugs > sockets) say('sockets', 'Too few sockets', `${plugs} plugs, ${Math.max(0, sockets)} free sockets.`, ['strip']);
  if (plugs && !n('adapter')) say('plugs', 'German plugs don’t fit', 'Oman uses type G, like the UK.', ['adapter']);
  if (plugs && !n('drum') && !n('strip')) say('reach', 'No extension cables', 'Nothing links the source to the gear.', ['drum']);

  // --- Light -------------------------------------------------------------------------------------
  if (c.night) {
    if (!sum((t) => t.lamp)) say('dark', 'No light at night', 'Work and interviews need lamps.', ['light']);
    if (!n('torch')) say('hands', 'No light to walk with', 'Cables and pegs trip people in the dark.', ['torch']);
  }

  // --- Livestream --------------------------------------------------------------------------------
  if (n('monitor')) {
    if (!n('laptop') && !n('mixer')) say('feed', 'Nothing feeds the monitors', 'They need a laptop or a mixer.', ['laptop', 'mixer']);
    if (!n('avbox')) say('av', 'No video cables', 'HDMI wears out fast in sand. Bring spares.', ['avbox']);
    if (!n('table')) say('desk', 'Monitors stand on the ground', 'They need a table.', ['table']);
    if (!c.night && !['fog', 'rain'].includes(weather) && !n('tent')) say('glare', 'Screens in full sun', 'Hardly readable without shade.', ['tent', 'hood']);
  }
  if (n('table') && !n('chair')) say('seat', 'Nowhere to sit', 'Launch days are long.', ['chair']);
  if (n('dish') && !n('router')) say('backup', 'No second way online', 'If Starlink drops, the stream stops.', ['router']);
  if ((n('monitor') || n('laptop')) && !n('dish') && !n('router')) say('online', 'No internet', 'The stream has no way out.', ['dish']);
  if (n('camera') + n('tele') > 0 && !n('mic')) say('sound', 'No microphones', 'Wind drowns speech on camera microphones.', ['mic']);

  // --- Cameras -----------------------------------------------------------------------------------
  const cams = n('camera') + n('tele');
  if (cams > n('tripod') + n('vtripod')) say('stand', 'More cameras than tripods', `${cams} cameras, ${n('tripod') + n('vtripod')} tripods.`, ['tripod']);
  if (cams && !n('cells') && !n('vmount')) say('spare', 'No spare batteries', 'One lasts about two hours of video.', ['cells']);
  if (['view', 'base'].includes(where) && !n('tele')) say('far', 'The rocket is a speck', `It is ${where === 'view' ? 'almost 2' : 'over 1'} km away.`, ['tele']);
const sun = sunAt(date, hour), gap = Math.abs(((sun.az - PAD_AZIMUTH + 540) % 360) - 180);
  if (where === 'view' && sun.el > 0 && sun.el < 40 && gap < 35 && weather === 'clear') say('back', 'The sun is behind the rocket', 'Plan the exposure, or film from the side.', [], true);
  if (sun.el > 78 && !['dust', 'fog', 'rain'].includes(weather)) say('zenith', 'The sun is straight above', `${Math.round(sun.el)}° high: only a roof gives shade.`, n('tent') ? [] : ['tent'], n('tent') > 0);

  // --- Weather -----------------------------------------------------------------------------------
  if ((weather === 'dust' || weather === 'wind') && !n('covers')) say('dust', 'Nothing keeps the dust out', 'Lenses, fans and plugs need covers and a blower.', ['covers']);
  if (!n('hardcase') && n('camera') + n('tele') + n('laptop') > 0) say('seal', 'Gear lies open in the sand', 'A sealed case keeps fine dust out between shots.', ['hardcase']);
  if (n('tent') && !n('groundsheet')) say('floor', 'Every step raises dust', 'A ground sheet keeps the desk cleaner.', ['groundsheet']);
  if ((weather === 'dust' || weather === 'wind') && n('tent') && !n('walls')) say('open', 'The tent is open to the wind', 'Close the windward side.', ['walls']);
  if (c.uv >= 8 && !n('sunkit')) say('uv', `UV index ${c.uv}: ${c.uv >= 11 ? 'extreme' : 'very high'}`, 'Skin burns within minutes. Cover up and stay in the shade around noon.', ['sunkit']);
  if (c.wind >= 35 && !n('ballast') && (n('tent') || n('light') || n('tripod') || n('vtripod') || n('flag'))) say('hold', 'Everything can blow over', `${c.wind} km/h: weigh down tent, lamps and tripods.`, ['ballast']);
  if (weather === 'dust' && n('tent')) say('strike', 'Take the tent down', `Not made for ${c.wind} km/h.`, [], true);
  if (c.temp >= 33 && !n('cooler')) say('heat', `${c.temp} °C and nothing to cool`, 'Batteries, cameras and people need shade and cooling.', ['cooler']);
  if (weather === 'fog' && !n('covers')) say('salt', 'Wet, salty air', 'Fog leaves salt water on lenses and plugs.', ['covers']);
  if (n('drone') + n('fpv') && c.night) say('nightfly', 'Flying at night needs its own approval', 'Risk assessment and 30 to 60 working days. Apply early.', [], true);
  if (n('fpv')) { const need = ['goggles', 'radio', 'lipo', 'balancer'].filter((i) => !n(i)); if (need.length) say('fpvkit', 'The FPV kit is incomplete', 'It needs goggles, a radio, batteries and a balance charger.', need); }
  if (n('fpv')) say('fpv', 'FPV means flying without a direct view', 'Oman asks for line of sight. Clear it with the CAA, and bring a spotter.', [], true);
  if (n('fpv')) say('band', 'Is your video link allowed near the rocket?', 'Agree on frequencies and power with the range.', [], true);
  if (n('drone') + n('fpv') && (c.wind >= 38 || ['fog', 'dust', 'rain'].includes(weather))) say('ground', 'The drone stays on the ground', `${WEATHER[weather].name}: too much for a small drone.`, [], true);

  if (weather === 'rain') {
    if (!n('covers')) say('wet', 'Nothing keeps the rain out', 'Cover cameras, plugs and laptops.', ['covers']);
    if (!n('tent')) say('roof', 'No roof over the desk', 'Monitors and laptops stand in the rain.', ['tent']);
    say('wadi', 'Where does the water go?', 'Riverbeds fill within minutes. Never set up or park in one.', [], true);
  }

  // --- Shots from a car --------------------------------------------------------------------------
  const mounts = n('magcam') + n('suction');
  if (mounts && !n('pickup')) say('car', 'Car mounts, but no car', 'Rent or borrow one there.', ['pickup']);
  if (mounts && !n('tether')) say('tether', 'Car mounts without a tether', 'A loose camera hits someone.', ['tether']);
  if (n('magcam') && !n('covers')) say('clean', 'No way to clean the car body', 'Sand under a magnet scratches the paint.', ['covers']);
  if (n('magcam')) say('steel', 'Is the car body made of steel?', 'Magnets don’t hold on aluminium or plastic.', [], true);
  if (n('pickup')) say('rent', 'Is off-road driving allowed?', 'Many rental contracts exclude sand and camera mounts.', [], true);

  // --- Safety and paperwork ----------------------------------------------------------------------
  if (!n('aid')) say('aid', 'No first aid kit', 'The next town is about 100 km away.', ['aid']);
  if (!n('tools')) say('tools', 'No tools or tape', 'Something always needs fixing.', ['tools']);
  say('beds', 'Where does the crew sleep and work?', 'Ask Etlaq for beds, desks, power, water and a kitchen. Hotels are about two hours away.', [], true);
  if (n('drone') + n('fpv')) say('permit', 'Drone permits', 'Import permit before arrival, or it counts as smuggling. Flights need a Serb permit.', [], true);
  if (n('dish')) say('sat', 'Is the Starlink plan valid in Oman?', 'The plan has to cover Oman.', [], true);
  const big = all.filter((t) => t.how === 'hand' && t.wh > 100);
  if (big.length) say('fly', 'Batteries above 100 Wh', `${big.map((t) => t.name).join(', ')}: needs the airline’s approval, above 160 Wh never.`, [], true);
  if (n('vmount')) say('bank', 'V-mount or power bank?', 'With USB-C it can count as a power bank: two per person.', [], true);
  if (sum((t) => (t.how === 'dg' ? 1 : 0))) say('dg', 'Dangerous goods in the container', `${all.filter((t) => t.how === 'dg').map((t) => t.name).join(', ')}: own paperwork, or find one there.`, [], true);
  return out;
}

/** What other times and weathers would show that the current ones do not. */
export function elsewhere(kit, now) {
  const seen = new Set(check(kit, now).map((c) => c.id)), out = [];
  for (const [weather, hour] of [['clear', 13], ['clear', 21], ['wind', 14], ['dust', 14], ['fog', 6.5], ['rain', 14]]) {
    for (const c of check(kit, { ...now, weather, hour })) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({ ...c, when: { weather, hour } });
    }
  }
  return out;
}
