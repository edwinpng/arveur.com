// Every piece of gear the planner knows. Sizes are packed for transport, in centimetres
// (length, width, height); weights in kilograms including the packaging.
// They are typical values for this kind of item unless `spec` says otherwise: everything can be
// overwritten in the packing list, and should be once the real item has been measured.
//
// how    ship = in the container, hand = hand luggage, dg = dangerous goods (own paperwork),
//        site = rented or borrowed there, never packed
// watts  what it draws; supply = what it delivers; sockets = how many plugs it takes
// short  its name on a button; small = may stand on a table; mount = may stand on a tripod;
//        top / head = what carries them; stick = holds on the car's steel or glass
export const CATEGORIES = [
  ['power', 'Power'], ['stream', 'Livestream'], ['net', 'Internet'],
  ['camera', 'Cameras'], ['fpv', 'FPV'], ['light', 'Light'], ['car', 'Shots from a car'], ['camp', 'Shelter and work area'],
];

const I = (id, cat, name, l, w, h, kg, how, more = {}) => [id, { id, cat, name, l, w, h, kg, how, ...more }];

export const ITEMS = Object.fromEntries([
  I('drum', 'power', 'Cable drum, 50 m', 40, 27, 46, 11, 'ship', { short: 'cable drum', sockets: 4, r: 0.28 }),
  I('strip', 'power', 'Power strip, 6 sockets, 5 m', 45, 12, 8, 1, 'ship', { short: 'power strip', sockets: 6, small: true, r: 0.24 }),
  I('adapter', 'power', 'Plug adapters, type G, set of 6', 20, 15, 8, 0.5, 'ship', { short: 'plug adapters', small: true, r: 0.12 }),
  I('generator', 'power', 'Inverter generator, 2 kW', 52, 30, 43, 21, 'ship', { short: 'generator', supply: 1800, sockets: 2, up: true, r: 0.34, note: 'Has to travel with an empty tank. Used engines can still count as dangerous goods: ask the shipping company.' }),
  I('station', 'power', 'Power station, 1 kWh', 40, 22, 28, 12, 'dg', { short: 'power station', supply: 1500, sockets: 3, wh: 1024, up: true, r: 0.27, note: 'Too large for any passenger flight, and dangerous goods at sea.' }),

  I('monitor', 'stream', 'Monitor, 24 inch', 62, 17, 42, 5.5, 'ship', { watts: 25, small: true, up: true, r: 0.3 }),
  I('laptop', 'stream', 'Laptop', 37, 27, 5, 2.3, 'hand', { short: 'laptop', watts: 65, wh: 75, small: true, r: 0.22 }),
  I('mixer', 'stream', 'Video mixer', 30, 20, 9, 1.2, 'ship', { short: 'video mixer', watts: 20, small: true, r: 0.16 }),
  I('link', 'stream', 'Wireless video link', 32, 24, 12, 1.8, 'ship', { watts: 15, small: true, r: 0.14 }),
  I('avbox', 'stream', 'Box of HDMI, SDI and USB cables', 40, 30, 22, 6, 'ship', { short: 'video cables', r: 0.26 }),
  I('mic', 'stream', 'Wireless microphones', 24, 18, 8, 0.8, 'hand', { short: 'microphones', wh: 5, small: true, r: 0.14 }),
  I('radio', 'stream', 'Two-way radios, set of 4', 34, 25, 14, 2.4, 'hand', { wh: 30, small: true, r: 0.2, note: 'Ask the organisers which frequencies are allowed in Oman.' }),
  I('speaker', 'stream', 'Loudspeaker on a stand', 42, 38, 66, 17, 'ship', { watts: 150, up: true, r: 0.4 }),

  I('dish', 'net', 'Starlink Standard kit', 65.2, 45.2, 9.8, 6.5, 'ship', { short: 'Starlink kit', watts: 100, r: 0.36, spec: 'Weight, size and power from the Starlink Standard 4 data sheet.' }),
  I('switch', 'net', 'Network switch', 28, 20, 7, 1.2, 'ship', { watts: 15, small: true, r: 0.16 }),
  I('netdrum', 'net', 'Network cable on a drum, 100 m', 36, 26, 38, 7, 'ship', { r: 0.25 }),
  I('router', 'net', 'Backup router with a local SIM', 22, 16, 7, 0.7, 'ship', { short: 'backup router', watts: 10, small: true, r: 0.13 }),

  I('camera', 'camera', 'Camera with standard zoom', 22, 17, 14, 1.4, 'hand', { wh: 16, small: true, mount: true, r: 0.12 }),
  I('tele', 'camera', 'Camera with telephoto zoom', 46, 20, 18, 3.4, 'hand', { short: 'telephoto camera', wh: 16, small: true, mount: true, r: 0.2 }),
  I('action', 'camera', 'Action camera', 14, 11, 8, 0.4, 'hand', { wh: 7, small: true, mount: true, r: 0.07 }),
  I('padcam', 'camera', 'Remote camera in a housing', 32, 24, 22, 3, 'ship', { watts: 10, r: 0.2 }),
  I('gimbal', 'camera', 'Gimbal', 32, 24, 11, 1.8, 'hand', { wh: 23, small: true, r: 0.12 }),
  I('drone', 'camera', 'Small drone with spare batteries', 26, 20, 12, 1.4, 'hand', { wh: 18, r: 0.32, note: 'Import permit before arrival, flight permit through Serb.' }),
  I('fpv', 'fpv', 'FPV drone, 5 inch', 30, 26, 10, 0.75, 'hand', { short: 'FPV drone', r: 0.2, note: 'Import and flight permits as for any drone.' }),
  I('goggles', 'fpv', 'FPV goggles', 22, 14, 12, 0.6, 'hand', { short: 'goggles', small: true, r: 0.13 }),
  I('radio', 'fpv', 'Radio controller', 20, 18, 11, 0.6, 'hand', { short: 'radio', small: true, r: 0.13 }),
  I('lipo', 'fpv', 'FPV batteries, set of 6', 22, 15, 10, 1.3, 'hand', { short: 'FPV batteries', small: true, wh: 29, n: 6, r: 0.13, note: '6S, about 1300 mAh. Hand luggage only, in fire-resistant bags, contacts covered, at storage charge.' }),
  I('balancer', 'fpv', 'Balance charger', 15, 12, 8, 0.6, 'ship', { short: 'balance charger', small: true, watts: 200, r: 0.12 }),
  I('fpvspares', 'fpv', 'FPV spares: props, antennas, soldering iron', 28, 20, 8, 1, 'ship', { short: 'FPV spares', small: true, r: 0.17 }),
  I('cells', 'camera', 'Camera batteries, set of 6', 16, 12, 7, 0.6, 'hand', { short: 'spare batteries', wh: 16, n: 6, small: true, r: 0.11 }),
  I('vmount', 'camera', 'V-mount battery, 98 Wh', 16, 12, 8, 0.9, 'hand', { wh: 98, small: true, r: 0.09 }),
  I('tripod', 'camera', 'Photo tripod', 68, 15, 15, 2.6, 'ship', { short: 'tripod', head: 1.406, r: 0.42 }),
  I('vtripod', 'camera', 'Video tripod', 92, 23, 23, 7, 'ship', { head: 1.462, r: 0.5 }),

  I('pickup', 'car', 'Pickup truck', 530, 186, 184, 2000, 'site', { r: 2.7, up: true, big: true, bed: 0.712, note: 'Rented or borrowed in Oman, so it takes no space in the container.' }),
  I('magcam', 'car', 'Action camera with a magnetic car mount', 20, 15, 11, 0.9, 'hand', { short: 'magnetic car mount', wh: 7, small: true, stick: 'steel', r: 0.09, note: 'Sticks to the steel body of the car, not to glass, plastic or aluminium. Clean the surface first: sand under a magnet scratches the paint and weakens its hold.' }),
  I('suction', 'car', 'Action camera with a suction mount', 20, 15, 11, 0.8, 'hand', { short: 'suction mount', wh: 7, small: true, stick: 'glass', r: 0.09, note: 'Sticks to the windows. Heat and dust make suction cups let go, so check it before every drive.' }),
  I('tether', 'car', 'Safety tethers for car mounts', 18, 12, 5, 0.3, 'ship', { short: 'safety tethers', small: true, r: 0.1 }),
  I('carpower', 'car', 'Inverter and USB charger for the car', 22, 16, 9, 1.1, 'ship', { short: 'car charger', small: true, r: 0.12, note: 'Runs on the 12 V socket of the car.' }),

  I('light', 'light', 'Construction site light on a stand', 98, 26, 20, 6.5, 'ship', { short: 'site light', watts: 100, lamp: true, r: 0.5 }),
  I('panel', 'light', 'Soft LED panel on a stand', 90, 28, 22, 5.5, 'ship', { watts: 60, lamp: true, r: 0.45 }),
  I('torch', 'light', 'Head torches, set of 6', 24, 18, 9, 0.8, 'ship', { short: 'head torches', small: true, r: 0.14, note: 'Pack them with alkaline cells, or carry lithium cells in hand luggage.' }),

  I('tent', 'camp', 'Pop-up tent, 4.5 × 3 m', 158, 38, 26, 34, 'ship', { short: 'tent', shade: true, r: 2.6 }),
  I('ballast', 'camp', 'Empty sandbags and tent pegs', 40, 30, 14, 3.5, 'ship', { short: 'sandbags and pegs', r: 0.34, note: 'Fill them with sand on site.' }),
  I('table', 'camp', 'Folding table, 1.8 m', 94, 77, 9, 12, 'ship', { short: 'table', top: [1.8, 0.75, 0.735], r: 0.95 }),
  I('chair', 'camp', 'Folding chair', 92, 20, 18, 3, 'ship', { short: 'chair', r: 0.4 }),
  I('covers', 'camp', 'Dust kit: covers, air blower, wipes', 40, 30, 15, 2, 'ship', { short: 'dust kit', small: true, r: 0.24 }),
  I('hardcase', 'camp', 'Sealed hard case with silica gel', 56, 36, 23, 6, 'ship', { short: 'sealed case', up: true, r: 0.34, note: 'Closed whenever gear is not in use. Swap lenses inside a bag, never in the open.' }),
  I('walls', 'camp', 'Side walls for the tent, set of 3', 110, 24, 20, 6, 'ship', { short: 'tent walls', r: 0.4, note: 'Closed on the windward side, open on the other.' }),
  I('groundsheet', 'camp', 'Ground sheet, 4 × 3 m', 55, 35, 14, 5, 'ship', { short: 'ground sheet', r: 0.36 }),
  I('sunkit', 'camp', 'Sun kit: SPF 50, hats, glasses, scarves', 38, 28, 16, 3, 'ship', { short: 'sun kit', small: true, r: 0.24 }),
  I('hood', 'camp', 'Sun hood for a monitor', 60, 38, 6, 1, 'ship', { short: 'sun hood', small: true, r: 0.3 }),
  I('cooler', 'camp', 'Cool box', 58, 38, 42, 5, 'ship', { short: 'cool box', up: true, r: 0.36 }),
  I('tools', 'camp', 'Toolbox with tape and cable ties', 46, 26, 26, 8, 'ship', { short: 'toolbox', r: 0.28 }),
  I('aid', 'camp', 'First aid kit', 26, 18, 12, 1.2, 'ship', { short: 'first aid kit', small: true, r: 0.16 }),
  I('banner', 'camp', 'Roll-up banner', 92, 14, 12, 3.6, 'ship', { r: 0.46 }),
  I('flag', 'camp', 'Beach flag with ground spike', 126, 20, 14, 5, 'ship', { r: 0.4 }),
]);

export const HOW = { ship: 'Container', dg: 'Dangerous goods', hand: 'Hand luggage', site: 'On site' };
